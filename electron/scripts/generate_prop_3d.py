#!/usr/bin/env python3
"""
Trình dựng mô hình đối tượng 3D (.GLB) bằng AI Neural 3D thật sự (TripoSR / Tencent Hunyuan3D-2)
cho AI.Type, đặt tại electron/scripts/generate_prop_3d.py.

Kiến trúc AI 3D đa tầng (không dùng cắt khối hình học thô nếu AI khả dụng):
1. Tầng AI Neural Geometry:
   - Tencent Hunyuan3D-2mv / Hunyuan3D-2mini (ưu tiên trên GPU Tensor Core sm >= 7.0 như Colab T4 / RTX,
     hoặc khi người dùng chọn trực tiếp Hunyuan3D AI).
   - Stability AI TripoSR (nhẹ ~1.68 GB, patch thuần Python bằng skimage marching_cubes không cần nvcc/C++,
     chạy ~3s trên GTX 1070 FP32 hoặc hoạt động mượt trên cả CPU).
2. Tầng Tách Nền & Căn Góc Nhìn:
   - Tách nền sạch bằng rembg (U2-Net) với fallback CIE Lab + GrabCut hoàn toàn offline.
   - Hỗ trợ nhận nhãn góc nhìn từ UI (--view-tags), phân tích tên file và tự động so khớp
     Silhouette IoU lên lưới AI vừa sinh để xoay/chiếu chuẩn 100% kể cả khi ảnh gắn lộn thứ tự.
3. Tầng Chiếu Texture Đa Góc Nhìn Có Kiểm Tra Che Khuất (Occlusion Z-Buffer UV Atlas):
   - Tự căn khớp hộp chiếu camera (scale, tx, ty) với ảnh gốc.
   - Kiểm tra Z-Buffer độ sâu từng góc chiếu để không bao giờ in đè phần bị tay/thân che khuất.
   - Kết hợp màu gốc từ ảnh + màu neural / nội suy láng giềng cho các kẽ khuất -> xuất .GLB chuẩn glTF 2.0.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import os
import struct
import sys
from typing import Any, Dict, List, Optional, Sequence, Tuple

import cv2
import numpy as np
from PIL import Image
from scipy import ndimage


def emit_progress(percent: float, stage: str, done: int = 0, total: int = 0) -> None:
    payload = {
        "type": "progress",
        "percent": int(max(0, min(100, round(percent)))),
        "stage": str(stage),
        "done": int(done),
        "total": int(total),
    }
    print(json.dumps(payload, ensure_ascii=False), flush=True)


def emit_error(message: str) -> None:
    payload = {"type": "error", "error": str(message)}
    print(json.dumps(payload, ensure_ascii=False), flush=True)


def _setup_ai3d_libs_path(explicit_dir: str = "") -> None:
    candidates = [
        explicit_dir,
        os.environ.get("AITYPE_AI3D_LIBS_DIR", ""),
        os.path.join(os.path.dirname(os.path.abspath(__file__)), "ai3d_libs"),
        os.path.join(os.getcwd(), "electron", "scripts", "ai3d_libs"),
        os.path.join(os.getcwd(), "scripts", "ai3d_libs"),
    ]
    for p in candidates:
        if p and os.path.isdir(p) and p not in sys.path:
            sys.path.insert(0, p)


# ---------------------------------------------------------------------------
# 1. ĐỌC ẢNH, VIDEO & TÁCH NỀN SẠCH CHO AI 3D
# ---------------------------------------------------------------------------

def load_image_rgba(path: str, max_side: int = 1024) -> np.ndarray:
    raw_bytes = np.fromfile(path, dtype=np.uint8)
    img = cv2.imdecode(raw_bytes, cv2.IMREAD_UNCHANGED)
    if img is None:
        arr = np.array(Image.open(path).convert("RGBA"), dtype=np.uint8)
    else:
        if img.ndim == 2:
            arr = cv2.cvtColor(img, cv2.COLOR_GRAY2RGBA)
        elif img.shape[2] == 3:
            arr = cv2.cvtColor(img, cv2.COLOR_BGR2RGBA)
        elif img.shape[2] == 4:
            arr = cv2.cvtColor(img, cv2.COLOR_BGRA2RGBA)
        else:
            arr = cv2.cvtColor(img[:, :, :3], cv2.COLOR_BGR2RGBA)

    h, w = arr.shape[:2]
    if max(h, w) > max_side:
        scale = max_side / float(max(h, w))
        arr = cv2.resize(
            arr,
            (max(32, int(round(w * scale))), max(32, int(round(h * scale)))),
            interpolation=cv2.INTER_AREA,
        )
    return arr


def extract_keyframes_from_video(
    video_path: str,
    max_frames: int = 12,
    max_side: int = 768,
) -> Tuple[List[np.ndarray], List[float], bool]:
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise RuntimeError(f"Không mở được tệp video: {video_path}")

    try:
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        sample_budget = max(max_frames * 3, 24)
        candidates: List[Tuple[int, float, np.ndarray]] = []

        if total_frames > 0:
            indices = np.unique(
                np.linspace(0, max(0, total_frames - 1), num=min(sample_budget, total_frames), dtype=int)
            )
            for idx in indices:
                cap.set(cv2.CAP_PROP_POS_FRAMES, int(idx))
                ok, frame_bgr = cap.read()
                if not ok or frame_bgr is None:
                    continue
                h, w = frame_bgr.shape[:2]
                if max(h, w) > max_side:
                    sc = max_side / float(max(h, w))
                    frame_bgr = cv2.resize(
                        frame_bgr,
                        (max(32, int(round(w * sc))), max(32, int(round(h * sc)))),
                        interpolation=cv2.INTER_AREA,
                    )
                gray = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
                sharp = float(cv2.Laplacian(gray, cv2.CV_64F).var())
                candidates.append((int(idx), sharp, cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGBA)))
        else:
            all_read: List[Tuple[int, float, np.ndarray]] = []
            idx = 0
            while len(all_read) < 240:
                ok, frame_bgr = cap.read()
                if not ok or frame_bgr is None:
                    break
                h, w = frame_bgr.shape[:2]
                if max(h, w) > max_side:
                    sc = max_side / float(max(h, w))
                    frame_bgr = cv2.resize(
                        frame_bgr,
                        (max(32, int(round(w * sc))), max(32, int(round(h * sc)))),
                        interpolation=cv2.INTER_AREA,
                    )
                gray = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
                sharp = float(cv2.Laplacian(gray, cv2.CV_64F).var())
                all_read.append((idx, sharp, cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGBA)))
                idx += 1
            if all_read:
                picks = np.unique(
                    np.linspace(0, len(all_read) - 1, num=min(sample_budget, len(all_read)), dtype=int)
                )
                candidates = [all_read[i] for i in picks]
    finally:
        cap.release()

    if not candidates:
        raise RuntimeError("Không đọc được khung hình hợp lệ từ video.")

    n_target = min(max_frames, len(candidates))
    if len(candidates) <= n_target:
        selected = [c[2] for c in candidates]
    else:
        selected = []
        for b in np.array_split(np.arange(len(candidates)), n_target):
            if len(b) > 0:
                best_pos = max(b, key=lambda j: candidates[int(j)][1])
                selected.append(candidates[int(best_pos)][2])

    def _sig(img: np.ndarray) -> np.ndarray:
        g = cv2.cvtColor(cv2.resize(img[:, :, :3], (48, 48)), cv2.COLOR_RGB2GRAY).astype(np.float32)
        g -= g.mean()
        return (g / (float(np.linalg.norm(g)) or 1.0)).ravel()

    is_loop = False
    if len(selected) >= 5:
        s0, s_mid, s_end = _sig(selected[0]), _sig(selected[len(selected) // 2]), _sig(selected[-1])
        if float(np.dot(s0, s_end)) > max(0.70, float(np.dot(s0, s_mid)) + 0.08):
            is_loop = True

    n_sel = len(selected)
    if is_loop or n_sel >= 6:
        angles = [2.0 * math.pi * i / float(n_sel) for i in range(n_sel)]
    else:
        angles = [math.pi * (i / max(1, n_sel - 1) - 0.5) * 1.1 for i in range(n_sel)]

    return selected, angles, is_loop


def _has_existing_alpha(rgba: np.ndarray) -> bool:
    if rgba.shape[2] < 4:
        return False
    a = rgba[:, :, 3]
    return float(np.mean(a < 30)) > 0.08 and float(np.mean(a > 200)) > 0.04


_REMBG_SESSION: Any = None


def _try_rembg_segment(rgb: np.ndarray, allow_network: bool = True) -> Optional[np.ndarray]:
    global _REMBG_SESSION
    u2net_path = os.path.expanduser("~/.u2net/u2net.onnx")
    if not allow_network and not os.path.exists(u2net_path):
        return None
    try:
        from rembg import new_session, remove  # type: ignore

        if _REMBG_SESSION is None:
            _REMBG_SESSION = new_session("u2net")
        pil_out = remove(Image.fromarray(rgb), session=_REMBG_SESSION)
        arr = np.array(pil_out.convert("RGBA"), dtype=np.uint8)
        alpha = arr[:, :, 3].astype(np.float32) / 255.0
        if float(np.mean(alpha > 0.4)) < 0.02:
            return None
        return alpha
    except Exception:
        return None


def _opencv_grabcut_segment(rgb: np.ndarray) -> np.ndarray:
    h, w = rgb.shape[:2]
    max_work = 400
    if max(h, w) > max_work:
        sc = max_work / float(max(h, w))
        rgb_s = cv2.resize(rgb, (int(round(w * sc)), int(round(h * sc))), interpolation=cv2.INTER_AREA)
    else:
        rgb_s = rgb.copy()

    hs, ws = rgb_s.shape[:2]
    lab = cv2.cvtColor(rgb_s, cv2.COLOR_RGB2LAB).astype(np.float32)
    bw, bh = max(2, int(round(ws * 0.04))), max(2, int(round(hs * 0.04)))
    border_px = np.concatenate(
        [
            lab[:bh, :, :].reshape(-1, 3),
            lab[hs - bh :, :, :].reshape(-1, 3),
            lab[:, :bw, :].reshape(-1, 3),
            lab[:, ws - bw :, :].reshape(-1, 3),
        ],
        axis=0,
    )
    bg_med = np.median(border_px, axis=0)
    bg_dist = np.linalg.norm(lab - bg_med[None, None, :], axis=2)
    spread = float(np.percentile(np.linalg.norm(border_px - bg_med[None, :], axis=1), 85))
    t_low = max(8.0, spread * 1.15)
    t_high = max(20.0, spread * 2.1 + 9.0)

    yy, xx = np.mgrid[0:hs, 0:ws].astype(np.float32)
    rad = np.sqrt(((xx - ws * 0.5) / max(1.0, ws * 0.5)) ** 2 + ((yy - hs * 0.5) / max(1.0, hs * 0.5)) ** 2)

    gc_mask = np.full((hs, ws), cv2.GC_PR_BGD, dtype=np.uint8)
    gc_mask[rad < 0.78] = cv2.GC_PR_FGD
    gc_mask[(bg_dist > t_high) & (rad < 0.92)] = cv2.GC_PR_FGD
    gc_mask[(bg_dist > t_high * 1.45) & (rad < 0.55)] = cv2.GC_FGD
    gc_mask[(bg_dist < t_low) & ((xx < bw) | (xx >= ws - bw) | (yy < bh) | (yy >= hs - bh))] = cv2.GC_BGD

    if np.sum(gc_mask == cv2.GC_FGD) < 16:
        gc_mask[int(hs * 0.35) : int(hs * 0.65), int(ws * 0.35) : int(ws * 0.65)] = cv2.GC_FGD
    if np.sum(gc_mask == cv2.GC_BGD) < 16:
        gc_mask[0:2, :] = cv2.GC_BGD
        gc_mask[-2:, :] = cv2.GC_BGD

    bgd_m, fgd_m = np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64)
    try:
        cv2.grabCut(cv2.cvtColor(rgb_s, cv2.COLOR_RGB2BGR), gc_mask, None, bgd_m, fgd_m, 4, cv2.GC_INIT_WITH_MASK)
        fg_bin = ((gc_mask == cv2.GC_FGD) | (gc_mask == cv2.GC_PR_FGD)).astype(np.uint8)
    except Exception:
        fg_bin = (bg_dist > t_high * 0.85).astype(np.uint8)

    if float(np.mean(fg_bin)) < 0.02 or float(np.mean(fg_bin)) > 0.95:
        fg_bin = (bg_dist > t_low * 1.25).astype(np.uint8)
    if float(np.mean(fg_bin)) < 0.02:
        fg_bin = (rad < 0.75).astype(np.uint8)

    num_lbl, labels, stats, centroids = cv2.connectedComponentsWithStats(fg_bin, connectivity=8)
    if num_lbl > 1:
        max_area = int(stats[1:, cv2.CC_STAT_AREA].max())
        kept = np.zeros_like(fg_bin)
        for lbl in range(1, num_lbl):
            area = int(stats[lbl, cv2.CC_STAT_AREA])
            cx_l, cy_l = centroids[lbl]
            dist_c = math.hypot((cx_l - ws * 0.5) / ws, (cy_l - hs * 0.5) / hs)
            if area >= max(16, int(0.05 * max_area)) and (area >= 0.3 * max_area or dist_c < 0.45):
                kept[labels == lbl] = 1
        if np.any(kept):
            fg_bin = kept

    fg_filled = ndimage.binary_fill_holes(fg_bin > 0).astype(np.float32)
    mask_full = cv2.resize(fg_filled, (w, h), interpolation=cv2.INTER_LINEAR)
    mask_full = cv2.GaussianBlur(mask_full, (5, 5), 1.0)
    return np.clip((mask_full - 0.16) / 0.68, 0.0, 1.0).astype(np.float32)


def _decontaminate_edges(rgb: np.ndarray, alpha: np.ndarray, bleed_px: int = 18) -> np.ndarray:
    """
    Loại bỏ viền nền sáng, viền nét tối (cartoon outline) ở mép silhouette theo tỷ lệ độ phân giải
    và phóng mượt màu lõi thật ra vùng ngoài bằng Voronoi O(N) siêu nhanh, giữ nguyên chi tiết mảnh (ngón tay/dây dép).
    """
    h, w = rgb.shape[:2]
    fg_hi = (alpha > 0.82).astype(np.uint8)
    if not np.any(fg_hi):
        fg_hi = (alpha > 0.45).astype(np.uint8)
    if not np.any(fg_hi):
        return rgb.copy()

    erode_r = max(1, int(round(min(h, w) / 480.0)))
    k_ero = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * erode_r + 1, 2 * erode_r + 1))
    k_reach = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * (erode_r + 2) + 1, 2 * (erode_r + 2) + 1))
    core_eroded = cv2.erode(fg_hi, k_ero) > 0
    if np.any(core_eroded):
        reach = cv2.dilate(core_eroded.astype(np.uint8), k_reach) > 0
        core = core_eroded | ((fg_hi > 0) & (~reach))
    else:
        core = fg_hi > 0

    # Phát hiện & bóc sạch viền nét tối (illustration outline) hoặc quầng nền trắng trong vành mép ngoài
    dist_in = cv2.distanceTransform(core.astype(np.uint8), cv2.DIST_L2, 3)
    rim_r = max(3.0, min(h, w) / 240.0)
    deep_core = dist_in >= rim_r
    if np.any(deep_core):
        _, labels_deep = cv2.distanceTransformWithLabels(
            (~deep_core).astype(np.uint8), cv2.DIST_L2, 3, labelType=cv2.DIST_LABEL_PIXEL
        )
        dy_d, dx_d = np.where(deep_core)
        lut_d = np.zeros((int(labels_deep.max()) + 1, 3), dtype=np.float32)
        lut_d[labels_deep[dy_d, dx_d]] = rgb[dy_d, dx_d].astype(np.float32)
        ref_rgb = lut_d[labels_deep]

        rgb_f = rgb.astype(np.float32)
        luma_px = 0.299 * rgb_f[:, :, 0] + 0.587 * rgb_f[:, :, 1] + 0.114 * rgb_f[:, :, 2]
        luma_ref = 0.299 * ref_rgb[:, :, 0] + 0.587 * ref_rgb[:, :, 1] + 0.114 * ref_rgb[:, :, 2]
        outer_rim = core & (~deep_core)
        is_dark_outline = outer_rim & (luma_px < luma_ref - 24.0) & (luma_px < 120.0)
        is_white_halo = outer_rim & (luma_px > luma_ref + 32.0) & (rgb.min(axis=2) > 210)
        core_clean = core & (~is_dark_outline) & (~is_white_halo)
        if np.sum(core_clean) > 32:
            core = core_clean

    # Phóng mượt màu lõi thật ra toàn bộ viền ngoài bằng distanceTransformWithLabels (O(N), không phai xám)
    _, labels_core = cv2.distanceTransformWithLabels(
        (~core).astype(np.uint8), cv2.DIST_L2, 3, labelType=cv2.DIST_LABEL_PIXEL
    )
    cy_c, cx_c = np.where(core)
    lut_c = np.zeros((int(labels_core.max()) + 1, 3), dtype=np.uint8)
    lut_c[labels_core[cy_c, cx_c]] = rgb[cy_c, cx_c]
    out_u8 = lut_c[labels_core]

    # Làm mịn rất nhẹ duy nhất phần màu phóng ra ngoài biên để tránh bậc thang Voronoi khi UV lấy mẫu bilinear
    outside = ~core
    if np.any(outside):
        blur_k = 5 if min(h, w) >= 900 else 3
        blurred = cv2.GaussianBlur(out_u8, (blur_k, blur_k), 0)
        out_u8[outside] = blurred[outside]
        out_u8[core] = rgb[core]
    return out_u8


def segment_view(
    rgba_in: np.ndarray,
    crop_size: int = 512,
    tex_crop_size: int = 1536,
    use_rembg: bool = True,
    allow_network: bool = True,
    view_tag: str = "auto",
) -> Dict[str, Any]:
    h, w = rgba_in.shape[:2]
    if _has_existing_alpha(rgba_in):
        alpha = rgba_in[:, :, 3].astype(np.float32) / 255.0
    else:
        alpha = _try_rembg_segment(rgba_in[:, :, :3], allow_network=allow_network) if use_rembg else None
        if alpha is None:
            alpha = _opencv_grabcut_segment(rgba_in[:, :, :3])

    rgb_raw = rgba_in[:, :, :3]
    rgb_clean = _decontaminate_edges(rgb_raw, alpha, bleed_px=16)
    fg_bool = alpha > 0.32
    ys, xs = np.where(fg_bool)
    if len(xs) < 12:
        fg_bool = np.ones((h, w), dtype=bool)
        alpha = np.ones((h, w), dtype=np.float32)
        ys, xs = np.where(fg_bool)

    y0, y1 = int(ys.min()), int(ys.max())
    x0, x1 = int(xs.min()), int(xs.max())
    bw, bh = max(1, x1 - x0 + 1), max(1, y1 - y0 + 1)

    # Chuẩn 0.84 foreground ratio theo pipeline Hunyuan3D / TripoSR
    side = int(round(max(bw, bh) / 0.84))
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    sx0, sy0 = int(round(cx - side * 0.5)), int(round(cy - side * 0.5))

    canvas_white_rgb = np.full((side, side, 3), 255, dtype=np.uint8)
    canvas_gray_rgb = np.full((side, side, 3), 127, dtype=np.uint8)
    canvas_clean_rgb = np.zeros((side, side, 3), dtype=np.uint8)
    if np.any(fg_bool):
        canvas_clean_rgb[:, :] = np.mean(rgb_clean[fg_bool], axis=0).astype(np.uint8)
    canvas_alpha = np.zeros((side, side), dtype=np.float32)

    dx0, dy0 = max(0, -sx0), max(0, -sy0)
    rx0, ry0 = max(0, sx0), max(0, sy0)
    cw, ch = min(w - rx0, side - dx0), min(h - ry0, side - dy0)
    if cw > 0 and ch > 0:
        sub_a = alpha[ry0 : ry0 + ch, rx0 : rx0 + cw]
        sub_raw = rgb_raw[ry0 : ry0 + ch, rx0 : rx0 + cw]
        sub_clean = rgb_clean[ry0 : ry0 + ch, rx0 : rx0 + cw]
        canvas_alpha[dy0 : dy0 + ch, dx0 : dx0 + cw] = sub_a
        canvas_clean_rgb[dy0 : dy0 + ch, dx0 : dx0 + cw] = sub_clean
        comp_w = sub_raw.astype(np.float32) * sub_a[:, :, None] + 255.0 * (1.0 - sub_a[:, :, None])
        comp_g = sub_raw.astype(np.float32) * sub_a[:, :, None] + 127.5 * (1.0 - sub_a[:, :, None])
        canvas_white_rgb[dy0 : dy0 + ch, dx0 : dx0 + cw] = np.clip(comp_w, 0, 255).astype(np.uint8)
        canvas_gray_rgb[dy0 : dy0 + ch, dx0 : dx0 + cw] = np.clip(comp_g, 0, 255).astype(np.uint8)

    # Ảnh 512x512 cho mạng suy luận hình khối (Hunyuan3D / TripoSR)
    white_res = cv2.resize(canvas_white_rgb, (crop_size, crop_size), interpolation=cv2.INTER_AREA)
    gray_res = cv2.resize(canvas_gray_rgb, (crop_size, crop_size), interpolation=cv2.INTER_AREA)
    clean_res = cv2.resize(canvas_clean_rgb, (crop_size, crop_size), interpolation=cv2.INTER_AREA)
    alpha_res = np.clip(cv2.resize(canvas_alpha, (crop_size, crop_size), interpolation=cv2.INTER_LINEAR), 0.0, 1.0)
    clean_res = _decontaminate_edges(clean_res, alpha_res, bleed_px=22)

    # Giữ bản phân giải cao (lên tới 1536x1536, giữ trọn chi tiết gốc khuôn mặt/mắt/vải) riêng cho UV baking!
    hi_sz = max(crop_size, min(int(tex_crop_size), int(side)))
    hi_interp = cv2.INTER_AREA if side > hi_sz else cv2.INTER_CUBIC
    tex_clean_hi = cv2.resize(canvas_clean_rgb, (hi_sz, hi_sz), interpolation=hi_interp)
    tex_alpha_hi = np.clip(cv2.resize(canvas_alpha, (hi_sz, hi_sz), interpolation=cv2.INTER_LINEAR), 0.0, 1.0)
    tex_clean_hi = _decontaminate_edges(tex_clean_hi, tex_alpha_hi, bleed_px=28)

    rgba_res = np.dstack([clean_res, np.clip(alpha_res * 255.0, 0, 255).astype(np.uint8)])

    # Đo đặc trưng hình khối để hỗ trợ phân loại front / side / back nếu chưa có tag
    fg2 = alpha_res > 0.40
    ys2, xs2 = np.where(fg2)
    bbox_norm = (
        float(xs2.min()) / crop_size if len(xs2) else 0.1,
        float(xs2.max()) / crop_size if len(xs2) else 0.9,
        float(ys2.min()) / crop_size if len(ys2) else 0.1,
        float(ys2.max()) / crop_size if len(ys2) else 0.9,
    )
    width_ratio = (bbox_norm[1] - bbox_norm[0]) / max(1e-4, bbox_norm[3] - bbox_norm[2])

    return {
        "rgb": clean_res,            # 512px phục vụ dự phòng
        "tex_rgb": tex_clean_hi,     # Phân giải gốc (tới 1536px) sắc nét cho chiếu UV 2K
        "tex_alpha": tex_alpha_hi,
        "white_rgb": white_res,
        "gray_pil": Image.fromarray(gray_res, mode="RGB"),   # Nền xám 0.5 chuẩn cho TripoSR!
        "rgba_pil": Image.fromarray(rgba_res, mode="RGBA"),  # Ảnh RGBA tách nền cho Hunyuan3D-2mv
        "white_pil": Image.fromarray(white_res, mode="RGB"),
        "alpha": alpha_res,
        "mask": fg2,
        "bbox_norm": bbox_norm,
        "width_ratio": float(width_ratio),
        "view_tag": str(view_tag or "auto").lower().strip(),
    }


# ---------------------------------------------------------------------------
# 2. SUY LUẬN GÓC NHÌN ĐA ẢNH & CĂN CHỈNH LƯỚI THEO PHẦN CỨNG AI
# ---------------------------------------------------------------------------

def infer_tag_from_filename(path: str) -> str:
    low = os.path.basename(path or "").lower()
    if any(k in low for k in ("front", "truoc", "trước", "mat_truoc")):
        return "front"
    if any(k in low for k in ("back", "rear", "flip", "opposite", "behind", "sau", "mat_sau")):
        return "back"
    if any(k in low for k in ("left", "trai", "trái")):
        return "left"
    if any(k in low for k in ("right", "phai", "phải")):
        return "right"
    return "auto"


def _detect_side_facing_direction(view: Dict[str, Any]) -> float:
    """
    Phát hiện hướng nhìn của ảnh mặt nghiêng dựa trên silhouette bàn chân và đầu:
    - Giá trị dương lớn (+): nhân vật hướng mũi/chân sang PHẢI màn hình -> góc camera Hunyuan 'left' (90° clockwise).
    - Giá trị âm lớn (-): nhân vật hướng mũi/chân sang TRÁI màn hình -> góc camera Hunyuan 'right' (270° clockwise).
    """
    mask = view.get("mask")
    if mask is None:
        return 0.0
    ys, xs = np.where(mask)
    if len(xs) < 20:
        return 0.0
    y0, y1 = int(ys.min()), int(ys.max())
    bh = max(1, y1 - y0 + 1)

    shin_band = mask[int(y0 + 0.72 * bh) : int(y0 + 0.87 * bh), :]
    foot_band = mask[int(y0 + 0.90 * bh) : y1 + 1, :]
    neck_band = mask[int(y0 + 0.16 * bh) : int(y0 + 0.25 * bh), :]
    head_band = mask[int(y0 + 0.02 * bh) : int(y0 + 0.16 * bh), :]

    score = 0.0
    if np.any(shin_band) and np.any(foot_band):
        _, sxs = np.where(shin_band)
        _, fxs = np.where(foot_band)
        score += float(np.mean(fxs) - np.mean(sxs))
    if np.any(neck_band) and np.any(head_band):
        _, nxs = np.where(neck_band)
        _, hxs = np.where(head_band)
        score += float(np.mean(hxs) - np.mean(nxs))
    return score


def assign_multiview_roles(views: List[Dict[str, Any]], raw_paths: Sequence[str] = ()) -> Dict[str, Dict[str, Any]]:
    """
    Gán các ảnh vào đúng vị trí {'front', 'left', 'back', 'right'} cho Hunyuan3D-2mv.
    Quy ước Hunyuan3D-2mv: front, front clockwise 90° ('left'), back, front clockwise 270° ('right').
    Ưu tiên nhãn người dùng chọn rõ ràng từ UI; phần auto/tên tệp tự suy luận qua độ rộng,
    độ nét vùng đầu/mặt và hướng mũi bàn chân/gương mặt.
    """
    roles: Dict[str, Dict[str, Any]] = {}
    explicit_tags: set[str] = set()
    unassigned: List[Dict[str, Any]] = []

    for idx, v in enumerate(views):
        raw_tag = str(v.get("view_tag", "auto")).lower().strip()
        is_explicit = raw_tag in ("front", "left", "back", "right")
        tag = raw_tag if is_explicit else (infer_tag_from_filename(raw_paths[idx]) if idx < len(raw_paths) else "auto")

        if tag in ("front", "left", "back", "right") and tag not in roles:
            v["view_tag"] = tag
            roles[tag] = v
            if is_explicit:
                explicit_tags.add(tag)
        else:
            unassigned.append(v)

    def _upper_detail_score(v: Dict[str, Any]) -> float:
        rgb = v["white_rgb"]
        h = rgb.shape[0]
        top_band = rgb[int(h * 0.08) : int(h * 0.38), :]
        gray = cv2.cvtColor(top_band, cv2.COLOR_RGB2GRAY)
        return float(cv2.Laplacian(gray, cv2.CV_64F).var())

    if unassigned and ("front" not in roles or "back" not in roles):
        by_width = sorted(unassigned, key=lambda x: x["width_ratio"], reverse=True)
        fb_candidates = by_width[:2]
        if len(fb_candidates) >= 2 and "front" not in roles and "back" not in roles:
            fb_candidates.sort(key=_upper_detail_score, reverse=True)
            roles["front"] = fb_candidates[0]
            fb_candidates[0]["view_tag"] = "front"
            roles["back"] = fb_candidates[1]
            fb_candidates[1]["view_tag"] = "back"
            picked_ids = {id(fb_candidates[0]), id(fb_candidates[1])}
            unassigned = [u for u in unassigned if id(u) not in picked_ids]
        elif by_width:
            target_tag = "front" if "front" not in roles else "back"
            pick = by_width[0]
            roles[target_tag] = pick
            pick["view_tag"] = target_tag
            pick_id = id(pick)
            unassigned = [u for u in unassigned if id(u) != pick_id]

    for lr_tag in ("left", "right"):
        if lr_tag not in roles and unassigned:
            pick = unassigned.pop(0)
            roles[lr_tag] = pick
            pick["view_tag"] = lr_tag

    # Sửa tình huống 2 ảnh nghiêng bị đặt tên trùng (ví dụ cả hai đều chứa "left-side"):
    # nếu cả 2 không phải tag cứng của UI, sắp xếp lại theo hướng mặt thực tế
    if "left" in roles and "right" in roles and ("left" not in explicit_tags and "right" not in explicit_tags):
        s_left = _detect_side_facing_direction(roles["left"])
        s_right = _detect_side_facing_direction(roles["right"])
        if s_right - s_left > 8.0:
            roles["left"], roles["right"] = roles["right"], roles["left"]
            roles["left"]["view_tag"] = "left"
            roles["right"]["view_tag"] = "right"

    return roles


# ---------------------------------------------------------------------------
# 3. CHẠY AI NEURAL 3D: HUNYUAN3D-2mv / HUNYUAN3D-2mini VÀ TRIPOSR
# ---------------------------------------------------------------------------

_PASCAL_SDPA_PATCHED = False


def _ensure_fast_pascal_sdpa() -> bool:
    """
    Trên GPU kiến trúc Pascal (GTX 10xx, sm < 7.0), PyTorch FP16 SDPA chậm hơn FP32 SDPA ~22 lần
    trong khi phép nhân Linear FP16 lại nhanh gấp đôi và tiết kiệm VRAM.
    Hàm này vá scaled_dot_product_attention sang FP32 theo từng đoạn L_q <= 1024 TRƯỚC KHI import hy3dgen
    (vì hunyuan3ddit.py / attention_blocks.py lưu tham chiếu hàm ở thời điểm import).
    """
    global _PASCAL_SDPA_PATCHED
    import torch
    import torch.nn.functional as F

    is_pascal = False
    if torch.cuda.is_available():
        try:
            major, _minor = torch.cuda.get_device_capability(0)
            is_pascal = major < 7
        except Exception:
            is_pascal = False

    if not is_pascal:
        return False

    if not _PASCAL_SDPA_PATCHED:
        orig_sdpa = F.scaled_dot_product_attention

        def _fast_sliced_sdpa(
            query,
            key,
            value,
            attn_mask=None,
            dropout_p=0.0,
            is_causal=False,
            scale=None,
            **kwargs,
        ):
            if not (query.is_cuda and query.dtype == torch.float16):
                return orig_sdpa(
                    query,
                    key,
                    value,
                    attn_mask=attn_mask,
                    dropout_p=dropout_p,
                    is_causal=is_causal,
                    scale=scale,
                    **kwargs,
                )
            orig_dtype = query.dtype
            l_q = query.shape[-2]
            kf = key.float()
            vf = value.float()
            mask_f = attn_mask.float() if (attn_mask is not None and attn_mask.is_floating_point()) else attn_mask
            if l_q <= 1024 or attn_mask is not None or is_causal:
                return orig_sdpa(
                    query.float(),
                    kf,
                    vf,
                    attn_mask=mask_f,
                    dropout_p=dropout_p,
                    is_causal=is_causal,
                    scale=scale,
                    **kwargs,
                ).to(orig_dtype)
            return torch.cat(
                [
                    orig_sdpa(
                        query[..., s : s + 1024, :].float(),
                        kf,
                        vf,
                        dropout_p=dropout_p,
                        is_causal=False,
                        scale=scale,
                        **kwargs,
                    )
                    for s in range(0, l_q, 1024)
                ],
                dim=-2,
            ).to(orig_dtype)

        F.scaled_dot_product_attention = _fast_sliced_sdpa
        torch.nn.functional.scaled_dot_product_attention = _fast_sliced_sdpa
        _PASCAL_SDPA_PATCHED = True

    for mod_name in (
        "hy3dgen.shapegen.models.denoisers.hunyuan3ddit",
        "hy3dgen.shapegen.models.autoencoders.attention_processors",
        "hy3dgen.shapegen.models.autoencoders.attention_blocks",
    ):
        mod = sys.modules.get(mod_name)
        if mod is not None and hasattr(mod, "scaled_dot_product_attention"):
            setattr(mod, "scaled_dot_product_attention", torch.nn.functional.scaled_dot_product_attention)

    return True


def _pick_ai_backend(ai_model_pref: str, n_views: int, device_pref: str) -> Tuple[str, str]:
    """
    Chọn bộ sinh AI 3D & thiết bị tối ưu:
    - Mọi GPU CUDA có VRAM >= 6.5 GB (kể cả GTX 1070 nhờ patch FlashVDM + FP32 SDPA, Colab T4, RTX...):
      chạy trực tiếp Hunyuan3D-2mv-turbo (khi >=2 góc) hoặc Hunyuan3D-2mini-turbo (1 góc)
      để dựng cấu trúc giải phẫu/khối 3D đa góc cực chuẩn.
    - CPU hoặc GPU VRAM quá thấp (< 6.5 GB) hoặc người dùng ép 'triposr': dùng TripoSR.
    """
    import torch

    cuda_ok = (device_pref in ("auto", "cuda")) and torch.cuda.is_available()
    dev = "cuda" if cuda_ok else "cpu"
    pref = str(ai_model_pref or "auto").lower().strip()

    can_run_hunyuan = False
    if cuda_ok:
        try:
            total_b = torch.cuda.get_device_properties(0).total_memory
            vram_total_gb = total_b / (1024.0 ** 3)
            can_run_hunyuan = vram_total_gb >= 6.5
        except Exception:
            can_run_hunyuan = False

    if pref in ("triposr", "tsr"):
        return "triposr", dev

    if pref in ("hunyuan", "hunyuan_mv", "hunyuan_mini"):
        if not cuda_ok:
            return "triposr", "cpu"
        return ("hunyuan_mv" if n_views >= 2 else "hunyuan_mini"), "cuda"

    if can_run_hunyuan:
        return ("hunyuan_mv" if n_views >= 2 else "hunyuan_mini"), "cuda"

    return "triposr", dev


def run_hunyuan3d_ai(
    views: List[Dict[str, Any]],
    raw_paths: Sequence[str],
    prefer_mv: bool = True,
    steps: int = 0,
    octree_res: int = 256,
) -> Tuple[np.ndarray, np.ndarray]:
    """Chạy Tencent Hunyuan3D-2mv-turbo / 2mini-turbo với phân tầng 3 pha VRAM & FlashVDM Hierarchical octree."""
    import torch

    is_pascal = _ensure_fast_pascal_sdpa()
    from hy3dgen.shapegen import Hunyuan3DDiTFlowMatchingPipeline  # type: ignore
    from hy3dgen.shapegen.pipelines import export_to_trimesh, retrieve_timesteps  # type: ignore

    role_map = assign_multiview_roles(views, raw_paths)
    use_mv = prefer_mv and len(role_map) >= 2 and "front" in role_map

    n_steps = int(steps) if int(steps) > 0 else (6 if is_pascal else 8)
    n_steps = max(4, n_steps)

    if use_mv:
        emit_progress(35, "AI Hunyuan3D-2mv đang nạp mô hình đa góc nhìn...", 0, 1)
        mv_input = {k: v["rgba_pil"] for k, v in role_map.items() if k in ("front", "left", "back", "right")}
        pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(
            "tencent/Hunyuan3D-2mv",
            subfolder="hunyuan3d-dit-v2-mv-turbo",
            use_safetensors=True,
            variant="fp16",
            device="cpu",
            dtype=torch.float16,
        )
        cond_input: Any = mv_input
    else:
        emit_progress(35, "AI Hunyuan3D-2mini đang nạp mô hình 3D...", 0, 1)
        front_v = role_map.get("front") or views[0]
        pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(
            "tencent/Hunyuan3D-2mini",
            subfolder="hunyuan3d-dit-v2-mini-turbo",
            use_safetensors=True,
            variant="fp16",
            device="cpu",
            dtype=torch.float16,
        )
        cond_input = front_v["rgba_pil"]

    # Bật giải mã phân cấp FlashVDM Hierarchical (nhanh gấp ~16 lần, giữ trọn chi tiết octree 256)
    try:
        pipe.vae.enable_flashvdm_decoder(enabled=True, adaptive_kv_selection=False, mc_algo="mc")
    except Exception:
        pass

    free_mb = 0
    try:
        free_b, _ = torch.cuda.mem_get_info(0)
        free_mb = int(free_b // (1024 * 1024))
    except Exception:
        free_mb = 15000

    low_vram_stage = free_mb < 7800
    cuda_dev = torch.device("cuda:0")
    guidance_scale = 5.0
    do_cfg = guidance_scale >= 0 and not (
        hasattr(pipe.model, "guidance_embed") and pipe.model.guidance_embed is True
    )

    try:
        # Pha 1: DINOv2 Conditioner
        emit_progress(42, "AI đang mã hóa đặc trưng hình ảnh các góc nhìn...", 0, n_steps)
        pipe.conditioner.to(cuda_dev)
        cond_inputs = pipe.prepare_image(cond_input)
        im_tensor = cond_inputs.pop("image")
        with torch.no_grad():
            cond = pipe.encode_cond(
                image=im_tensor,
                additional_cond_inputs=cond_inputs,
                do_classifier_free_guidance=do_cfg,
                dual_guidance=False,
            )
        if low_vram_stage:
            pipe.conditioner.to("cpu")
            del im_tensor, cond_inputs
            torch.cuda.empty_cache()

        # Pha 2: Flow-Matching Diffusion Sampling
        pipe.model.to(cuda_dev)
        batch_size = 1
        sigmas = np.linspace(0, 1, n_steps)
        timesteps, _ = retrieve_timesteps(pipe.scheduler, n_steps, cuda_dev, sigmas=sigmas)
        latents = pipe.prepare_latents(batch_size, torch.float16, cuda_dev, torch.manual_seed(42))

        guidance = None
        if getattr(pipe.model, "guidance_embed", False) is True:
            guidance = torch.tensor([guidance_scale] * batch_size, device=cuda_dev, dtype=torch.float16)

        with torch.no_grad():
            for idx_s, t in enumerate(timesteps):
                pct = 48 + int(round(28.0 * (idx_s / float(n_steps))))
                emit_progress(
                    pct,
                    f"AI Hunyuan3D đang điêu khắc khối lưới ({idx_s + 1}/{n_steps})...",
                    idx_s + 1,
                    n_steps,
                )
                lat_in = torch.cat([latents] * 2) if do_cfg else latents
                ts = t.expand(lat_in.shape[0]).to(latents.dtype) / pipe.scheduler.config.num_train_timesteps
                noise_pred = pipe.model(lat_in, ts, cond, guidance=guidance)
                if do_cfg:
                    np_cond, np_uncond = noise_pred.chunk(2)
                    noise_pred = np_uncond + guidance_scale * (np_cond - np_uncond)
                latents = pipe.scheduler.step(noise_pred, t, latents).prev_sample

        if low_vram_stage:
            pipe.model.to("cpu")
            del cond
            torch.cuda.empty_cache()

        # Pha 3: ShapeVAE giải mã bề mặt
        emit_progress(78, "AI đang tái tạo bề mặt lưới độ phân giải cao (FlashVDM)...", n_steps, n_steps)
        pipe.vae.to(cuda_dev)
        with torch.no_grad():
            latents = (1.0 / pipe.vae.scale_factor) * latents
            lat_dec = pipe.vae(latents)
            outputs = pipe.vae.latents2mesh(
                lat_dec,
                bounds=1.01,
                mc_level=0.0,
                num_chunks=25000,
                octree_resolution=int(octree_res),
                mc_algo="mc",
                enable_pbar=False,
            )
            trimeshes = export_to_trimesh(outputs)
        mesh = trimeshes[0] if isinstance(trimeshes, (list, tuple)) else trimeshes
        if mesh is None:
            raise RuntimeError("ShapeVAE không trích xuất được lưới bề mặt hợp lệ.")
    finally:
        try:
            pipe.to("cpu")
            del pipe
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
        except Exception:
            pass

    verts = np.asarray(mesh.vertices, dtype=np.float32)
    faces = np.asarray(mesh.faces, dtype=np.int32)
    return verts, faces


def run_triposr_ai(
    views: List[Dict[str, Any]],
    raw_paths: Sequence[str],
    device: str = "cuda",
    mc_resolution: int = 224,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Chạy Stability AI TripoSR trên GPU/CPU trả về (verts, faces, vertex_colors_float01)
    đã chuyển chuẩn sang hệ tọa độ glTF (+Y lên trên, +Z mặt trước, det = +1).
    """
    import torch
    from tsr.system import TSR  # type: ignore

    role_map = assign_multiview_roles(views, raw_paths)
    primary = role_map.get("front") or views[0]

    emit_progress(36, f"AI TripoSR đang nạp mạng 3D LRM ({device.upper()})...", 0, 1)
    model = TSR.from_pretrained(
        "stabilityai/TripoSR",
        config_name="config.yaml",
        weight_name="model.ckpt",
    )
    model.renderer.set_chunk_size(8192 if device == "cuda" else 4096)
    model.to(device)

    emit_progress(55, "AI TripoSR đang tái tạo hình khối 3D thần kinh...", 0, 1)
    with torch.no_grad():
        scene_codes = model([primary["gray_pil"]], device=device)
        meshes = model.extract_mesh(scene_codes, has_vertex_color=True, resolution=int(mc_resolution))
    mesh = meshes[0]

    try:
        model.to("cpu")
        del model
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception:
        pass

    v_raw = np.asarray(mesh.vertices, dtype=np.float32)
    f_raw = np.asarray(mesh.faces, dtype=np.int32)
    if hasattr(mesh.visual, "vertex_colors") and mesh.visual.vertex_colors is not None:
        vc_raw = np.asarray(mesh.visual.vertex_colors[:, :3], dtype=np.float32) / 255.0
    else:
        vc_raw = np.full((len(v_raw), 3), 0.75, dtype=np.float32)

    # Hoán vị quay chẵn SO(3) (det = +1) đã kiểm chứng thực tế trên GTX 1070:
    # TripoSR: +Z lên trên, +X nhìn trực diện, +Y sang phải -> glTF: (Y_tsr, Z_tsr, X_tsr)
    verts = np.stack([v_raw[:, 1], v_raw[:, 2], v_raw[:, 0]], axis=1).astype(np.float32)

    # Tinh chỉnh tỷ lệ chiều sâu Z nếu có ảnh mặt hông (left/right) để dáng người/vật chuẩn đa góc
    side_v = role_map.get("left") or role_map.get("right")
    if side_v is not None and primary.get("width_ratio", 0.0) > 0.05:
        bmin, bmax = verts.min(axis=0), verts.max(axis=0)
        ext = np.maximum(bmax - bmin, 1e-4)
        cur_zx_ratio = float(ext[2] / ext[0])
        target_zx_ratio = float(side_v["width_ratio"] / primary["width_ratio"])
        if 0.35 < target_zx_ratio < 2.2 and cur_zx_ratio > 0.05:
            z_adjust = float(np.clip(target_zx_ratio / cur_zx_ratio, 0.72, 1.38))
            cz = 0.5 * (bmin[2] + bmax[2])
            verts[:, 2] = cz + (verts[:, 2] - cz) * z_adjust

    return verts, f_raw, np.clip(vc_raw, 0.0, 1.0).astype(np.float32)


# ---------------------------------------------------------------------------
# 4. CHIẾU TEXTURE ĐA GÓC CÓ KIỂM TRA CHE KHUẤT (Z-BUFFER + SILHOUETTE FIT)
# ---------------------------------------------------------------------------

def _normalize_mesh_canonical(verts: np.ndarray) -> np.ndarray:
    bmin = verts.min(axis=0)
    bmax = verts.max(axis=0)
    ext = np.maximum(bmax - bmin, 1e-4)
    scale = 1.0 / float(ext.max())
    cx = 0.5 * (bmin[0] + bmax[0])
    cy = 0.5 * (bmin[1] + bmax[1])
    cz = 0.5 * (bmin[2] + bmax[2])
    out = verts.copy()
    out[:, 0] = (out[:, 0] - cx) * scale
    out[:, 1] = (out[:, 1] - cy) * scale
    out[:, 2] = (out[:, 2] - cz) * scale
    return out.astype(np.float32)


def _compute_face_and_vertex_normals(verts: np.ndarray, faces: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
    v0, v1, v2 = verts[faces[:, 0]], verts[faces[:, 1]], verts[faces[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    fn_len = np.linalg.norm(fn, axis=1, keepdims=True)
    face_normals = (fn / np.where(fn_len < 1e-8, 1.0, fn_len)).astype(np.float32)

    vn = np.zeros_like(verts, dtype=np.float32)
    np.add.at(vn, faces[:, 0], fn)
    np.add.at(vn, faces[:, 1], fn)
    np.add.at(vn, faces[:, 2], fn)
    vn_len = np.linalg.norm(vn, axis=1, keepdims=True)
    vert_normals = (vn / np.where(vn_len < 1e-8, 1.0, vn_len)).astype(np.float32)
    return face_normals, vert_normals


def _align_pitch_to_side_view(
    verts: np.ndarray,
    views: List[Dict[str, Any]],
    raw_paths: Sequence[str] = (),
) -> np.ndarray:
    """
    Chỉ chỉnh góc nghiêng nhẹ [-8°..+8°] khi thực sự giúp độ khớp silhouette ngang tăng rõ rệt (> 0.025).
    Không bóp méo đỉnh theo lát cắt để bảo toàn tuyệt đối cấu trúc giải phẫu của AI 3D.
    """
    role_map = assign_multiview_roles(views, raw_paths)
    side_v = role_map.get("left") or role_map.get("right")
    if side_v is None:
        return verts

    v_norm = _normalize_mesh_canonical(verts)
    mask_s = cv2.resize(side_v["mask"].astype(np.uint8), (128, 128), interpolation=cv2.INTER_NEAREST) > 0
    x0_i, x1_i, y0_i, y1_i = side_v["bbox_norm"]
    cx_i, cy_i = 0.5 * (x0_i + x1_i), 0.5 * (y0_i + y1_i)
    w_i, h_i = max(1e-3, x1_i - x0_i), max(1e-3, y1_i - y0_i)

    zero_iou = -1.0
    best_pitch = 0.0
    best_iou = -1.0
    for deg in range(-8, 9, 2):
        rad = math.radians(deg)
        cp, sp = math.cos(rad), math.sin(rad)
        yv = v_norm[:, 1] * cp - v_norm[:, 2] * sp
        zv = v_norm[:, 1] * sp + v_norm[:, 2] * cp
        v_y = -yv
        for sign_z in (1.0, -1.0):
            u_m = zv * sign_z
            um0, um1 = float(u_m.min()), float(u_m.max())
            vm0, vm1 = float(v_y.min()), float(v_y.max())
            sx = w_i / max(1e-4, um1 - um0)
            sy = h_i / max(1e-4, vm1 - vm0)
            px = np.clip(((u_m - 0.5 * (um0 + um1)) * sx + cx_i) * 127.0, 0, 127).astype(np.int32)
            py = np.clip(((v_y - 0.5 * (vm0 + vm1)) * sy + cy_i) * 127.0, 0, 127).astype(np.int32)
            pm = np.zeros((128, 128), dtype=np.uint8)
            pm[py, px] = 1
            pm = cv2.dilate(pm, np.ones((3, 3), dtype=np.uint8)) > 0
            iou = float(np.sum(pm & mask_s)) / (float(np.sum(pm | mask_s)) or 1.0)
            if deg == 0 and iou > zero_iou:
                zero_iou = iou
            if iou > best_iou:
                best_iou = iou
                best_pitch = rad

    if abs(best_pitch) < 1e-4 or (best_iou - zero_iou) < 0.025:
        return verts

    cp, sp = math.cos(best_pitch), math.sin(best_pitch)
    center = 0.5 * (verts.min(axis=0) + verts.max(axis=0))
    vc = verts - center
    yr = vc[:, 1] * cp - vc[:, 2] * sp
    zr = vc[:, 1] * sp + vc[:, 2] * cp
    out = np.stack([vc[:, 0], yr, zr], axis=1) + center
    return out.astype(np.float32)


def _taubin_smooth_mesh(
    verts: np.ndarray,
    faces: np.ndarray,
    iterations: int = 2,
    lam: float = 0.28,
    mu: float = -0.29,
) -> np.ndarray:
    """Làm mượt bề mặt Taubin bảo toàn thể tích (không co ngót ngón tay/khuôn mặt) để xóa gợn bậc thang Marching Cubes."""
    if iterations <= 0 or len(verts) < 16 or len(faces) < 16:
        return verts
    from scipy.sparse import csr_matrix

    n_v = len(verts)
    e0 = np.concatenate([faces[:, 0], faces[:, 1], faces[:, 2]])
    e1 = np.concatenate([faces[:, 1], faces[:, 2], faces[:, 0]])
    rows = np.concatenate([e0, e1])
    cols = np.concatenate([e1, e0])
    adj = csr_matrix((np.ones(len(rows), dtype=np.float32), (rows, cols)), shape=(n_v, n_v))
    adj.sum_duplicates()
    adj.data[:] = 1.0
    deg = np.asarray(adj.sum(axis=1)).ravel()
    inv_deg = np.where(deg > 0, 1.0 / np.maximum(deg, 1.0), 0.0).astype(np.float32)

    v = verts.astype(np.float32).copy()
    for _ in range(iterations):
        avg1 = (adj @ v) * inv_deg[:, None]
        v = v + lam * (avg1 - v)
        avg2 = (adj @ v) * inv_deg[:, None]
        v = v + mu * (avg2 - v)
    return v.astype(np.float32)


def _clean_and_decimate_mesh(
    verts: np.ndarray,
    faces: np.ndarray,
    fallback_vc: Optional[np.ndarray] = None,
    target_faces: int = 55000,
) -> Tuple[np.ndarray, np.ndarray, Optional[np.ndarray]]:
    """
    Loại bỏ mảnh nhiễu rời rạc nhỏ và rút gọn lưới về ~42k tam giác chuẩn đẹp bằng QEM (nếu quá dày)
    để xatlas UV unwrap nhanh gọn và PlayCanvas render mượt.
    """
    from scipy.sparse import csr_matrix
    from scipy.sparse.csgraph import connected_components

    v = np.asarray(verts, dtype=np.float32)
    f = np.asarray(faces, dtype=np.int32)
    vc = np.asarray(fallback_vc, dtype=np.float32) if fallback_vc is not None else None

    if len(f) >= 200:
        n_v = len(v)
        r = np.concatenate([f[:, 0], f[:, 1], f[:, 2]])
        c = np.concatenate([f[:, 1], f[:, 2], f[:, 0]])
        adj = csr_matrix((np.ones(len(r), dtype=np.uint8), (r, c)), shape=(n_v, n_v))
        n_comp, labels = connected_components(adj, directed=False, return_labels=True)
        if n_comp > 1:
            face_comp = labels[f[:, 0]]
            comp_counts = np.bincount(face_comp, minlength=n_comp)
            max_cnt = int(comp_counts.max())
            keep_comps = comp_counts >= max(32, int(0.015 * max_cnt))
            f_keep = keep_comps[face_comp]
            if np.any(f_keep):
                f_kept = f[f_keep]
                used_v, inv_f = np.unique(f_kept.ravel(), return_inverse=True)
                v = v[used_v]
                f = inv_f.reshape(-1, 3).astype(np.int32)
                if vc is not None and len(vc) == n_v:
                    vc = vc[used_v]

    if len(f) > int(target_faces * 1.15):
        try:
            import trimesh

            tm = trimesh.Trimesh(v, f, process=False)
            tm_dec = tm.simplify_quadric_decimation(face_count=int(target_faces * 1.25))
            v_new = np.asarray(tm_dec.vertices, dtype=np.float32)
            f_new = np.asarray(tm_dec.faces, dtype=np.int32)
            valid_tri = (f_new[:, 0] != f_new[:, 1]) & (f_new[:, 1] != f_new[:, 2]) & (f_new[:, 0] != f_new[:, 2])
            if np.any(valid_tri):
                e1 = v_new[f_new[:, 1]] - v_new[f_new[:, 0]]
                e2 = v_new[f_new[:, 2]] - v_new[f_new[:, 0]]
                area_sq = np.sum(np.cross(e1, e2) ** 2, axis=1)
                valid_tri &= area_sq > 1e-16
            if int(np.sum(valid_tri)) >= 100:
                f_kept = f_new[valid_tri]
                used_v, inv_f = np.unique(f_kept.ravel(), return_inverse=True)
                v_clean = v_new[used_v]
                f_clean = inv_f.reshape(-1, 3).astype(np.int32)
                if vc is not None:
                    # Nội suy gần nhất từ tập đỉnh trước khi rút gọn nếu có neural fallback colors
                    from scipy.spatial import cKDTree

                    tree = cKDTree(v)
                    _, nn_idx = tree.query(v_clean, k=1)
                    vc = vc[nn_idx]
                v, f = v_clean, f_clean
        except Exception:
            pass

    # Lọc lại tam giác suy biến lần cuối (bao gồm khi không cần rút gọn QEM)
    if len(f) > 0:
        e1 = v[f[:, 1]] - v[f[:, 0]]
        e2 = v[f[:, 2]] - v[f[:, 0]]
        area_sq = np.sum(np.cross(e1, e2) ** 2, axis=1)
        ok_tri = (f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2]) & (area_sq > 1e-16)
        if not np.all(ok_tri) and np.any(ok_tri):
            f_kept = f[ok_tri]
            used_v, inv_f = np.unique(f_kept.ravel(), return_inverse=True)
            v = v[used_v]
            f = inv_f.reshape(-1, 3).astype(np.int32)
            if vc is not None and len(vc) > 0:
                vc = vc[used_v]

    # Hàn đỉnh trùng (watertight weld) rồi làm mượt nhẹ kiểu Taubin bảo toàn thể tích để xóa gợn Marching Cubes mà không bao giờ nứt mép
    try:
        import trimesh

        tm_w = trimesh.Trimesh(v, f, process=True)
        if len(tm_w.faces) >= 100:
            v_w = np.asarray(tm_w.vertices, dtype=np.float32)
            f_w = np.asarray(tm_w.faces, dtype=np.int32)
            if vc is not None and len(vc) == len(v) and len(v_w) != len(v):
                from scipy.spatial import cKDTree

                _, nn_w = cKDTree(v).query(v_w, k=1)
                vc = vc[nn_w]
            v, f = v_w, f_w
    except Exception:
        pass
    v = _taubin_smooth_mesh(v, f, iterations=3, lam=0.30, mu=-0.31)
    return v, f, vc


def _fit_camera_angle_and_box(
    verts: np.ndarray,
    view: Dict[str, Any],
    candidate_angles_rad: Sequence[float],
    faces: Optional[np.ndarray] = None,
) -> Tuple[float, float, float, float, float, float, float]:
    """
    Khớp góc chiếu chuẩn theo từng view, tiêu cự (8.0 / 4.5 / 2.8) và tinh chỉnh tọa độ sub-pixel (dx, dy, sx, sy)
    bằng Silhouette IoU trên lưới tam giác đặc 200x200.
    Trả về (yaw, um_c, sx, cx_i, vm_c, sy, cam_dist).
    """
    res_fit = 200
    mask = view["mask"]
    mask_s = cv2.resize(mask.astype(np.uint8), (res_fit, res_fit), interpolation=cv2.INTER_NEAREST) > 0
    x0_i, x1_i, y0_i, y1_i = view["bbox_norm"]
    w_i = max(1e-3, x1_i - x0_i)
    h_i = max(1e-3, y1_i - y0_i)
    cx_i = 0.5 * (x0_i + x1_i)
    cy_i = 0.5 * (y0_i + y1_i)

    best_score = -1.0
    best_params = (float(candidate_angles_rad[0]), 0.0, 1.0, cx_i, 0.0, 1.0, 6.0)
    best_proj_u8: Optional[np.ndarray] = None

    refined_yaws: List[float] = []
    for base in candidate_angles_rad:
        refined_yaws.extend([float(base), float(base) - math.radians(2.0), float(base) + math.radians(2.0)])

    def _raster_sil(u_norm: np.ndarray, v_norm: np.ndarray) -> np.ndarray:
        px = np.clip(np.rint(u_norm * (res_fit - 1.0)).astype(np.int32), 0, res_fit - 1)
        py = np.clip(np.rint(v_norm * (res_fit - 1.0)).astype(np.int32), 0, res_fit - 1)
        sil = np.zeros((res_fit, res_fit), dtype=np.uint8)
        sil[py, px] = 1
        if faces is not None and len(faces) > 0:
            # Thêm tâm tam giác để lấp kín mọi mặt lớn mà không cần vòng lặp Python fillConvexPoly
            cx_f = np.clip(np.rint(((u_norm[faces[:, 0]] + u_norm[faces[:, 1]] + u_norm[faces[:, 2]]) / 3.0) * (res_fit - 1.0)).astype(np.int32), 0, res_fit - 1)
            cy_f = np.clip(np.rint(((v_norm[faces[:, 0]] + v_norm[faces[:, 1]] + v_norm[faces[:, 2]]) / 3.0) * (res_fit - 1.0)).astype(np.int32), 0, res_fit - 1)
            sil[cy_f, cx_f] = 1
        sil = cv2.morphologyEx(sil, cv2.MORPH_CLOSE, np.ones((3, 3), dtype=np.uint8))
        return sil

    for cam_dist in (8.0, 4.5, 2.8):
        for yaw in refined_yaws:
            ca, sa = math.cos(yaw), math.sin(yaw)
            u_raw = verts[:, 0] * ca - verts[:, 2] * sa
            v_raw = -verts[:, 1]
            z_m = verts[:, 0] * sa + verts[:, 2] * ca
            persp = cam_dist / np.maximum(0.6, cam_dist - z_m)
            u_m = u_raw * persp
            v_m = v_raw * persp

            um0, um1 = float(u_m.min()), float(u_m.max())
            vm0, vm1 = float(v_m.min()), float(v_m.max())
            wm = max(1e-4, um1 - um0)
            hm = max(1e-4, vm1 - vm0)

            sx = w_i / wm
            sy = h_i / hm
            s_mid = math.sqrt(sx * sy)
            sx_clamped = float(np.clip(sx, s_mid * 0.94, s_mid * 1.06))
            sy_clamped = float(np.clip(sy, s_mid * 0.94, s_mid * 1.06))

            um_c = 0.5 * (um0 + um1)
            vm_c = 0.5 * (vm0 + vm1)

            u_n = np.clip((u_m - um_c) * sx_clamped + cx_i, 0.0, 1.0)
            v_n = np.clip((v_m - vm_c) * sy_clamped + cy_i, 0.0, 1.0)
            proj_u8 = _raster_sil(u_n, v_n)
            proj_mask = proj_u8 > 0

            inter = float(np.sum(proj_mask & mask_s))
            union = float(np.sum(proj_mask | mask_s)) or 1.0
            iou = inter / union
            if iou > best_score + 0.002:
                best_score = iou
                best_params = (float(yaw), um_c, sx_clamped, cx_i, vm_c, sy_clamped, float(cam_dist))
                best_proj_u8 = proj_u8

    # Giai đoạn 2: Tinh chỉnh tọa độ sub-pixel (du, dv, msx, msy) trực tiếp bằng cv2.warpAffine để khóa khớp mặt/tay/chân
    if best_proj_u8 is not None:
        yaw_b, um_b, sx_b, cx_b, vm_b, sy_b, dist_b = best_params
        du, dv, msx, msy = 0.0, 0.0, 1.0, 1.0
        s_px = float(res_fit - 1)
        cur_best = best_score

        def _eval_warp(c_du: float, c_dv: float, c_msx: float, c_msy: float) -> float:
            M = np.array(
                [
                    [c_msx, 0.0, (cx_b + c_du) * s_px - cx_b * s_px * c_msx],
                    [0.0, c_msy, (cy_i + c_dv) * s_px - cy_i * s_px * c_msy],
                ],
                dtype=np.float32,
            )
            w_mask = cv2.warpAffine(best_proj_u8, M, (res_fit, res_fit), flags=cv2.INTER_NEAREST) > 0
            inter_w = float(np.sum(w_mask & mask_s))
            union_w = float(np.sum(w_mask | mask_s)) or 1.0
            return inter_w / union_w

        for step_t, step_s in ((0.012, 0.025), (0.005, 0.012), (0.002, 0.005)):
            for ddu in (-step_t, 0.0, step_t):
                for ddv in (-step_t, 0.0, step_t):
                    if ddu == 0.0 and ddv == 0.0:
                        continue
                    cand_du = float(np.clip(du + ddu, -0.028, 0.028))
                    cand_dv = float(np.clip(dv + ddv, -0.028, 0.028))
                    sc = _eval_warp(cand_du, cand_dv, msx, msy)
                    if sc > cur_best + 0.0008:
                        cur_best = sc
                        du, dv = cand_du, cand_dv
            for dmx in (-step_s, 0.0, step_s):
                for dmy in (-step_s, 0.0, step_s):
                    if dmx == 0.0 and dmy == 0.0:
                        continue
                    cand_mx = float(np.clip(msx + dmx, 0.94, 1.06))
                    cand_my = float(np.clip(msy + dmy, 0.94, 1.06))
                    sc = _eval_warp(du, dv, cand_mx, cand_my)
                    if sc > cur_best + 0.0008:
                        cur_best = sc
                        msx, msy = cand_mx, cand_my

        sx_ref = sx_b * msx
        sy_ref = sy_b * msy
        cx_ref = cx_b + du
        vm_ref = vm_b - (dv / max(1e-4, sy_ref))
        best_params = (yaw_b, um_b, sx_ref, cx_ref, vm_ref, sy_ref, dist_b)

    return best_params


def _project_uv_and_depth(
    pts: np.ndarray,
    yaw: float,
    um_c: float,
    sx: float,
    cx_i: float,
    vm_c: float,
    sy: float,
    cy_i: float,
    cam_dist: float = 6.0,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    ca, sa = math.cos(yaw), math.sin(yaw)
    u_raw = pts[:, 0] * ca - pts[:, 2] * sa
    v_raw = -pts[:, 1]
    z_m = pts[:, 0] * sa + pts[:, 2] * ca
    persp = cam_dist / np.maximum(0.6, cam_dist - z_m)
    u_m = u_raw * persp
    v_m = v_raw * persp
    u = np.clip((u_m - um_c) * sx + cx_i, 0.001, 0.999).astype(np.float32)
    v = np.clip((v_m - vm_c) * sy + cy_i, 0.001, 0.999).astype(np.float32)
    return u, v, z_m.astype(np.float32)


def _rasterize_exact_view_zbuffer(
    u: np.ndarray,
    v: np.ndarray,
    z: np.ndarray,
    faces: np.ndarray,
    res: int = 384,
) -> np.ndarray:
    """
    Raster hóa nguyên tam giác theo thứ tự Painter từ xa đến gần bằng ID 24-bit OpenCV
    rồi nội suy Barycentric tọa độ chiều sâu Z để không bao giờ bị rò tia hay nhòe viền che khuất.
    """
    z_tri_mean = z[faces].mean(axis=1)
    order = np.argsort(z_tri_mean, kind="mergesort")

    px_v = u * (res - 1.0)
    py_v = v * (res - 1.0)
    pts_all = np.rint(np.stack([px_v[faces], py_v[faces]], axis=-1)).astype(np.int32)

    id_img = np.zeros((res, res, 3), dtype=np.uint8)
    for fi in order:
        val = int(fi) + 1
        cv2.fillConvexPoly(
            id_img,
            pts_all[fi],
            (val & 255, (val >> 8) & 255, (val >> 16) & 255),
            lineType=8,
        )

    tri_ids = (
        id_img[:, :, 0].astype(np.int32)
        | (id_img[:, :, 1].astype(np.int32) << 8)
        | (id_img[:, :, 2].astype(np.int32) << 16)
    ) - 1

    zbuf = np.full((res, res), -1e9, dtype=np.float32)
    oy, ox = np.where(tri_ids >= 0)
    if len(oy) == 0:
        return zbuf

    tids = tri_ids[oy, ox]
    tri = faces[tids]
    x0, y0 = px_v[tri[:, 0]], py_v[tri[:, 0]]
    x1, y1 = px_v[tri[:, 1]], py_v[tri[:, 1]]
    x2, y2 = px_v[tri[:, 2]], py_v[tri[:, 2]]

    fx, fy = ox.astype(np.float32), oy.astype(np.float32)
    denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
    safe_den = np.where(np.abs(denom) < 1e-6, 1.0, denom)
    w0 = np.clip(((y1 - y2) * (fx - x2) + (x2 - x1) * (fy - y2)) / safe_den, 0.0, 1.0)
    w1 = np.clip(((y2 - y0) * (fx - x2) + (x0 - x2) * (fy - y2)) / safe_den, 0.0, 1.0)
    w2 = np.clip(1.0 - w0 - w1, 0.0, 1.0)
    w_sum = np.maximum(w0 + w1 + w2, 1e-6)
    w0 /= w_sum
    w1 /= w_sum
    w2 /= w_sum

    zbuf[oy, ox] = w0 * z[tri[:, 0]] + w1 * z[tri[:, 1]] + w2 * z[tri[:, 2]]
    return zbuf


def _rasterize_uv_texels(
    xuvs: np.ndarray,
    xfaces: np.ndarray,
    u_pos: np.ndarray,
    u_norm: np.ndarray,
    tex_res: int,
    u_fb: Optional[np.ndarray] = None,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, Optional[np.ndarray]]:
    """
    Raster hóa mọi tam giác UV lên lưới (tex_res x tex_res) bằng ID 24-bit rồi nội suy Barycentric
    ra tọa độ 3D, pháp tuyến mượt và màu dự phòng (nếu có) tại đúng tâm từng texel.
    """
    px_uv = xuvs[:, 0] * (tex_res - 1.0)
    py_uv = xuvs[:, 1] * (tex_res - 1.0)
    pts_uv = np.rint(np.stack([px_uv[xfaces], py_uv[xfaces]], axis=-1)).astype(np.int32)

    id_img = np.zeros((tex_res, tex_res, 3), dtype=np.uint8)
    for fi in range(len(xfaces)):
        val = fi + 1
        cv2.fillConvexPoly(
            id_img,
            pts_uv[fi],
            (val & 255, (val >> 8) & 255, (val >> 16) & 255),
            lineType=8,
        )

    tri_ids = (
        id_img[:, :, 0].astype(np.int32)
        | (id_img[:, :, 1].astype(np.int32) << 8)
        | (id_img[:, :, 2].astype(np.int32) << 16)
    ) - 1
    occ_mask = tri_ids >= 0
    oy, ox = np.where(occ_mask)

    tids = tri_ids[oy, ox]
    tri = xfaces[tids]
    x0, y0 = px_uv[tri[:, 0]], py_uv[tri[:, 0]]
    x1, y1 = px_uv[tri[:, 1]], py_uv[tri[:, 1]]
    x2, y2 = px_uv[tri[:, 2]], py_uv[tri[:, 2]]

    fx, fy = ox.astype(np.float32), oy.astype(np.float32)
    denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
    safe_den = np.where(np.abs(denom) < 1e-6, 1.0, denom)
    w0 = np.clip(((y1 - y2) * (fx - x2) + (x2 - x1) * (fy - y2)) / safe_den, 0.0, 1.0)
    w1 = np.clip(((y2 - y0) * (fx - x2) + (x0 - x2) * (fy - y2)) / safe_den, 0.0, 1.0)
    w2 = np.clip(1.0 - w0 - w1, 0.0, 1.0)
    w_sum = np.maximum(w0 + w1 + w2, 1e-6)
    w0 /= w_sum
    w1 /= w_sum
    w2 /= w_sum

    p_px = (w0[:, None] * u_pos[tri[:, 0]] + w1[:, None] * u_pos[tri[:, 1]] + w2[:, None] * u_pos[tri[:, 2]]).astype(np.float32)
    n_px = (w0[:, None] * u_norm[tri[:, 0]] + w1[:, None] * u_norm[tri[:, 1]] + w2[:, None] * u_norm[tri[:, 2]]).astype(np.float32)
    n_len = np.linalg.norm(n_px, axis=1, keepdims=True)
    n_px = (n_px / np.maximum(n_len, 1e-6)).astype(np.float32)

    fb_px = None
    if u_fb is not None:
        fb_px = (w0[:, None] * u_fb[tri[:, 0]] + w1[:, None] * u_fb[tri[:, 1]] + w2[:, None] * u_fb[tri[:, 2]]).astype(np.float32)

    return tri_ids, occ_mask, oy, ox, p_px, n_px, fb_px


def _propagate_vertex_colors_3d(
    n_verts: int,
    faces: np.ndarray,
    vert_col_acc: np.ndarray,
    vert_w_acc: np.ndarray,
    fallback_vc: Optional[np.ndarray],
    n_views: int,
) -> np.ndarray:
    has_c = vert_w_acc[:, 0] > 1e-4
    vert_colors = np.zeros((n_verts, 3), dtype=np.float32)
    vert_colors[has_c] = vert_col_acc[has_c] / vert_w_acc[has_c]

    if n_views == 1 and fallback_vc is not None and len(fallback_vc) == n_verts:
        vert_colors[~has_c] = fallback_vc[~has_c]
        return vert_colors

    e0 = np.concatenate([faces[:, 0], faces[:, 1], faces[:, 2]])
    e1 = np.concatenate([faces[:, 1], faces[:, 2], faces[:, 0]])
    src = np.concatenate([e0, e1])
    dst = np.concatenate([e1, e0])
    known = has_c.copy()
    for _ in range(32):
        if np.all(known):
            break
        w_src = known[dst].astype(np.float32)[:, None]
        acc_c = np.zeros((n_verts, 3), dtype=np.float32)
        acc_w = np.zeros((n_verts, 1), dtype=np.float32)
        np.add.at(acc_c, src, vert_colors[dst] * w_src)
        np.add.at(acc_w, src, w_src)
        fill_mask = (~known) & (acc_w[:, 0] > 0)
        if not np.any(fill_mask):
            break
        vert_colors[fill_mask] = acc_c[fill_mask] / acc_w[fill_mask]
        known[fill_mask] = True
    if np.any(~known):
        if fallback_vc is not None and len(fallback_vc) == n_verts:
            vert_colors[~known] = fallback_vc[~known]
        else:
            mean_c = vert_colors[known].mean(axis=0) if np.any(known) else np.array([0.65, 0.65, 0.65], dtype=np.float32)
            vert_colors[~known] = mean_c
    return vert_colors


def _dilate_uv_gutters(
    atlas: np.ndarray,
    valid_mask: np.ndarray,
    iterations: int = 8,
    return_valid: bool = False,
):
    """Phóng mượt màu biên từ tập pixel valid_mask ra ngoài mà KHÔNG bao giờ đọc nền đen trống."""
    cur_img = atlas.astype(np.float32)
    cur_valid = valid_mask.astype(np.uint8)
    kernel = np.ones((3, 3), dtype=np.uint8)
    for _ in range(iterations):
        if np.all(cur_valid > 0):
            break
        sum_col = cv2.boxFilter(cur_img * cur_valid[:, :, None], -1, (3, 3), normalize=False)
        cnt_val = cv2.boxFilter(cur_valid.astype(np.float32), -1, (3, 3), normalize=False)
        dil = cv2.dilate(cur_valid, kernel)
        fill = (dil > 0) & (cur_valid == 0) & (cnt_val > 0)
        if not np.any(fill):
            break
        cur_img[fill] = sum_col[fill] / cnt_val[fill, None]
        cur_valid = dil
    out_u8 = np.clip(cur_img, 0, 255).astype(np.uint8)
    if return_valid:
        return out_u8, (cur_valid > 0)
    return out_u8


def _harmonize_view_to_front_lab(
    src_rgb: np.ndarray,
    src_alpha: np.ndarray,
    front_rgb: np.ndarray,
    front_alpha: np.ndarray,
    k_clusters: int = 6,
    strength: float = 0.88,
) -> np.ndarray:
    """
    Đồng bộ tông màu giữa ảnh góc phụ (sau/trái/phải) và ảnh mặt trước theo TỪNG CHẤT LIỆU trong không gian CIELAB
    (kết hợp sắc độ Lab + vị trí chiều cao y_norm):
    - Áo sau trắng nhạt tự chuyển đúng xám trung tính của áo trước.
    - Quần sau xanh đậm tự chuyển đúng xanh dương tươi của quần trước.
    - Da sau nhạt màu tự khớp tông da ấm của ảnh trước, KHÔNG bao giờ ép sai màu chất liệu lạ (vd balo màu khác).
    - Tính trọng số mềm ở độ phân giải đầy đủ nên ranh giới áo/quần/da sắc nét tuyệt đối không lem viền.
    """
    fg_f = front_alpha > 0.72
    fg_s = src_alpha > 0.72
    if int(np.sum(fg_f)) < 500 or int(np.sum(fg_s)) < 500:
        return src_rgb

    def _to_lab_f32(rgb_u8: np.ndarray) -> np.ndarray:
        return cv2.cvtColor(rgb_u8.astype(np.float32) / 255.0, cv2.COLOR_RGB2LAB)

    lab_f = _to_lab_f32(front_rgb)
    lab_s = _to_lab_f32(src_rgb)

    def _extract_clusters(lab_img: np.ndarray, fg_mask: np.ndarray, k: int):
        ys, xs = np.where(fg_mask)
        y0, y1 = float(ys.min()), float(ys.max())
        h_span = max(1.0, y1 - y0)
        y_norm = ((ys.astype(np.float32) - y0) / h_span)

        n_pts = len(ys)
        stride = max(1, n_pts // 12000)
        ys_sub, xs_sub = ys[::stride], xs[::stride]
        yn_sub = y_norm[::stride]
        lab_sub = lab_img[ys_sub, xs_sub]

        feat = np.stack(
            [
                lab_sub[:, 0] * 0.65,
                lab_sub[:, 1] * 1.35,
                lab_sub[:, 2] * 1.35,
                yn_sub * 42.0,
            ],
            axis=1,
        ).astype(np.float32)

        k_eff = min(k, max(2, len(feat) // 80))
        criteria = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 25, 0.5)
        cv2.setRNGSeed(42)
        _, labels, centers = cv2.kmeans(feat, k_eff, None, criteria, 3, cv2.KMEANS_PP_CENTERS)
        labels = labels.ravel()

        stats = []
        for ci in range(k_eff):
            m = labels == ci
            cnt = int(np.sum(m))
            if cnt < 20:
                continue
            l_pts = lab_sub[m]
            y_pts = yn_sub[m]
            mu_lab = np.mean(l_pts, axis=0)
            sd_lab = np.std(l_pts, axis=0)
            mu_y = float(np.mean(y_pts))
            chroma = float(math.hypot(float(mu_lab[1]), float(mu_lab[2])))
            hue = float(math.degrees(math.atan2(float(mu_lab[2]), float(mu_lab[1]))))
            stats.append(
                {
                    "center": centers[ci],
                    "mu_lab": mu_lab,
                    "sd_lab": sd_lab,
                    "mu_y": mu_y,
                    "chroma": chroma,
                    "hue": hue,
                    "frac": cnt / float(len(feat)),
                }
            )
        return stats, y0, h_span

    f_stats, _, _ = _extract_clusters(lab_f, fg_f, k_clusters)
    s_stats, sy0, sh_span = _extract_clusters(lab_s, fg_s, k_clusters)
    if not f_stats or not s_stats:
        return src_rgb

    # Khớp từng cụm chất liệu của ảnh phụ với cụm tương ứng của ảnh mặt trước
    centers_s = []
    deltas_lab = []
    scales_l = []
    for cs in s_stats:
        best_score = 1e9
        best_cf = None
        for cf in f_stats:
            dy = abs(cs["mu_y"] - cf["mu_y"])
            if dy > 0.34:
                continue
            both_neutral = (cs["chroma"] < 10.5) and (cf["chroma"] < 10.5)
            both_chroma = (cs["chroma"] >= 7.5) and (cf["chroma"] >= 7.5)
            dl = abs(float(cs["mu_lab"][0] - cf["mu_lab"][0]))
            if dl > 34.0:
                continue
            if both_neutral:
                dab = math.hypot(float(cs["mu_lab"][1] - cf["mu_lab"][1]), float(cs["mu_lab"][2] - cf["mu_lab"][2]))
                if dab > 14.0:
                    continue
                score = 0.45 * dl + 1.1 * dab + 42.0 * dy
            elif both_chroma:
                dh = abs(((cs["hue"] - cf["hue"] + 180.0) % 360.0) - 180.0)
                if dh > 40.0:
                    continue
                score = 0.55 * dh + 0.35 * dl + 38.0 * dy
            else:
                # Một bên trung tính, một bên màu rực -> chỉ cho khớp nếu chênh chroma rất nhỏ (vd xám hơi ám xanh)
                if abs(cs["chroma"] - cf["chroma"]) > 11.0:
                    continue
                dab = math.hypot(float(cs["mu_lab"][1] - cf["mu_lab"][1]), float(cs["mu_lab"][2] - cf["mu_lab"][2]))
                score = 0.55 * dl + 1.3 * dab + 45.0 * dy

            if score < best_score:
                best_score = score
                best_cf = cf

        centers_s.append(cs["center"])
        if best_cf is not None and best_score < 32.0:
            # Trọng số tin cậy giảm mượt khi điểm khác biệt tăng (chất liệu lạ sẽ tự giữ nguyên)
            conf = float(np.clip((32.0 - best_score) / 14.0, 0.0, 1.0)) * float(strength)
            d_lab = (best_cf["mu_lab"] - cs["mu_lab"]).astype(np.float32)
            d_lab[0] = float(np.clip(d_lab[0], -26.0, 26.0)) * conf
            d_lab[1] = float(np.clip(d_lab[1], -22.0, 22.0)) * conf
            d_lab[2] = float(np.clip(d_lab[2], -22.0, 22.0)) * conf
            sc_l = float(np.clip(best_cf["sd_lab"][0] / max(float(cs["sd_lab"][0]), 4.5), 0.80, 1.25))
            sc_l = 1.0 + (sc_l - 1.0) * conf * 0.55
            deltas_lab.append(d_lab)
            scales_l.append(sc_l)
        else:
            deltas_lab.append(np.zeros(3, dtype=np.float32))
            scales_l.append(1.0)

    centers_arr = np.asarray(centers_s, dtype=np.float32)  # (K, 4)
    deltas_arr = np.asarray(deltas_lab, dtype=np.float32)  # (K, 3)
    scales_arr = np.asarray(scales_l, dtype=np.float32)    # (K,)
    mu_l_arr = np.asarray([cs["mu_lab"][0] for cs in s_stats], dtype=np.float32)  # (K,)

    if float(np.max(np.abs(deltas_arr))) < 0.8:
        return src_rgb

    h, w = src_rgb.shape[:2]
    yy_grid = np.clip((np.arange(h, dtype=np.float32) - sy0) / sh_span, 0.0, 1.0)[:, None]
    y_feat = np.broadcast_to(yy_grid * 42.0, (h, w))

    # Tính trọng số Gaussian mềm theo từng pixel trong không gian (Lab, y) để ranh giới chất liệu sắc tuyệt đối
    inv_2sig2 = 1.0 / (2.0 * (15.0 ** 2))
    l_f = lab_s[:, :, 0] * 0.65
    a_f = lab_s[:, :, 1] * 1.35
    b_f = lab_s[:, :, 2] * 1.35

    w_sum = np.full((h, w), 1e-6, dtype=np.float32)
    dL_acc = np.zeros((h, w), dtype=np.float32)
    da_acc = np.zeros((h, w), dtype=np.float32)
    db_acc = np.zeros((h, w), dtype=np.float32)
    scL_acc = np.zeros((h, w), dtype=np.float32)
    muL_acc = np.zeros((h, w), dtype=np.float32)

    for idx_c in range(len(centers_arr)):
        c0, c1, c2, c3 = centers_arr[idx_c]
        dist2 = (l_f - c0) ** 2 + (a_f - c1) ** 2 + (b_f - c2) ** 2 + (y_feat - c3) ** 2
        wk = np.exp(-np.minimum(dist2 * inv_2sig2, 40.0)).astype(np.float32)
        w_sum += wk
        dL_acc += wk * deltas_arr[idx_c, 0]
        da_acc += wk * deltas_arr[idx_c, 1]
        db_acc += wk * deltas_arr[idx_c, 2]
        scL_acc += wk * scales_arr[idx_c]
        muL_acc += wk * mu_l_arr[idx_c]

    dL = dL_acc / w_sum
    da = da_acc / w_sum
    db = db_acc / w_sum
    scL = scL_acc / w_sum
    muL = muL_acc / w_sum

    out_lab = lab_s.copy()
    out_lab[:, :, 0] = np.clip((lab_s[:, :, 0] - muL) * scL + muL + dL, 0.0, 100.0)
    out_lab[:, :, 1] = np.clip(lab_s[:, :, 1] + da, -127.0, 127.0)
    out_lab[:, :, 2] = np.clip(lab_s[:, :, 2] + db, -127.0, 127.0)
    out_rgb = np.clip(cv2.cvtColor(out_lab, cv2.COLOR_LAB2RGB) * 255.0, 0.0, 255.0).astype(np.uint8)
    return out_rgb


def _solve_3d_seam_bias(
    n_verts: int,
    faces: np.ndarray,
    v_cols: List[np.ndarray],
    v_weights: List[np.ndarray],
    v_tags: List[str],
    iterations: int = 18,
) -> List[np.ndarray]:
    """
    Cân bằng độ lệch sáng/màu tần số thấp trên bề mặt lưới 3D giữa các góc nhìn (kiểu Poisson Seam Leveling):
    - Khóa ảnh mặt trước (front) làm chuẩn 0; các góc phụ tự bù mượt sai lệch ánh sáng cục bộ ngay tại vùng giao thoa
      rồi lan tỏa trơn trên bề mặt lưới 3D -> xóa sạch ranh giới nối giữa trước/hông/sau mà giữ nguyên 100% độ nét chi tiết.
    """
    n_views = len(v_cols)
    if n_views <= 1:
        return [np.zeros((n_verts, 3), dtype=np.float32) for _ in range(n_views)]

    from scipy.sparse import csr_matrix

    e0 = np.concatenate([faces[:, 0], faces[:, 1], faces[:, 2]])
    e1 = np.concatenate([faces[:, 1], faces[:, 2], faces[:, 0]])
    rows = np.concatenate([e0, e1])
    cols = np.concatenate([e1, e0])
    adj = csr_matrix((np.ones(len(rows), dtype=np.float32), (rows, cols)), shape=(n_verts, n_verts))
    adj.sum_duplicates()
    adj.data[:] = 1.0
    deg = np.asarray(adj.sum(axis=1)).ravel()
    inv_deg = np.where(deg > 0, 1.0 / np.maximum(deg, 1.0), 0.0).astype(np.float32)

    biases = [np.zeros((n_verts, 3), dtype=np.float32) for _ in range(n_views)]

    # Chạy 3 vòng Gauss-Seidel: khóa front = 0, góc hông khớp mượt vào front rồi góc sau khớp mượt vào góc hông
    for _outer in range(3):
        cur_cols = [np.clip(v_cols[k] + biases[k], 0.0, 1.0) for k in range(n_views)]
        tot_c = np.zeros((n_verts, 3), dtype=np.float32)
        tot_w = np.zeros((n_verts, 1), dtype=np.float32)
        for vc, vw in zip(cur_cols, v_weights):
            tot_c += vc * vw[:, None]
            tot_w += vw[:, None]
        valid_avg = tot_w[:, 0] > 1e-4

        for k in range(n_views):
            if v_tags[k] == "front":
                continue
            other_w = tot_w[:, 0] - v_weights[k]
            overlap = valid_avg & (v_weights[k] > 0.03) & (other_w > 0.03)
            if int(np.sum(overlap)) < 25:
                continue

            other_c = np.zeros((n_verts, 3), dtype=np.float32)
            other_c[overlap] = (
                tot_c[overlap] - cur_cols[k][overlap] * v_weights[k][overlap, None]
            ) / np.maximum(other_w[overlap, None], 1e-4)
            # Sai lệch mong muốn của ảnh gốc v_cols[k] để khớp mượt với các góc lân cận
            diff = other_c - v_cols[k]
            diff_norm = np.linalg.norm(diff, axis=1)
            pin = overlap & (diff_norm < 0.28)
            if int(np.sum(pin)) < 25:
                continue

            target_diff = np.clip(diff, -0.22, 0.22).astype(np.float32)
            bias = biases[k].copy()
            bias[pin] = 0.72 * target_diff[pin] + 0.28 * bias[pin]
            pin_f = pin.astype(np.float32)[:, None]
            for _ in range(iterations):
                nbr_avg = (adj @ bias) * inv_deg[:, None]
                bias = np.where(pin_f > 0.5, 0.65 * target_diff + 0.35 * nbr_avg, nbr_avg)
            for _ in range(5):
                bias = (adj @ bias) * inv_deg[:, None]
            biases[k] = np.clip(bias, -0.20, 0.20).astype(np.float32)
    return biases


def bake_seamless_xatlas_texture(
    verts: np.ndarray,
    faces: np.ndarray,
    views: List[Dict[str, Any]],
    fallback_vertex_colors: Optional[np.ndarray] = None,
    raw_paths: Sequence[str] = (),
    tex_res: int = 2048,
) -> Dict[str, Any]:
    """
    Trải phẳng bản đồ UV 2K liên tục bằng xatlas và chiếu màu từ ảnh gốc phân giải cao (tới 1536px):
    - Cân bằng độ sáng đa góc theo ảnh mặt trước, ưu tiên góc chiếu chính diện sắc nét (chống bóng ma mặt/mắt).
    - Chặn tuyệt đối hiện tượng tay/cánh tay ở ảnh góc hông lem lên quần/áo nhờ Z-buffer 640px + kiểm chứng màu đồng thuận front/back.
    - Khôi phục mượt vùng kẽ khuất, tăng nét nhẹ vùng chi tiết và phóng viền UV chống răng cưa mipmap.
    """
    import xatlas

    verts = _align_pitch_to_side_view(verts, views, raw_paths)
    verts = _normalize_mesh_canonical(verts)
    verts, faces, fallback_vertex_colors = _clean_and_decimate_mesh(
        verts, faces, fallback_vc=fallback_vertex_colors, target_faces=55000
    )
    _, vert_normals = _compute_face_and_vertex_normals(verts, faces)
    n_verts = len(verts)

    assign_multiview_roles(views, raw_paths)
    yaw_lookup = {
        "front": [0.0],
        "back": [math.pi],
        "left": [math.pi * 0.5, -math.pi * 0.5],
        "right": [-math.pi * 0.5, math.pi * 0.5],
    }

    view_list: List[Dict[str, Any]] = []
    cam_candidates_list: List[List[float]] = []
    if len(views) == 1:
        view_list = [views[0]]
        cam_candidates_list = [[0.0]]
    else:
        for idx, v in enumerate(views):
            tag = v.get("view_tag", "auto")
            view_list.append(v)
            if tag in yaw_lookup:
                cam_candidates_list.append(yaw_lookup[tag])
            else:
                base_ang = 2.0 * math.pi * idx / float(len(views))
                cam_candidates_list.append([base_ang, -base_ang])

    if len(view_list) > 8:
        sel_idx = np.linspace(0, len(view_list) - 1, num=8, dtype=int).tolist()
        view_list = [view_list[i] for i in sel_idx]
        cam_candidates_list = [cam_candidates_list[i] for i in sel_idx]

    # Trải phẳng UV với chart lớn mượt (ít cắt mảnh khuôn mặt/thân); đóng gói trên lưới 512 (padding 3 = 12px ở ảnh 2K) siêu nhanh
    emit_progress(83, "Đang trải phẳng UV 2K không đường vá (xatlas)...", 0, 1)
    atlas_obj = xatlas.Atlas()
    atlas_obj.add_mesh(verts.astype(np.float32), faces.astype(np.uint32))
    chart_opt = xatlas.ChartOptions()
    chart_opt.max_cost = 2.0
    chart_opt.normal_deviation_weight = 1.6
    pack_opt = xatlas.PackOptions()
    pack_opt.padding = 3 if tex_res >= 1536 else 4
    pack_opt.resolution = 512 if tex_res >= 1536 else int(tex_res)
    atlas_obj.generate(chart_opt, pack_opt)
    vmapping, xfaces, xuvs = atlas_obj[0]
    emit_progress(87, "Đang chiếu màu 2K đa góc nhìn & cân bằng ánh sáng...", 0, 1)

    vmapping = np.asarray(vmapping, dtype=np.int32)
    xfaces = np.asarray(xfaces, dtype=np.int32)
    xuvs = np.clip(np.asarray(xuvs, dtype=np.float32), 0.0, 1.0)

    u_pos = verts[vmapping]
    u_norm = vert_normals[vmapping]
    u_fb = fallback_vertex_colors[vmapping] if (fallback_vertex_colors is not None and len(fallback_vertex_colors) == n_verts) else None

    tri_ids_uv, occ_mask, oy, ox, p_px, n_px, fb_px = _rasterize_uv_texels(xuvs, xfaces, u_pos, u_norm, tex_res, u_fb=u_fb)
    n_texels = len(oy)

    col_acc = np.zeros((n_texels, 3), dtype=np.float32)
    w_acc = np.zeros((n_texels, 1), dtype=np.float32)
    fb_anchor_img = np.zeros((tex_res, tex_res, 3), dtype=np.float32)
    fb_anchor_mask = np.zeros((tex_res, tex_res), dtype=bool)
    fb_ref_ready = False
    fb_ref_rgb = None
    fb_ref_valid = None
    fb_3d_tex = None

    vert_col_acc = np.zeros((n_verts, 3), dtype=np.float32)
    vert_w_acc = np.zeros((n_verts, 1), dtype=np.float32)

    # Sắp xếp front trước -> back -> left/right để mặt trước làm chuẩn màu sắc & mốc đồng thuận
    paired_views = list(zip(view_list, cam_candidates_list))
    prio_order = {"front": 0, "back": 1}
    paired_views.sort(key=lambda item: prio_order.get(item[0].get("view_tag", "auto"), 2))

    # Bước 1: Đồng bộ tông màu theo từng chất liệu (CIELAB + chiều cao) của mọi góc phụ theo ảnh mặt trước
    front_ref_rgb: Optional[np.ndarray] = None
    front_ref_alpha: Optional[np.ndarray] = None
    for v0, _ in paired_views:
        if v0.get("view_tag", "auto") == "front":
            front_ref_rgb = v0.get("tex_rgb", v0["rgb"])
            front_ref_alpha = v0.get("tex_alpha", v0["alpha"])
            break
    if front_ref_rgb is None and paired_views:
        front_ref_rgb = paired_views[0][0].get("tex_rgb", paired_views[0][0]["rgb"])
        front_ref_alpha = paired_views[0][0].get("tex_alpha", paired_views[0][0]["alpha"])

    z_res = 640
    # Chuẩn bị camera, Z-buffer tách biệt cạnh che khuất (sau) vs cạnh tiền cảnh (cánh tay trước) và lấy mẫu đỉnh 3D
    view_cache: List[Dict[str, Any]] = []
    v_cols_list: List[np.ndarray] = []
    v_weights_list: List[np.ndarray] = []
    v_tags_list: List[str] = []

    for idx_pv, (v, cands) in enumerate(paired_views):
        tag_v = v.get("view_tag", "auto")
        raw_src_rgb = v.get("tex_rgb", v["rgb"])
        src_alpha = v.get("tex_alpha", v["alpha"])
        if idx_pv > 0 and tag_v != "front" and front_ref_rgb is not None and front_ref_alpha is not None:
            src_rgb = _harmonize_view_to_front_lab(raw_src_rgb, src_alpha, front_ref_rgb, front_ref_alpha)
        else:
            src_rgb = raw_src_rgb

        yaw, um_c, sx, cx_i, vm_c, sy, cam_dist = _fit_camera_angle_and_box(verts, v, cands, faces=faces)
        cy_i = 0.5 * (v["bbox_norm"][2] + v["bbox_norm"][3])
        cam_dir = np.array([math.sin(yaw), 0.0, math.cos(yaw)], dtype=np.float32)

        u_v, vv_v, z_v = _project_uv_and_depth(verts, yaw, um_c, sx, cx_i, vm_c, sy, cy_i, cam_dist=cam_dist)
        zbuf = _rasterize_exact_view_zbuffer(u_v, vv_v, z_v, faces, res=z_res)

        # Tách biệt VÁCH BỊ CHE (phía sau tay: z_dil > zbuf) với MÉP TIỀN CẢNH (bản thân cánh tay: zbuf > z_ero)!
        # Nhờ vậy ảnh góc hông vẫn phủ sắc nét toàn bộ cánh tay tiền cảnh mà KHÔNG bị xóa nhầm thành vết nứt dọc tay.
        z_fg = zbuf > -1e4
        z_dil = ndimage.maximum_filter(np.where(z_fg, zbuf, -1e4), size=5)
        z_ero = ndimage.minimum_filter(np.where(z_fg, zbuf, 1e4), size=5)
        z_behind_jump = (~z_fg) | ((z_dil - zbuf) > 0.040)
        z_fg_jump = (~z_fg) | ((zbuf - z_ero) > 0.040)
        dist_z_behind = cv2.distanceTransform((~z_behind_jump).astype(np.uint8), cv2.DIST_L2, 3)
        dist_z_fg = cv2.distanceTransform((~z_fg_jump).astype(np.uint8), cv2.DIST_L2, 3)

        ah, aw = src_alpha.shape
        fg_u8 = (src_alpha > 0.65).astype(np.uint8)
        dist_fg = cv2.distanceTransform(fg_u8, cv2.DIST_L2, 3)
        dist_out = cv2.distanceTransform((1 - fg_u8).astype(np.uint8), cv2.DIST_L2, 3)
        edge_scale = max(3.5, aw * 0.0045)
        z_tol = 0.024 if tag_v in ("front", "back") else 0.018
        view_prio = 2.0 if tag_v == "front" else (1.70 if tag_v == "back" else 1.15)

        # Lấy mẫu trên lưới đỉnh 3D để cân bằng mượt vùng giao thoa giữa các góc nhìn
        vpx_x = np.clip(np.rint(u_v * (z_res - 1.0)).astype(np.int32), 0, z_res - 1)
        vpx_y = np.clip(np.rint(vv_v * (z_res - 1.0)).astype(np.int32), 0, z_res - 1)
        vz_surf = zbuf[vpx_y, vpx_x]
        v_vis = np.where(vz_surf > -1e4, np.clip(1.0 - ((vz_surf - z_v) - z_tol) / 0.022, 0.0, 1.0), 0.0)
        vapx = np.clip((u_v * (aw - 1.0)).astype(np.int32), 0, aw - 1)
        vapy = np.clip((vv_v * (ah - 1.0)).astype(np.int32), 0, ah - 1)
        v_edge = np.clip(dist_fg[vapy, vapx] / edge_scale, 0.0, 1.0)
        v_ang = np.maximum(0.0, vert_normals @ cam_dir) ** 3.2
        vz_safe = np.clip((dist_z_behind[vpx_y, vpx_x] - 4.0) / 10.0, 0.0, 1.0) if tag_v not in ("front", "back") else 1.0
        vw = (v_ang * v_vis * v_edge * vz_safe * view_prio).astype(np.float32)
        v_rgb = src_rgb[vapy, vapx].astype(np.float32) / 255.0

        v_cols_list.append(v_rgb)
        v_weights_list.append(vw)
        v_tags_list.append(tag_v)
        view_cache.append(
            {
                "tag": tag_v,
                "src_rgb": src_rgb,
                "ah": ah,
                "aw": aw,
                "yaw": yaw,
                "um_c": um_c,
                "sx": sx,
                "cx_i": cx_i,
                "vm_c": vm_c,
                "sy": sy,
                "cy_i": cy_i,
                "cam_dist": cam_dist,
                "cam_dir": cam_dir,
                "zbuf": zbuf,
                "dist_z_behind": dist_z_behind,
                "dist_z_fg": dist_z_fg,
                "dist_fg": dist_fg,
                "dist_out": dist_out,
                "edge_scale": edge_scale,
                "z_tol": z_tol,
                "view_prio": view_prio,
                "v_rgb": v_rgb,
                "vw": vw,
            }
        )

    # Bước 2: Giải trường bù sáng/màu tần số thấp trên lưới 3D để nối các góc nhìn mượt tuyệt đối không lộ ranh giới
    seam_biases = _solve_3d_seam_bias(n_verts, faces, v_cols_list, v_weights_list, v_tags_list, iterations=18)
    tids_uv_all = tri_ids_uv[oy, ox]
    tri_uv_all = xfaces[np.maximum(0, tids_uv_all)]

    for idx_vc, vc_item in enumerate(view_cache):
        tag_v = vc_item["tag"]
        bias_v = seam_biases[idx_vc]
        u_bias = bias_v[vmapping]
        tex_bias = ((u_bias[tri_uv_all[:, 0]] + u_bias[tri_uv_all[:, 1]] + u_bias[tri_uv_all[:, 2]]) / 3.0).astype(np.float32)

        if (not fb_ref_ready) and tag_v not in ("front", "back"):
            fb_ref_ready = True
            if np.any(fb_anchor_mask):
                fb_dil_u8, fb_valid_2d = _dilate_uv_gutters(
                    np.clip(fb_anchor_img * 255.0, 0, 255).astype(np.uint8),
                    fb_anchor_mask,
                    iterations=10 if tex_res >= 1536 else 4,
                    return_valid=True,
                )
                fb_ref_rgb = fb_dil_u8[oy, ox].astype(np.float32) / 255.0
                fb_ref_valid = fb_valid_2d[oy, ox]
            # Lan tỏa màu đồng thuận front+back theo tô-pô bề mặt lưới 3D (chặn tay góc hông in lên quần xanh)
            if np.any(vert_w_acc[:, 0] > 1e-4):
                vert_fb_prior = _propagate_vertex_colors_3d(n_verts, faces, vert_col_acc, vert_w_acc, None, 2)
                u_fb_prior = vert_fb_prior[vmapping]
                fb_3d_tex = ((u_fb_prior[tri_uv_all[:, 0]] + u_fb_prior[tri_uv_all[:, 1]] + u_fb_prior[tri_uv_all[:, 2]]) / 3.0).astype(np.float32)

        src_rgb = vc_item["src_rgb"]
        ah, aw = vc_item["ah"], vc_item["aw"]
        zbuf = vc_item["zbuf"]
        dist_z_behind = vc_item["dist_z_behind"]
        dist_z_fg = vc_item["dist_z_fg"]
        dist_fg = vc_item["dist_fg"]
        dist_out = vc_item["dist_out"]
        edge_scale = vc_item["edge_scale"]
        z_tol = vc_item["z_tol"]
        view_prio = vc_item["view_prio"]
        cam_dir = vc_item["cam_dir"]

        u_tx, v_tx, z_tx = _project_uv_and_depth(
            p_px,
            vc_item["yaw"],
            vc_item["um_c"],
            vc_item["sx"],
            vc_item["cx_i"],
            vc_item["vm_c"],
            vc_item["sy"],
            vc_item["cy_i"],
            cam_dist=vc_item["cam_dist"],
        )
        pz_x = np.clip(np.rint(u_tx * (z_res - 1.0)).astype(np.int32), 0, z_res - 1)
        pz_y = np.clip(np.rint(v_tx * (z_res - 1.0)).astype(np.int32), 0, z_res - 1)
        z_surf = zbuf[pz_y, pz_x]

        dz = z_surf - z_tx
        vis_w = np.where(z_surf > -1e4, np.clip(1.0 - (dz - z_tol) / 0.024, 0.0, 1.0), 0.0)

        # Trọng số góc nhìn đủ sắc cho khuôn mặt nhưng chuyển tiếp êm mượt qua góc hông (tránh vách đứt)
        ndot = n_px @ cam_dir
        ang_w = (np.maximum(0.0, ndot - 0.08) / 0.92) ** 3.8

        map_x_2d = np.zeros((tex_res, tex_res), dtype=np.float32)
        map_y_2d = np.zeros((tex_res, tex_res), dtype=np.float32)
        map_x_2d[oy, ox] = u_tx * (aw - 1.0)
        map_y_2d[oy, ox] = v_tx * (ah - 1.0)
        remapped_rgb = cv2.remap(src_rgb, map_x_2d, map_y_2d, interpolation=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        sampled_rgb = np.clip(remapped_rgb[oy, ox].astype(np.float32) / 255.0 + tex_bias, 0.0, 1.0)

        sampled_dist_in = cv2.remap(dist_fg, map_x_2d, map_y_2d, interpolation=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0.0)[oy, ox]
        sampled_dist_out = cv2.remap(dist_out, map_x_2d, map_y_2d, interpolation=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=999.0)[oy, ox]

        # Feather mềm rộng theo hàm smoothstep ở biên silhouette để góc hông/sau chuyển tiếp êm hoàn toàn, không đứt bậc trên cánh tay/bắp chân
        if tag_v == "front":
            e_in_scale = max(5.0, aw * 0.006)
            e_out_tol = max(4.0, aw * 0.005)
        else:
            e_in_scale = max(16.0, aw * 0.018)
            e_out_tol = max(5.0, aw * 0.006)
        t_in = np.clip(sampled_dist_in / e_in_scale, 0.0, 1.0)
        s_in = t_in * t_in * (3.0 - 2.0 * t_in)
        t_out = np.clip(1.0 - sampled_dist_out / e_out_tol, 0.0, 1.0)
        edge_w = np.where(sampled_dist_in > 0.0, 0.08 + 0.92 * s_in, 0.08 * t_out * t_out)

        # Chặn vùng BỊ CHE (phía sau tay/đùi) nhưng giữ NGUYÊN VẸN bề mặt tiền cảnh (cánh tay/vai ở góc hông)!
        z_behind_px = dist_z_behind[pz_y, pz_x]
        z_fg_px = dist_z_fg[pz_y, pz_x]
        if tag_v in ("front", "back"):
            z_safe_w = np.clip((z_behind_px - 1.0) / 3.0, 0.18, 1.0)
        else:
            z_safe_behind = np.clip((z_behind_px - 4.0) / 11.0, 0.0, 1.0)
            z_safe_fg = np.clip((z_fg_px - 0.8) / 2.5, 0.35, 1.0)
            z_safe_w = z_safe_behind * z_safe_fg

        tex_w = (ang_w * vis_w * edge_w * z_safe_w * view_prio).astype(np.float32)

        # Chặn sai lệch màu do góc hông chiếu nhầm (vd bàn tay lên quần xanh, tóc lên thái dương)
        # CHỈ áp col_direct khi góc hông chiếu xiên (ndot < 0.72) để KHÔNG đục lỗ lên tai/góc mặt chính diện bên hông!
        if tag_v not in ("front", "back"):
            if fb_ref_rgb is not None and fb_ref_valid is not None:
                cdiff_fb = np.linalg.norm(sampled_rgb - fb_ref_rgb, axis=1)
                glancing_side = fb_ref_valid & (ndot < 0.72)
                col_direct = np.where(glancing_side, np.clip((0.22 - cdiff_fb) / 0.09, 0.0, 1.0), 1.0)
                tex_w *= col_direct.astype(np.float32)
            if fb_3d_tex is not None:
                cdiff_3d = np.linalg.norm(sampled_rgb - fb_3d_tex, axis=1)
                near_behind_jump = z_behind_px <= 36.0
                col_3d = np.where(near_behind_jump, np.clip((0.18 - cdiff_3d) / 0.07, 0.0, 1.0), 1.0)
                tex_w *= col_3d.astype(np.float32)

        if tag_v in ("left", "right") and fb_px is not None:
            cdiff = np.linalg.norm(sampled_rgb - fb_px, axis=1)
            tex_w = np.where(cdiff < 0.32, tex_w, tex_w * 0.02)

        if tag_v in ("front", "back"):
            fb_ok = (ndot > 0.22) & (vis_w > 0.50) & (edge_w > 0.30)
            if np.any(fb_ok):
                write_ok = fb_ok if tag_v == "front" else (fb_ok & (~fb_anchor_mask[oy, ox]))
                if np.any(write_ok):
                    fb_anchor_img[oy[write_ok], ox[write_ok]] = sampled_rgb[write_ok]
                    fb_anchor_mask[oy[write_ok], ox[write_ok]] = True

        col_acc += sampled_rgb * tex_w[:, None]
        w_acc += tex_w[:, None]

        v_rgb_adj = np.clip(vc_item["v_rgb"] + bias_v, 0.0, 1.0)
        vert_col_acc += v_rgb_adj * vc_item["vw"][:, None]
        vert_w_acc += vc_item["vw"][:, None]

    has_tex = w_acc[:, 0] > 1e-4
    tex_col = np.zeros((n_texels, 3), dtype=np.float32)
    tex_col[has_tex] = col_acc[has_tex] / w_acc[has_tex]

    atlas = np.zeros((tex_res, tex_res, 3), dtype=np.uint8)
    atlas_known = np.zeros((tex_res, tex_res), dtype=bool)
    if np.any(has_tex):
        atlas[oy[has_tex], ox[has_tex]] = np.clip(tex_col[has_tex] * 255.0, 0, 255).astype(np.uint8)
        atlas_known[oy[has_tex], ox[has_tex]] = True

    # Khôi phục vùng kẽ bị che hoàn toàn (dưới cằm, nách, kẽ đùi) bằng lan tỏa màu 3D + nội suy UV 2D
    emit_progress(92, "Đang hoàn thiện chi tiết vùng kẽ & tăng nét texture 2K...", 0, 1)
    uncolored = occ_mask & (~atlas_known)
    if np.any(uncolored):
        vert_prop = _propagate_vertex_colors_3d(n_verts, faces, vert_col_acc, vert_w_acc, fallback_vertex_colors, len(views))
        u_prop = vert_prop[vmapping]
        uy, ux = np.where(uncolored)
        ut = tri_ids_uv[uy, ux]
        valid_u = ut >= 0
        tri_u_vert = xfaces[np.maximum(0, ut)]
        c3d_mean = ((u_prop[tri_u_vert[:, 0]] + u_prop[tri_u_vert[:, 1]] + u_prop[tri_u_vert[:, 2]]) / 3.0) * 255.0
        c3d_u8 = np.clip(c3d_mean, 0, 255).astype(np.uint8)

        if np.any(atlas_known):
            filled_2d, reached_2d = _dilate_uv_gutters(atlas, atlas_known, iterations=32 if tex_res >= 1536 else 24, return_valid=True)
            reached_1d = reached_2d[uy, ux]
            blended = np.where(
                reached_1d[:, None],
                (0.70 * filled_2d[uy, ux].astype(np.float32) + 0.30 * c3d_u8.astype(np.float32)),
                c3d_u8.astype(np.float32),
            )
            atlas[uy, ux] = np.clip(blended, 0, 255).astype(np.uint8)
        else:
            atlas[uy[valid_u], ux[valid_u]] = c3d_u8[valid_u]

    # PHẢI phóng màu biên chart UV ra ngoài TRƯỚC mọi phép lọc blur/unsharp để tuyệt đối không kéo nền đen (0,0,0) thành đường nứt đen dọc tay/cổ!
    gutter_iters = 12 if tex_res >= 1536 else 8
    atlas = _dilate_uv_gutters(atlas, occ_mask, iterations=gutter_iters)

    if np.any(uncolored):
        smooth_atlas = cv2.GaussianBlur(atlas, (5, 5), 1.0)
        atlas[uncolored] = smooth_atlas[uncolored]

    # Tăng nét nhẹ (Unsharp Mask) bên trong vùng có texture (đã có gutter màu thật bao quanh nên không tạo viền đen mép chart)
    if np.any(atlas_known):
        atlas_f = atlas.astype(np.float32)
        blur_f = cv2.GaussianBlur(atlas_f, (0, 0), 1.0)
        sharp_u8 = np.clip(atlas_f * 1.18 - blur_f * 0.18, 0, 255).astype(np.uint8)
        atlas[atlas_known] = sharp_u8[atlas_known]
        atlas = _dilate_uv_gutters(atlas, occ_mask, iterations=gutter_iters)

    return {
        "positions": u_pos.astype(np.float32),
        "normals": u_norm.astype(np.float32),
        "uvs": xuvs.astype(np.float32),
        "indices": xfaces.ravel().astype(np.uint32),
        "texture": atlas,
    }


def bake_multiview_atlas_on_mesh(
    verts: np.ndarray,
    faces: np.ndarray,
    views: List[Dict[str, Any]],
    fallback_vertex_colors: Optional[np.ndarray] = None,
    raw_paths: Sequence[str] = (),
) -> Dict[str, Any]:
    """Dùng xatlas 2K + Smooth Multi-View Blending làm mặc định, fallback tự động sang tile nếu thiếu xatlas."""
    try:
        return bake_seamless_xatlas_texture(
            verts,
            faces,
            views,
            fallback_vertex_colors=fallback_vertex_colors,
            raw_paths=raw_paths,
            tex_res=2048,
        )
    except ImportError:
        pass

    verts = _align_pitch_to_side_view(verts, views, raw_paths)
    verts = _normalize_mesh_canonical(verts)
    face_normals, vert_normals = _compute_face_and_vertex_normals(verts, faces)
    n_faces = len(faces)
    n_verts = len(verts)

    assign_multiview_roles(views, raw_paths)
    view_list: List[Dict[str, Any]] = []
    cam_candidates_list: List[List[float]] = []

    yaw_lookup = {
        "front": [0.0],
        "back": [math.pi],
        "left": [math.pi * 0.5, -math.pi * 0.5],
        "right": [-math.pi * 0.5, math.pi * 0.5],
    }

    if len(views) == 1:
        view_list = [views[0]]
        cam_candidates_list = [[0.0]]
    else:
        for idx, v in enumerate(views):
            tag = v.get("view_tag", "auto")
            view_list.append(v)
            if tag in yaw_lookup:
                cam_candidates_list.append(yaw_lookup[tag])
            else:
                base_ang = 2.0 * math.pi * idx / float(len(views))
                cam_candidates_list.append([base_ang, -base_ang])

    if len(view_list) > 8:
        sel_idx = np.linspace(0, len(view_list) - 1, num=8, dtype=int).tolist()
        view_list = [view_list[i] for i in sel_idx]
        cam_candidates_list = [cam_candidates_list[i] for i in sel_idx]

    n_tex_views = len(view_list)
    k_total_tiles = n_tex_views + 1
    grid_cols = 2 if k_total_tiles <= 4 else 3
    grid_rows = int(math.ceil(k_total_tiles / float(grid_cols)))
    tile_sz = 512
    atlas = np.zeros((grid_rows * tile_sz, grid_cols * tile_sz, 3), dtype=np.uint8)

    cam_data: List[Dict[str, Any]] = []
    vert_color_acc = np.zeros((n_verts, 3), dtype=np.float32)
    vert_weight_acc = np.zeros((n_verts, 1), dtype=np.float32)

    z_res = 320
    for idx_v, v in enumerate(view_list):
        cands = cam_candidates_list[idx_v]
        yaw, um_c, sx, cx_i, vm_c, sy, cam_dist = _fit_camera_angle_and_box(verts, v, cands)
        cy_i = 0.5 * (v["bbox_norm"][2] + v["bbox_norm"][3])
        u, vv, z_m = _project_uv_and_depth(verts, yaw, um_c, sx, cx_i, vm_c, sy, cy_i, cam_dist=cam_dist)

        cam_dir = np.array([math.sin(yaw), 0.0, math.cos(yaw)], dtype=np.float32)
        zbuf = _rasterize_exact_view_zbuffer(u, vv, z_m, faces, res=z_res)

        px = np.clip((u * (z_res - 1)).astype(np.int32), 0, z_res - 1)
        py = np.clip((vv * (z_res - 1)).astype(np.int32), 0, z_res - 1)
        z_surface = zbuf[py, px]
        tag_v = v.get("view_tag", "auto")
        z_margin = 0.055 if tag_v in ("front", "back") else 0.025
        not_occluded_v = (z_m >= z_surface - z_margin) & (z_surface > -1e8)

        ah, aw = v["alpha"].shape
        erode_sz = 3 if tag_v in ("front", "back") else 5
        core_mask = cv2.erode((v["alpha"] > 0.72).astype(np.uint8), np.ones((erode_sz, erode_sz), dtype=np.uint8)) > 0
        apx = np.clip((u * (aw - 1)).astype(np.int32), 0, aw - 1)
        apy = np.clip((vv * (ah - 1)).astype(np.int32), 0, ah - 1)
        in_core_v = core_mask[apy, apx]
        in_fg_v = v["alpha"][apy, apx] > 0.65

        sampled_rgb = v["rgb"][apy, apx].astype(np.float32) / 255.0
        color_ok_v = np.ones(n_verts, dtype=bool)
        if tag_v in ("left", "right") and fallback_vertex_colors is not None and len(fallback_vertex_colors) == n_verts:
            cdiff = np.linalg.norm(sampled_rgb - fallback_vertex_colors, axis=1)
            color_ok_v = cdiff < 0.36

        ndot_v = np.maximum(0.0, vert_normals @ cam_dir)
        vis_score_v = np.where(not_occluded_v & in_fg_v & color_ok_v, ndot_v ** 2, 0.0)
        vert_color_acc += sampled_rgb * vis_score_v[:, None]
        vert_weight_acc += vis_score_v[:, None]

        ndot_f = face_normals @ cam_dir
        min_ndot = 0.14 if tag_v in ("front", "back") else 0.45
        angle_bonus = 0.35 if tag_v in ("front", "back") else 0.0
        f_unocc = not_occluded_v[faces[:, 0]] & not_occluded_v[faces[:, 1]] & not_occluded_v[faces[:, 2]]
        f_core = in_core_v[faces[:, 0]] & in_core_v[faces[:, 1]] & in_core_v[faces[:, 2]]
        f_col_ok = color_ok_v[faces[:, 0]] & color_ok_v[faces[:, 1]] & color_ok_v[faces[:, 2]]
        f_score = np.where((ndot_f > min_ndot) & f_unocc & f_core & f_col_ok, ndot_f + angle_bonus, -1.0)

        r_idx, c_idx = idx_v // grid_cols, idx_v % grid_cols
        tile_rgb = cv2.resize(v["rgb"], (tile_sz, tile_sz), interpolation=cv2.INTER_AREA)
        atlas[r_idx * tile_sz : (r_idx + 1) * tile_sz, c_idx * tile_sz : (c_idx + 1) * tile_sz] = tile_rgb
        cam_data.append({"u": u, "v": vv, "f_score": f_score})

    vert_colors = _propagate_vertex_colors_3d(n_verts, faces, vert_color_acc, vert_weight_acc, fallback_vertex_colors, len(views))

    score_stack = np.stack([cd["f_score"] for cd in cam_data], axis=1)
    best_cam = np.argmax(score_stack, axis=1)
    best_score = np.max(score_stack, axis=1)
    occluded_faces = best_score < 0.14
    best_cam[occluded_faces] = n_tex_views

    fill_tile_idx = n_tex_views
    fr_idx, fc_idx = fill_tile_idx // grid_cols, fill_tile_idx % grid_cols
    fill_grid_sz = 256
    fill_tile_arr = np.zeros((tile_sz, tile_sz, 3), dtype=np.uint8)

    occ_face_ids = np.where(occluded_faces)[0]
    if len(occ_face_ids) > 0:
        occ_face_colors = (
            vert_colors[faces[occ_face_ids, 0]]
            + vert_colors[faces[occ_face_ids, 1]]
            + vert_colors[faces[occ_face_ids, 2]]
        ) / 3.0
        if len(occ_face_ids) <= fill_grid_sz * fill_grid_sz:
            slot_ids = np.arange(len(occ_face_ids), dtype=np.int32)
        else:
            q = np.clip((occ_face_colors * 39.99).astype(np.int32), 0, 39)
            slot_ids = (q[:, 0] * 1600 + q[:, 1] * 40 + q[:, 2]).astype(np.int32)

        slot_color_acc = np.zeros((fill_grid_sz * fill_grid_sz, 3), dtype=np.float32)
        slot_cnt = np.zeros(fill_grid_sz * fill_grid_sz, dtype=np.float32)
        np.add.at(slot_color_acc, slot_ids, occ_face_colors)
        np.add.at(slot_cnt, slot_ids, 1.0)
        valid_slots = slot_cnt > 0
        slot_rgb = np.zeros((fill_grid_sz * fill_grid_sz, 3), dtype=np.uint8)
        slot_rgb[valid_slots] = np.clip((slot_color_acc[valid_slots] / slot_cnt[valid_slots, None]) * 255.0, 0, 255).astype(np.uint8)

        block_px = tile_sz // fill_grid_sz
        valid_ids = np.where(valid_slots)[0]
        grid_2d = np.zeros((fill_grid_sz, fill_grid_sz, 3), dtype=np.uint8)
        grid_2d[valid_ids // fill_grid_sz, valid_ids % fill_grid_sz] = slot_rgb[valid_ids]
        fill_tile_arr = np.repeat(np.repeat(grid_2d, block_px, axis=0), block_px, axis=1)

        occ_face_slot_map = np.zeros(n_faces, dtype=np.int32)
        occ_face_slot_map[occ_face_ids] = slot_ids
    else:
        occ_face_slot_map = np.zeros(n_faces, dtype=np.int32)

    atlas[fr_idx * tile_sz : (fr_idx + 1) * tile_sz, fc_idx * tile_sz : (fc_idx + 1) * tile_sz] = fill_tile_arr

    visible_mask = ~occluded_faces
    out_pos_list: List[np.ndarray] = []
    out_norm_list: List[np.ndarray] = []
    out_uv_list: List[np.ndarray] = []
    out_idx_list: List[np.ndarray] = []
    offset_v = 0

    if np.any(visible_mask):
        f_vis = faces[visible_mask]
        c_vis = best_cam[visible_mask]
        pairs = np.stack([f_vis.ravel(), np.repeat(c_vis, 3)], axis=1)
        u_pairs, inv = np.unique(pairs, axis=0, return_inverse=True)
        u_vids, u_cids = u_pairs[:, 0], u_pairs[:, 1]

        vis_pos = verts[u_vids]
        vis_norm = vert_normals[u_vids]
        vis_uv = np.zeros((len(u_pairs), 2), dtype=np.float32)
        for c_id in range(n_tex_views):
            sel = u_cids == c_id
            if not np.any(sel):
                continue
            r_idx, c_idx = c_id // grid_cols, c_id % grid_cols
            uu = np.clip(cam_data[c_id]["u"][u_vids[sel]], 0.015, 0.985)
            vv = np.clip(cam_data[c_id]["v"][u_vids[sel]], 0.015, 0.985)
            vis_uv[sel, 0] = (c_idx + uu) / float(grid_cols)
            vis_uv[sel, 1] = (r_idx + vv) / float(grid_rows)

        out_pos_list.append(vis_pos)
        out_norm_list.append(vis_norm)
        out_uv_list.append(vis_uv)
        out_idx_list.append(inv.astype(np.uint32))
        offset_v += len(vis_pos)

    if len(occ_face_ids) > 0:
        f_occ = faces[occ_face_ids]
        s_occ = occ_face_slot_map[occ_face_ids]
        pairs_occ = np.stack([f_occ.ravel(), np.repeat(s_occ, 3)], axis=1)
        u_occ_pairs, inv_occ = np.unique(pairs_occ, axis=0, return_inverse=True)

        occ_pos = verts[u_occ_pairs[:, 0]]
        occ_norm = vert_normals[u_occ_pairs[:, 0]]
        occ_slots = u_occ_pairs[:, 1]
        occ_uv = np.zeros((len(u_occ_pairs), 2), dtype=np.float32)
        occ_uv[:, 0] = (fc_idx + ((occ_slots % fill_grid_sz).astype(np.float32) + 0.5) / float(fill_grid_sz)) / float(grid_cols)
        occ_uv[:, 1] = (fr_idx + ((occ_slots // fill_grid_sz).astype(np.float32) + 0.5) / float(fill_grid_sz)) / float(grid_rows)

        out_pos_list.append(occ_pos)
        out_norm_list.append(occ_norm)
        out_uv_list.append(occ_uv)
        out_idx_list.append(inv_occ.astype(np.uint32) + offset_v)

    return {
        "positions": np.concatenate(out_pos_list, axis=0).astype(np.float32),
        "normals": np.concatenate(out_norm_list, axis=0).astype(np.float32),
        "uvs": np.concatenate(out_uv_list, axis=0).astype(np.float32),
        "indices": np.concatenate(out_idx_list, axis=0).astype(np.uint32),
        "texture": atlas,
    }


# ---------------------------------------------------------------------------
# 5. ĐÓNG GÓI .GLB CHUẨN GLTF 2.0 (TƯƠNG THÍCH PLAYCANVAS & GLB-SANITIZER)
# ---------------------------------------------------------------------------

def _normalize_and_export_trimesh_scene(
    obj: Any,
    out_path: str,
    metallic: float = 0.04,
    roughness: float = 0.62,
) -> Dict[str, Any]:
    """Chuẩn hóa Trimesh hoặc Scene từ mã CAD Python về chuẩn Y=0, cạnh lớn nhất 0.96m và xuất GLB 2.0."""
    import trimesh

    if isinstance(obj, trimesh.Trimesh):
        scene = trimesh.Scene([obj])
    elif isinstance(obj, trimesh.Scene):
        scene = obj.copy()
    else:
        raise RuntimeError(f"Đối tượng trả về không phải Trimesh/Scene hợp lệ: {type(obj).__name__}")

    if not scene.geometry:
        raise RuntimeError("Scene 3D từ mã Python không có hình khối nào.")

    bounds = scene.bounds
    if bounds is None or np.any(~np.isfinite(bounds)):
        raise RuntimeError("Bounding box của mô hình Python không hợp lệ.")

    bmin = bounds[0].astype(np.float64)
    bmax = bounds[1].astype(np.float64)
    ext = np.maximum(bmax - bmin, 1e-4)
    scale = 0.96 / float(ext.max())
    cx = 0.5 * (bmin[0] + bmax[0])
    cz = 0.5 * (bmin[2] + bmax[2])

    # Nhân ma trận chuẩn hóa: (v - [cx, bmin_y, cz]) * scale
    mat = np.eye(4, dtype=np.float64)
    mat[0, 0] = scale
    mat[1, 1] = scale
    mat[2, 2] = scale
    mat[0, 3] = -cx * scale
    mat[1, 3] = -bmin[1] * scale
    mat[2, 3] = -cz * scale
    scene.apply_transform(mat)

    total_verts = 0
    total_tris = 0
    for geom_name, geom in list(scene.geometry.items()):
        if not isinstance(geom, trimesh.Trimesh) or len(geom.vertices) == 0 or len(geom.faces) == 0:
            continue
        geom.vertices = np.nan_to_num(geom.vertices, nan=0.0, posinf=0.0, neginf=0.0)
        total_verts += int(len(geom.vertices))
        total_tris += int(len(geom.faces))
        # Gán PBR material mặc định nếu geometry chỉ có màu cơ bản chưa có PBR material rõ ràng
        if getattr(geom.visual, "kind", None) == "vertex" or getattr(geom.visual, "kind", None) == "face":
            try:
                if getattr(geom.visual, "material", None) is None:
                    mat_pbr = trimesh.visual.material.PBRMaterial(
                        metallicFactor=float(np.clip(metallic, 0.0, 1.0)),
                        roughnessFactor=float(np.clip(roughness, 0.04, 1.0)),
                    )
                    geom.visual.material = mat_pbr
            except Exception:
                pass

    if total_verts == 0 or total_tris == 0:
        raise RuntimeError("Mô hình Python tạo ra 0 đỉnh / 0 tam giác.")

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    glb_bytes = scene.export(file_type="glb")
    if not isinstance(glb_bytes, (bytes, bytearray)) or len(glb_bytes) < 20:
        raise RuntimeError("trimesh.Scene.export trả về dữ liệu GLB rỗng.")
    with open(out_path, "wb") as f:
        f.write(glb_bytes)

    return {
        "vertexCount": total_verts,
        "triangleCount": total_tris,
        "byteLength": int(len(glb_bytes)),
    }


def run_parametric_builder(
    builder_path: str,
    out_path: str,
    ref_images: Sequence[str] = (),
    prompt: str = "",
    metallic: float = 0.04,
    roughness: float = 0.62,
) -> Dict[str, Any]:
    """Thực thi mã Python tạo hình khối 3D có tham số (CAD/Procedural) từ AI và xuất GLB chuẩn."""
    import inspect
    import trimesh

    if not builder_path or not os.path.exists(builder_path):
        raise RuntimeError(f"Không tìm thấy tệp builder Python: {builder_path}")

    with open(builder_path, "r", encoding="utf-8") as f:
        code_src = f.read()

    if not code_src.strip():
        raise RuntimeError("Mã Python builder rỗng.")

    emit_progress(35, "Đang biên dịch & chạy mã Python CAD/Parametric do AI thiết kế...", 0, 1)

    namespace: Dict[str, Any] = {
        "__name__": "__aitype_prop_builder__",
        "np": np,
        "numpy": np,
        "math": math,
        "trimesh": trimesh,
        "Image": Image,
        "OUT_GLB_PATH": out_path,
        "REFERENCE_IMAGES": [p for p in ref_images if p and os.path.exists(p)],
        "PROP_PROMPT": prompt or "",
    }
    exec(compile(code_src, builder_path, "exec"), namespace)

    result_obj = None
    fn = namespace.get("build_prop_mesh") or namespace.get("build_prop") or namespace.get("create_mesh")
    if callable(fn):
        sig = inspect.signature(fn)
        kwargs: Dict[str, Any] = {}
        if "reference_images" in sig.parameters:
            kwargs["reference_images"] = namespace["REFERENCE_IMAGES"]
        if "prompt" in sig.parameters:
            kwargs["prompt"] = prompt or ""
        if "out_path" in sig.parameters:
            kwargs["out_path"] = out_path
        result_obj = fn(**kwargs)
    elif "SCENE" in namespace:
        result_obj = namespace["SCENE"]
    elif "MESH" in namespace:
        result_obj = namespace["MESH"]

    emit_progress(78, "Đang chuẩn hóa tọa độ mặt sàn (Y=0) và vật liệu PBR...", 0, 1)

    if isinstance(result_obj, dict) and {"positions", "normals", "uvs", "indices", "texture"}.issubset(result_obj.keys()):
        return export_glb(result_obj, out_path, metallic=metallic, roughness=roughness)

    if result_obj is None and os.path.exists(out_path) and os.path.getsize(out_path) >= 20:
        loaded = trimesh.load(out_path, force="scene")
        return _normalize_and_export_trimesh_scene(loaded, out_path, metallic=metallic, roughness=roughness)

    if result_obj is None:
        raise RuntimeError("Mã builder Python không trả về build_prop_mesh() hoặc xuất tệp GLB.")

    return _normalize_and_export_trimesh_scene(result_obj, out_path, metallic=metallic, roughness=roughness)


def export_glb(
    mesh: Dict[str, Any],
    out_path: str,
    metallic: float = 0.04,
    roughness: float = 0.62,
) -> Dict[str, Any]:
    positions = np.asarray(mesh["positions"], dtype=np.float32).copy()
    normals = np.asarray(mesh["normals"], dtype=np.float32).copy()
    uvs = np.asarray(mesh["uvs"], dtype=np.float32).copy()
    indices = np.asarray(mesh["indices"], dtype=np.uint32).copy()
    tex_rgb = np.asarray(mesh["texture"], dtype=np.uint8)

    if len(positions) == 0 or len(indices) == 0:
        raise RuntimeError("Lưới 3D rỗng, không thể xuất file GLB.")

    # Chuẩn hóa kích thước: cạnh lớn nhất = 0.96m, đặt chân chạm mặt sàn Y = 0, tâm X = 0, Z = 0
    bmin = positions.min(axis=0)
    bmax = positions.max(axis=0)
    ext = np.maximum(bmax - bmin, 1e-4)
    scale = 0.96 / float(ext.max())
    cx, cz = 0.5 * (bmin[0] + bmax[0]), 0.5 * (bmin[2] + bmax[2])

    positions[:, 0] = (positions[:, 0] - cx) * scale
    positions[:, 1] = (positions[:, 1] - bmin[1]) * scale
    positions[:, 2] = (positions[:, 2] - cz) * scale

    positions = np.nan_to_num(positions, nan=0.0, posinf=0.0, neginf=0.0)
    normals = np.nan_to_num(normals, nan=0.0, posinf=0.0, neginf=0.0)
    nlen = np.linalg.norm(normals, axis=1, keepdims=True)
    zero_n = nlen[:, 0] < 1e-6
    if np.any(zero_n):
        normals[zero_n] = np.array([0.0, 1.0, 0.0], dtype=np.float32)
        nlen = np.linalg.norm(normals, axis=1, keepdims=True)
    normals = (normals / np.maximum(nlen, 1e-6)).astype(np.float32)
    uvs = np.clip(np.nan_to_num(uvs, nan=0.5), 0.0, 1.0).astype(np.float32)

    png_buf = io.BytesIO()
    Image.fromarray(tex_rgb, mode="RGB").save(png_buf, format="PNG", optimize=True)
    png_bytes = png_buf.getvalue()

    bin_chunks: List[bytes] = []
    buffer_views: List[Dict[str, Any]] = []

    def append_chunk(raw_bytes: bytes, target: Optional[int] = None) -> int:
        offset = sum(len(c) for c in bin_chunks)
        pad = (4 - (offset % 4)) % 4
        if pad:
            bin_chunks.append(b"\x00" * pad)
            offset += pad
        bin_chunks.append(raw_bytes)
        bv: Dict[str, Any] = {"buffer": 0, "byteOffset": offset, "byteLength": len(raw_bytes)}
        if target is not None:
            bv["target"] = target
        bv_idx = len(buffer_views)
        buffer_views.append(bv)
        return bv_idx

    bv_pos = append_chunk(positions.astype("<f4").tobytes(), target=34962)
    bv_norm = append_chunk(normals.astype("<f4").tobytes(), target=34962)
    bv_uv = append_chunk(uvs.astype("<f4").tobytes(), target=34962)
    bv_idx = append_chunk(indices.astype("<u4").tobytes(), target=34963)
    bv_png = append_chunk(png_bytes, target=None)

    end_pad = (4 - (sum(len(c) for c in bin_chunks) % 4)) % 4
    if end_pad:
        bin_chunks.append(b"\x00" * end_pad)
    bin_blob = b"".join(bin_chunks)

    gltf: Dict[str, Any] = {
        "asset": {"version": "2.0", "generator": "ai.type Neural 3D Prop Builder"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"name": "AI_Prop_3D", "mesh": 0}],
        "meshes": [
            {
                "name": "AI_Prop_Mesh",
                "primitives": [
                    {
                        "attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2},
                        "indices": 3,
                        "material": 0,
                        "mode": 4,
                    }
                ],
            }
        ],
        "materials": [
            {
                "name": "Prop_AI_Material",
                "pbrMetallicRoughness": {
                    "baseColorTexture": {"index": 0, "texCoord": 0},
                    "metallicFactor": float(np.clip(metallic, 0.0, 1.0)),
                    "roughnessFactor": float(np.clip(roughness, 0.04, 1.0)),
                },
                "alphaMode": "OPAQUE",
                "doubleSided": True,
            }
        ],
        "textures": [{"sampler": 0, "source": 0}],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071}],
        "images": [{"bufferView": bv_png, "mimeType": "image/png"}],
        "accessors": [
            {
                "bufferView": bv_pos,
                "byteOffset": 0,
                "componentType": 5126,
                "count": int(len(positions)),
                "type": "VEC3",
                "min": positions.min(axis=0).astype(float).tolist(),
                "max": positions.max(axis=0).astype(float).tolist(),
            },
            {"bufferView": bv_norm, "byteOffset": 0, "componentType": 5126, "count": int(len(normals)), "type": "VEC3"},
            {"bufferView": bv_uv, "byteOffset": 0, "componentType": 5126, "count": int(len(uvs)), "type": "VEC2"},
            {
                "bufferView": bv_idx,
                "byteOffset": 0,
                "componentType": 5125,
                "count": int(len(indices)),
                "type": "SCALAR",
                "min": [int(indices.min())],
                "max": [int(indices.max())],
            },
        ],
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_blob)}],
    }

    json_raw = json.dumps(gltf, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    json_chunk = json_raw + (b" " * ((4 - (len(json_raw) % 4)) % 4))
    total_length = 12 + 8 + len(json_chunk) + 8 + len(bin_blob)

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total_length))
        f.write(struct.pack("<II", len(json_chunk), 0x4E4F534A))
        f.write(json_chunk)
        f.write(struct.pack("<II", len(bin_blob), 0x004E4942))
        f.write(bin_blob)

    return {
        "vertexCount": int(len(positions)),
        "triangleCount": int(len(indices) // 3),
        "byteLength": int(total_length),
    }


def _deduplicate_frames(frames: List[Tuple[np.ndarray, str, str]]) -> List[Tuple[np.ndarray, str, str]]:
    seen = set()
    unique: List[Tuple[np.ndarray, str, str]] = []
    for fr, p, tag in frames:
        small = cv2.resize(fr[:, :, :3], (16, 16)).tobytes()
        h = hashlib.md5(small).hexdigest()
        if h not in seen:
            seen.add(h)
            unique.append((fr, p, tag))
    return unique


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate textured 3D GLB prop via Neural AI (Hunyuan3D-2 / TripoSR)")
    parser.add_argument("--images", nargs="*", default=[], help="Đường dẫn một hoặc nhiều ảnh tham chiếu")
    parser.add_argument("--view-tags", nargs="*", default=[], help="Nhãn góc nhìn tương ứng từng ảnh (auto/front/left/back/right)")
    parser.add_argument("--video", nargs="*", default=[], help="Đường dẫn một hoặc nhiều video tham chiếu")
    parser.add_argument("--out", required=True, help="Đường dẫn xuất file .glb")
    parser.add_argument("--prompt", default="", help="Mô tả đối tượng (tùy chọn)")
    parser.add_argument("--mode", default="auto", choices=["auto", "multiview", "relief"], help="Chế độ đầu vào")
    parser.add_argument("--ai-model", default="auto", choices=["auto", "hunyuan", "hunyuan_mv", "hunyuan_mini", "triposr", "tsr"], help="Mô hình AI 3D")
    parser.add_argument("--ai3d-libs", default="", help="Đường dẫn thư mục ai3d_libs chứa tsr và hy3dgen")
    parser.add_argument("--device", default="auto", choices=["auto", "cuda", "cpu"], help="Thiết bị tính toán")
    parser.add_argument("--resolution", type=int, default=0, help="Độ phân giải trích xuất lưới Marching Cubes")
    parser.add_argument("--max-frames", type=int, default=12, help="Số khung hình tối đa trích xuất từ video")
    parser.add_argument("--allow-network", action="store_true", help="Cho phép tải trọng số mô hình AI lần đầu")
    parser.add_argument("--no-rembg", action="store_true", help="Dùng GrabCut offline thay rembg")
    parser.add_argument("--exec-builder", default="", help="Đường dẫn script Python CAD/Parametric do AI sinh ra để dựng trực tiếp GLB")
    parser.add_argument("--metallic", type=float, default=-1.0, help="Hệ số kim loại PBR (0.0 - 1.0)")
    parser.add_argument("--roughness", type=float, default=-1.0, help="Hệ số độ nhám PBR (0.04 - 1.0)")

    args = parser.parse_args()
    _setup_ai3d_libs_path(args.ai3d_libs)

    pbr_metallic = float(np.clip(args.metallic, 0.0, 1.0)) if args.metallic >= 0.0 else 0.0
    pbr_roughness = float(np.clip(args.roughness, 0.04, 1.0)) if args.roughness >= 0.0 else 0.84

    if args.exec_builder:
        try:
            emit_progress(12, "Đang khởi chạy trình biên dịch 3D tham số (AI Architect Python)...", 0, 1)
            stats = run_parametric_builder(
                args.exec_builder,
                args.out,
                ref_images=args.images or [],
                prompt=args.prompt or "",
                metallic=pbr_metallic,
                roughness=pbr_roughness,
            )
            emit_progress(
                100,
                f"Hoàn tất dựng mô hình 3D AI [parametric_python] ({stats['triangleCount']} tam giác)!",
                1,
                1,
            )
            print(json.dumps({"type": "result", "aiModel": "parametric_python", "out": args.out, **stats}, ensure_ascii=False), flush=True)
            return 0
        except Exception as exc:
            emit_error(f"Lỗi thực thi mã 3D tham số: {exc}")
            return 1

    emit_progress(5, "Đang đọc ảnh và video tham chiếu...", 0, 1)

    try:
        raw_items: List[Tuple[np.ndarray, str, str]] = []
        raw_tags = list(args.view_tags or [])

        for idx, ip in enumerate(args.images or []):
            if ip and os.path.exists(ip):
                tag = raw_tags[idx] if idx < len(raw_tags) else "auto"
                raw_items.append((load_image_rgba(ip, max_side=2048), ip, tag))

        for vp in args.video or []:
            if vp and os.path.exists(vp):
                emit_progress(10, f"Đang trích xuất các góc nhìn từ video {os.path.basename(vp)}...", 0, 1)
                v_frames, _v_angles, _ = extract_keyframes_from_video(vp, max_frames=max(4, args.max_frames))
                # Chọn 4-6 khung hình tiêu biểu rải đều nếu chưa có ảnh tĩnh
                step_pick = np.linspace(0, len(v_frames) - 1, num=min(8, len(v_frames)), dtype=int)
                for p_i in step_pick:
                    raw_items.append((v_frames[int(p_i)], "", "auto"))

        raw_items = _deduplicate_frames(raw_items)
        if not raw_items:
            emit_error("Cần cung cấp ít nhất 1 ảnh hoặc 1 video tham chiếu hợp lệ.")
            return 2

        n_raw = len(raw_items)
        emit_progress(18, f"Đang tách nền AI cho {n_raw} góc nhìn...", 0, n_raw)

        views: List[Dict[str, Any]] = []
        raw_paths: List[str] = []
        for idx, (fr, ip, tag) in enumerate(raw_items):
            v_data = segment_view(
                fr,
                crop_size=512,
                use_rembg=not args.no_rembg,
                allow_network=bool(args.allow_network),
                view_tag=tag,
            )
            views.append(v_data)
            raw_paths.append(ip)
            emit_progress(18 + 16.0 * (idx + 1) / float(n_raw), f"Đã tách nền góc {idx + 1}/{n_raw}", idx + 1, n_raw)

        # Nếu user ép chế độ 1 ảnh chính ('relief'), chỉ dùng ảnh đại diện front
        active_views = views
        active_paths = raw_paths
        if args.mode == "relief" and len(views) > 1:
            rm = assign_multiview_roles(views, raw_paths)
            front_v = rm.get("front") or views[0]
            active_views = [front_v]
            active_paths = [""]

        backend, device = _pick_ai_backend(args.ai_model, len(active_views), args.device)
        emit_progress(34, f"Đang khởi chạy AI Neural 3D ({backend.upper()} · {device.upper()})...", 0, 1)

        verts: np.ndarray
        faces: np.ndarray
        neural_vc: Optional[np.ndarray] = None
        used_ai_name = backend

        try:
            if backend in ("hunyuan_mv", "hunyuan_mini"):
                res_octree = args.resolution if args.resolution >= 128 else 320
                verts, faces = run_hunyuan3d_ai(
                    active_views,
                    active_paths,
                    prefer_mv=(backend == "hunyuan_mv" and len(active_views) >= 2),
                    steps=0,
                    octree_res=res_octree,
                )
            else:
                res_mc = args.resolution if args.resolution >= 128 else 256
                verts, faces, neural_vc = run_triposr_ai(
                    active_views,
                    active_paths,
                    device=device,
                    mc_resolution=res_mc,
                )
                used_ai_name = "triposr"
        except Exception as primary_err:
            # Nếu Hunyuan lỗi (vd OOM trên card yếu), fallback tự động sang TripoSR nhẹ hơn
            if backend != "triposr":
                emit_progress(45, f"Chuyển sang AI TripoSR gọn nhẹ ({primary_err})...", 0, 1)
                res_mc = args.resolution if args.resolution >= 128 else 224
                verts, faces, neural_vc = run_triposr_ai(
                    active_views,
                    active_paths,
                    device=device,
                    mc_resolution=res_mc,
                )
                used_ai_name = "triposr"
            else:
                raise

        emit_progress(82, "Đang chiếu & hòa trộn texture ảnh gốc không che khuất (Z-Buffer UV Atlas)...", 0, 1)
        mesh_data = bake_multiview_atlas_on_mesh(
            verts,
            faces,
            views,  # Dùng toàn bộ góc nhìn gốc (kể cả lúc mode=relief để có thêm chi tiết màu nếu có)
            fallback_vertex_colors=neural_vc,
            raw_paths=raw_paths,
        )

        emit_progress(94, "Đang đóng gói mô hình .GLB chuẩn glTF 2.0...", 0, 1)
        stats = export_glb(mesh_data, args.out, metallic=pbr_metallic, roughness=pbr_roughness)
        emit_progress(
            100,
            f"Hoàn tất dựng mô hình 3D AI [{used_ai_name}] ({stats['triangleCount']} tam giác)!",
            1,
            1,
        )
        print(json.dumps({"type": "result", "aiModel": used_ai_name, "out": args.out, **stats}, ensure_ascii=False), flush=True)
        return 0
    except Exception as exc:
        emit_error(f"Lỗi AI dựng mô hình 3D: {exc}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
