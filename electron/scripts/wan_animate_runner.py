#!/usr/bin/env python3
"""
Wan Animate / Control GPU Runner for AI.Type Colab Worker (Speed-Optimized for T4/L4/A100).
Nhan truc tiep:
  - --image: anh nhan vat tham chieu (src_ref.png)
  - --pose-video: video khung xuong 2D DWPose/OpenPose chuan chieu tu PlayCanvas 3D (src_pose.mp4)
  - --out: tep MP4 H.264 dau ra da dap da thit 1:1 theo tung khung hinh
  - --mode:
      * fast_1_3b   : PAI/Wan2.1-Fun-V1.1-1.3B-Control + Self-Forcing 6 buoc (~25-45s/doan tren T4, 100% VRAM!)
      * turbo_14b   : Wan-AI/Wan2.2-Animate-14B + LightX2V 4 buoc + FP8 VRAM-resident + FP16 Tensor Core (~1.5-2.5p/doan T4, ~25s L4)
      * quality_14b : Wan-AI/Wan2.2-Animate-14B 12 buoc (FP8 VRAM-resident + FP16 Tensor Core)
      * auto        : tu dong chon fast_1_3b tren T4 (<=18.5GB) va turbo_14b tren L4/A100 (>=20GB)
"""

import argparse
import gc
import json
import math
import os
import subprocess
import sys
import time
import traceback


VALID_MODES = ("fast_1_3b", "turbo_14b", "quality_14b", "auto")

LIGHTX2V_14B_REPO = "Kijai/WanVideo_comfy"
LIGHTX2V_14B_FILE = "Lightx2v/lightx2v_I2V_14B_480p_cfg_step_distill_rank32_bf16.safetensors"

SELF_FORCING_1_3B_REPO = "Kijai/WanVideo_comfy"
SELF_FORCING_1_3B_FILE = "LoRAs/Wan2_1_self_forcing_1_3B/Wan2_1_self_forcing_dmd_1_3B_lora_rank_32_fp16.safetensors"


def emit(obj: dict) -> None:
    try:
        sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
        sys.stdout.flush()
    except Exception:
        pass


def emit_progress(percent: int, stage: str, done: int = 0, total: int = 0) -> None:
    emit({
        "type": "progress",
        "percent": max(0, min(100, int(percent))),
        "stage": str(stage),
        "done": int(done),
        "total": int(total),
    })


def parse_mode_and_resolution(raw_mode: str, raw_resolution: str, vram_gb: float) -> tuple[str, str]:
    """Ho tro ca --mode truc tiep lan prefix 'mode:resolution' de tuong thich nguoc Colab cu chua restart."""
    mode = str(raw_mode or "auto").strip().lower()
    res = str(raw_resolution or "720p").strip().lower()

    if ":" in res:
        prefix, rest = res.split(":", 1)
        if prefix in VALID_MODES and (mode in ("", "auto")):
            mode = prefix
        res = rest.strip() or "720p"

    if mode not in VALID_MODES or mode == "auto":
        mode = "fast_1_3b" if vram_gb <= 18.5 else "turbo_14b"

    return mode, res


def ensure_dependencies() -> None:
    """Cai dat DiffSynth-Studio va cac goi phu tro neu chua co tren Colab runtime."""
    missing_pkgs = []
    for mod_name, pip_name in [
        ("cv2", "opencv-python-headless"),
        ("PIL", "Pillow"),
        ("imageio", "imageio[ffmpeg]"),
        ("einops", "einops"),
        ("ftfy", "ftfy"),
        ("safetensors", "safetensors"),
        ("sentencepiece", "sentencepiece"),
        ("modelscope", "modelscope"),
        ("huggingface_hub", "huggingface_hub"),
        ("hf_transfer", "hf_transfer"),
    ]:
        try:
            __import__(mod_name)
        except ImportError:
            missing_pkgs.append(pip_name)

    has_diffsynth = False
    try:
        import diffsynth  # noqa: F401
        from diffsynth.pipelines.wan_video import WanVideoPipeline  # noqa: F401
        has_diffsynth = True
    except Exception:
        has_diffsynth = False

    if missing_pkgs or not has_diffsynth:
        emit_progress(5, "Đang cài đặt DiffSynth-Studio & thư viện tăng tốc Wan (chỉ lần đầu)...")
        if missing_pkgs:
            subprocess.run(
                [sys.executable, "-m", "pip", "install", "-q", *missing_pkgs],
                check=True,
            )
        if not has_diffsynth:
            subprocess.run(
                [
                    sys.executable,
                    "-m",
                    "pip",
                    "install",
                    "-q",
                    "git+https://github.com/modelscope/DiffSynth-Studio.git",
                ],
                check=True,
            )


def pick_resolution(aspect: str, resolution: str, vram_gb: float, mode: str = "fast_1_3b") -> tuple[int, int]:
    """Chon kich thuoc (width, height) chia het cho 16 toi uu toc do & do net cho tung GPU/che do."""
    asp = str(aspect or "9:16").strip()
    res = str(resolution or "720p").strip().lower()

    # T4 (<= 18.5GB VRAM): toi uu token attention (O(N^2)) de render cuc nhanh khong treo Colab
    if vram_gb <= 18.5:
        if mode == "turbo_14b":
            # 384x672 giam 2.4x khoi luong tinh toan attention so voi 480x832 ma van giu net 1:1
            table = {
                "9:16": (384, 672),
                "16:9": (672, 384),
                "1:1": (480, 480),
                "3:4": (416, 560),
                "4:3": (560, 416),
            }
            return table.get(asp, (384, 672))
        if mode == "fast_1_3b":
            if res == "480p":
                table = {
                    "9:16": (384, 672),
                    "16:9": (672, 384),
                    "1:1": (480, 480),
                    "3:4": (416, 560),
                    "4:3": (560, 416),
                }
            else:
                table = {
                    "9:16": (448, 768),
                    "16:9": (768, 448),
                    "1:1": (544, 544),
                    "3:4": (480, 640),
                    "4:3": (640, 480),
                }
            return table.get(asp, (448, 768))
        # quality_14b tren T4
        table = {
            "9:16": (480, 832),
            "16:9": (832, 480),
            "1:1": (576, 576),
            "3:4": (512, 688),
            "4:3": (688, 512),
        }
        return table.get(asp, (480, 832))

    # Colab L4 (20-34GB VRAM): 480p / 576p nhanh va net
    if vram_gb <= 34.0 or res == "480p":
        if res == "480p":
            table = {
                "9:16": (480, 832),
                "16:9": (832, 480),
                "1:1": (576, 576),
                "3:4": (512, 688),
                "4:3": (688, 512),
            }
            return table.get(asp, (480, 832))
        table = {
            "9:16": (576, 1024),
            "16:9": (1024, 576),
            "1:1": (704, 704),
            "3:4": (608, 800),
            "4:3": (800, 608),
        }
        return table.get(asp, (576, 1024))

    # Colab A100 / H100 (>= 35GB VRAM): full 720p
    table = {
        "9:16": (720, 1280),
        "16:9": (1280, 720),
        "1:1": (768, 768),
        "3:4": (640, 848),
        "4:3": (848, 640),
    }
    return table.get(asp, (720, 1280))


def build_vram_configs(mode: str, vram_gb: float, compute_dtype, fp8_dtype) -> dict:
    """
    Tao chien luoc bo nho theo tung GPU:
    - T5 (11GB) luon dung disk-stream tren <=34GB (chay dung 1 lan ~3s roi giai phong 100% RAM/VRAM, chong OOM RAM 12.7GB).
    - fast_1_3b: DiT 1.3B (~2.6GB) nam tron 100% trong GPU VRAM -> ZERO disk/CPU offload!
    - 14B tren T4: DiT ghim ~88% (~12.4GB) trong GPU VRAM dang FP8 1-byte (preparing_device='cuda'), onload_device='disk' (0GB RAM peak!), tinh toan FP16 Tensor Core!
    - 14B tren L4: DiT FP8 (~14GB) nam tron 100% trong 24GB VRAM!
    """
    t5_disk_cfg = {
        "offload_dtype": "disk",
        "offload_device": "disk",
        "onload_dtype": "disk",
        "onload_device": "disk",
        "preparing_dtype": "disk",
        "preparing_device": "disk",
        "computation_dtype": compute_dtype,
        "computation_device": "cuda",
    }
    small_cpu_cfg = {
        "offload_dtype": compute_dtype,
        "offload_device": "cpu",
        "onload_dtype": compute_dtype,
        "onload_device": "cuda",
        "preparing_dtype": compute_dtype,
        "preparing_device": "cuda",
        "computation_dtype": compute_dtype,
        "computation_device": "cuda",
    }

    if mode == "fast_1_3b":
        # 1.3B (~2.6GB) nam gon trong VRAM tren moi GPU (T4/L4/A100)
        return {
            "dit": dict(small_cpu_cfg),
            "t5": dict(t5_disk_cfg) if vram_gb <= 34.0 else dict(small_cpu_cfg),
            "vae": dict(small_cpu_cfg),
            "clip": dict(small_cpu_cfg),
            "vram_limit": max(8.0, vram_gb - 2.0),
        }

    # 14B modes (turbo_14b / quality_14b)
    if vram_gb <= 18.5:
        dit_t4_cfg = {
            "offload_dtype": "disk",
            "offload_device": "disk",
            "onload_dtype": "disk",
            "onload_device": "disk",
            "preparing_dtype": fp8_dtype if fp8_dtype is not None else compute_dtype,
            "preparing_device": "cuda",
            "computation_dtype": compute_dtype,
            "computation_device": "cuda",
        }
        return {
            "dit": dit_t4_cfg,
            "t5": dict(t5_disk_cfg),
            "vae": dict(small_cpu_cfg),
            "clip": dict(small_cpu_cfg),
            "vram_limit": max(10.0, vram_gb - 2.6),
        }

    if vram_gb <= 34.0:
        dit_l4_cfg = {
            "offload_dtype": fp8_dtype if fp8_dtype is not None else compute_dtype,
            "offload_device": "cpu",
            "onload_dtype": fp8_dtype if fp8_dtype is not None else compute_dtype,
            "onload_device": "cuda",
            "preparing_dtype": fp8_dtype if fp8_dtype is not None else compute_dtype,
            "preparing_device": "cuda",
            "computation_dtype": compute_dtype,
            "computation_device": "cuda",
        }
        return {
            "dit": dit_l4_cfg,
            "t5": dict(t5_disk_cfg),
            "vae": dict(small_cpu_cfg),
            "clip": dict(small_cpu_cfg),
            "vram_limit": max(16.0, vram_gb - 2.2),
        }

    # A100 / H100 (>= 35GB)
    return {
        "dit": dict(small_cpu_cfg),
        "t5": dict(small_cpu_cfg),
        "vae": dict(small_cpu_cfg),
        "clip": dict(small_cpu_cfg),
        "vram_limit": max(28.0, vram_gb - 3.0),
    }


def make_step_progress_cmd(
    gpu_name: str,
    mode_label: str,
    chunk_idx: int,
    total_chunks: int,
    pct_start: float,
    pct_end: float,
    total_steps: int,
):
    """Wrapper thay the tqdm de bao cao tien do tung buoc denoise + thoi gian/buoc + ETA thuc te ve UI."""
    def _progress_iter(iterable):
        items = list(iterable)
        n = max(1, len(items), int(total_steps or 1))
        t0 = time.monotonic()
        for idx, item in enumerate(items):
            if idx > 0:
                elapsed = time.monotonic() - t0
                sec_per_step = elapsed / float(idx)
                rem_sec = max(0, int(round(sec_per_step * (n - idx))))
                eta_str = f"{rem_sec // 60}p{rem_sec % 60:02d}s" if rem_sec >= 60 else f"{rem_sec}s"
                pct = pct_start + (idx / float(n)) * (pct_end - pct_start)
                emit_progress(
                    int(round(pct)),
                    f"[{gpu_name} · {mode_label}] Đoạn {chunk_idx + 1}/{total_chunks} — bước {idx + 1}/{n} ({sec_per_step:.1f}s/bước · còn ~{eta_str})...",
                    chunk_idx,
                    total_chunks,
                )
            else:
                emit_progress(
                    int(round(pct_start)),
                    f"[{gpu_name} · {mode_label}] Đoạn {chunk_idx + 1}/{total_chunks} — đang chạy bước 1/{n}...",
                    chunk_idx,
                    total_chunks,
                )
            yield item
        elapsed_total = time.monotonic() - t0
        emit_progress(
            int(round(pct_end)),
            f"[{gpu_name} · {mode_label}] Xong đoạn {chunk_idx + 1}/{total_chunks} ({elapsed_total:.1f}s) — đang ghép khung hình...",
            chunk_idx + 1,
            total_chunks,
        )

    return _progress_iter


def download_fast_lora(repo_id: str, filename: str, cache_dir: str) -> str:
    """Tai LoRA tang toc (Self-Forcing 1.3B / LightX2V 14B) tu HuggingFace va cache tai cho."""
    from huggingface_hub import hf_hub_download

    os.environ["HF_HUB_ENABLE_HF_TRANSFER"] = "1"
    lora_dir = os.path.join(cache_dir, "fast_loras")
    os.makedirs(lora_dir, exist_ok=True)
    return hf_hub_download(
        repo_id=repo_id,
        filename=filename,
        cache_dir=lora_dir,
    )


def prepare_ref_image(img_path: str, target_w: int, target_h: int):
    """Chuan hoa anh nhan vat ve dung (target_w, target_h), giu tron ven ty le co the khong meo hinh."""
    from PIL import Image, ImageOps
    import numpy as np

    raw = Image.open(img_path).convert("RGB")
    rw, rh = raw.size
    if rw <= 0 or rh <= 0:
        raise ValueError("Ảnh nhân vật đầu vào rỗng hoặc hỏng.")

    src_ratio = rw / float(rh)
    dst_ratio = target_w / float(target_h)

    if abs(src_ratio - dst_ratio) / max(src_ratio, dst_ratio) <= 0.22:
        return ImageOps.fit(raw, (target_w, target_h), method=Image.Resampling.LANCZOS, centering=(0.5, 0.35))

    scale = min(target_w / float(rw), target_h / float(rh))
    nw = max(16, int(round(rw * scale)))
    nh = max(16, int(round(rh * scale)))
    resized = raw.resize((nw, nh), Image.Resampling.LANCZOS)

    arr = np.asarray(raw)
    border_pixels = np.concatenate([
        arr[0, :, :],
        arr[-1, :, :],
        arr[:, 0, :],
        arr[:, -1, :],
    ], axis=0)
    bg_rgb = tuple(int(round(x)) for x in np.median(border_pixels, axis=0))
    canvas = Image.new("RGB", (target_w, target_h), bg_rgb)
    ox = (target_w - nw) // 2
    oy = (target_h - nh) // 2
    canvas.paste(resized, (ox, oy))
    return canvas


def build_face_crop_512(ref_img):
    """Trich vung khuon mat 512x512 tu anh nhan vat goc de giu nguyen danh tinh mat trong Wan2.2-Animate."""
    import cv2
    import numpy as np
    from PIL import Image

    rgb = np.asarray(ref_img.convert("RGB"))
    h, w = rgb.shape[:2]
    crop_box = None

    try:
        cascade_path = os.path.join(cv2.data.haarcascades, "haarcascade_frontalface_default.xml")
        if os.path.exists(cascade_path):
            clf = cv2.CascadeClassifier(cascade_path)
            gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
            faces = clf.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=4, minSize=(32, 32))
            if len(faces) > 0:
                fx, fy, fw, fh = sorted(faces, key=lambda b: b[2] * b[3], reverse=True)[0]
                cx = fx + fw * 0.5
                cy = fy + fh * 0.5
                side = max(fw, fh) * 1.55
                x1 = int(max(0, cx - side * 0.5))
                y1 = int(max(0, cy - side * 0.5))
                x2 = int(min(w, x1 + side))
                y2 = int(min(h, y1 + side))
                if (x2 - x1) >= 32 and (y2 - y1) >= 32:
                    crop_box = (x1, y1, x2, y2)
    except Exception:
        crop_box = None

    if crop_box is None:
        side = int(min(w, h) * 0.48)
        side = max(64, side)
        x1 = max(0, (w - side) // 2)
        y1 = max(0, int(h * 0.04))
        x2 = min(w, x1 + side)
        y2 = min(h, y1 + side)
        crop_box = (x1, y1, x2, y2)

    face_pil = ref_img.crop(crop_box).resize((512, 512), Image.Resampling.LANCZOS)
    return face_pil


def read_resampled_pose_frames(pose_video_path: str, target_w: int, target_h: int, target_fps: int) -> tuple[list, float]:
    """Doc video khung xuong DWPose 3D, chuan hoa FPS va kich thuoc (target_w, target_h) giu nguyen toc do goc."""
    import cv2
    from PIL import Image

    cap = cv2.VideoCapture(pose_video_path)
    if not cap.isOpened():
        raise RuntimeError(f"Không thể mở video khung xương DWPose: {pose_video_path}")

    src_fps = float(cap.get(cv2.CAP_PROP_FPS) or 24.0)
    if not math.isfinite(src_fps) or src_fps <= 1.0 or src_fps > 120.0:
        src_fps = 24.0

    raw_frames = []
    while True:
        ok, bgr = cap.read()
        if not ok:
            break
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        if rgb.shape[1] != target_w or rgb.shape[0] != target_h:
            rgb = cv2.resize(rgb, (target_w, target_h), interpolation=cv2.INTER_AREA)
        raw_frames.append(Image.fromarray(rgb))
    cap.release()

    if len(raw_frames) < 2:
        raise RuntimeError("Video khung xương DWPose quá ngắn (< 2 khung hình).")

    duration_sec = len(raw_frames) / src_fps
    out_count = max(13, int(round(duration_sec * target_fps)))
    out_count = min(out_count, 240)

    resampled = []
    for i in range(out_count):
        t = i / float(target_fps)
        src_idx = min(len(raw_frames) - 1, max(0, int(round(t * src_fps))))
        resampled.append(raw_frames[src_idx])

    return resampled, duration_sec


def write_mp4_h264(frames: list, out_mp4: str, fps: int) -> None:
    """Ma hoa chuoi PIL Image sang H.264 MP4 (yuv420p, +faststart) tuong thich moi trinh duyet va Electron."""
    import numpy as np

    if not frames:
        raise RuntimeError("Không có khung hình đầu ra để xuất MP4.")

    w, h = frames[0].size
    cmd = [
        "ffmpeg",
        "-y",
        "-f", "rawvideo",
        "-vcodec", "rawvideo",
        "-pix_fmt", "rgb24",
        "-s", f"{w}x{h}",
        "-r", str(fps),
        "-i", "-",
        "-c:v", "libx264",
        "-pix_fmt", "yuv420p",
        "-preset", "fast",
        "-crf", "18",
        "-an",
        "-movflags", "+faststart",
        out_mp4,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdin is not None
    try:
        for im in frames:
            if im.size != (w, h):
                im = im.resize((w, h))
            proc.stdin.write(np.asarray(im.convert("RGB"), dtype=np.uint8).tobytes())
    finally:
        proc.stdin.close()

    _, stderr = proc.communicate()
    if proc.returncode != 0 or not os.path.exists(out_mp4):
        raise RuntimeError(f"FFmpeg xuất MP4 thất bại ({proc.returncode}): {stderr.decode('utf-8', 'replace')[-400:]}")


def blend_chunk_frames(all_out_frames: list, usable: list, overlap: int) -> None:
    """Hoa tron muot vung chong lap giua 2 doan lien tiep."""
    import numpy as np
    from PIL import Image

    if not all_out_frames:
        all_out_frames.extend(usable)
        return

    blend_n = min(overlap, len(all_out_frames), len(usable))
    if blend_n <= 0:
        all_out_frames.extend(usable)
        return

    tail = all_out_frames[-blend_n:]
    head = usable[:blend_n]
    blended = []
    for bi in range(blend_n):
        alpha = (bi + 1) / float(blend_n + 1)
        a_arr = np.asarray(tail[bi].convert("RGB"), dtype=np.float32)
        b_arr = np.asarray(head[bi].convert("RGB"), dtype=np.float32)
        mix = np.clip(a_arr * (1.0 - alpha) + b_arr * alpha, 0, 255).astype(np.uint8)
        blended.append(Image.fromarray(mix))
    all_out_frames[-blend_n:] = blended
    all_out_frames.extend(usable[blend_n:])


def run_wan_animate(args) -> None:
    ensure_dependencies()

    import torch
    from diffsynth.pipelines.wan_video import WanVideoPipeline, ModelConfig

    if not torch.cuda.is_available():
        raise RuntimeError("Colab chưa có GPU CUDA (NVIDIA T4 / L4 / A100). Hãy bật GPU Runtime trong Colab.")

    # Bat TF32 / cuDNN benchmark + HF fast transfer
    torch.backends.cuda.matmul.allow_tf32 = True
    torch.backends.cudnn.allow_tf32 = True
    torch.backends.cudnn.benchmark = True
    os.environ["HF_HUB_ENABLE_HF_TRANSFER"] = "1"
    os.makedirs(args.cache_dir, exist_ok=True)
    os.environ.setdefault("MODELSCOPE_CACHE", args.cache_dir)
    os.environ.setdefault("HF_HOME", args.cache_dir)

    props = torch.cuda.get_device_properties(0)
    gpu_name = props.name
    vram_gb = props.total_memory / float(1024 ** 3)
    cc_major = props.major

    mode, clean_res = parse_mode_and_resolution(args.mode, args.resolution, vram_gb)
    target_w, target_h = pick_resolution(args.aspect, clean_res, vram_gb, mode=mode)

    # T4 (sm_75) BAT BUOC tinh toan bang FP16 Tensor Core (65 TFLOPS) — tuyet doi KHONG chay BF16 gia lap cham 10x!
    compute_dtype = torch.bfloat16 if cc_major >= 8 else torch.float16
    fp8_dtype = getattr(torch, "float8_e4m3fn", None)
    vram_cfgs = build_vram_configs(mode, vram_gb, compute_dtype, fp8_dtype)

    # Chon FPS thong minh:
    # - T4 + 14B Turbo: uu tien 12fps de giam 25% so doan va tang toc ro ret
    # - 1.3B / L4 / A100: 16fps (neu T4 video > 7s thi tu ha 12fps de giu <= 3 doan)
    raw_fps = int(args.fps or 0)
    if vram_gb <= 18.5 and mode == "turbo_14b" and raw_fps in (0, 16):
        target_fps = 12
    elif raw_fps > 0:
        target_fps = max(10, min(24, raw_fps))
    else:
        target_fps = 12 if (vram_gb <= 18.5 and mode != "fast_1_3b") else 16
    seed = int(args.seed or 42)
    user_prompt = (args.prompt or "").strip()

    mode_labels = {
        "fast_1_3b": "1.3B Siêu nhanh",
        "turbo_14b": "14B Turbo 4 bước",
        "quality_14b": "14B Nét tối đa",
    }
    mode_label = mode_labels.get(mode, mode)

    emit_progress(
        10,
        f"[{gpu_name} · {mode_label}] Chuẩn bị ảnh nhân vật & khung xương DWPose ({target_w}x{target_h} @ {target_fps}fps)...",
    )

    ref_img = prepare_ref_image(args.image, target_w, target_h)
    pose_frames, duration_sec = read_resampled_pose_frames(args.pose_video, target_w, target_h, target_fps)
    if vram_gb <= 18.5 and mode == "fast_1_3b" and raw_fps in (0, 16) and duration_sec > 7.5 and target_fps > 12:
        target_fps = 12
        pose_frames, duration_sec = read_resampled_pose_frames(args.pose_video, target_w, target_h, target_fps)

    # =========================================================================
    # MODE 1: FAST 1.3B (PAI/Wan2.1-Fun-V1.1-1.3B-Control + Self-Forcing 6 buoc)
    # =========================================================================
    if mode == "fast_1_3b":
        emit_progress(16, f"[{gpu_name} · {mode_label}] Đang nạp model Wan 2.1 Control 1.3B (chỉ ~2.6GB, chạy 100% VRAM)...")
        pipe = WanVideoPipeline.from_pretrained(
            torch_dtype=compute_dtype,
            device="cuda",
            model_configs=[
                ModelConfig(model_id="PAI/Wan2.1-Fun-V1.1-1.3B-Control", origin_file_pattern="diffusion_pytorch_model*.safetensors", **vram_cfgs["dit"]),
                ModelConfig(model_id="PAI/Wan2.1-Fun-V1.1-1.3B-Control", origin_file_pattern="models_t5_umt5-xxl-enc-bf16.pth", **vram_cfgs["t5"]),
                ModelConfig(model_id="PAI/Wan2.1-Fun-V1.1-1.3B-Control", origin_file_pattern="Wan2.1_VAE.pth", **vram_cfgs["vae"]),
                ModelConfig(model_id="PAI/Wan2.1-Fun-V1.1-1.3B-Control", origin_file_pattern="models_clip_open-clip-xlm-roberta-large-vit-huge-14.pth", **vram_cfgs["clip"]),
            ],
            tokenizer_config=ModelConfig(model_id="Wan-AI/Wan2.1-T2V-1.3B", origin_file_pattern="google/umt5-xxl/"),
            vram_limit=vram_cfgs["vram_limit"],
        )

        used_fast_lora = False
        try:
            emit_progress(22, f"[{gpu_name} · {mode_label}] Đang nạp LoRA tăng tốc Self-Forcing 1.3B (91MB)...")
            sf_lora_path = download_fast_lora(SELF_FORCING_1_3B_REPO, SELF_FORCING_1_3B_FILE, args.cache_dir)
            pipe.load_lora(pipe.dit, sf_lora_path, alpha=0.85)
            used_fast_lora = True
        except Exception as lora_err:
            emit_progress(23, f"[{gpu_name} · {mode_label}] Dùng TeaCache tăng tốc 1.3B (không nạp được LoRA: {str(lora_err)[:80]})...")

        if used_fast_lora:
            steps = int(args.steps or 6)
            steps = max(4, min(12, steps))
            cfg_scale = 1.0
            tea_thresh = None
            mode_label = f"1.3B Siêu nhanh · {steps} bước"
        else:
            steps = int(args.steps or 12)
            steps = max(8, min(25, steps))
            cfg_scale = 3.5
            tea_thresh = 0.18
            mode_label = f"1.3B TeaCache · {steps} bước"

        prompt = user_prompt or "A full-body character faithfully performing the exact body and limb movements from the pose skeleton, keeping the exact outfit, face, colors, and clean background of the reference character, smooth natural animation."
        neg_prompt = "blurry, distorted limbs, extra arms, extra legs, bad hands, deformed face, static, low quality, artifacts, flicker"

        # 1.3B cuc nhe -> moi doan 81 khung (~5s @ 16fps) gon nhe tren T4!
        max_chunk = 81
        overlap = 5
        total_pose = len(pose_frames)
        chunks = []
        if total_pose <= max_chunk:
            chunks.append((0, total_pose))
        else:
            stride = max(20, max_chunk - overlap)
            pos = 0
            while pos < total_pose:
                end = min(total_pose, pos + max_chunk)
                chunks.append((pos, end))
                if end >= total_pose:
                    break
                pos += stride

        all_out_frames = []
        total_chunks = len(chunks)
        for ci, (c_start, c_end) in enumerate(chunks):
            raw_chunk = pose_frames[c_start:c_end]
            actual_len = len(raw_chunk)
            num_frames = ((max(5, actual_len) - 1 + 3) // 4) * 4 + 1
            if len(raw_chunk) < num_frames:
                padded_chunk = list(raw_chunk) + [raw_chunk[-1]] * (num_frames - len(raw_chunk))
            else:
                padded_chunk = raw_chunk[:num_frames]

            pct_start = 26.0 + (ci / float(total_chunks)) * 66.0
            pct_end = 26.0 + ((ci + 1) / float(total_chunks)) * 66.0
            step_bar = make_step_progress_cmd(gpu_name, mode_label, ci, total_chunks, pct_start, pct_end, steps)

            call_kwargs = dict(
                prompt=prompt,
                negative_prompt=neg_prompt if cfg_scale > 1.0 else "",
                seed=seed,
                tiled=True,
                control_video=padded_chunk,
                reference_image=ref_img,
                num_frames=num_frames,
                height=target_h,
                width=target_w,
                num_inference_steps=steps,
                cfg_scale=cfg_scale,
                sigma_shift=5.0,
                progress_bar_cmd=step_bar,
            )
            if tea_thresh is not None:
                call_kwargs["tea_cache_l1_thresh"] = tea_thresh
                call_kwargs["tea_cache_model_id"] = "Wan2.1-T2V-1.3B"

            gen_frames = pipe(**call_kwargs)
            usable = list(gen_frames[:actual_len])
            blend_chunk_frames(all_out_frames, usable, overlap)
            gc.collect()
            torch.cuda.empty_cache()

    # =========================================================================
    # MODE 2 & 3: WAN 2.2 ANIMATE 14B (TURBO 4 BUOC LIGHTX2V / QUALITY 12 BUOC)
    # =========================================================================
    else:
        face_512 = build_face_crop_512(ref_img)
        emit_progress(
            16,
            f"[{gpu_name} · {mode_label}] Đang nạp Wan 2.2 Animate 14B (FP8 VRAM-resident + FP16 Tensor Core)...",
        )

        pipe = WanVideoPipeline.from_pretrained(
            torch_dtype=compute_dtype,
            device="cuda",
            model_configs=[
                ModelConfig(model_id="Wan-AI/Wan2.2-Animate-14B", origin_file_pattern="diffusion_pytorch_model*.safetensors", **vram_cfgs["dit"]),
                ModelConfig(model_id="Wan-AI/Wan2.2-Animate-14B", origin_file_pattern="models_t5_umt5-xxl-enc-bf16.pth", **vram_cfgs["t5"]),
                ModelConfig(model_id="Wan-AI/Wan2.2-Animate-14B", origin_file_pattern="Wan2.1_VAE.pth", **vram_cfgs["vae"]),
                ModelConfig(model_id="Wan-AI/Wan2.2-Animate-14B", origin_file_pattern="models_clip_open-clip-xlm-roberta-large-vit-huge-14.pth", **vram_cfgs["clip"]),
            ],
            tokenizer_config=ModelConfig(model_id="Wan-AI/Wan2.1-T2V-1.3B", origin_file_pattern="google/umt5-xxl/"),
            vram_limit=vram_cfgs["vram_limit"],
        )

        use_lightx2v = (mode == "turbo_14b")
        loaded_lightx2v = False
        if use_lightx2v:
            try:
                emit_progress(22, f"[{gpu_name} · {mode_label}] Đang nạp LoRA LightX2V 4 bước (373MB, tăng tốc 4x)...")
                lx_path = download_fast_lora(LIGHTX2V_14B_REPO, LIGHTX2V_14B_FILE, args.cache_dir)
                pipe.load_lora(pipe.dit, lx_path, alpha=1.0)
                loaded_lightx2v = True
            except Exception as lx_err:
                emit_progress(23, f"[{gpu_name}] Không tải được LightX2V ({str(lx_err)[:80]}), chuyển sang 10 bước TeaCache...")

        if loaded_lightx2v:
            steps = int(args.steps or 4)
            steps = max(4, min(8, steps))
            tea_thresh = None
            mode_label = f"14B LightX2V · {steps} bước"
        else:
            steps = int(args.steps or (10 if vram_gb <= 18.5 else 14))
            steps = max(6, min(28, steps))
            tea_thresh = 0.20 if mode == "turbo_14b" else None
            mode_label = f"14B · {steps} bước"

        prompt = user_prompt or "视频中的人在做动作"

        # Tang kich thuoc doan tu 45 -> 57 khung tren T4 (384x672 nhe VRAM hon nhieu!) va 77 tren L4/A100
        max_pose_chunk = 77 if vram_gb >= 20.0 else (57 if mode == "turbo_14b" else 45)
        overlap = 4
        total_pose = len(pose_frames)

        chunks = []
        if total_pose <= max_pose_chunk:
            chunks.append((0, total_pose))
        else:
            stride = max(16, max_pose_chunk - overlap)
            pos = 0
            while pos < total_pose:
                end = min(total_pose, pos + max_pose_chunk)
                chunks.append((pos, end))
                if end >= total_pose:
                    break
                pos += stride

        all_out_frames = []
        total_chunks = len(chunks)

        for ci, (c_start, c_end) in enumerate(chunks):
            raw_chunk = pose_frames[c_start:c_end]
            actual_len = len(raw_chunk)
            target_pose_len = ((max(5, actual_len) - 1 + 3) // 4) * 4 + 1
            num_frames = target_pose_len + 4
            if len(raw_chunk) < target_pose_len:
                padded_chunk = list(raw_chunk) + [raw_chunk[-1]] * (target_pose_len - len(raw_chunk))
            else:
                padded_chunk = raw_chunk[:target_pose_len]

            face_chunk = [face_512] * len(padded_chunk)
            pct_start = 26.0 + (ci / float(total_chunks)) * 66.0
            pct_end = 26.0 + ((ci + 1) / float(total_chunks)) * 66.0
            step_bar = make_step_progress_cmd(gpu_name, mode_label, ci, total_chunks, pct_start, pct_end, steps)

            call_kwargs = dict(
                prompt=prompt,
                seed=seed,
                tiled=True,
                input_image=ref_img,
                animate_pose_video=padded_chunk,
                animate_face_video=face_chunk,
                num_frames=num_frames,
                height=target_h,
                width=target_w,
                num_inference_steps=steps,
                cfg_scale=1.0,
                sigma_shift=5.0,
                progress_bar_cmd=step_bar,
            )
            if tea_thresh is not None:
                call_kwargs["tea_cache_l1_thresh"] = tea_thresh
                call_kwargs["tea_cache_model_id"] = "Wan2.1-I2V-14B-480P"

            gen_frames = pipe(**call_kwargs)

            if len(gen_frames) >= actual_len + 4:
                usable = list(gen_frames[4 : 4 + actual_len])
            else:
                usable = list(gen_frames[:actual_len])

            blend_chunk_frames(all_out_frames, usable, overlap)
            gc.collect()
            torch.cuda.empty_cache()

    emit_progress(94, f"[{gpu_name} · {mode_label}] Đang đóng gói video H.264 MP4 ({len(all_out_frames)} khung @ {target_fps} FPS)...")
    write_mp4_h264(all_out_frames, args.out, target_fps)
    emit_progress(100, f"Hoàn tất đắp da thịt 1:1 ({mode_label})!", len(all_out_frames), len(all_out_frames))
    emit({
        "type": "done",
        "out": args.out,
        "mode": mode,
        "frames": len(all_out_frames),
        "fps": target_fps,
        "width": target_w,
        "height": target_h,
        "duration": round(len(all_out_frames) / float(target_fps), 2),
        "gpu": gpu_name,
    })


def main() -> None:
    parser = argparse.ArgumentParser(description="Wan Animate / Control GPU Runner (T4/L4/A100 Fast)")
    parser.add_argument("--image", required=True, help="Path to reference character image")
    parser.add_argument("--pose-video", required=True, help="Path to DWPose skeleton video (MP4)")
    parser.add_argument("--out", required=True, help="Output MP4 file path")
    parser.add_argument("--mode", default="auto", choices=list(VALID_MODES), help="Speed/quality mode")
    parser.add_argument("--aspect", default="9:16")
    parser.add_argument("--resolution", default="720p")
    parser.add_argument("--prompt", default="")
    parser.add_argument("--steps", type=int, default=0)
    parser.add_argument("--fps", type=int, default=0)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--cache-dir", default="/content/wan_animate_cache")
    args = parser.parse_args()

    try:
        run_wan_animate(args)
    except Exception as e:
        traceback.print_exc()
        emit({"type": "error", "error": str(e)})
        sys.exit(1)


if __name__ == "__main__":
    main()
