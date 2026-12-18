#!/usr/bin/env python3
"""
AI.Type 3D Video Motion Capture Engine (NLF NeurIPS 2024 - Parametric SMPL 3D)
Hệ thống trích xuất chuyển động 3D tổng quát cho MỌI loại video (chạy bộ, đi bộ, đá võ,
nhảy múa xoay 360 độ, đứng né đạn, ngồi xổm, camera đứng yên hay camera quay vòng):
  1. Đo chuyển động nền thực tế bằng Optical Flow (Shi-Tomasi + PyrLK lọc thuận-nghịch)
     để phân biệt chính xác camera đang lia/quay vòng với nhân vật đang tự xoay người.
  2. Phân tích động học bàn chân tổng quát (sải cắt kéo trước-sau, biên độ nhấc chân,
     tốc độ cổ chân) để tự động phân biệt chuyển động đứng bám sàn với chạy bộ / đi bộ / đá / nhảy.
  3. Khi 2 chân đứng cố định: tự động tách góc máy + giải 2-Bone Analytical Leg IK khóa chặt 2 chân
     trên mặt sàn (0.00mm trượt). Khi chạy bộ / đi bộ / đá / nhảy: giữ nguyên 100% sải chân, nâng gối,
     bật nhảy và giữ chân trụ chạm mặt sàn Y = 0 tự nhiên.
"""

import argparse
import json
import math
import os
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import cv2
import numpy as np
import torch
import torchvision
from scipy.ndimage import gaussian_filter1d, median_filter
from scipy.spatial.transform import Rotation as R


MODEL_URL = "https://huggingface.co/spaces/yanboding/MTVCrafter/resolve/main/nlf_l_multi_0.3.2.torchscript"

# 22 khớp giải phẫu chuẩn của SMPL khớp 1:1 với _resolveRigAnatomy trong SontinhSceneService (kèm mũi bàn chân)
SMPL_JOINT_NAMES = [
    (0, "Hips"),
    (3, "Spine"),
    (6, "Spine1"),
    (9, "Spine2"),
    (12, "Neck"),
    (15, "Head"),
    (13, "LeftShoulder"),
    (16, "LeftArm"),
    (18, "LeftForeArm"),
    (20, "LeftHand"),
    (14, "RightShoulder"),
    (17, "RightArm"),
    (19, "RightForeArm"),
    (21, "RightHand"),
    (1, "LeftUpLeg"),
    (4, "LeftLeg"),
    (7, "LeftFoot"),
    (10, "LeftToeBase"),
    (2, "RightUpLeg"),
    (5, "RightLeg"),
    (8, "RightFoot"),
    (11, "RightToeBase"),
]

SMPL_EDGES = [
    (0, 1), (1, 4), (4, 7), (7, 10),
    (0, 2), (2, 5), (5, 8), (8, 11),
    (0, 3), (3, 6), (6, 9), (9, 12), (12, 15),
    (9, 13), (13, 16), (16, 18), (18, 20), (20, 22),
    (9, 14), (14, 17), (17, 19), (19, 21), (21, 23),
]

# Ma trận chuyển hệ tọa độ từ OpenCV camera (+X phải, +Y xuống, +Z vào màn hình)
# sang PlayCanvas Canonical Studio (+X trái nhân vật, +Y lên, +Z trước mặt nhân vật).
CV_TO_PC = np.diag([1.0, -1.0, -1.0])


def emit_progress(percent: int, stage: str, done: int = 0, total: int = 0) -> None:
    payload = {
        "type": "progress",
        "percent": int(max(0, min(100, percent))),
        "stage": stage,
        "done": int(done),
        "total": int(total),
    }
    print(json.dumps(payload, ensure_ascii=False), flush=True)


def select_compute_device() -> str:
    """
    Chọn thiết bị tính toán an toàn: chỉ dùng CUDA khi GPU hiện tại thực sự tương thích
    với bản PyTorch đang chạy (tránh lỗi 'no kernel image' khi GTX sm_61 chạy nhầm PyTorch cu128/cu130).
    """
    if not torch.cuda.is_available():
        return "cpu"
    try:
        # Kiểm tra danh sách kiến trúc CUDA được hỗ trợ bởi bản PyTorch hiện tại
        if hasattr(torch.cuda, "get_arch_list") and hasattr(torch.cuda, "get_device_capability"):
            arch_list = torch.cuda.get_arch_list() or []
            major, minor = torch.cuda.get_device_capability(0)
            cur_arch = f"sm_{major}{minor}"
            cur_code = major * 10 + minor
            supported = False
            for arch_item in arch_list:
                if cur_arch in arch_item:
                    supported = True
                    break
                try:
                    num = int(arch_item.replace("sm_", "").replace("compute_", ""))
                    if num <= cur_code:
                        supported = True
                        break
                except Exception:
                    pass
            if not supported:
                return "cpu"

        # Kiểm tra thực tế bằng cả phép nhân ma trận và tích chập 2D
        x = torch.randn((1, 3, 16, 16), device="cuda", dtype=torch.float32)
        w = torch.randn((4, 3, 3, 3), device="cuda", dtype=torch.float32)
        conv = torch.nn.functional.conv2d(x, w)
        val = float(conv.sum().item())
        torch.cuda.synchronize()
        del x, w, conv
        if math.isfinite(val):
            return "cuda"
    except Exception:
        pass
    try:
        torch.cuda.empty_cache()
    except Exception:
        pass
    return "cpu"


def ensure_model(model_path: str) -> str:
    p = Path(model_path)
    model_name = p.name or "nlf_l_multi_0.3.2.torchscript"

    def _is_ready(cand: Path) -> bool:
        try:
            return cand.exists() and cand.is_file() and cand.stat().st_size > 100_000_000
        except OSError:
            return False

    if _is_ready(p):
        return str(p)

    # Nếu đường dẫn truyền vào nằm bên trong kho đóng gói app.asar hoặc không có quyền tạo thư mục,
    # tự động chuyển sang thư mục ghi bền vững tại ~/Documents/ai.type/mocap-env/models (hoặc tempdir).
    target = p
    in_asar = any(part.lower().endswith(".asar") for part in p.parts)
    if in_asar:
        target = Path.home() / "Documents" / "ai.type" / "mocap-env" / "models" / model_name
        if _is_ready(target):
            return str(target)

    try:
        target.parent.mkdir(parents=True, exist_ok=True)
    except OSError:
        for fallback_dir in (
            Path.home() / "Documents" / "ai.type" / "mocap-env" / "models",
            Path(tempfile.gettempdir()) / "aitype-mocap-models",
        ):
            cand = fallback_dir / model_name
            if _is_ready(cand):
                return str(cand)
            try:
                fallback_dir.mkdir(parents=True, exist_ok=True)
                target = cand
                break
            except OSError:
                continue

    tmp_path = str(target) + ".downloading"
    emit_progress(3, "Đang tải mô hình 3D SMPL (chỉ tải 1 lần duy nhất)...")

    def _reporthook(count, block_size, total_size):
        if total_size > 0:
            pct = min(14, 3 + int((count * block_size / total_size) * 11))
            emit_progress(pct, "Đang tải mô hình 3D SMPL (~470MB)...")

    urllib.request.urlretrieve(MODEL_URL, tmp_path, _reporthook)
    os.replace(tmp_path, str(target))
    return str(target)


def box_iou_xywh(a: np.ndarray, b: np.ndarray) -> float:
    ax1, ay1, aw, ah = a[:4]
    bx1, by1, bw, bh = b[:4]
    ax2, ay2 = ax1 + aw, ay1 + ah
    bx2, by2 = bx1 + bw, by1 + bh
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    union = max(1e-6, aw * ah + bw * bh - inter)
    return float(inter / union)


def select_primary_box(boxes_xywhs: np.ndarray, prev_box: np.ndarray | None, img_w: int, img_h: int) -> np.ndarray | None:
    if boxes_xywhs is None or len(boxes_xywhs) == 0:
        return None
    diag = math.hypot(img_w, img_h) + 1e-6
    best_idx = 0
    best_val = -1e9
    for i, b in enumerate(boxes_xywhs):
        x, y, w, h = float(b[0]), float(b[1]), float(b[2]), float(b[3])
        score = float(b[4]) if len(b) > 4 else 0.5
        if w < 12 or h < 12:
            continue
        cx, cy = x + 0.5 * w, y + 0.5 * h
        area_norm = (w * h) / max(1.0, img_w * img_h)
        if prev_box is None:
            center_dist = math.hypot((cx - img_w * 0.5) / img_w, (cy - img_h * 0.5) / img_h)
            val = area_norm * (0.4 + score) * (1.2 - 0.6 * center_dist)
        else:
            iou = box_iou_xywh(b, prev_box)
            pcx, pcy = prev_box[0] + 0.5 * prev_box[2], prev_box[1] + 0.5 * prev_box[3]
            dist = math.hypot(cx - pcx, cy - pcy) / diag
            val = 0.65 * iou + 0.35 * max(0.0, 1.0 - dist * 2.2) + 0.15 * min(1.0, area_norm * 4.0) + 0.08 * score
        if val > best_val:
            best_val = val
            best_idx = i
    return boxes_xywhs[best_idx, :4].astype(np.float32).copy()


def clamp_and_pad_box(box: np.ndarray, img_w: int, img_h: int, pad_ratio: float = 0.10) -> np.ndarray:
    x, y, w, h = float(box[0]), float(box[1]), float(box[2]), float(box[3])
    px = w * pad_ratio
    py = h * pad_ratio
    x1 = max(0.0, x - px)
    y1 = max(0.0, y - py)
    x2 = min(float(img_w), x + w + px)
    y2 = min(float(img_h), y + h + py)
    return np.array([x1, y1, max(16.0, x2 - x1), max(16.0, y2 - y1)], dtype=np.float32)


def smooth_quaternions(
    quats_xyzw: np.ndarray,
    sigma: float = 0.55,
    preserve_sharp: bool = True,
    sample_times: list[float] | None = None,
) -> np.ndarray:
    """
    Làm mượt quaternion thích ứng theo vận tốc góc thực tế (độ/giây — độc lập với FPS):
      - Khử dấu đối cực (q vs -q) và lọc nhiễu đột biến 1 khung hình (> 62 độ).
      - Dùng làm mượt thích ứng theo vận tốc góc vật lý (độ/giây):
        + Khi khớp đứng yên / chuyển động chậm (< 35°/s) -> làm mượt khử rung.
        + Khi khớp đổi hướng nhanh (> 140°/s: đánh tay, giật nhịp, bật nhảy) -> giữ tới 90% góc gốc để bắt chuẩn từng nhịp!
    """
    n = len(quats_xyzw)
    if n <= 1:
        return quats_xyzw.copy()

    q = quats_xyzw.astype(np.float64).copy()
    for i in range(n):
        norm = np.linalg.norm(q[i])
        if norm > 1e-8:
            q[i] /= norm
        else:
            q[i] = np.array([0.0, 0.0, 0.0, 1.0])
        if i > 0 and float(np.dot(q[i], q[i - 1])) < 0.0:
            q[i] = -q[i]

    if n >= 3:
        for i in range(1, n - 1):
            d_prev = float(np.clip(abs(np.dot(q[i], q[i - 1])), 0.0, 1.0))
            d_next = float(np.clip(abs(np.dot(q[i], q[i + 1])), 0.0, 1.0))
            d_span = float(np.clip(abs(np.dot(q[i - 1], q[i + 1])), 0.0, 1.0))
            ang_prev = 2.0 * math.degrees(math.acos(d_prev))
            ang_next = 2.0 * math.degrees(math.acos(d_next))
            ang_span = 2.0 * math.degrees(math.acos(d_span))
            if ang_prev > 62.0 and ang_next > 62.0 and ang_span < 45.0:
                mid = q[i - 1] + q[i + 1]
                mn = np.linalg.norm(mid)
                if mn > 1e-8:
                    q[i] = mid / mn

    for i in range(1, n):
        if float(np.dot(q[i], q[i - 1])) < 0.0:
            q[i] = -q[i]

    if sigma > 0.05 and n >= 5:
        q_raw = q.copy()
        q_smooth = q.copy()
        for c in range(4):
            q_smooth[:, c] = gaussian_filter1d(q_smooth[:, c], sigma=sigma, mode="nearest")
        norms = np.linalg.norm(q_smooth, axis=1, keepdims=True)
        norms = np.where(norms > 1e-8, norms, 1.0)
        q_smooth = q_smooth / norms

        if preserve_sharp:
            # Tính vận tốc góc thực tế (độ/giây) dựa trên khoảng thời gian thật giữa các mốc sample_times
            ang_vel_dps = np.zeros(n, dtype=np.float64)
            has_ts = sample_times is not None and len(sample_times) == n
            for i in range(n):
                i0 = max(0, i - 1)
                i1 = min(n - 1, i + 1)
                d_loc = float(np.clip(abs(np.dot(q_raw[i0], q_raw[i1])), 0.0, 1.0))
                ang_deg = 2.0 * math.degrees(math.acos(d_loc))
                if has_ts:
                    dt_s = max(1e-3, float(sample_times[i1]) - float(sample_times[i0]))
                else:
                    dt_s = max(1, i1 - i0) / 15.0
                ang_vel_dps[i] = ang_deg / dt_s
            # Dưới 35°/s -> mượt khử rung; từ 145°/s trở lên -> giữ 90% góc gốc để bảo toàn cú vung tay & nhịp nhảy nhanh
            sharp_w = np.clip((ang_vel_dps - 35.0) / 110.0, 0.0, 0.90)[:, None]
            for i in range(n):
                if float(np.dot(q_raw[i], q_smooth[i])) < 0.0:
                    q_smooth[i] = -q_smooth[i]
            q = (1.0 - sharp_w) * q_smooth + sharp_w * q_raw
            norms2 = np.linalg.norm(q, axis=1, keepdims=True)
            norms2 = np.where(norms2 > 1e-8, norms2, 1.0)
            q = q / norms2
        else:
            q = q_smooth

        for i in range(1, n):
            if float(np.dot(q[i], q[i - 1])) < 0.0:
                q[i] = -q[i]

    return q


def _normalize(v: np.ndarray, fallback: np.ndarray) -> np.ndarray:
    n = float(np.linalg.norm(v))
    if n < 1e-8:
        return fallback.copy()
    return v / n


def estimate_background_camera_motion(
    frames_bgr: list[np.ndarray],
    padded_boxes: list[np.ndarray],
    fov_deg: float = 55.0,
) -> dict:
    """
    Đo chuyển động thực tế của hậu cảnh (vùng nằm NGOÀI bounding box nhân vật)
    bằng Lucas-Kanade Optical Flow + kiểm tra thuận-nghịch (forward-backward error < 1.8px).
    Giúp phân biệt chính xác:
      - Camera đứng yên (tripod / cầm tay tĩnh) + nhân vật tự xoay/nhảy/chạy
      - Camera quay vòng / lia máy (orbit / pan) quanh nhân vật
    """
    n = len(frames_bgr)
    if n < 2:
        return {
            "cam_yaw_rad": np.zeros(n, dtype=np.float64),
            "net_pan_deg": 0.0,
            "total_pan_deg": 0.0,
            "mean_bg_flow_norm": 0.0,
            "is_camera_moving": False,
        }

    h, w = frames_bgr[0].shape[:2]
    focal_px = (w * 0.5) / math.tan(math.radians(fov_deg * 0.5))
    d_yaws = np.zeros(n, dtype=np.float64)
    flow_norms = []

    prev_gray = cv2.cvtColor(frames_bgr[0], cv2.COLOR_BGR2GRAY)
    for i in range(1, n):
        curr_gray = cv2.cvtColor(frames_bgr[i], cv2.COLOR_BGR2GRAY)
        mask = np.full((h, w), 255, dtype=np.uint8)
        for b in (padded_boxes[i - 1], padded_boxes[i]):
            bx, by, bw, bh = float(b[0]), float(b[1]), float(b[2]), float(b[3])
            mx, my = bw * 0.12, bh * 0.12
            x1 = max(0, int(round(bx - mx)))
            y1 = max(0, int(round(by - my)))
            x2 = min(w, int(round(bx + bw + mx)))
            y2 = min(h, int(round(by + bh + my)))
            mask[y1:y2, x1:x2] = 0

        if int(np.count_nonzero(mask)) < int(0.08 * w * h):
            mask[:, :] = 0
            border_x = max(12, int(w * 0.14))
            border_y = max(12, int(h * 0.14))
            mask[:border_y, :] = 255
            mask[h - border_y :, :] = 255
            mask[:, :border_x] = 255
            mask[:, w - border_x :] = 255

        pts0 = cv2.goodFeaturesToTrack(prev_gray, maxCorners=160, qualityLevel=0.02, minDistance=12, mask=mask)
        if pts0 is not None and len(pts0) >= 6:
            pts1, st1, _ = cv2.calcOpticalFlowPyrLK(prev_gray, curr_gray, pts0, None, winSize=(21, 21), maxLevel=3)
            pts0_back, st2, _ = cv2.calcOpticalFlowPyrLK(curr_gray, prev_gray, pts1, None, winSize=(21, 21), maxLevel=3)
            if pts1 is not None and pts0_back is not None:
                fb_err = np.linalg.norm((pts0 - pts0_back).reshape(-1, 2), axis=1)
                valid = (st1.reshape(-1) == 1) & (st2.reshape(-1) == 1) & (fb_err < 1.8)
                if int(np.count_nonzero(valid)) >= 5:
                    disp = (pts1[valid] - pts0[valid]).reshape(-1, 2)
                    med_dx = float(np.median(disp[:, 0]))
                    med_dy = float(np.median(disp[:, 1]))
                    d_yaws[i] = math.atan2(-med_dx, focal_px)
                    flow_norms.append(math.hypot(med_dx, med_dy) / max(1.0, float(w)))
        prev_gray = curr_gray

    cam_yaw = np.cumsum(d_yaws)
    net_pan_deg = float(abs(math.degrees(cam_yaw[-1] - cam_yaw[0])))
    total_pan_deg = float(np.sum(np.abs(np.degrees(d_yaws))))
    mean_flow = float(np.mean(flow_norms)) if flow_norms else 0.0
    is_camera_moving = (net_pan_deg >= 15.0) or (total_pan_deg >= 28.0 and mean_flow >= 0.012)
    return {
        "cam_yaw_rad": cam_yaw,
        "net_pan_deg": round(net_pan_deg, 1),
        "total_pan_deg": round(total_pan_deg, 1),
        "mean_bg_flow_norm": round(mean_flow, 4),
        "is_camera_moving": bool(is_camera_moving),
    }


def classify_motion_kinematics(
    j3d_pc_all: np.ndarray,
    hips_cam_mats: np.ndarray,
    sample_times: list[float],
    bg_cam_info: dict,
    leg_len_m: float = 0.82,
) -> dict:
    """
    Phân tích động học chân & thân chuẩn hóa theo chiều dài chân thực tế của chủ thể (trẻ em hay người lớn đều chuẩn):
      - Đo biên độ cắt kéo trước-sau 2 cổ chân (scissor stride / leg_len)
      - Đo biên độ bước ngang & thay đổi khoảng cách 2 chân (lateral step / leg_len)
      - Đo độ chênh cao nhấc chân giữa trái và phải (foot lift / leg_len)
      - Đo tốc độ vung cổ chân, biên độ dịch chuyển hông ngang & góc tự xoay thân khi camera tĩnh
      - CHỈ tách góc quay camera khi hậu cảnh thực sự đang lia/quay (bg_moving == True), TUYỆT ĐỐI KHÔNG xóa góc xoay thân thật của vũ công!
    """
    n = len(j3d_pc_all)
    leg_ref = max(0.38, float(leg_len_m) if math.isfinite(leg_len_m) else 0.82)
    if n < 3:
        return {
            "motion_type": "stationary_grounded",
            "motion_label": "Đứng tại chỗ bám sàn",
            "use_foot_lock": True,
            "use_camera_orbit_removal": bool(bg_cam_info.get("is_camera_moving")),
            "stride_range_m": 0.0,
            "foot_lift_p95_m": 0.0,
            "ankle_speed_med_mps": 0.0,
            "sign_flips": 0,
            "pelvis_yaw_span_deg": 0.0,
        }

    scissor_z = np.zeros(n, dtype=np.float64)
    spread_x = np.zeros(n, dtype=np.float64)
    lift_diff_y = np.zeros(n, dtype=np.float64)
    la_rel_hips = np.zeros((n, 3), dtype=np.float64)
    ra_rel_hips = np.zeros((n, 3), dtype=np.float64)
    raw_pelvis_yaws = np.zeros(n, dtype=np.float64)
    hips_cam_x = np.zeros(n, dtype=np.float64)

    for i in range(n):
        p_left = hips_cam_mats[i][:, 0]
        yaw = math.atan2(float(p_left[2]), float(p_left[0]))
        raw_pelvis_yaws[i] = yaw
        r_unyaw = R.from_euler("y", yaw, degrees=False).as_matrix()
        j_local = (r_unyaw @ (j3d_pc_all[i] - j3d_pc_all[i][0]).T).T
        la_rel_hips[i] = j_local[7]
        ra_rel_hips[i] = j_local[8]
        scissor_z[i] = float(j_local[7, 2] - j_local[8, 2])
        spread_x[i] = float(j_local[7, 0] - j_local[8, 0])
        lift_diff_y[i] = abs(float(j_local[7, 1] - j_local[8, 1]))
        hips_cam_x[i] = float(j3d_pc_all[i][0, 0])

    pelvis_yaw_unwrapped = np.unwrap(raw_pelvis_yaws)
    pelvis_yaw_span_deg = float(math.degrees(np.max(pelvis_yaw_unwrapped) - np.min(pelvis_yaw_unwrapped)))

    stride_range_m = float(np.percentile(scissor_z, 95) - np.percentile(scissor_z, 5))
    stride_std_m = float(np.std(scissor_z))
    spread_x_range_m = float(np.percentile(spread_x, 95) - np.percentile(spread_x, 5))
    foot_lift_p95_m = float(np.percentile(lift_diff_y, 95))
    hips_x_span_m = float(np.percentile(hips_cam_x, 95) - np.percentile(hips_cam_x, 5))

    # Tỷ lệ chuẩn hóa theo chiều dài chân thực tế của chủ thể (tránh bỏ sót trẻ em / người nhỏ)
    stride_norm = stride_range_m / leg_ref
    spread_norm = spread_x_range_m / leg_ref
    lift_norm = foot_lift_p95_m / leg_ref
    hips_x_norm = hips_x_span_m / leg_ref

    flip_thresh = 0.14 * leg_ref
    scissor_centered = scissor_z - float(np.median(scissor_z))
    sign_flips = 0
    prev_sign = 0
    for val in scissor_centered:
        if val > flip_thresh:
            s = 1
        elif val < -flip_thresh:
            s = -1
        else:
            s = 0
        if s != 0:
            if prev_sign != 0 and s != prev_sign:
                sign_flips += 1
            prev_sign = s

    speeds_l, speeds_r = [], []
    for i in range(1, n):
        dt = max(1e-3, float(sample_times[i] - sample_times[i - 1]))
        speeds_l.append(float(np.linalg.norm(la_rel_hips[i] - la_rel_hips[i - 1])) / dt)
        speeds_r.append(float(np.linalg.norm(ra_rel_hips[i] - ra_rel_hips[i - 1])) / dt)
    ankle_speed_med = float(max(np.median(speeds_l), np.median(speeds_r))) if speeds_l else 0.0
    ankle_speed_p90 = float(max(np.percentile(speeds_l, 90), np.percentile(speeds_r, 90))) if speeds_l else 0.0
    ankle_speed_norm = ankle_speed_med / leg_ref
    ankle_speed_p90_norm = ankle_speed_p90 / leg_ref

    bg_moving = bool(bg_cam_info.get("is_camera_moving", False))

    is_locomotion = (
        (stride_norm >= 0.42 and (sign_flips >= 1 or (stride_std_m / leg_ref) >= 0.14))
        or (stride_norm >= 0.55)
        or (ankle_speed_norm >= 1.15)
    )
    is_dance_or_dynamic = (
        (lift_norm >= 0.22)
        or (spread_norm >= 0.28)
        or (stride_norm >= 0.30)
        or (ankle_speed_p90_norm >= 2.0)
        or (not bg_moving and hips_x_norm >= 0.32)
        or (not bg_moving and pelvis_yaw_span_deg >= 32.0)
    )

    if is_locomotion:
        motion_type = "locomotion"
        motion_label = "Chạy bộ / Đi bộ (Chân tự do bám sàn)"
        use_foot_lock = False
        use_camera_orbit_removal = bg_moving and pelvis_yaw_span_deg >= 45.0
    elif is_dance_or_dynamic:
        motion_type = "dynamic_legs"
        motion_label = "Nhảy / Vũ đạo / Động tác chân tự do"
        use_foot_lock = False
        use_camera_orbit_removal = bg_moving and pelvis_yaw_span_deg >= 45.0
    else:
        motion_type = "stationary_grounded"
        use_foot_lock = True
        use_camera_orbit_removal = bg_moving
        motion_label = (
            "Đứng bám sàn + Tách góc quay camera"
            if use_camera_orbit_removal
            else "Đứng bám sàn (2 chân cố định)"
        )

    return {
        "motion_type": motion_type,
        "motion_label": motion_label,
        "use_foot_lock": bool(use_foot_lock),
        "use_camera_orbit_removal": bool(use_camera_orbit_removal),
        "stride_range_m": round(stride_range_m, 3),
        "foot_lift_p95_m": round(foot_lift_p95_m, 3),
        "ankle_speed_med_mps": round(ankle_speed_med, 3),
        "sign_flips": int(sign_flips),
        "pelvis_yaw_span_deg": round(pelvis_yaw_span_deg, 1),
    }


def solve_two_bone_leg_ik(
    p_hip: np.ndarray,
    p_ankle: np.ndarray,
    l_thigh: float,
    l_shin: float,
    pole_hint: np.ndarray,
    toe_out_deg: float,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    vec = p_ankle - p_hip
    dist_raw = float(np.linalg.norm(vec))
    min_d = max(0.08, abs(l_thigh - l_shin) + 0.03)
    max_d = (l_thigh + l_shin) * 0.992
    d = float(np.clip(dist_raw, min_d, max_d))
    dir_ha = _normalize(vec, np.array([0.0, -1.0, 0.0]))

    a = (l_thigh * l_thigh + d * d - l_shin * l_shin) / (2.0 * d)
    h = math.sqrt(max(0.0, l_thigh * l_thigh - a * a))

    pole_proj = pole_hint - float(np.dot(pole_hint, dir_ha)) * dir_ha
    if float(np.linalg.norm(pole_proj)) < 1e-5:
        pole_proj = np.array([0.0, 0.0, 1.0]) - float(dir_ha[2]) * dir_ha
    pole_dir = _normalize(pole_proj, np.array([0.0, 0.0, 1.0]))

    p_knee = p_hip + a * dir_ha + h * pole_dir
    v_thigh = _normalize(p_knee - p_hip, np.array([0.0, -1.0, 0.0]))
    v_shin = _normalize(p_ankle - p_knee, np.array([0.0, -1.0, 0.0]))

    hinge = np.cross(v_thigh, v_shin)
    if float(np.linalg.norm(hinge)) < 1e-4:
        hinge = np.cross(pole_dir, dir_ha)
    x_hinge = _normalize(hinge, np.array([1.0, 0.0, 0.0]))
    if x_hinge[0] < 0.0:
        x_hinge = -x_hinge

    y_t = -v_thigh
    z_t = _normalize(np.cross(x_hinge, y_t), np.array([0.0, 0.0, 1.0]))
    x_t = _normalize(np.cross(y_t, z_t), np.array([1.0, 0.0, 0.0]))
    r_thigh = np.column_stack([x_t, y_t, z_t])

    y_s = -v_shin
    z_s = _normalize(np.cross(x_hinge, y_s), np.array([0.0, 0.0, 1.0]))
    x_s = _normalize(np.cross(y_s, z_s), np.array([1.0, 0.0, 0.0]))
    r_shin = np.column_stack([x_s, y_s, z_s])

    r_foot = R.from_euler("y", toe_out_deg, degrees=True).as_matrix()
    return r_thigh, r_shin, r_foot, p_knee


def run_video_mocap(
    video_path: str,
    out_json_path: str,
    model_path: str,
    target_fps: float = 0.0,
    max_frames: int = 0,
    foot_mode: str = "auto",
    debug_vis_path: str = "",
    num_aug: int = 0,
    max_dim: int = 0,
) -> dict:
    """
    foot_mode:
      - 'auto' (MẶC ĐỊNH): Tự động phân tích chuyển động nền (Optical Flow) + động học 2 chân theo tỷ lệ cơ thể:
            + Nếu là nhảy múa / vũ đạo / chạy bộ / đi bộ / đá / xoay người -> giữ nguyên 100% động tác chân, bước ngang, xoay người, lắc hông + bám sàn chân trụ
            + Nếu là đứng tại chỗ cố định (né đạn / ngồi xổm / vẫy tay tĩnh) -> khóa chặt 2 chân trên sàn (2-Bone IK)
            + Nếu camera đứng yên -> giữ nguyên 100% cú xoay người và dịch chuyển ngang/dọc thật của nhân vật
      - 'locked': Ép khóa chặt 2 chân cố định trên sàn
      - 'free_stabilized': Ép chân tự do + khóa hướng thân về trước
      - 'camera_raw': Giữ nguyên 100% góc xoay theo góc máy gốc của video
    """
    t_start = time.time()
    if not os.path.exists(video_path):
        raise FileNotFoundError(f"Không tìm thấy tệp video: {video_path}")

    foot_mode = str(foot_mode or "auto").strip().lower()
    if foot_mode not in ("auto", "locked", "free_stabilized", "camera_raw"):
        foot_mode = "auto"

    emit_progress(2, "Đang đọc thông tin khung hình video mẫu...")
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise RuntimeError(f"Không mở được tệp video: {video_path}")

    raw_fps = float(cap.get(cv2.CAP_PROP_FPS) or 24.0)
    if not math.isfinite(raw_fps) or raw_fps <= 1.0 or raw_fps > 120.0:
        raw_fps = 24.0
    orig_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 640)
    orig_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 360)

    all_raw_frames = []
    all_raw_pts_sec = []
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        pts_ms = float(cap.get(cv2.CAP_PROP_POS_MSEC) or 0.0)
        all_raw_frames.append(frame)
        all_raw_pts_sec.append(pts_ms / 1000.0)
    cap.release()

    if len(all_raw_frames) == 0:
        raise RuntimeError("Video mẫu không có khung hình hợp lệ nào.")

    actual_raw_count = len(all_raw_frames)

    # Dùng dấu thời gian PTS thật của từng khung hình (chuẩn xác 100% cho cả video VFR TikTok/Douyin/điện thoại!)
    # Chỉ fallback về idx / raw_fps khi container không có PTS hợp lệ hoặc không tăng đơn điệu.
    use_real_pts = False
    if actual_raw_count >= 2:
        pts_arr = np.array(all_raw_pts_sec, dtype=np.float64)
        pts_rel = pts_arr - pts_arr[0]
        diffs_pts = np.diff(pts_rel)
        span_pts = float(pts_rel[-1])
        est_cfr_dur = float(actual_raw_count - 1) / raw_fps
        if (
            np.all(np.isfinite(pts_rel))
            and span_pts > 0.2
            and float(np.mean(diffs_pts > 0.0)) >= 0.95
            and 0.4 * est_cfr_dur <= span_pts <= 2.5 * est_cfr_dur
        ):
            use_real_pts = True
            # Bảo đảm tăng đơn điệu tuyệt đối
            for k in range(1, actual_raw_count):
                if pts_rel[k] <= pts_rel[k - 1]:
                    pts_rel[k] = pts_rel[k - 1] + (1.0 / raw_fps)
            raw_timestamps = pts_rel
            avg_step = float(np.median(diffs_pts[diffs_pts > 0.0])) if np.any(diffs_pts > 0.0) else (1.0 / raw_fps)
            duration = max(0.3, min(180.0, round(float(raw_timestamps[-1]) + avg_step, 3)))
        else:
            raw_timestamps = np.arange(actual_raw_count, dtype=np.float64) / raw_fps
            duration = max(0.3, min(180.0, round(actual_raw_count / raw_fps, 3)))
    else:
        raw_timestamps = np.zeros(actual_raw_count, dtype=np.float64)
        duration = max(0.3, min(180.0, round(actual_raw_count / raw_fps, 3)))

    # Xác định phần cứng sớm để tối ưu mật độ khung hình & độ phân giải xử lý (kiểm chứng kernel CUDA thật trước khi dùng)
    device = select_compute_device()
    has_tensor_cores = False
    if device == "cuda":
        try:
            cc_major, _ = torch.cuda.get_device_capability(0)
            has_tensor_cores = cc_major >= 7
        except Exception:
            has_tensor_cores = False

    if max_frames <= 0:
        if has_tensor_cores:
            eff_max_frames = 540
        elif device == "cuda":
            eff_max_frames = 450
        else:
            eff_max_frames = 180
    else:
        eff_max_frames = max(12, min(900, int(max_frames)))

    if target_fps <= 0:
        if has_tensor_cores:
            if duration <= 12.0:
                eff_fps = min(raw_fps, 24.0)
            elif duration <= 25.0:
                eff_fps = min(raw_fps, 20.0)
            elif duration <= 40.0:
                eff_fps = min(raw_fps, 16.0)
            else:
                eff_fps = min(raw_fps, 12.0)
        elif device == "cuda":
            if duration <= 12.0:
                eff_fps = min(raw_fps, 20.0)
            elif duration <= 26.0:
                eff_fps = min(raw_fps, 18.0)
            elif duration <= 40.0:
                eff_fps = min(raw_fps, 14.0)
            else:
                eff_fps = min(raw_fps, 12.0)
        else:
            if duration <= 6.0:
                eff_fps = min(raw_fps, 12.0)
            elif duration <= 15.0:
                eff_fps = min(raw_fps, 10.0)
            else:
                eff_fps = min(raw_fps, 8.0)
    else:
        eff_fps = min(raw_fps, max(4.0, min(30.0, float(target_fps))))

    num_samples = int(round(duration * eff_fps)) + 1
    num_samples = max(6, min(eff_max_frames, actual_raw_count, num_samples))

    if use_real_pts and actual_raw_count >= 2:
        # Chọn mẫu đều theo THỜI GIAN THẬT (PTS) để giữ nhịp điệu & tốc độ chuẩn 1.0x kể cả khi video biến thiên FPS (VFR)
        target_ts = np.linspace(float(raw_timestamps[0]), float(raw_timestamps[-1]), num_samples)
        picked = np.searchsorted(raw_timestamps, target_ts, side="left")
        picked = np.clip(picked, 0, actual_raw_count - 1)
        # Chọn khung hình gần target_ts nhất (giữa picked và picked-1)
        prev_idx = np.maximum(0, picked - 1)
        choose_prev = np.abs(raw_timestamps[prev_idx] - target_ts) < np.abs(raw_timestamps[picked] - target_ts)
        picked = np.where(choose_prev, prev_idx, picked)
        sample_raw_indices = np.unique(picked.astype(int))
    else:
        sample_raw_indices = np.unique(np.round(np.linspace(0, actual_raw_count - 1, num_samples)).astype(int))

    sample_times = [round(float(raw_timestamps[int(idx)]), 3) for idx in sample_raw_indices]
    if len(sample_times) >= 2:
        sample_times[0] = 0.0
        # Giữ nguyên mốc thời gian thực của khung hình cuối thay vì kéo giãn sai tốc độ (chỉ kẹp <= duration)
        sample_times[-1] = round(min(duration, max(sample_times[-1], duration - (1.0 / raw_fps))), 3)

    if max_dim <= 0:
        # 640px chỉ sai lệch ~4.8mm so với 832px nhưng nhanh gấp đôi trên GPU GTX không có Tensor Core, cho phép nâng mật độ lên 18 FPS!
        target_max_dim = 768.0 if has_tensor_cores else (640.0 if device == "cuda" else 576.0)
    else:
        target_max_dim = float(max(320, min(1280, int(max_dim))))

    scale = min(1.0, target_max_dim / max(orig_w, orig_h))
    proc_w = max(160, int(round(orig_w * scale / 2.0) * 2))
    proc_h = max(120, int(round(orig_h * scale / 2.0) * 2))

    frames_rgb = []
    frames_bgr_proc = []
    for raw_idx in sample_raw_indices:
        bgr = all_raw_frames[int(raw_idx)]
        bgr_s = cv2.resize(bgr, (proc_w, proc_h), interpolation=cv2.INTER_AREA) if (proc_w != orig_w or proc_h != orig_h) else bgr
        frames_bgr_proc.append(bgr_s)
        frames_rgb.append(cv2.cvtColor(bgr_s, cv2.COLOR_BGR2RGB))
    del all_raw_frames

    # 2. Nạp mô hình NLF NeurIPS 2024 lên CUDA (hoặc CPU fallback)
    resolved_model = ensure_model(model_path)
    emit_progress(10, f"Đang nạp bộ phân tích 3D SMPL ({len(frames_rgb)} khung hình, {proc_w}x{proc_h})...", 0, len(frames_rgb))
    model = torch.jit.load(resolved_model, map_location=device).to(device).eval()

    n_frames = len(frames_rgb)
    # Nhận diện dày mỗi 2 khung hình + tự động quét bổ sung mọi khung trung gian khi nhân vật di chuyển / cúi / nhảy mạnh
    det_step = 1 if n_frames <= 90 else 2
    anchor_set = set(range(0, n_frames, det_step))
    anchor_set.add(0)
    anchor_set.add(n_frames - 1)
    anchor_indices = sorted(anchor_set)

    emit_progress(15, f"Đang theo dõi nhân vật chi tiết trên {n_frames} khung hình...", 0, n_frames)
    anchor_boxes_raw: dict[int, np.ndarray | None] = {}
    det_batch_size = 8
    prev_tracked_box = None

    def _run_detector_batch(indices_list: list[int], start_prev: np.ndarray | None) -> np.ndarray | None:
        cur_prev = start_prev
        for b_start in range(0, len(indices_list), det_batch_size):
            b_ids = indices_list[b_start : b_start + det_batch_size]
            valid_cnt = len(b_ids)
            # Đệm batch cuối lên đủ det_batch_size để TorchScript không biên dịch lại kernel CUDA vì thay đổi kích thước batch
            if device == "cuda" and valid_cnt < det_batch_size and len(indices_list) > det_batch_size:
                pad_ids = b_ids + [b_ids[-1]] * (det_batch_size - valid_cnt)
            else:
                pad_ids = b_ids
            t_imgs = torch.from_numpy(np.stack([frames_rgb[i] for i in pad_ids])).permute(0, 3, 1, 2).to(device)
            t_lin = t_imgs.to(dtype=torch.float16).mul_(1.0 / 255.0).pow_(2.2) if device == "cuda" else (t_imgs.float() / 255.0).pow(2.2)
            det_out = model.detector(t_lin, 0.12, 0.7, 20, None, None, False, False, None)
            for local_i in range(valid_cnt):
                f_idx = b_ids[local_i]
                raw_b = det_out[local_i].detach().cpu().numpy() if len(det_out[local_i]) > 0 else np.zeros((0, 5), dtype=np.float32)
                picked = select_primary_box(raw_b, cur_prev, proc_w, proc_h)
                anchor_boxes_raw[f_idx] = picked
                if picked is not None:
                    cur_prev = picked
            del t_imgs, t_lin, det_out
        return cur_prev

    with torch.inference_mode():
        prev_tracked_box = _run_detector_batch(anchor_indices, prev_tracked_box)

        # Quét bổ sung khung hình trung gian tại các đoạn nhảy / cúi / chuyển hướng nhanh (lệch box > 10%)
        if det_step > 1:
            gap_indices = []
            for a_pos in range(len(anchor_indices) - 1):
                a0, a1 = anchor_indices[a_pos], anchor_indices[a_pos + 1]
                if a1 - a0 <= 1:
                    continue
                b0 = anchor_boxes_raw.get(a0)
                b1 = anchor_boxes_raw.get(a1)
                need_fill = (b0 is None) != (b1 is None)
                if b0 is not None and b1 is not None:
                    c0x, c0y = float(b0[0] + 0.5 * b0[2]), float(b0[1] + 0.5 * b0[3])
                    c1x, c1y = float(b1[0] + 0.5 * b1[2]), float(b1[1] + 0.5 * b1[3])
                    ref_sz = max(20.0, 0.5 * (float(b0[2] + b0[3]) + float(b1[2] + b1[3])) * 0.5)
                    shift_ratio = math.hypot(c1x - c0x, c1y - c0y) / ref_sz
                    size_ratio = max(abs(float(b1[2] - b0[2])), abs(float(b1[3] - b0[3]))) / ref_sz
                    if shift_ratio > 0.10 or size_ratio > 0.14:
                        need_fill = True
                if need_fill:
                    for mid_i in range(a0 + 1, a1):
                        gap_indices.append(mid_i)
            if gap_indices:
                _run_detector_batch(gap_indices, prev_tracked_box)
                anchor_indices = sorted(set(anchor_indices).union(gap_indices))

    valid_anchors = [i for i in anchor_indices if anchor_boxes_raw.get(i) is not None]
    tracked_boxes = np.zeros((n_frames, 4), dtype=np.float32)
    if len(valid_anchors) == 0:
        tracked_boxes[:] = np.array([proc_w * 0.04, proc_h * 0.04, proc_w * 0.92, proc_h * 0.92], dtype=np.float32)
    else:
        for i in range(n_frames):
            if i in anchor_boxes_raw and anchor_boxes_raw[i] is not None:
                tracked_boxes[i] = anchor_boxes_raw[i]
            else:
                left_a = max([a for a in valid_anchors if a < i], default=None)
                right_a = min([a for a in valid_anchors if a > i], default=None)
                if left_a is not None and right_a is not None:
                    alpha = (i - left_a) / float(right_a - left_a)
                    interp = (1.0 - alpha) * anchor_boxes_raw[left_a] + alpha * anchor_boxes_raw[right_a]
                    if right_a - left_a >= 3:
                        bL, bR = anchor_boxes_raw[left_a], anchor_boxes_raw[right_a]
                        ux1 = min(bL[0], bR[0], interp[0])
                        uy1 = min(bL[1], bR[1], interp[1])
                        ux2 = max(bL[0] + bL[2], bR[0] + bR[2], interp[0] + interp[2])
                        uy2 = max(bL[1] + bL[3], bR[1] + bR[3], interp[1] + interp[3])
                        union_b = np.array([ux1, uy1, ux2 - ux1, uy2 - uy1], dtype=np.float32)
                        interp = 0.55 * interp + 0.45 * union_b
                    tracked_boxes[i] = interp
                elif left_a is not None:
                    tracked_boxes[i] = anchor_boxes_raw[left_a]
                else:
                    tracked_boxes[i] = anchor_boxes_raw[right_a]

        if n_frames >= 5:
            for c in range(4):
                tracked_boxes[:, c] = gaussian_filter1d(tracked_boxes[:, c], sigma=0.55, mode="nearest")

    padded_boxes = [clamp_and_pad_box(tracked_boxes[i], proc_w, proc_h, pad_ratio=0.15) for i in range(n_frames)]

    # 3. Trích xuất 24 khớp xoay SMPL 3D + tọa độ 3D chi tiết cao
    poses_all = np.zeros((n_frames, 24, 3), dtype=np.float64)
    joints3d_all = np.zeros((n_frames, 24, 3), dtype=np.float64)
    joints2d_all = np.zeros((n_frames, 24, 2), dtype=np.float64)

    if num_aug <= 0:
        if has_tensor_cores:
            eff_num_aug = 3 if n_frames <= 300 else 2
        elif device == "cuda":
            eff_num_aug = 2 if n_frames <= 80 else 1
        else:
            eff_num_aug = 1
    else:
        eff_num_aug = max(1, min(5, int(num_aug)))

    if device == "cuda":
        torch.cuda.empty_cache()

    est_batch_size = 8 if eff_num_aug >= 3 else (12 if eff_num_aug == 2 else 16)
    with torch.inference_mode():
        for b_start in range(0, n_frames, est_batch_size):
            b_end = min(n_frames, b_start + est_batch_size)
            valid_cnt = b_end - b_start
            pct = 22 + int((b_start / max(1, n_frames)) * 66)
            emit_progress(
                pct,
                f"Đang giải phẫu 3D SMPL chi tiết ({b_start}/{n_frames} khung hình, TTA x{eff_num_aug})...",
                b_start,
                n_frames,
            )
            batch_ids = list(range(b_start, b_end))
            # Giữ cố định kích thước batch cho TorchScript CUDA (tránh biên dịch lại mất thêm 10-20s ở batch cuối!)
            if device == "cuda" and valid_cnt < est_batch_size and n_frames > est_batch_size:
                batch_ids = batch_ids + [b_end - 1] * (est_batch_size - valid_cnt)
            t_imgs = torch.from_numpy(np.stack([frames_rgb[k] for k in batch_ids])).permute(0, 3, 1, 2).to(device)
            t_boxes = [torch.from_numpy(padded_boxes[k]).unsqueeze(0).to(device) for k in batch_ids]
            if device == "cuda":
                with torch.device("cuda"):
                    pred = model.estimate_smpl_batched(
                        t_imgs,
                        t_boxes,
                        num_aug=eff_num_aug,
                        internal_batch_size=est_batch_size,
                    )
                torch.cuda.synchronize()
            else:
                pred = model.estimate_smpl_batched(
                    t_imgs,
                    t_boxes,
                    num_aug=eff_num_aug,
                    internal_batch_size=est_batch_size,
                )

            for local_i in range(valid_cnt):
                g_i = b_start + local_i
                p_list = pred["pose"][local_i]
                j3_list = pred["joints3d"][local_i]
                j2_list = pred["joints2d"][local_i]
                if len(p_list) > 0:
                    poses_all[g_i] = p_list[0].detach().cpu().numpy().reshape(24, 3)
                    joints3d_all[g_i] = j3_list[0].detach().cpu().numpy()[:24]
                    joints2d_all[g_i] = j2_list[0].detach().cpu().numpy()[:24]

            del t_imgs, t_boxes, pred
        if device == "cuda":
            torch.cuda.empty_cache()

    emit_progress(89, "Đang phân tích tư thế, độ nghiêng máy quay và động học bước chân...", n_frames, n_frames)

    # 4. Đo chuyển động hậu cảnh & chiều dài xương giải phẫu thực tế (hỗ trợ cả trẻ em lẫn người lớn)
    bg_cam_info = estimate_background_camera_motion(frames_bgr_proc, padded_boxes, fov_deg=55.0)

    j3d_pc_all = np.zeros((n_frames, 24, 3), dtype=np.float64)
    hips_cam_mats = np.zeros((n_frames, 3, 3), dtype=np.float64)
    l_thighs, l_shins, hip_halfs = [], [], []
    for t_i in range(n_frames):
        j_pc = (CV_TO_PC @ joints3d_all[t_i].T).T / 1000.0
        j3d_pc_all[t_i] = j_pc
        hips_cam_mats[t_i] = CV_TO_PC @ R.from_rotvec(poses_all[t_i, 0]).as_matrix()
        l_thighs.append(0.5 * (float(np.linalg.norm(j_pc[4] - j_pc[1])) + float(np.linalg.norm(j_pc[5] - j_pc[2]))))
        l_shins.append(0.5 * (float(np.linalg.norm(j_pc[7] - j_pc[4])) + float(np.linalg.norm(j_pc[8] - j_pc[5]))))
        hip_halfs.append(0.5 * float(np.linalg.norm(j_pc[1] - j_pc[2])))

    l_thigh = float(np.clip(np.median(l_thighs), 0.18, 0.54))
    l_shin = float(np.clip(np.median(l_shins), 0.18, 0.54))
    hip_half_x = float(np.clip(np.median(hip_halfs), 0.055, 0.14))
    leg_len = l_thigh + l_shin
    ankle_h = float(np.clip(leg_len * 0.10, 0.05, 0.10))
    rest_hip_h = leg_len + ankle_h

    kin_info = classify_motion_kinematics(j3d_pc_all, hips_cam_mats, sample_times, bg_cam_info, leg_len_m=leg_len)

    if foot_mode == "auto":
        use_foot_lock = kin_info["use_foot_lock"]
        use_orbit_removal = kin_info["use_camera_orbit_removal"]
        resolved_mode = "locked" if use_foot_lock else ("free_stabilized" if use_orbit_removal else "camera_raw")
        motion_label = kin_info["motion_label"]
    elif foot_mode == "locked":
        use_foot_lock = True
        use_orbit_removal = bool(bg_cam_info["is_camera_moving"])
        resolved_mode = "locked"
        motion_label = "Khóa 2 chân bám sàn (Thủ công)"
    elif foot_mode == "free_stabilized":
        use_foot_lock = False
        use_orbit_removal = True
        resolved_mode = "free_stabilized"
        motion_label = "Chân tự do + Khóa hướng thân (Thủ công)"
    else:
        use_foot_lock = False
        use_orbit_removal = False
        resolved_mode = "camera_raw"
        motion_label = "Góc máy gốc video (Thủ công)"

    emit_progress(92, f"Đang dựng {n_frames} mốc Keyframe ({len(SMPL_JOINT_NAMES)} khớp) cho nhân vật 3D...", n_frames, n_frames)

    # 5. Căn chỉnh hệ quy chiếu thế giới + tự động cân bằng góc chúc máy quay tĩnh (không làm mất cú cúi/ngửa của vũ công)
    r_cam_level = np.eye(3, dtype=np.float64)
    if not use_orbit_removal and not bg_cam_info["is_camera_moving"] and n_frames >= 5:
        try:
            v_body = j3d_pc_all[:, 12, :] - 0.5 * (j3d_pc_all[:, 7, :] + j3d_pc_all[:, 8, :])
            y_thresh = float(np.percentile(v_body[:, 1], 50))
            upright_mask = v_body[:, 1] >= y_thresh
            if int(np.count_nonzero(upright_mask)) >= 3:
                pitches_deg = np.degrees(np.arctan2(v_body[upright_mask, 2], np.maximum(0.15, v_body[upright_mask, 1])))
                if float(np.std(pitches_deg)) <= 9.0:
                    med_pitch = float(np.clip(np.median(pitches_deg), -14.0, 14.0))
                    if abs(med_pitch) >= 2.0:
                        # Xoay nhẹ quanh trục +X để đưa trục thân đứng thẳng tự nhiên về +Y (bù độ chúc điện thoại quay)
                        r_cam_level = R.from_euler("x", -med_pitch, degrees=True).as_matrix()
        except Exception:
            r_cam_level = np.eye(3, dtype=np.float64)

    hips_world_mats = np.zeros((n_frames, 3, 3), dtype=np.float64)
    j_world_all = np.zeros((n_frames, 24, 3), dtype=np.float64)

    if use_orbit_removal:
        if use_foot_lock or foot_mode == "free_stabilized":
            raw_yaws = np.array(
                [math.atan2(float(hips_cam_mats[t][:, 0][2]), float(hips_cam_mats[t][:, 0][0])) for t in range(n_frames)],
                dtype=np.float64,
            )
            unwrapped_yaws = np.unwrap(raw_yaws)
            smooth_yaws = gaussian_filter1d(unwrapped_yaws, sigma=1.4, mode="nearest") if n_frames >= 5 else unwrapped_yaws
            for t_i in range(n_frames):
                r_unyaw = R.from_euler("y", smooth_yaws[t_i], degrees=False).as_matrix()
                r_h = r_unyaw @ hips_cam_mats[t_i]
                if use_foot_lock:
                    p_left_w = r_h[:, 0]
                    roll_rad = math.atan2(float(p_left_w[1]), max(1e-5, float(p_left_w[0])))
                    r_unroll = R.from_euler("z", -0.82 * roll_rad, degrees=False).as_matrix()
                    r_align = r_unroll @ r_unyaw
                else:
                    r_align = r_unyaw
                hips_world_mats[t_i] = r_align @ hips_cam_mats[t_i]
                mid_ank = 0.5 * (j3d_pc_all[t_i][7] + j3d_pc_all[t_i][8])
                j_world_all[t_i] = (r_align @ (j3d_pc_all[t_i] - mid_ank).T).T + np.array([0.0, ankle_h, 0.0])
        else:
            cam_yaw = bg_cam_info["cam_yaw_rad"]
            smooth_cam_yaw = gaussian_filter1d(cam_yaw, sigma=1.5, mode="nearest") if n_frames >= 5 else cam_yaw
            for t_i in range(n_frames):
                r_align = R.from_euler("y", -smooth_cam_yaw[t_i], degrees=False).as_matrix()
                hips_world_mats[t_i] = r_align @ hips_cam_mats[t_i]
                mid_ank = 0.5 * (j3d_pc_all[t_i][7] + j3d_pc_all[t_i][8])
                j_world_all[t_i] = (r_align @ (j3d_pc_all[t_i] - mid_ank).T).T + np.array([0.0, ankle_h, 0.0])
    else:
        for t_i in range(n_frames):
            hips_world_mats[t_i] = r_cam_level @ hips_cam_mats[t_i]
            mid_ank = 0.5 * (j3d_pc_all[t_i][7] + j3d_pc_all[t_i][8])
            j_world_all[t_i] = (r_cam_level @ (j3d_pc_all[t_i] - mid_ank).T).T + np.array([0.0, ankle_h, 0.0])

    # Làm mượt quaternion bảo toàn độ sắc nét cho Hips và toàn bộ thân trên (vận tốc góc đo theo độ/giây)
    joint_quats: dict[str, np.ndarray] = {}
    hips_q_raw = np.array([R.from_matrix(hips_world_mats[t]).as_quat() for t in range(n_frames)], dtype=np.float64)
    hips_q_smooth = smooth_quaternions(hips_q_raw, sigma=0.52, preserve_sharp=True, sample_times=sample_times)
    joint_quats["Hips"] = hips_q_smooth
    hips_mats_smooth = np.array([R.from_quat(hips_q_smooth[t]).as_matrix() for t in range(n_frames)], dtype=np.float64)

    # Khử hiện tượng cột sống chữ S giả (+43° / -67° / +65°) khi SMPL co tỷ lệ cho trẻ em hoặc tỷ lệ thân đặc biệt:
    # Dựng trực tiếp hệ trục lồng ngực thực tế từ tọa độ 3D (Hips->Neck & RightArm->LeftArm), phân bổ đều mượt
    # lên Spine/Spine1/Spine2 theo tỷ lệ giải phẫu (30%/35%/35%) VÀ bảo toàn 100% hướng 3D thế giới của Cổ & 2 Vai/Cánh tay!
    spine_clean_q = np.zeros((n_frames, 4), dtype=np.float64)
    spine1_clean_q = np.zeros((n_frames, 4), dtype=np.float64)
    spine2_clean_q = np.zeros((n_frames, 4), dtype=np.float64)
    neck_comp_q = np.zeros((n_frames, 4), dtype=np.float64)
    lsh_comp_q = np.zeros((n_frames, 4), dtype=np.float64)
    rsh_comp_q = np.zeros((n_frames, 4), dtype=np.float64)

    for t_i in range(n_frames):
        r_h_raw = hips_world_mats[t_i]
        r_sp_raw = R.from_rotvec(poses_all[t_i, 3]).as_matrix()
        r_sp1_raw = R.from_rotvec(poses_all[t_i, 6]).as_matrix()
        r_sp2_raw = R.from_rotvec(poses_all[t_i, 9]).as_matrix()
        r_chest_orig_w = r_h_raw @ r_sp_raw @ r_sp1_raw @ r_sp2_raw

        jw = j_world_all[t_i]
        v_up = jw[12] - jw[0]
        v_left = jw[16] - jw[17]
        n_up = float(np.linalg.norm(v_up))
        n_left = float(np.linalg.norm(v_left))
        r_chest_clean_w = None
        if n_up > 1e-4 and n_left > 1e-4:
            u_up = v_up / n_up
            u_left = v_left / n_left
            v_fwd = np.cross(u_left, u_up)
            n_fwd = float(np.linalg.norm(v_fwd))
            if n_fwd > 0.25:
                u_fwd = v_fwd / n_fwd
                u_left = np.cross(u_up, u_fwd)
                u_left = u_left / max(1e-8, float(np.linalg.norm(u_left)))
                r_chest_clean_w = np.column_stack([u_left, u_up, u_fwd])

        if r_chest_clean_w is None:
            r_chest_clean_w = r_chest_orig_w

        # Phân bổ đúng góc xoay tổng từ Hips -> Lồng ngực thật lên 3 đốt sống (coaxial => R(0.3rv)@R(0.35rv)@R(0.35rv) == R(rv))
        r_sp_total = hips_mats_smooth[t_i].T @ r_chest_clean_w
        rv_sp = R.from_matrix(r_sp_total).as_rotvec()
        spine_clean_q[t_i] = R.from_rotvec(0.30 * rv_sp).as_quat()
        spine1_clean_q[t_i] = R.from_rotvec(0.35 * rv_sp).as_quat()
        spine2_clean_q[t_i] = R.from_rotvec(0.35 * rv_sp).as_quat()

        # Giữ nguyên tuyệt đối hướng thế giới 3D của Cổ (12), Vai trái (13), Vai phải (14) -> cánh tay & đầu khớp từng độ!
        r_chest_clean_inv = r_chest_clean_w.T
        neck_comp_q[t_i] = R.from_matrix(r_chest_clean_inv @ (r_chest_orig_w @ R.from_rotvec(poses_all[t_i, 12]).as_matrix())).as_quat()
        lsh_comp_q[t_i] = R.from_matrix(r_chest_clean_inv @ (r_chest_orig_w @ R.from_rotvec(poses_all[t_i, 13]).as_matrix())).as_quat()
        rsh_comp_q[t_i] = R.from_matrix(r_chest_clean_inv @ (r_chest_orig_w @ R.from_rotvec(poses_all[t_i, 14]).as_matrix())).as_quat()

    joint_quats["Spine"] = smooth_quaternions(spine_clean_q, sigma=0.48, preserve_sharp=True, sample_times=sample_times)
    joint_quats["Spine1"] = smooth_quaternions(spine1_clean_q, sigma=0.48, preserve_sharp=True, sample_times=sample_times)
    joint_quats["Spine2"] = smooth_quaternions(spine2_clean_q, sigma=0.48, preserve_sharp=True, sample_times=sample_times)
    joint_quats["Neck"] = smooth_quaternions(neck_comp_q, sigma=0.45, preserve_sharp=True, sample_times=sample_times)
    joint_quats["LeftShoulder"] = smooth_quaternions(lsh_comp_q, sigma=0.42, preserve_sharp=True, sample_times=sample_times)
    joint_quats["RightShoulder"] = smooth_quaternions(rsh_comp_q, sigma=0.42, preserve_sharp=True, sample_times=sample_times)

    handled_joint_ids = {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14}
    upper_indices = [(j_idx, nm) for (j_idx, nm) in SMPL_JOINT_NAMES if j_idx not in handled_joint_ids]
    for j_idx, bone_name in upper_indices:
        raw_q = np.array([R.from_rotvec(poses_all[t, j_idx]).as_quat() for t in range(n_frames)], dtype=np.float64)
        sig = 0.36 if j_idx in (16, 17, 18, 19, 20, 21) else 0.44
        joint_quats[bone_name] = smooth_quaternions(raw_q, sigma=sig, preserve_sharp=True, sample_times=sample_times)

    # 6. Xử lý phần chân & quỹ đạo Hips (X, Y, Z) theo đúng bản chất vật lý của chuyển động
    hips_pos_delta = np.zeros((n_frames, 3), dtype=np.float64)
    max_foot_drift_mm = 0.0

    if use_foot_lock:
        stance_dx = float(np.median(np.abs(j_world_all[:, 7, 0] - j_world_all[:, 8, 0])))
        stance_half_x = float(np.clip(stance_dx * 0.5, leg_len * 0.14, leg_len * 0.34))
        stagger_z = float(np.clip(np.median(j_world_all[:, 7, 2] - j_world_all[:, 8, 2]) * 0.5, -leg_len * 0.14, leg_len * 0.14))

        l_ankle_fixed = np.array([+stance_half_x, ankle_h, +stagger_z], dtype=np.float64)
        r_ankle_fixed = np.array([-stance_half_x, ankle_h, -stagger_z], dtype=np.float64)

        raw_hips_p = j_world_all[:, 0, :].copy()
        if n_frames >= 5:
            for c in range(3):
                raw_hips_p[:, c] = gaussian_filter1d(raw_hips_p[:, c], sigma=1.1, mode="nearest")

        max_leg_reach = leg_len * 0.965
        mid_floor = 0.5 * (l_ankle_fixed + r_ankle_fixed)

        l_upleg_q = np.zeros((n_frames, 4), dtype=np.float64)
        l_leg_q = np.zeros((n_frames, 4), dtype=np.float64)
        l_foot_q = np.zeros((n_frames, 4), dtype=np.float64)
        r_upleg_q = np.zeros((n_frames, 4), dtype=np.float64)
        r_leg_q = np.zeros((n_frames, 4), dtype=np.float64)
        r_foot_q = np.zeros((n_frames, 4), dtype=np.float64)

        for t_i in range(n_frames):
            r_h = hips_mats_smooth[t_i]
            p_h = raw_hips_p[t_i].copy()
            p_h[0] = float(np.clip(p_h[0], -leg_len * 0.35, leg_len * 0.35))
            p_h[1] = float(np.clip(p_h[1], leg_len * 0.38, rest_hip_h - 0.015))
            p_h[2] = float(np.clip(p_h[2], -leg_len * 0.65, leg_len * 0.42))

            for _ in range(4):
                p_lh = p_h + r_h @ np.array([+hip_half_x, -0.02, 0.0])
                p_rh = p_h + r_h @ np.array([-hip_half_x, -0.02, 0.0])
                d_max = max(float(np.linalg.norm(p_lh - l_ankle_fixed)), float(np.linalg.norm(p_rh - r_ankle_fixed)))
                if d_max <= max_leg_reach:
                    break
                shrink = (max_leg_reach - 0.005) / max(1e-6, d_max)
                p_h = mid_floor + (p_h - mid_floor) * shrink

            hips_pos_delta[t_i] = np.array([p_h[0], p_h[1] - rest_hip_h, p_h[2]], dtype=np.float64)

            p_lh = p_h + r_h @ np.array([+hip_half_x, -0.02, 0.0])
            p_rh = p_h + r_h @ np.array([-hip_half_x, -0.02, 0.0])

            lk_raw = j_world_all[t_i, 4] - 0.5 * (j_world_all[t_i, 1] + j_world_all[t_i, 7])
            rk_raw = j_world_all[t_i, 5] - 0.5 * (j_world_all[t_i, 2] + j_world_all[t_i, 8])
            l_pole = _normalize(np.array([0.28, 0.12, 1.0]) + 0.35 * _normalize(lk_raw, np.array([0.2, 0.0, 1.0])), np.array([0.25, 0.0, 1.0]))
            r_pole = _normalize(np.array([-0.28, 0.12, 1.0]) + 0.35 * _normalize(rk_raw, np.array([-0.2, 0.0, 1.0])), np.array([-0.25, 0.0, 1.0]))
            if l_pole[2] < 0.25:
                l_pole = _normalize(np.array([0.25, 0.10, 0.96]), np.array([0.25, 0.0, 1.0]))
            if r_pole[2] < 0.25:
                r_pole = _normalize(np.array([-0.25, 0.10, 0.96]), np.array([-0.25, 0.0, 1.0]))

            r_lt_w, r_ls_w, r_lf_w, _ = solve_two_bone_leg_ik(p_lh, l_ankle_fixed, l_thigh, l_shin, l_pole, +10.0)
            r_rt_w, r_rs_w, r_rf_w, _ = solve_two_bone_leg_ik(p_rh, r_ankle_fixed, l_thigh, l_shin, r_pole, -10.0)

            fk_la = p_lh + r_lt_w @ np.array([0.0, -l_thigh, 0.0]) + r_ls_w @ np.array([0.0, -l_shin, 0.0])
            fk_ra = p_rh + r_rt_w @ np.array([0.0, -l_thigh, 0.0]) + r_rs_w @ np.array([0.0, -l_shin, 0.0])
            drift = max(float(np.linalg.norm(fk_la - l_ankle_fixed)), float(np.linalg.norm(fk_ra - r_ankle_fixed))) * 1000.0
            if drift > max_foot_drift_mm:
                max_foot_drift_mm = drift

            l_upleg_q[t_i] = R.from_matrix(r_h.T @ r_lt_w).as_quat()
            l_leg_q[t_i] = R.from_matrix(r_lt_w.T @ r_ls_w).as_quat()
            l_foot_q[t_i] = R.from_matrix(r_ls_w.T @ r_lf_w).as_quat()

            r_upleg_q[t_i] = R.from_matrix(r_h.T @ r_rt_w).as_quat()
            r_leg_q[t_i] = R.from_matrix(r_rt_w.T @ r_rs_w).as_quat()
            r_foot_q[t_i] = R.from_matrix(r_rs_w.T @ r_rf_w).as_quat()

        ident_q = np.tile(np.array([0.0, 0.0, 0.0, 1.0], dtype=np.float64), (n_frames, 1))
        joint_quats["LeftUpLeg"] = smooth_quaternions(l_upleg_q, sigma=0.0, preserve_sharp=False)
        joint_quats["LeftLeg"] = smooth_quaternions(l_leg_q, sigma=0.0, preserve_sharp=False)
        joint_quats["LeftFoot"] = smooth_quaternions(l_foot_q, sigma=0.0, preserve_sharp=False)
        joint_quats["LeftToeBase"] = ident_q.copy()
        joint_quats["RightUpLeg"] = smooth_quaternions(r_upleg_q, sigma=0.0, preserve_sharp=False)
        joint_quats["RightLeg"] = smooth_quaternions(r_leg_q, sigma=0.0, preserve_sharp=False)
        joint_quats["RightFoot"] = smooth_quaternions(r_foot_q, sigma=0.0, preserve_sharp=False)
        joint_quats["RightToeBase"] = ident_q.copy()
    else:
        for j_idx, bone_name in [
            (1, "LeftUpLeg"), (4, "LeftLeg"), (7, "LeftFoot"), (10, "LeftToeBase"),
            (2, "RightUpLeg"), (5, "RightLeg"), (8, "RightFoot"), (11, "RightToeBase"),
        ]:
            raw_q = np.array([R.from_rotvec(poses_all[t, j_idx]).as_quat() for t in range(n_frames)], dtype=np.float64)
            sig = 0.36 if j_idx in (7, 8, 10, 11) else 0.42
            joint_quats[bone_name] = smooth_quaternions(raw_q, sigma=sig, preserve_sharp=True, sample_times=sample_times)

        # Độ cao hông Y chính xác theo mặt sàn thực + độ bật nhảy
        hips_above_lowest_foot = np.zeros(n_frames, dtype=np.float64)
        lowest_foot_cam_y = np.zeros(n_frames, dtype=np.float64)
        root_leveled = np.zeros((n_frames, 3), dtype=np.float64)
        for t_i in range(n_frames):
            jw = j_world_all[t_i]
            lowest_foot_y = float(min(jw[7, 1], jw[8, 1], jw[10, 1], jw[11, 1]))
            hips_above_lowest_foot[t_i] = float(jw[0, 1]) - lowest_foot_y
            j_lvl = (r_cam_level @ j3d_pc_all[t_i].T).T
            lowest_foot_cam_y[t_i] = float(min(j_lvl[7, 1], j_lvl[8, 1], j_lvl[10, 1], j_lvl[11, 1]))
            root_leveled[t_i] = j_lvl[0]

        flight_lift = np.zeros(n_frames, dtype=np.float64)
        if not bg_cam_info["is_camera_moving"] and n_frames >= 5:
            ground_y_ref = float(np.percentile(lowest_foot_cam_y, 12))
            raw_lift = np.maximum(0.0, lowest_foot_cam_y - ground_y_ref - (0.06 * leg_len))
            flight_lift = np.clip(raw_lift, 0.0, 1.05 * leg_len)

        pos_y = (hips_above_lowest_foot - rest_hip_h) + flight_lift
        if n_frames >= 5:
            pos_y = gaussian_filter1d(pos_y, sigma=0.42, mode="nearest")
        pos_y = np.clip(pos_y, -0.85 * leg_len, 1.05 * leg_len)

        # Bảo toàn quỹ đạo lắc hông & bước ngang/tiến-lùi (X, Z) khi camera đứng yên!
        pos_x = np.zeros(n_frames, dtype=np.float64)
        pos_z = np.zeros(n_frames, dtype=np.float64)
        if not bg_cam_info["is_camera_moving"] and not use_orbit_removal and n_frames >= 3:
            raw_dx = root_leveled[:, 0] - root_leveled[0, 0]
            raw_dz = root_leveled[:, 2] - root_leveled[0, 2]
            if n_frames >= 7:
                raw_dx = median_filter(raw_dx, size=3, mode="nearest")
                raw_dz = median_filter(raw_dz, size=5, mode="nearest")
            if n_frames >= 5:
                pos_x = gaussian_filter1d(raw_dx, sigma=0.48, mode="nearest")
                pos_z = gaussian_filter1d(raw_dz, sigma=0.90, mode="nearest")
            else:
                pos_x = raw_dx
                pos_z = raw_dz
            pos_x = np.clip(pos_x - pos_x[0], -2.5 * leg_len, 2.5 * leg_len)
            pos_z = np.clip(pos_z - pos_z[0], -2.0 * leg_len, 2.0 * leg_len)

        for t_i in range(n_frames):
            hips_pos_delta[t_i] = np.array([pos_x[t_i], pos_y[t_i], pos_z[t_i]], dtype=np.float64)

    # 7. Xuất mảng keyframes chuẩn SontinhSceneService (poseSpace = 'tpose', Euler extrinsic 'xyz')
    keyframes = []
    for _, bone_name in SMPL_JOINT_NAMES:
        q_seq = joint_quats[bone_name]
        for t_i in range(n_frames):
            ex, ey, ez = R.from_quat(q_seq[t_i]).as_euler("xyz", degrees=True)
            kf = {
                "time": sample_times[t_i],
                "boneName": bone_name,
                "rot": {
                    "x": round(float(ex), 2),
                    "y": round(float(ey), 2),
                    "z": round(float(ez), 2),
                },
            }
            if bone_name == "Hips":
                kf["pos"] = {
                    "x": round(float(hips_pos_delta[t_i, 0]), 4),
                    "y": round(float(hips_pos_delta[t_i, 1]), 4),
                    "z": round(float(hips_pos_delta[t_i, 2]), 4),
                }
            keyframes.append(kf)

    if debug_vis_path:
        vis_indices = [int(round(i * (n_frames - 1) / 7)) for i in range(min(8, n_frames))]
        tiles = []
        for idx in vis_indices:
            vis = frames_bgr_proc[idx].copy()
            j2d = joints2d_all[idx]
            for a, c in SMPL_EDGES:
                p1 = (int(round(j2d[a, 0])), int(round(j2d[a, 1])))
                p2 = (int(round(j2d[c, 0])), int(round(j2d[c, 1])))
                col = (0, 255, 120) if a in (1, 4, 7, 13, 16, 18, 20) else ((255, 180, 0) if a in (2, 5, 8, 14, 17, 19, 21) else (0, 220, 255))
                cv2.line(vis, p1, p2, col, 2, cv2.LINE_AA)
            cv2.putText(
                vis,
                f"t={sample_times[idx]:.2f}s [{resolved_mode}]",
                (8, 22),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.52,
                (0, 255, 255),
                2,
            )
            tiles.append(cv2.resize(vis, (400, 225)))
        if len(tiles) >= 8:
            grid = np.vstack([np.hstack(tiles[:4]), np.hstack(tiles[4:8])])
            cv2.imwrite(debug_vis_path, grid)

    elapsed = round(time.time() - t_start, 2)
    result = {
        "success": True,
        "engine": "nlf-smpl-3d-adaptive",
        "device": device,
        "duration": round(float(duration), 3),
        "rawFps": round(float(raw_fps), 3),
        "sampledFps": round(float(n_frames / max(0.1, duration)), 2),
        "frameCount": int(n_frames),
        "numAug": int(eff_num_aug),
        "procSize": f"{proc_w}x{proc_h}",
        "detectedAnchorFrames": len(valid_anchors),
        "totalAnchorFrames": len(anchor_indices),
        "requestedFootMode": foot_mode,
        "footMode": resolved_mode,
        "footLock": bool(use_foot_lock),
        "detectedMotionType": kin_info["motion_type"],
        "detectedMotionLabel": motion_label,
        "cameraPanDeg": bg_cam_info["total_pan_deg"],
        "cameraMoving": bg_cam_info["is_camera_moving"],
        "strideRangeM": kin_info["stride_range_m"],
        "footLiftP95M": kin_info["foot_lift_p95_m"],
        "sourceLegLength": round(float(l_thigh + l_shin), 4),
        "maxFootDriftMm": round(float(max_foot_drift_mm), 3),
        "poseSpace": "tpose",
        "boneCount": len(SMPL_JOINT_NAMES),
        "keyframeCount": len(keyframes),
        "elapsedSec": elapsed,
        "keyframes": keyframes,
    }

    Path(out_json_path).parent.mkdir(parents=True, exist_ok=True)
    with open(out_json_path, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False)

    emit_progress(100, f"Hoàn tất tạo chuyển động từ video ({n_frames} khung hình)!", n_frames, n_frames)
    return result


def run_image_pose(
    image_path: str,
    out_json_path: str,
    model_path: str,
    debug_vis_path: str = "",
) -> dict:
    """
    Trích xuất CHÍNH XÁC tư thế 3D toàn thân (20 khớp SMPL chuẩn Canonical T-Pose) từ một ảnh tham chiếu duy nhất
    bằng mô hình NLF NeurIPS 2024 (test-time augmentation num_aug=5).
    Giữ nguyên 100% góc nghiêng thân, bay/té ngã/nhào tới, quay người, góc tay/chân như trong ảnh tham chiếu.
    """
    t_start = time.time()
    if not os.path.exists(image_path):
        raise FileNotFoundError(f"Không tìm thấy tệp ảnh tham chiếu: {image_path}")

    emit_progress(5, "Đang đọc ảnh mẫu tư thế...")
    raw_bgr = cv2.imread(image_path, cv2.IMREAD_COLOR)
    if raw_bgr is None or raw_bgr.size == 0:
        raise RuntimeError(f"Không giải mã được tệp ảnh tham chiếu: {image_path}")

    orig_h, orig_w = raw_bgr.shape[:2]
    scale = min(1.0, 768.0 / max(orig_w, orig_h))
    proc_w = max(128, int(round(orig_w * scale / 2.0) * 2))
    proc_h = max(128, int(round(orig_h * scale / 2.0) * 2))
    bgr = cv2.resize(raw_bgr, (proc_w, proc_h), interpolation=cv2.INTER_AREA) if (proc_w != orig_w or proc_h != orig_h) else raw_bgr

    # Thêm viền đệm 18% (replicate) để phát hiện và ước lượng chính xác cả các ảnh nhân vật sát mép / đang bay ngang
    pad_x = max(16, int(round(proc_w * 0.18 / 2.0) * 2))
    pad_y = max(16, int(round(proc_h * 0.18 / 2.0) * 2))
    bgr_pad = cv2.copyMakeBorder(bgr, pad_y, pad_y, pad_x, pad_x, cv2.BORDER_REPLICATE)
    rgb_pad = cv2.cvtColor(bgr_pad, cv2.COLOR_BGR2RGB)
    ph, pw = rgb_pad.shape[:2]

    resolved_model = ensure_model(model_path)
    device = select_compute_device()
    emit_progress(20, "Đang nạp bộ phân tích tư thế 3D SMPL...")
    model = torch.jit.load(resolved_model, map_location=device).to(device).eval()

    emit_progress(45, "Đang nhận diện nhân vật trong ảnh tham chiếu...")
    detected_box = None
    with torch.inference_mode():
        t_img = torch.from_numpy(rgb_pad).unsqueeze(0).permute(0, 3, 1, 2).to(device)
        t_lin = t_img.to(dtype=torch.float16).mul_(1.0 / 255.0).pow_(2.2) if device == "cuda" else (t_img.float() / 255.0).pow(2.2)

        for thresh in (0.14, 0.06):
            det_out = model.detector(t_lin, thresh, 0.7, 20, None, None, False, False, None)
            raw_b = det_out[0].detach().cpu().numpy() if len(det_out[0]) > 0 else np.zeros((0, 5), dtype=np.float32)
            picked = select_primary_box(raw_b, None, pw, ph)
            if picked is not None:
                detected_box = picked
                break

        if detected_box is not None:
            box_for_est = clamp_and_pad_box(detected_box, pw, ph, pad_ratio=0.14)
        else:
            # Fallback: lấy đúng vùng ảnh gốc nằm giữa khung đã pad
            box_for_est = np.array([float(pad_x), float(pad_y), float(proc_w), float(proc_h)], dtype=np.float32)

        emit_progress(68, "Đang trích xuất góc xoay 3D của 20 khớp xương từ ảnh...")
        t_boxes = [torch.from_numpy(box_for_est).unsqueeze(0).to(device)]
        if device == "cuda":
            with torch.device("cuda"):
                pred = model.estimate_smpl_batched(t_img, t_boxes, num_aug=5, internal_batch_size=1)
            torch.cuda.synchronize()
        else:
            pred = model.estimate_smpl_batched(t_img, t_boxes, num_aug=5, internal_batch_size=1)

        p_list = pred["pose"][0]
        j3_list = pred["joints3d"][0]
        j2_list = pred["joints2d"][0]
        if len(p_list) == 0 or len(j3_list) == 0:
            raise RuntimeError("Không trích xuất được khung xương 3D từ ảnh tham chiếu.")

        pose_rv = p_list[0].detach().cpu().numpy().reshape(24, 3).astype(np.float64)
        joints3d = j3_list[0].detach().cpu().numpy()[:24].astype(np.float64)
        joints2d = j2_list[0].detach().cpu().numpy()[:24].astype(np.float64)

        del t_img, t_lin, t_boxes, pred
        if device == "cuda":
            torch.cuda.empty_cache()

    if float(np.linalg.norm(joints3d)) < 1e-3:
        raise RuntimeError("Dữ liệu tọa độ 3D trả về trống.")

    emit_progress(88, "Đang chuyển đổi sang hệ trục khớp xương 3D...")
    j_pc = (CV_TO_PC @ joints3d.T).T / 1000.0
    hips_mat = CV_TO_PC @ R.from_rotvec(pose_rv[0]).as_matrix()

    l_thigh = 0.5 * (float(np.linalg.norm(j_pc[4] - j_pc[1])) + float(np.linalg.norm(j_pc[5] - j_pc[2])))
    l_shin = 0.5 * (float(np.linalg.norm(j_pc[7] - j_pc[4])) + float(np.linalg.norm(j_pc[8] - j_pc[5])))
    l_thigh = float(np.clip(l_thigh, 0.34, 0.50))
    l_shin = float(np.clip(l_shin, 0.34, 0.50))
    ankle_h = 0.085
    rest_hip_h = l_thigh + l_shin + ankle_h

    # Tính độ cao hông (Hips.pos.y) sao cho điểm thấp nhất toàn thân (chân/tay/gối/đầu) luôn tựa sát sàn Y >= 0, không lún sàn
    lowest_body_y = float(np.min(j_pc[:, 1]))
    hips_above_lowest = float(j_pc[0, 1]) - lowest_body_y
    hips_pos_y = float(np.clip((hips_above_lowest + 0.05) - rest_hip_h, -0.82, 0.50))

    bones = []
    for j_idx, bone_name in SMPL_JOINT_NAMES:
        if j_idx == 0:
            ex, ey, ez = R.from_matrix(hips_mat).as_euler("xyz", degrees=True)
            bones.append({
                "boneName": bone_name,
                "rot": {
                    "x": round(float(ex), 2),
                    "y": round(float(ey), 2),
                    "z": round(float(ez), 2),
                },
                "pos": {
                    "x": 0.0,
                    "y": round(float(hips_pos_y), 4),
                    "z": 0.0,
                },
            })
        else:
            ex, ey, ez = R.from_rotvec(pose_rv[j_idx]).as_euler("xyz", degrees=True)
            bones.append({
                "boneName": bone_name,
                "rot": {
                    "x": round(float(ex), 2),
                    "y": round(float(ey), 2),
                    "z": round(float(ez), 2),
                },
            })

    if debug_vis_path:
        vis = bgr_pad.copy()
        for a, c in SMPL_EDGES:
            p1 = (int(round(joints2d[a, 0])), int(round(joints2d[a, 1])))
            p2 = (int(round(joints2d[c, 0])), int(round(joints2d[c, 1])))
            col = (0, 255, 120) if a in (1, 4, 7, 13, 16, 18, 20) else ((255, 180, 0) if a in (2, 5, 8, 14, 17, 19, 21) else (0, 220, 255))
            cv2.line(vis, p1, p2, col, 2, cv2.LINE_AA)
        cv2.imwrite(debug_vis_path, vis)

    elapsed = round(time.time() - t_start, 2)
    result = {
        "success": True,
        "engine": "nlf-smpl-3d-image",
        "device": device,
        "detectedPerson": detected_box is not None,
        "poseSpace": "tpose",
        "sourceLegLength": round(float(l_thigh + l_shin), 4),
        "boneCount": len(bones),
        "elapsedSec": elapsed,
        "bones": bones,
    }

    Path(out_json_path).parent.mkdir(parents=True, exist_ok=True)
    with open(out_json_path, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False)

    emit_progress(100, f"Hoàn tất trích xuất tư thế 3D ({len(bones)} khớp xương)!", 1, 1)
    return result


def main():
    parser = argparse.ArgumentParser(description="AI.Type Adaptive 3D Video/Image Motion & Pose Capture (NLF SMPL)")
    parser.add_argument("--video", default="", help="Đường dẫn tệp video mẫu")
    parser.add_argument("--image", default="", help="Đường dẫn tệp ảnh mẫu tư thế đơn")
    parser.add_argument("--out", required=True, help="Đường dẫn tệp JSON đầu ra")
    parser.add_argument("--model", default="", help="Đường dẫn tệp TorchScript NLF")
    parser.add_argument("--fps", type=float, default=0.0, help="Tần suất lấy mẫu khung hình (0 = tự động)")
    parser.add_argument("--max-frames", type=int, default=0, help="Số khung hình lấy mẫu tối đa (0 = tự động)")
    parser.add_argument("--num-aug", type=int, default=0, help="Số lượt TTA tăng cường độ chính xác khớp (0 = tự động, 1..5)")
    parser.add_argument("--max-dim", type=int, default=0, help="Độ phân giải cạnh dài xử lý tối đa (0 = tự động)")
    parser.add_argument("--foot-mode", default="", help="auto | locked | free_stabilized | camera_raw")
    parser.add_argument("--stabilize-yaw", type=int, default=0, help="Tương thích ngược")
    parser.add_argument("--debug-vis", default="", help="Đường dẫn ảnh kiểm chứng tùy chọn")
    args = parser.parse_args()

    if not args.video and not args.image:
        print(json.dumps({"type": "error", "error": "Cần cung cấp --video hoặc --image"}, ensure_ascii=False), flush=True)
        sys.exit(1)

    _base_dir = Path(__file__).resolve().parent.parent if ("__file__" in globals() and not str(__file__).startswith("<")) else Path.cwd()
    default_model = str(_base_dir / "mocap-env" / "models" / "nlf_l_multi_0.3.2.torchscript")
    model_path = args.model.strip() if args.model else default_model
    foot_mode = args.foot_mode.strip() if args.foot_mode else ("free_stabilized" if args.stabilize_yaw else "auto")

    try:
        if args.image:
            res = run_image_pose(
                image_path=args.image,
                out_json_path=args.out,
                model_path=model_path,
                debug_vis_path=args.debug_vis,
            )
            print(
                json.dumps(
                    {
                        "type": "done",
                        "engine": res["engine"],
                        "boneCount": res["boneCount"],
                        "detectedPerson": res["detectedPerson"],
                        "elapsedSec": res["elapsedSec"],
                    },
                    ensure_ascii=False,
                ),
                flush=True,
            )
            return

        res = run_video_mocap(
            video_path=args.video,
            out_json_path=args.out,
            model_path=model_path,
            target_fps=args.fps,
            max_frames=args.max_frames,
            foot_mode=foot_mode,
            debug_vis_path=args.debug_vis,
            num_aug=args.num_aug,
            max_dim=args.max_dim,
        )
        print(
            json.dumps(
                {
                    "type": "done",
                    "duration": res["duration"],
                    "frameCount": res["frameCount"],
                    "keyframeCount": res["keyframeCount"],
                    "footMode": res["footMode"],
                    "detectedMotionType": res["detectedMotionType"],
                    "detectedMotionLabel": res["detectedMotionLabel"],
                    "cameraPanDeg": res["cameraPanDeg"],
                    "strideRangeM": res["strideRangeM"],
                    "maxFootDriftMm": res["maxFootDriftMm"],
                    "elapsedSec": res["elapsedSec"],
                    "device": res["device"],
                },
                ensure_ascii=False,
            ),
            flush=True,
        )
    except Exception as exc:
        print(json.dumps({"type": "error", "error": str(exc)}, ensure_ascii=False), file=sys.stderr, flush=True)
        sys.exit(1)


if __name__ == "__main__":
    main()
