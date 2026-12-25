# ==============================================================================
# Google Colab GPU Worker Server for MinerU, FAISS & OmniVoice TTS (ai.type)
# ==============================================================================

import base64
import gc
import os
import shutil
import sys
import json
import subprocess
import time
import re
import threading
from typing import Optional, Dict, Any, List

from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import JSONResponse, FileResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import uvicorn

# 1. Tai cloudflared neu chua co
try:
    if subprocess.run("which cloudflared", shell=True, capture_output=True).returncode != 0:
        print("[Colab Setup] Dang tai Cloudflare Tunnel binary...")
        subprocess.run("curl -fsSL https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o /usr/local/bin/cloudflared && chmod +x /usr/local/bin/cloudflared", shell=True)
except Exception as e:
    print(f"[Colab Setup] Canh bao cloudflared: {e}")

# 2. Cai dat cac thu vien can thiet
for pkg, pip_name in [
    ("fitz", "pymupdf"),
    ("pypdf", "pypdf"),
    ("faiss", "faiss-gpu"),
    ("sentence_transformers", "sentence-transformers"),
    ("soundfile", "soundfile"),
    ("torchaudio", "torchaudio")
]:
    try:
        __import__(pkg)
    except ImportError:
        print(f"[Colab Setup] Dang cai dat {pip_name}...")
        try:
            subprocess.run([sys.executable, "-m", "pip", "install", "-q", pip_name], check=True)
        except Exception as pe:
            print(f"[Colab Setup] Loi cai dat {pip_name}: {pe}")

# Cai dat omnivoice
try:
    __import__("omnivoice")
except ImportError:
    print("[Colab Setup] Dang cai dat omnivoice...")
    try:
        subprocess.run([sys.executable, "-m", "pip", "install", "-q", "omnivoice"], check=True)
    except Exception:
        try:
            subprocess.run([sys.executable, "-m", "pip", "install", "-q", "git+https://github.com/k2-fsa/OmniVoice.git"], check=True)
        except Exception as oe:
            print(f"[Colab Setup] Canh bao cai dat omnivoice: {oe}")

# 3. Thu muc lam viec cho OmniVoice TTS & 3D Video MoCap (NLF SMPL GPU)
VOICES_DIR = "/content/voices"
OUTPUT_DIR = "/content/tts_output"
MOCAP_WORK_DIR = "/tmp/mocap_work"
MOCAP_MODELS_DIR = "/content/mocap_models"
PROP3D_WORK_DIR = "/tmp/prop3d_work"
WAN_ANIMATE_WORK_DIR = "/tmp/wan_animate_work"
WAN_ANIMATE_CACHE_DIR = "/content/wan_animate_cache"
os.makedirs(VOICES_DIR, exist_ok=True)
os.makedirs(OUTPUT_DIR, exist_ok=True)
os.makedirs(MOCAP_WORK_DIR, exist_ok=True)
os.makedirs(MOCAP_MODELS_DIR, exist_ok=True)
os.makedirs(PROP3D_WORK_DIR, exist_ok=True)
os.makedirs(WAN_ANIMATE_WORK_DIR, exist_ok=True)
os.makedirs(WAN_ANIMATE_CACHE_DIR, exist_ok=True)

# 4. Khoi tao FastAPI App
app = FastAPI(title="MinerU, FAISS, OmniVoice & 3D MoCap Colab GPU Server")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

def get_gpu_memory_info():
    try:
        raw = subprocess.getoutput(
            "nvidia-smi --query-gpu=name,memory.total,memory.used,memory.free,utilization.gpu --format=csv,noheader,nounits"
        )
        if "command not found" not in raw and raw.strip():
            first_line = raw.strip().splitlines()[0]
            parts = [p.strip() for p in first_line.split(",")]
            if len(parts) >= 5:
                name = parts[0]
                total_mb = int(float(parts[1]))
                used_mb = int(float(parts[2]))
                free_mb = int(float(parts[3]))
                util_pct = int(float(parts[4]))
                return {
                    "name": name,
                    "memory_total_mb": total_mb,
                    "memory_used_mb": used_mb,
                    "memory_free_mb": free_mb,
                    "utilization_pct": util_pct,
                    "raw": f"{name}, {total_mb} MiB, {used_mb} MiB",
                }
    except Exception:
        pass
    return {
        "name": "CPU Mode",
        "memory_total_mb": 0,
        "memory_used_mb": 0,
        "memory_free_mb": 0,
        "utilization_pct": 0,
        "raw": "CPU Mode",
    }


def get_device_info():
    return get_gpu_memory_info()["raw"]


def clear_cuda_cache():
    gc.collect()
    try:
        import torch
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
            if hasattr(torch.cuda, "ipc_collect"):
                torch.cuda.ipc_collect()
    except Exception:
        pass


omnivoice_model = None
omnivoice_lock = threading.Lock()
embed_model_cache = None
embed_model_lock = threading.Lock()
gpu_task_lock = threading.Lock()
active_gpu_task: Dict[str, Any] = {"model_id": None, "task_id": None}

tasks_db: Dict[str, Dict[str, Any]] = {}
mocap_procs: Dict[str, subprocess.Popen] = {}
mocap_procs_lock = threading.Lock()
mocap_deps_ready = False
mocap_deps_lock = threading.Lock()

MODEL_CATALOG = [
    {
        "id": "omnivoice",
        "name": "OmniVoice TTS",
        "description": "Tạo giọng đọc AI tiếng Việt & nhân bản giọng trên GPU",
        "persistent_vram": True,
    },
    {
        "id": "mocap_3d",
        "name": "3D MoCap SMPL",
        "description": "Trích xuất chuyển động 3D SMPL (NLF Tensor Core)",
        "persistent_vram": False,
    },
    {
        "id": "prop_3d",
        "name": "AI Dựng Đối Tượng 3D GLB",
        "description": "Dựng mô hình đối tượng 3D .glb từ ảnh hoặc video tham chiếu (Depth-Anything + Visual Hull)",
        "persistent_vram": False,
    },
    {
        "id": "wan_animate",
        "name": "Wan 2.2 Animate",
        "description": "Đắp da thịt nhân vật 1:1 theo khung xương DWPose",
        "persistent_vram": False,
    },
    {
        "id": "mineru_faiss",
        "name": "MinerU PDF & FAISS",
        "description": "Phân tích tài liệu PDF & lập chỉ mục Vector Embeddings",
        "persistent_vram": True,
    },
]

model_registry_lock = threading.Lock()
model_runtime_state: Dict[str, Dict[str, Any]] = {
    item["id"]: {
        "status": "stopped",
        "active_tasks": 0,
        "detail": "Chưa nạp vào VRAM · Tự nạp khi có yêu cầu",
        "error": "",
        "last_updated": int(time.time()),
    }
    for item in MODEL_CATALOG
}


def _set_model_state(model_id: str, status: Optional[str] = None, detail: Optional[str] = None, error: Optional[str] = None, active_delta: int = 0):
    with model_registry_lock:
        st = model_runtime_state.get(model_id)
        if not st:
            return
        if active_delta != 0:
            st["active_tasks"] = max(0, int(st.get("active_tasks", 0)) + active_delta)
        if status is not None:
            st["status"] = status
        if detail is not None:
            st["detail"] = detail
        if error is not None:
            st["error"] = error
        st["last_updated"] = int(time.time())


def _kill_procs_by_prefix(prefix: str) -> int:
    killed = 0
    to_kill = []
    with mocap_procs_lock:
        for tid in list(mocap_procs.keys()):
            if tid.startswith(prefix):
                proc = mocap_procs.pop(tid, None)
                if proc is not None:
                    to_kill.append((tid, proc))
    for tid, proc in to_kill:
        if tid in tasks_db and tasks_db[tid].get("status") in ("pending", "processing"):
            tasks_db[tid]["status"] = "cancelled"
            tasks_db[tid]["stage"] = "Đã dừng theo lệnh quản lý Model."
        try:
            proc.terminate()
            try:
                proc.wait(timeout=3)
            except Exception:
                proc.kill()
            killed += 1
        except Exception:
            pass
    # Danh dau huy cac task dang cho trong hang doi
    for tid, info in list(tasks_db.items()):
        if tid.startswith(prefix) and info.get("status") in ("pending", "processing"):
            info["status"] = "cancelled"
            info["stage"] = "Đã dừng theo lệnh quản lý Model."
    return killed


def unload_omnivoice(reason: str = "Đã dừng và xả khỏi VRAM"):
    global omnivoice_model
    with omnivoice_lock:
        if omnivoice_model is not None:
            try:
                del omnivoice_model
            except Exception:
                pass
            omnivoice_model = None
    clear_cuda_cache()
    _set_model_state("omnivoice", status="stopped", detail=reason, error="")


def unload_embed_model(reason: str = "Đã dừng và xả khỏi VRAM"):
    global embed_model_cache
    with embed_model_lock:
        if embed_model_cache is not None:
            try:
                del embed_model_cache
            except Exception:
                pass
            embed_model_cache = None
    clear_cuda_cache()
    _set_model_state("mineru_faiss", status="stopped", detail=reason, error="")


def get_embed_model():
    global embed_model_cache
    with embed_model_lock:
        if embed_model_cache is None:
            from sentence_transformers import SentenceTransformer
            _set_model_state("mineru_faiss", status="starting", detail="Đang nạp SentenceTransformer (all-MiniLM-L6-v2)...", error="")
            embed_model_cache = SentenceTransformer("all-MiniLM-L6-v2")
            _set_model_state("mineru_faiss", status="running", detail="Đã nạp Embeddings & sẵn sàng phân tích PDF", error="")
        return embed_model_cache


def ensure_mocap_deps():
    """Dam bao OpenCV, SciPy, Torch san sang tren Colab GPU cho NLF 3D SMPL MoCap."""
    global mocap_deps_ready
    with mocap_deps_lock:
        if mocap_deps_ready:
            return
        for mod_name, pip_name in [
            ("cv2", "opencv-python-headless"),
            ("scipy", "scipy"),
        ]:
            try:
                __import__(mod_name)
            except ImportError:
                print(f"[MoCap 3D Setup] Dang cai dat {pip_name}...")
                subprocess.run([sys.executable, "-m", "pip", "install", "-q", pip_name], check=True)
        mocap_deps_ready = True


def get_omnivoice_model():
    global omnivoice_model
    with omnivoice_lock:
        if omnivoice_model is None:
            import torch
            from omnivoice import OmniVoice
            device = "cuda:0" if torch.cuda.is_available() else "cpu"
            dtype = torch.float16 if torch.cuda.is_available() else torch.float32
            _set_model_state("omnivoice", status="starting", detail=f"Đang nạp model lên {device}...", error="")
            print(f"[OmniVoice] Dang nap model tren {device} ({dtype})...")
            omnivoice_model = OmniVoice.from_pretrained("k2-fsa/OmniVoice", device_map=device, dtype=dtype)
            print("[OmniVoice] Da nap xong OmniVoice!")
            _set_model_state("omnivoice", status="running", detail=f"Đã nạp sẵn trong VRAM ({device})", error="")
        return omnivoice_model


def list_managed_models() -> List[Dict[str, Any]]:
    result = []
    with model_registry_lock:
        for meta in MODEL_CATALOG:
            mid = meta["id"]
            st = dict(model_runtime_state.get(mid, {}))
            active_tasks = int(st.get("active_tasks", 0))
            status_val = st.get("status", "stopped")
            loaded_in_vram = False
            if mid == "omnivoice":
                loaded_in_vram = omnivoice_model is not None
                if active_tasks > 0:
                    status_val = "busy"
                elif status_val != "starting":
                    status_val = "running" if loaded_in_vram else ("error" if status_val == "error" else "stopped")
            elif mid == "mineru_faiss":
                loaded_in_vram = embed_model_cache is not None
                if active_tasks > 0:
                    status_val = "busy"
                elif status_val != "starting":
                    status_val = "running" if loaded_in_vram else ("error" if status_val == "error" else "stopped")
            elif mid in ("mocap_3d", "wan_animate"):
                if active_tasks > 0:
                    status_val = "busy"
                    loaded_in_vram = True
                elif status_val not in ("ready", "starting", "error", "stopped"):
                    status_val = "stopped"

            result.append({
                "id": mid,
                "name": meta["name"],
                "description": meta["description"],
                "status": status_val,
                "loaded_in_vram": loaded_in_vram,
                "active_tasks": active_tasks,
                "detail": st.get("detail", ""),
                "error": st.get("error", ""),
                "can_start": status_val in ("stopped", "error"),
                "can_stop": status_val in ("running", "ready", "busy", "starting"),
                "last_updated": st.get("last_updated", int(time.time())),
            })
    return result


def stop_managed_model(model_id: str) -> Dict[str, Any]:
    if model_id == "omnivoice":
        for tid, info in list(tasks_db.items()):
            if tid.startswith("tts_") and info.get("status") in ("pending", "processing"):
                info["status"] = "cancelled"
        unload_omnivoice("Đã dừng OmniVoice và xả VRAM")
        return {"success": True, "message": "Đã dừng OmniVoice TTS và xả VRAM."}
    elif model_id == "mocap_3d":
        killed = _kill_procs_by_prefix("mocap_")
        clear_cuda_cache()
        msg = f"Đã dừng 3D MoCap SMPL ({killed} tiến trình) và xả VRAM." if killed > 0 else "Đã đặt 3D MoCap SMPL về trạng thái dừng."
        _set_model_state("mocap_3d", status="stopped", detail=msg, error="", active_delta=0)
        with model_registry_lock:
            model_runtime_state["mocap_3d"]["active_tasks"] = 0
        return {"success": True, "message": msg}
    elif model_id == "wan_animate":
        killed = _kill_procs_by_prefix("wan_")
        clear_cuda_cache()
        msg = f"Đã dừng Wan 2.2 Animate ({killed} tiến trình) và xả VRAM." if killed > 0 else "Đã đặt Wan 2.2 Animate về trạng thái dừng."
        _set_model_state("wan_animate", status="stopped", detail=msg, error="")
        with model_registry_lock:
            model_runtime_state["wan_animate"]["active_tasks"] = 0
        return {"success": True, "message": msg}
    elif model_id == "mineru_faiss":
        subprocess.run("pkill -f magic-pdf", shell=True, capture_output=True)
        unload_embed_model("Đã dừng MinerU/FAISS và xả VRAM")
        with model_registry_lock:
            model_runtime_state["mineru_faiss"]["active_tasks"] = 0
        return {"success": True, "message": "Đã dừng MinerU PDF & FAISS và xả VRAM."}
    raise HTTPException(status_code=404, detail=f"Không tìm thấy model: {model_id}")


def _start_model_worker(model_id: str):
    try:
        if model_id == "omnivoice":
            with gpu_task_lock:
                active_gpu_task["model_id"] = "omnivoice"
                active_gpu_task["task_id"] = "warmup"
                try:
                    get_omnivoice_model()
                finally:
                    active_gpu_task["model_id"] = None
                    active_gpu_task["task_id"] = None
        elif model_id == "mocap_3d":
            _set_model_state("mocap_3d", status="starting", detail="Đang chuẩn bị thư viện CUDA cho 3D MoCap...", error="")
            ensure_mocap_deps()
            os.makedirs(MOCAP_WORK_DIR, exist_ok=True)
            os.makedirs(MOCAP_MODELS_DIR, exist_ok=True)
            model_exists = os.path.exists(os.path.join(MOCAP_MODELS_DIR, "nlf_l_multi_0.3.2.torchscript"))
            detail_msg = "Đã sẵn sàng (đã có trọng số NLF trên đĩa)" if model_exists else "Đã sẵn sàng môi trường · Tự tải trọng số khi chạy"
            _set_model_state("mocap_3d", status="ready", detail=detail_msg, error="")
        elif model_id == "wan_animate":
            _set_model_state("wan_animate", status="starting", detail="Đang xả VRAM nhường GPU T4 cho Wan 2.2...", error="")
            if model_runtime_state["omnivoice"]["active_tasks"] == 0 and omnivoice_model is not None:
                unload_omnivoice("Tự xả VRAM để nhường cho Wan 2.2 Animate")
            os.makedirs(WAN_ANIMATE_WORK_DIR, exist_ok=True)
            os.makedirs(WAN_ANIMATE_CACHE_DIR, exist_ok=True)
            clear_cuda_cache()
            _set_model_state("wan_animate", status="ready", detail="Sẵn sàng chạy trên GPU T4 (đã dọn VRAM)", error="")
        elif model_id == "mineru_faiss":
            with gpu_task_lock:
                active_gpu_task["model_id"] = "mineru_faiss"
                active_gpu_task["task_id"] = "warmup"
                try:
                    get_embed_model()
                finally:
                    active_gpu_task["model_id"] = None
                    active_gpu_task["task_id"] = None
    except Exception as e:
        _set_model_state(model_id, status="error", detail=f"Lỗi khởi tạo: {str(e)[:120]}", error=str(e))


def start_managed_model(model_id: str) -> Dict[str, Any]:
    if model_id not in model_runtime_state:
        raise HTTPException(status_code=404, detail=f"Không tìm thấy model: {model_id}")
    _set_model_state(model_id, status="starting", detail="Đang khởi tạo model trên Colab GPU...", error="")
    threading.Thread(target=_start_model_worker, args=(model_id,), daemon=True).start()
    return {
        "success": True,
        "status": "starting",
        "message": f"Đang khởi chạy model {model_id} trên Colab GPU...",
    }


def restart_managed_model(model_id: str) -> Dict[str, Any]:
    if model_id not in model_runtime_state:
        raise HTTPException(status_code=404, detail=f"Không tìm thấy model: {model_id}")
    stop_managed_model(model_id)
    if model_id == "mocap_3d":
        shutil.rmtree(MOCAP_WORK_DIR, ignore_errors=True)
        os.makedirs(MOCAP_WORK_DIR, exist_ok=True)
    elif model_id == "wan_animate":
        shutil.rmtree(WAN_ANIMATE_WORK_DIR, ignore_errors=True)
        os.makedirs(WAN_ANIMATE_WORK_DIR, exist_ok=True)
    res = start_managed_model(model_id)
    res["message"] = f"Đang khởi động lại model {model_id} (đã xả VRAM cũ)..."
    return res


def restart_all_runtime() -> Dict[str, Any]:
    for meta in MODEL_CATALOG:
        try:
            stop_managed_model(meta["id"])
        except Exception:
            pass
    for work_dir in (MOCAP_WORK_DIR, WAN_ANIMATE_WORK_DIR, "/tmp/mineru_work"):
        try:
            shutil.rmtree(work_dir, ignore_errors=True)
            os.makedirs(work_dir, exist_ok=True)
        except Exception:
            pass
    clear_cuda_cache()
    return {
        "success": True,
        "message": "Đã dừng toàn bộ tác vụ và xả sạch bộ nhớ VRAM trên Colab GPU.",
        "gpu": get_gpu_memory_info(),
        "models": list_managed_models(),
    }

class AudioAsyncRequest(BaseModel):
    text: str
    ref_audio_name: Optional[str] = "yenai.wav"
    ref_text: Optional[str] = ""
    speed: Optional[float] = 1.0
    num_step: Optional[int] = 16
    ref_audio_base64: Optional[str] = None


class MocapVideoAsyncRequest(BaseModel):
    video_base64: str
    filename: Optional[str] = "video.mp4"
    mocap_script_base64: str
    target_fps: Optional[float] = 0
    max_frames: Optional[int] = 0
    num_aug: Optional[int] = 0
    max_dim: Optional[int] = 0
    foot_mode: Optional[str] = "auto"


class MocapImageRequest(BaseModel):
    image_base64: str
    filename: Optional[str] = "pose.jpg"
    mocap_script_base64: str


class Prop3dImageItem(BaseModel):
    data_base64: str
    filename: Optional[str] = "ref.png"
    view_tag: Optional[str] = "auto"


class Prop3dLibFileItem(BaseModel):
    rel_path: str
    data_base64: str


class Prop3dAsyncRequest(BaseModel):
    images: Optional[List[Prop3dImageItem]] = []
    video_base64: Optional[str] = None
    video_filename: Optional[str] = "ref.mp4"
    prop_script_base64: str
    ai3d_libs_files: Optional[List[Prop3dLibFileItem]] = []
    prompt: Optional[str] = ""
    mode: Optional[str] = "auto"
    ai_model: Optional[str] = "auto"
    resolution: Optional[int] = 0
    max_frames: Optional[int] = 14
    allow_network: Optional[bool] = True
    builder_code: Optional[str] = None
    metallic: Optional[float] = None
    roughness: Optional[float] = None


class WanAnimateAsyncRequest(BaseModel):
    image_base64: str
    image_filename: Optional[str] = "ref.png"
    pose_video_base64: str
    runner_script_base64: str
    mode: Optional[str] = "auto"
    aspect_ratio: Optional[str] = "9:16"
    resolution: Optional[str] = "720p"
    prompt: Optional[str] = ""
    steps: Optional[int] = 0
    fps: Optional[int] = 0
    seed: Optional[int] = 42

@app.get("/")
@app.get("/status")
def status():
    gpu_info = get_gpu_memory_info()
    return {
        "status": "online",
        "gpu": gpu_info["raw"],
        "gpu_memory": gpu_info,
        "active_gpu_task": dict(active_gpu_task),
        "omnivoice_loaded": omnivoice_model is not None,
        "mocap_3d_ready": True,
        "prop_3d_ready": True,
        "wan_animate_ready": True,
        "models_api_ready": True,
        "models": list_managed_models(),
        "tools": [
            {"name": "build_faiss_from_pdf", "description": "Phan tich PDF va tich luy FAISS Vector Index"},
            {"name": "mineru_parse_pdf", "description": "Phan tich PDF bang MinerU GPU"},
            {"name": "check_gpu_status", "description": "Kiem tra GPU Colab"},
            {"name": "omnivoice_tts", "description": "Tao giong doc AI OmniVoice GPU"},
            {"name": "mocap_video_3d", "description": "Trich xuat chuyen dong 3D SMPL tu video tren GPU Colab (Tensor Core)"},
            {"name": "mocap_image_3d", "description": "Trich xuat tu the 3D SMPL tu anh tham chieu tren GPU Colab"},
            {"name": "prop_3d_generate", "description": "Dung mo hinh do vat 3D GLB tu anh hoac video tham chieu tren GPU Colab"},
            {"name": "wan_animate_3d", "description": "Dap da thit nhan vat 1:1 theo khung xuong DWPose 3D bang Wan 2.2 Animate tren GPU Colab"}
        ]
    }


@app.get("/models")
def get_models():
    return {
        "success": True,
        "gpu": get_gpu_memory_info(),
        "active_gpu_task": dict(active_gpu_task),
        "models": list_managed_models(),
    }


@app.post("/models/{model_id}/{action}")
def control_model_endpoint(model_id: str, action: str):
    act = (action or "").strip().lower()
    if act == "start":
        res = start_managed_model(model_id)
    elif act == "stop":
        res = stop_managed_model(model_id)
    elif act == "restart":
        res = restart_managed_model(model_id)
    else:
        raise HTTPException(status_code=400, detail=f"Hành động không hợp lệ: {action}")
    res["gpu"] = get_gpu_memory_info()
    res["active_gpu_task"] = dict(active_gpu_task)
    res["models"] = list_managed_models()
    return res


@app.post("/restart_runtime")
def restart_runtime_endpoint():
    return restart_all_runtime()

@app.get("/tools")
def get_tools():
    return {
        "tools": [
            {"name": "build_faiss_from_pdf", "description": "Phan tich PDF va tich luy FAISS Vector Index"},
            {"name": "mineru_parse_pdf", "description": "Phan tich PDF bang MinerU GPU"},
            {"name": "check_gpu_status", "description": "Kiem tra GPU Colab"},
            {"name": "omnivoice_tts", "description": "Tao giong doc AI OmniVoice GPU"},
            {"name": "mocap_video_3d", "description": "Trich xuat chuyen dong 3D SMPL tu video tren GPU Colab (Tensor Core)"},
            {"name": "mocap_image_3d", "description": "Trich xuat tu the 3D SMPL tu anh tham chieu tren GPU Colab"}
        ]
    }

@app.get("/status/{task_id}")
def get_task_status(task_id: str):
    if task_id not in tasks_db:
        return {"status": "error", "message": "Task khong ton tai"}
    return tasks_db[task_id]

@app.get("/download/{filename}")
def download_file(filename: str):
    file_path = os.path.join(OUTPUT_DIR, filename)
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="File khong ton tai")
    return FileResponse(file_path, media_type="audio/wav", filename=filename)

@app.get("/download_audio/{task_id}")
def download_audio(task_id: str):
    file_path = os.path.join(OUTPUT_DIR, f"{task_id}.wav")
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="File am thanh khong ton tai")
    return FileResponse(file_path, media_type="audio/wav", filename=f"{task_id}.wav")

@app.post("/cancel_task/{task_id}")
def cancel_task(task_id: str):
    if task_id in tasks_db:
        tasks_db[task_id]["status"] = "cancelled"
    with mocap_procs_lock:
        proc = mocap_procs.pop(task_id, None)
    if proc is not None:
        try:
            proc.terminate()
        except Exception:
            pass
    return {"success": True}


def run_mocap_video_task(task_id: str, req: MocapVideoAsyncRequest):
    in_video = ""
    script_file = ""
    out_json = os.path.join(MOCAP_WORK_DIR, f"{task_id}_out.json")
    gpu_label = get_device_info()
    acquired_gpu = False
    try:
        tasks_db[task_id] = {
            "status": "processing",
            "progress": 2,
            "stage": "Đang chờ hàng đợi GPU T4 trống VRAM...",
            "done": 0,
            "total": 0,
            "gpu": gpu_label,
        }
        gpu_task_lock.acquire()
        acquired_gpu = True
        if tasks_db.get(task_id, {}).get("status") == "cancelled":
            return
        # Tu dong xa model TTS/Embeddings dang giu VRAM de nhuong toi da VRAM cho 3D MoCap
        if omnivoice_model is not None:
            unload_omnivoice("Tự xả VRAM nhường cho 3D MoCap SMPL")
        if embed_model_cache is not None:
            unload_embed_model("Tự xả VRAM nhường cho 3D MoCap SMPL")
        active_gpu_task["model_id"] = "mocap_3d"
        active_gpu_task["task_id"] = task_id
        _set_model_state("mocap_3d", status="busy", detail=f"Đang trích xuất 3D MoCap ({req.filename or 'video.mp4'})...", error="", active_delta=1)
        tasks_db[task_id] = {
            "status": "processing",
            "progress": 3,
            "stage": "Đang chuẩn bị môi trường CUDA trên Colab GPU...",
            "done": 0,
            "total": 0,
            "gpu": gpu_label,
        }
        ensure_mocap_deps()

        ext = os.path.splitext(req.filename or "video.mp4")[1] or ".mp4"
        in_video = os.path.join(MOCAP_WORK_DIR, f"{task_id}_in{ext}")
        script_file = os.path.join(MOCAP_WORK_DIR, f"{task_id}_mocap.py")
        model_path = os.path.join(MOCAP_MODELS_DIR, "nlf_l_multi_0.3.2.torchscript")

        with open(in_video, "wb") as fv:
            fv.write(base64.b64decode(req.video_base64))
        with open(script_file, "wb") as fs:
            fs.write(base64.b64decode(req.mocap_script_base64))

        if tasks_db.get(task_id, {}).get("status") == "cancelled":
            return

        cmd = [
            sys.executable,
            script_file,
            "--video", in_video,
            "--out", out_json,
            "--model", model_path,
            "--foot-mode", (req.foot_mode or "auto").strip() or "auto",
        ]
        if req.target_fps and req.target_fps > 0:
            cmd.extend(["--fps", str(req.target_fps)])
        if req.max_frames and req.max_frames > 0:
            cmd.extend(["--max-frames", str(int(round(req.max_frames)))])
        if req.num_aug and req.num_aug > 0:
            cmd.extend(["--num-aug", str(int(round(req.num_aug)))])
        if req.max_dim and req.max_dim > 0:
            cmd.extend(["--max-dim", str(int(round(req.max_dim)))])

        env = os.environ.copy()
        env["PYTHONIOENCODING"] = "utf-8"
        env["PYTHONUNBUFFERED"] = "1"

        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
        )
        with mocap_procs_lock:
            mocap_procs[task_id] = proc

        err_lines = []

        def _drain_stderr():
            try:
                assert proc.stderr is not None
                for ln in proc.stderr:
                    err_lines.append(ln)
                    if len(err_lines) > 80:
                        err_lines.pop(0)
            except Exception:
                pass

        stderr_thread = threading.Thread(target=_drain_stderr, daemon=True)
        stderr_thread.start()

        last_err_msg = ""
        assert proc.stdout is not None
        for raw_line in proc.stdout:
            if tasks_db.get(task_id, {}).get("status") == "cancelled":
                try:
                    proc.terminate()
                except Exception:
                    pass
                break
            line = raw_line.strip()
            if not line.startswith("{"):
                continue
            try:
                msg = json.loads(line)
                mtype = msg.get("type")
                if mtype == "progress":
                    tasks_db[task_id] = {
                        "status": "processing",
                        "progress": int(msg.get("percent", 0)),
                        "stage": str(msg.get("stage", "")),
                        "done": int(msg.get("done", 0)),
                        "total": int(msg.get("total", 0)),
                        "gpu": gpu_label,
                    }
                elif mtype == "error":
                    last_err_msg = str(msg.get("error", ""))
            except Exception:
                pass

        retcode = proc.wait()
        stderr_thread.join(timeout=2)
        with mocap_procs_lock:
            mocap_procs.pop(task_id, None)

        if tasks_db.get(task_id, {}).get("status") == "cancelled":
            return

        if retcode != 0 or not os.path.exists(out_json):
            err_tail = last_err_msg or "".join(err_lines)[-600:].strip() or f"Mã lỗi {retcode}"
            tasks_db[task_id] = {
                "status": "error",
                "message": f"Colab GPU MoCap thất bại: {err_tail}",
                "gpu": gpu_label,
            }
            return

        tasks_db[task_id] = {
            "status": "done",
            "progress": 100,
            "stage": "Hoàn tất trích xuất 3D MoCap trên Colab GPU!",
            "result_url": f"/mocap_result/{task_id}",
            "gpu": gpu_label,
        }
    except Exception as e:
        import traceback
        traceback.print_exc()
        tasks_db[task_id] = {"status": "error", "message": str(e), "gpu": gpu_label}
    finally:
        with mocap_procs_lock:
            mocap_procs.pop(task_id, None)
        if acquired_gpu:
            active_gpu_task["model_id"] = None
            active_gpu_task["task_id"] = None
            _set_model_state("mocap_3d", status="ready", detail="Sẵn sàng chạy · Đã giải phóng VRAM sau tác vụ", active_delta=-1)
            clear_cuda_cache()
            try:
                gpu_task_lock.release()
            except Exception:
                pass
        for tmp_p in (in_video, script_file):
            try:
                if tmp_p and os.path.exists(tmp_p):
                    os.remove(tmp_p)
            except Exception:
                pass


@app.post("/mocap_video_3d_async")
def mocap_video_3d_async(req: MocapVideoAsyncRequest):
    task_id = f"mocap_{int(time.time()*1000)}_{os.urandom(3).hex()}"
    tasks_db[task_id] = {
        "status": "pending",
        "progress": 2,
        "stage": "Đã nhận video trên Colab GPU, đang khởi động...",
        "gpu": get_device_info(),
    }
    threading.Thread(target=run_mocap_video_task, args=(task_id, req), daemon=True).start()
    return {"task_id": task_id, "status": "started", "gpu": get_device_info()}


@app.get("/mocap_result/{task_id}")
def get_mocap_result(task_id: str):
    out_json = os.path.join(MOCAP_WORK_DIR, f"{task_id}_out.json")
    if not os.path.exists(out_json):
        raise HTTPException(status_code=404, detail="Ket qua 3D MoCap khong ton tai")
    return FileResponse(out_json, media_type="application/json", filename=f"{task_id}.json")


def ensure_prop3d_deps():
    """Dam bao thu vien AI 3D (diffusers, transformers, timm, trimesh, skimage, rembg) san sang tren Colab GPU."""
    reqs = [
        ("diffusers", "diffusers>=0.31"),
        ("transformers", "transformers>=4.46"),
        ("accelerate", "accelerate>=0.34"),
        ("einops", "einops>=0.7"),
        ("omegaconf", "omegaconf>=2.3"),
        ("timm", "timm>=0.9"),
        ("trimesh", "trimesh>=4.0"),
        ("skimage", "scikit-image>=0.24"),
        ("xatlas", "xatlas>=0.0.9"),
        ("fast_simplification", "fast-simplification>=0.1.9"),
        ("safetensors", "safetensors>=0.4"),
        ("yaml", "pyyaml>=6.0"),
        ("rembg", "rembg>=2.0.60"),
        ("onnxruntime", "onnxruntime>=1.18"),
    ]
    missing = []
    for mod_name, pip_spec in reqs:
        try:
            __import__(mod_name)
        except ImportError:
            missing.append(pip_spec)
    if missing:
        print(f"[Prop 3D Setup] Dang cai dat {len(missing)} goi AI 3D...")
        subprocess.run([sys.executable, "-m", "pip", "install", "-q", *missing], check=True)


def run_prop_3d_task(task_id: str, req: Prop3dAsyncRequest):
    tmp_files: List[str] = []
    out_glb = os.path.join(PROP3D_WORK_DIR, f"{task_id}_out.glb")
    libs_dir = os.path.join(PROP3D_WORK_DIR, "ai3d_libs")
    gpu_label = get_device_info()
    acquired_gpu = False
    try:
        tasks_db[task_id] = {
            "status": "processing",
            "progress": 4,
            "stage": "Đang kiểm tra thư viện AI 3D trên Colab GPU...",
            "gpu": gpu_label,
        }
        ensure_mocap_deps()
        ensure_prop3d_deps()

        if req.ai3d_libs_files:
            os.makedirs(libs_dir, exist_ok=True)
            for item in req.ai3d_libs_files:
                rel_clean = os.path.normpath(str(item.rel_path or "")).lstrip("/\\")
                if not rel_clean or rel_clean.startswith(".."):
                    continue
                dest_p = os.path.join(libs_dir, rel_clean)
                os.makedirs(os.path.dirname(dest_p), exist_ok=True)
                with open(dest_p, "wb") as lf:
                    lf.write(base64.b64decode(item.data_base64))

        script_file = os.path.join(PROP3D_WORK_DIR, f"{task_id}_prop3d.py")
        with open(script_file, "wb") as fs:
            fs.write(base64.b64decode(req.prop_script_base64))
        tmp_files.append(script_file)

        img_paths: List[str] = []
        view_tags: List[str] = []
        for idx, item in enumerate(req.images or []):
            if not item or not item.data_base64:
                continue
            ext = os.path.splitext(item.filename or "ref.png")[1] or ".png"
            ip = os.path.join(PROP3D_WORK_DIR, f"{task_id}_img_{idx}{ext}")
            with open(ip, "wb") as fi:
                fi.write(base64.b64decode(item.data_base64))
            img_paths.append(ip)
            view_tags.append(str(item.view_tag or "auto"))
            tmp_files.append(ip)

        vid_paths: List[str] = []
        if req.video_base64:
            vext = os.path.splitext(req.video_filename or "ref.mp4")[1] or ".mp4"
            vp = os.path.join(PROP3D_WORK_DIR, f"{task_id}_vid{vext}")
            with open(vp, "wb") as fv:
                fv.write(base64.b64decode(req.video_base64))
            vid_paths.append(vp)
            tmp_files.append(vp)

        gpu_task_lock.acquire()
        acquired_gpu = True
        active_gpu_task["model_id"] = "prop_3d"
        active_gpu_task["task_id"] = task_id
        _set_model_state("prop_3d", status="busy", detail=f"Đang dựng mô hình 3D GLB ({task_id})...", error="", active_delta=1)

        if tasks_db.get(task_id, {}).get("status") == "cancelled":
            return

        cmd = [sys.executable, script_file, "--out", out_glb, "--device", "cuda"]
        if os.path.isdir(libs_dir):
            cmd.extend(["--ai3d-libs", libs_dir])
        if img_paths:
            cmd.append("--images")
            cmd.extend(img_paths)
            cmd.append("--view-tags")
            cmd.extend(view_tags)
        if vid_paths:
            cmd.append("--video")
            cmd.extend(vid_paths)
        if req.prompt:
            cmd.extend(["--prompt", req.prompt])
        if req.mode:
            cmd.extend(["--mode", str(req.mode)])
        if req.ai_model:
            cmd.extend(["--ai-model", str(req.ai_model)])
        if req.resolution and req.resolution > 0:
            cmd.extend(["--resolution", str(int(req.resolution))])
        if req.max_frames and req.max_frames > 0:
            cmd.extend(["--max-frames", str(int(req.max_frames))])
        if req.allow_network:
            cmd.append("--allow-network")
        if req.metallic is not None:
            cmd.extend(["--metallic", str(float(req.metallic))])
        if req.roughness is not None:
            cmd.extend(["--roughness", str(float(req.roughness))])
        if req.builder_code and str(req.builder_code).strip():
            builder_file = os.path.join(PROP3D_WORK_DIR, f"{task_id}_builder.py")
            with open(builder_file, "w", encoding="utf-8") as bf:
                bf.write(str(req.builder_code))
            tmp_files.append(builder_file)
            cmd.extend(["--exec-builder", builder_file])

        env = os.environ.copy()
        env["PYTHONIOENCODING"] = "utf-8"
        env["PYTHONUNBUFFERED"] = "1"
        if os.path.isdir(libs_dir):
            env["AITYPE_AI3D_LIBS_DIR"] = libs_dir
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
        )
        with mocap_procs_lock:
            mocap_procs[task_id] = proc

        err_lines: List[str] = []

        def _drain_stderr():
            try:
                assert proc.stderr is not None
                for ln in proc.stderr:
                    err_lines.append(ln)
                    if len(err_lines) > 80:
                        err_lines.pop(0)
            except Exception:
                pass

        stderr_thread = threading.Thread(target=_drain_stderr, daemon=True)
        stderr_thread.start()

        last_err_msg = ""
        assert proc.stdout is not None
        for raw_line in proc.stdout:
            if tasks_db.get(task_id, {}).get("status") == "cancelled":
                try:
                    proc.terminate()
                except Exception:
                    pass
                break
            line = raw_line.strip()
            if not line.startswith("{"):
                continue
            try:
                msg = json.loads(line)
                mtype = msg.get("type")
                if mtype == "progress":
                    tasks_db[task_id] = {
                        "status": "processing",
                        "progress": int(msg.get("percent", 0)),
                        "stage": str(msg.get("stage", "")),
                        "done": int(msg.get("done", 0)),
                        "total": int(msg.get("total", 0)),
                        "gpu": gpu_label,
                    }
                elif mtype == "error":
                    last_err_msg = str(msg.get("error", ""))
            except Exception:
                pass

        retcode = proc.wait()
        stderr_thread.join(timeout=2)
        with mocap_procs_lock:
            mocap_procs.pop(task_id, None)

        if tasks_db.get(task_id, {}).get("status") == "cancelled":
            return

        if retcode != 0 or not os.path.exists(out_glb):
            err_tail = last_err_msg or "".join(err_lines)[-600:].strip() or f"Mã lỗi {retcode}"
            tasks_db[task_id] = {
                "status": "error",
                "message": f"Colab GPU dựng 3D thất bại: {err_tail}",
                "gpu": gpu_label,
            }
            return

        tasks_db[task_id] = {
            "status": "done",
            "progress": 100,
            "stage": "Hoàn tất dựng mô hình đối tượng 3D GLB trên Colab GPU!",
            "result_url": f"/prop_3d_result/{task_id}",
            "gpu": gpu_label,
        }
    except Exception as e:
        import traceback
        traceback.print_exc()
        tasks_db[task_id] = {"status": "error", "message": str(e), "gpu": gpu_label}
    finally:
        with mocap_procs_lock:
            mocap_procs.pop(task_id, None)
        if acquired_gpu:
            active_gpu_task["model_id"] = None
            active_gpu_task["task_id"] = None
            _set_model_state("prop_3d", status="ready", detail="Sẵn sàng chạy · Đã giải phóng VRAM sau tác vụ", active_delta=-1)
            clear_cuda_cache()
            try:
                gpu_task_lock.release()
            except Exception:
                pass
        for tmp_p in tmp_files:
            try:
                if tmp_p and os.path.exists(tmp_p):
                    os.remove(tmp_p)
            except Exception:
                pass


@app.post("/prop_3d_generate_async")
def prop_3d_generate_async(req: Prop3dAsyncRequest):
    task_id = f"prop3d_{int(time.time()*1000)}_{os.urandom(3).hex()}"
    tasks_db[task_id] = {
        "status": "pending",
        "progress": 2,
        "stage": "Đã nhận tư liệu trên Colab GPU, đang khởi động dựng 3D...",
        "gpu": get_device_info(),
    }
    threading.Thread(target=run_prop_3d_task, args=(task_id, req), daemon=True).start()
    return {"task_id": task_id, "status": "started", "gpu": get_device_info()}


@app.get("/prop_3d_result/{task_id}")
def get_prop_3d_result(task_id: str):
    out_glb = os.path.join(PROP3D_WORK_DIR, f"{task_id}_out.glb")
    if not os.path.exists(out_glb):
        raise HTTPException(status_code=404, detail="Tep GLB ket qua khong ton tai")
    return FileResponse(out_glb, media_type="model/gltf-binary", filename=f"{task_id}.glb")


def run_wan_animate_task(task_id: str, req: WanAnimateAsyncRequest):
    in_image = ""
    in_pose = ""
    runner_file = ""
    out_mp4 = os.path.join(WAN_ANIMATE_WORK_DIR, f"{task_id}_out.mp4")
    gpu_label = get_device_info()
    acquired_gpu = False
    try:
        tasks_db[task_id] = {
            "status": "processing",
            "progress": 2,
            "stage": "Đang chờ hàng đợi GPU T4 trống VRAM cho Wan 2.2 Animate...",
            "done": 0,
            "total": 0,
            "gpu": gpu_label,
        }
        gpu_task_lock.acquire()
        acquired_gpu = True
        if tasks_db.get(task_id, {}).get("status") == "cancelled":
            return
        # Tu dong xa cac model khac dang giu VRAM de tranh CUDA OOM khi chay Wan 2.2
        if omnivoice_model is not None:
            unload_omnivoice("Tự xả VRAM nhường cho Wan 2.2 Animate")
        if embed_model_cache is not None:
            unload_embed_model("Tự xả VRAM nhường cho Wan 2.2 Animate")
        active_gpu_task["model_id"] = "wan_animate"
        active_gpu_task["task_id"] = task_id
        _set_model_state("wan_animate", status="busy", detail="Đang dựng video Wan 2.2 Animate trên GPU...", error="", active_delta=1)
        tasks_db[task_id] = {
            "status": "processing",
            "progress": 2,
            "stage": "Đang nhận ảnh nhân vật & khung xương DWPose trên Colab GPU...",
            "done": 0,
            "total": 0,
            "gpu": gpu_label,
        }
        img_ext = os.path.splitext(req.image_filename or "ref.png")[1] or ".png"
        in_image = os.path.join(WAN_ANIMATE_WORK_DIR, f"{task_id}_ref{img_ext}")
        in_pose = os.path.join(WAN_ANIMATE_WORK_DIR, f"{task_id}_pose.mp4")
        runner_file = os.path.join(WAN_ANIMATE_WORK_DIR, f"{task_id}_runner.py")

        clean_img_b64 = req.image_base64.split(",", 1)[1] if "," in req.image_base64 else req.image_base64
        clean_pose_b64 = req.pose_video_base64.split(",", 1)[1] if "," in req.pose_video_base64 else req.pose_video_base64
        with open(in_image, "wb") as fi:
            fi.write(base64.b64decode(clean_img_b64))
        with open(in_pose, "wb") as fp:
            fp.write(base64.b64decode(clean_pose_b64))
        with open(runner_file, "wb") as fr:
            fr.write(base64.b64decode(req.runner_script_base64))

        if tasks_db.get(task_id, {}).get("status") == "cancelled":
            return

        cmd = [
            sys.executable,
            runner_file,
            "--image", in_image,
            "--pose-video", in_pose,
            "--out", out_mp4,
            "--mode", str(req.mode or "auto"),
            "--aspect", str(req.aspect_ratio or "9:16"),
            "--resolution", str(req.resolution or "720p"),
            "--prompt", str(req.prompt or ""),
            "--steps", str(int(req.steps or 0)),
            "--fps", str(int(req.fps or 0)),
            "--seed", str(int(req.seed or 42)),
            "--cache-dir", WAN_ANIMATE_CACHE_DIR,
        ]
        env = os.environ.copy()
        env["PYTHONIOENCODING"] = "utf-8"
        env["PYTHONUNBUFFERED"] = "1"

        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
        )
        with mocap_procs_lock:
            mocap_procs[task_id] = proc

        err_lines = []

        def _drain_stderr():
            try:
                assert proc.stderr is not None
                for ln in proc.stderr:
                    err_lines.append(ln)
                    if len(err_lines) > 100:
                        err_lines.pop(0)
            except Exception:
                pass

        stderr_thread = threading.Thread(target=_drain_stderr, daemon=True)
        stderr_thread.start()

        last_err_msg = ""
        assert proc.stdout is not None
        for raw_line in proc.stdout:
            if tasks_db.get(task_id, {}).get("status") == "cancelled":
                try:
                    proc.terminate()
                except Exception:
                    pass
                break
            line = raw_line.strip()
            if not line.startswith("{"):
                continue
            try:
                msg = json.loads(line)
                mtype = msg.get("type")
                if mtype == "progress":
                    tasks_db[task_id] = {
                        "status": "processing",
                        "progress": int(msg.get("percent", 0)),
                        "stage": str(msg.get("stage", "")),
                        "done": int(msg.get("done", 0)),
                        "total": int(msg.get("total", 0)),
                        "gpu": gpu_label,
                    }
                elif mtype == "error":
                    last_err_msg = str(msg.get("error", ""))
            except Exception:
                pass

        retcode = proc.wait()
        stderr_thread.join(timeout=2)
        with mocap_procs_lock:
            mocap_procs.pop(task_id, None)

        if tasks_db.get(task_id, {}).get("status") == "cancelled":
            return

        if retcode != 0 or not os.path.exists(out_mp4):
            err_tail = last_err_msg or "".join(err_lines)[-800:].strip() or f"Mã lỗi {retcode}"
            tasks_db[task_id] = {
                "status": "error",
                "message": f"Colab GPU Wan 2.2 Animate thất bại: {err_tail}",
                "gpu": gpu_label,
            }
            return

        tasks_db[task_id] = {
            "status": "done",
            "progress": 100,
            "stage": "Hoàn tất đắp da thịt 1:1 bằng Wan 2.2 Animate!",
            "result_url": f"/wan_animate_result/{task_id}",
            "gpu": gpu_label,
        }
    except Exception as e:
        import traceback
        traceback.print_exc()
        tasks_db[task_id] = {"status": "error", "message": str(e), "gpu": gpu_label}
    finally:
        with mocap_procs_lock:
            mocap_procs.pop(task_id, None)
        if acquired_gpu:
            active_gpu_task["model_id"] = None
            active_gpu_task["task_id"] = None
            _set_model_state("wan_animate", status="ready", detail="Sẵn sàng chạy · Đã giải phóng VRAM sau tác vụ", active_delta=-1)
            clear_cuda_cache()
            try:
                gpu_task_lock.release()
            except Exception:
                pass
        for tmp_p in (in_image, in_pose, runner_file):
            try:
                if tmp_p and os.path.exists(tmp_p):
                    os.remove(tmp_p)
            except Exception:
                pass


@app.post("/wan_animate_async")
def wan_animate_async(req: WanAnimateAsyncRequest):
    task_id = f"wan_{int(time.time()*1000)}_{os.urandom(3).hex()}"
    tasks_db[task_id] = {
        "status": "pending",
        "progress": 2,
        "stage": "Đã đưa tác vụ Wan 2.2 Animate vào hàng đợi Colab GPU...",
        "gpu": get_device_info(),
    }
    threading.Thread(target=run_wan_animate_task, args=(task_id, req), daemon=True).start()
    return {"task_id": task_id, "status": "started", "gpu": get_device_info()}


@app.get("/wan_animate_result/{task_id}")
def get_wan_animate_result(task_id: str):
    out_mp4 = os.path.join(WAN_ANIMATE_WORK_DIR, f"{task_id}_out.mp4")
    if not os.path.exists(out_mp4):
        raise HTTPException(status_code=404, detail="Video ket qua Wan 2.2 Animate khong ton tai")
    return FileResponse(out_mp4, media_type="video/mp4", filename=f"{task_id}.mp4")


@app.post("/mocap_image_3d")
def mocap_image_3d(req: MocapImageRequest):
    stamp = f"pose_{int(time.time()*1000)}_{os.urandom(3).hex()}"
    ext = os.path.splitext(req.filename or "pose.jpg")[1] or ".jpg"
    in_img = os.path.join(MOCAP_WORK_DIR, f"{stamp}_in{ext}")
    script_file = os.path.join(MOCAP_WORK_DIR, f"{stamp}_mocap.py")
    out_json = os.path.join(MOCAP_WORK_DIR, f"{stamp}_out.json")
    model_path = os.path.join(MOCAP_MODELS_DIR, "nlf_l_multi_0.3.2.torchscript")
    gpu_label = get_device_info()
    try:
        ensure_mocap_deps()
        with open(in_img, "wb") as fi:
            fi.write(base64.b64decode(req.image_base64))
        with open(script_file, "wb") as fs:
            fs.write(base64.b64decode(req.mocap_script_base64))
        env = os.environ.copy()
        env["PYTHONIOENCODING"] = "utf-8"
        env["PYTHONUNBUFFERED"] = "1"
        res = subprocess.run(
            [sys.executable, script_file, "--image", in_img, "--out", out_json, "--model", model_path],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=180,
            env=env,
        )
        if res.returncode != 0 or not os.path.exists(out_json):
            return {"success": False, "error": (res.stderr or res.stdout or f"Mã lỗi {res.returncode}")[-600:], "gpu": gpu_label}
        with open(out_json, "r", encoding="utf-8") as fo:
            parsed = json.load(fo)
        parsed["computeBackend"] = "colab"
        parsed["gpuName"] = gpu_label
        return {"success": True, "data": parsed, "gpu": gpu_label}
    except Exception as e:
        return {"success": False, "error": str(e), "gpu": gpu_label}
    finally:
        for tmp_p in (in_img, script_file, out_json):
            try:
                if tmp_p and os.path.exists(tmp_p):
                    os.remove(tmp_p)
            except Exception:
                pass

def run_omnivoice_task(task_id: str, req: AudioAsyncRequest):
    acquired_gpu = False
    try:
        import torch
        import soundfile as sf
        import numpy as np

        tasks_db[task_id] = {"status": "processing", "progress": 10}
        gpu_task_lock.acquire()
        acquired_gpu = True
        if tasks_db.get(task_id, {}).get("status") == "cancelled":
            return
        active_gpu_task["model_id"] = "omnivoice"
        active_gpu_task["task_id"] = task_id
        _set_model_state("omnivoice", status="busy", detail="Đang tổng hợp giọng đọc OmniVoice...", error="", active_delta=1)

        tasks_db[task_id] = {"status": "processing", "progress": 20}
        model = get_omnivoice_model()

        ref_audio_path = None
        if req.ref_audio_base64:
            ref_audio_path = os.path.join(VOICES_DIR, f"{task_id}_ref.wav")
            with open(ref_audio_path, "wb") as f:
                f.write(base64.b64decode(req.ref_audio_base64))
        else:
            target_name = req.ref_audio_name or "yenai.wav"
            candidates = [
                os.path.join(VOICES_DIR, target_name),
                os.path.join(VOICES_DIR, target_name.lower()),
                os.path.join(VOICES_DIR, f"{target_name}.wav"),
                os.path.join(VOICES_DIR, "yenai.wav"),
                os.path.join(VOICES_DIR, "mpsg.wav")
            ]
            for c in candidates:
                if os.path.exists(c):
                    ref_audio_path = c
                    break

        if tasks_db.get(task_id, {}).get("status") == "cancelled":
            return

        raw_text = req.text.strip()
        sentences = [s.strip() for s in re.split(r"[.?!]+\s+|\n+", raw_text) if s.strip()]
        if not sentences:
            sentences = [raw_text]

        tasks_db[task_id]["progress"] = 40
        audio_chunks = []
        with torch.inference_mode():
            for i, sentence in enumerate(sentences):
                if tasks_db.get(task_id, {}).get("status") == "cancelled":
                    return
                gen_kwargs = {
                    "text": sentence,
                    "num_step": req.num_step or 16,
                    "speed": req.speed or 1.0
                }
                if ref_audio_path and os.path.exists(ref_audio_path):
                    gen_kwargs["ref_audio"] = ref_audio_path
                    ref_text_to_use = req.ref_text.strip() if req.ref_text else ""
                    if not ref_text_to_use:
                        default_texts = {
                            "yenai": "Đêm giao thừa, cả nhà không ai lo cắm mặt vào điện thoại, chúng tôi ngồi bên nhau, kể chuyện, cười đùa, chờ đợi tiếng pháo nổ giòn giã ngoài ngõ.",
                            "mpsg": "Rachel đã ly dị, đã mất việc, đã chìm trong rượu và cay đắng, chẳng còn nơi nào để đến và đi."
                        }
                        for k, v in default_texts.items():
                            if k in os.path.basename(ref_audio_path).lower():
                                ref_text_to_use = v
                                break
                    if ref_text_to_use:
                        gen_kwargs["ref_text"] = ref_text_to_use

                out_chunk = model.generate(**gen_kwargs)
                if isinstance(out_chunk, (list, tuple)):
                    out_chunk = out_chunk[0]
                if isinstance(out_chunk, torch.Tensor):
                    out_chunk = out_chunk.cpu().numpy()
                audio_chunks.append(out_chunk)

        if not audio_chunks:
            raise ValueError("Khong co du lieu am thanh nao duoc tao ra.")

        if len(audio_chunks) > 1:
            final_audio = np.concatenate(audio_chunks, axis=-1)
        else:
            final_audio = audio_chunks[0]

        out_filename = f"{task_id}.wav"
        out_filepath = os.path.join(OUTPUT_DIR, out_filename)
        sf.write(out_filepath, final_audio, 24000)

        tasks_db[task_id] = {
            "status": "done",
            "download_url": f"/download/{out_filename}",
            "task_id": task_id,
            "progress": 100
        }
    except Exception as e:
        import traceback
        traceback.print_exc()
        tasks_db[task_id] = {"status": "error", "message": str(e)}
        _set_model_state("omnivoice", status="error", detail=f"Lỗi TTS: {str(e)[:100]}", error=str(e))
    finally:
        if acquired_gpu:
            active_gpu_task["model_id"] = None
            active_gpu_task["task_id"] = None
            next_st = "running" if omnivoice_model is not None else "stopped"
            next_detail = "Đã nạp sẵn trong VRAM" if omnivoice_model is not None else "Đã dừng và xả khỏi VRAM"
            _set_model_state("omnivoice", status=next_st, detail=next_detail, active_delta=-1)
            try:
                gpu_task_lock.release()
            except Exception:
                pass

@app.post("/generate_audio_async")
def generate_audio_async(req: AudioAsyncRequest):
    task_id = f"tts_{int(time.time()*1000)}_{os.urandom(3).hex()}"
    tasks_db[task_id] = {"status": "pending", "progress": 0}
    threading.Thread(target=run_omnivoice_task, args=(task_id, req), daemon=True).start()
    return {"task_id": task_id, "status": "started"}

@app.post("/call_tool")
@app.post("/tools/call")
async def call_tool(request: Request):
    body = await request.json()
    tool_name = body.get("name") or body.get("tool")
    args = body.get("arguments") or body.get("args") or body
    
    if tool_name == "check_gpu_status":
        gpu_info = get_gpu_memory_info()
        return {"gpu": gpu_info["raw"], "gpu_memory": gpu_info, "status": "online", "models": list_managed_models()}

    elif tool_name == "restart_runtime":
        return restart_all_runtime()

    elif tool_name == "get_models":
        return get_models()

    elif tool_name == "control_model":
        return control_model_endpoint(str(args.get("model_id", "")), str(args.get("action", "")))
        
    elif tool_name == "omnivoice_tts":
        text = args.get("text", "")
        voice_name = args.get("voice", "yenai")
        ref_audio_b64 = args.get("ref_audio_base64", None)
        ref_text = args.get("ref_text", "")
        speed = float(args.get("speed", 1.0))
        num_step = int(args.get("num_step", 16))
        req_obj = AudioAsyncRequest(
            text=text,
            ref_audio_name=f"{voice_name}.wav",
            ref_audio_base64=ref_audio_b64,
            ref_text=ref_text,
            speed=speed,
            num_step=num_step
        )
        task_id = f"tool_{int(time.time()*1000)}_{os.urandom(3).hex()}"
        run_omnivoice_task(task_id, req_obj)
        result = tasks_db.get(task_id, {})
        if result.get("status") == "done":
            wav_path = os.path.join(OUTPUT_DIR, f"{task_id}.wav")
            with open(wav_path, "rb") as f:
                wav_b64 = base64.b64encode(f.read()).decode("ascii")
            return {"status": "success", "audio_base64": wav_b64, "download_url": result.get("download_url")}
        return {"status": "error", "error": result.get("message", "Xu ly that bai")}

    elif tool_name == "execute_code":
        code = args.get("code", "")
        language = args.get("language", "python")
        try:
            if language in ["bash", "sh"]:
                res = subprocess.run(code, shell=True, capture_output=True, text=True, timeout=120)
                return {"stdout": res.stdout, "stderr": res.stderr, "returncode": res.returncode}
            else:
                import io
                old_stdout = sys.stdout
                old_stderr = sys.stderr
                redirected_output = sys.stdout = io.StringIO()
                redirected_error = sys.stderr = io.StringIO()
                exec_globals = {}
                try:
                    exec(code, exec_globals)
                finally:
                    sys.stdout = old_stdout
                    sys.stderr = old_stderr
                return {"stdout": redirected_output.getvalue(), "stderr": redirected_error.getvalue(), "success": True}
        except Exception as e:
            return {"error": str(e), "success": False}

    elif tool_name in ["mineru_parse_pdf", "build_faiss_from_pdf"]:
        pdf_base64 = args.get("pdf_base64", "")
        filename = args.get("filename", "document.pdf")
        doc_type = args.get("doc_type", "qa_detailed")
        google_api_key = args.get("google_api_key", "")
        existing_faiss_b64 = args.get("existing_faiss_base64", "")
        existing_pkl_b64 = args.get("existing_pkl_base64", "")
        
        work_dir = "/tmp/mineru_work"
        os.makedirs(work_dir, exist_ok=True)
        pdf_path = os.path.join(work_dir, filename)
        with open(pdf_path, "wb") as f:
            f.write(base64.b64decode(pdf_base64))
            
        output_dir = os.path.join(work_dir, "output")
        os.makedirs(output_dir, exist_ok=True)
        
        markdown_content = ""
        # 1. Thu boc tach voi MinerU neu co
        try:
            cmd = f"magic-pdf -p '{pdf_path}' -o '{output_dir}' -m auto"
            subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=180)
            base_name = os.path.splitext(filename)[0]
            result_md_path = os.path.join(output_dir, base_name, "auto", f"{base_name}.md")
            if os.path.exists(result_md_path):
                with open(result_md_path, "r", encoding="utf-8") as f:
                    markdown_content = f.read()
        except Exception as e:
            print(f"[MinerU] Exception: {e}")
            
        # Fallback bang PyMuPDF hoac PyPDF
        if not markdown_content or len(markdown_content.strip()) < 30:
            try:
                import fitz
                doc = fitz.open(pdf_path)
                pages_text = []
                for idx, page in enumerate(doc):
                    t = page.get_text("text")
                    if t and t.strip():
                        pages_text.append(f"## Trang {idx + 1}\n{t.strip()}")
                if pages_text:
                    markdown_content = "\n\n".join(pages_text)
                    print(f"[PyMuPDF] Trich xuat {len(pages_text)} trang ({len(markdown_content)} ky tu) tu {filename}")
            except Exception as fe:
                print(f"[PyMuPDF] Fallback error: {fe}")
                try:
                    from pypdf import PdfReader
                    reader = PdfReader(pdf_path)
                    pages_text = []
                    for idx, page in enumerate(reader.pages):
                        t = page.extract_text()
                        if t and t.strip():
                            pages_text.append(f"## Trang {idx + 1}\n{t.strip()}")
                    if pages_text:
                        markdown_content = "\n\n".join(pages_text)
                except Exception as pe:
                    print(f"[PyPDF] Fallback error: {pe}")

        if not markdown_content or len(markdown_content.strip()) < 10:
            markdown_content = f"Tai lieu {filename} (Khong co noi dung van ban)"

        # 2. Chia nho van ban thanh Chunks (~800 ky tu)
        new_chunk_texts = []
        new_chunk_metas = []
        paras = [p.strip() for p in markdown_content.split("\n\n") if p.strip()]
        curr = ""
        for p in paras:
            if len(curr) + len(p) < 800:
                curr += ("\n\n" + p) if curr else p
            else:
                if curr:
                    new_chunk_texts.append(curr)
                    new_chunk_metas.append({"source": filename, "doc_type": doc_type, "chunk_id": len(new_chunk_texts)})
                curr = p
        if curr:
            new_chunk_texts.append(curr)
            new_chunk_metas.append({"source": filename, "doc_type": doc_type, "chunk_id": len(new_chunk_texts)})
            
        print(f"[FAISS] So doan moi cua {filename}: {len(new_chunk_texts)}")

        # 3. Nap chi muc FAISS cu neu co de tich luy
        faiss_b64 = None
        pkl_b64 = None
        total_chunks = len(new_chunk_texts)
        
        try:
            import faiss
            import numpy as np
            import pickle
            
            print("[FAISS] Dang tinh Vector Embeddings...")
            with gpu_task_lock:
                active_gpu_task["model_id"] = "mineru_faiss"
                active_gpu_task["task_id"] = filename
                _set_model_state("mineru_faiss", status="busy", detail=f"Đang lập chỉ mục PDF ({filename})...", error="", active_delta=1)
                try:
                    embed_model = get_embed_model()
                    new_vectors = embed_model.encode(new_chunk_texts, batch_size=64, show_progress_bar=False, normalize_embeddings=True)
                finally:
                    active_gpu_task["model_id"] = None
                    active_gpu_task["task_id"] = None
                    next_st = "running" if embed_model_cache is not None else "stopped"
                    _set_model_state("mineru_faiss", status=next_st, detail="Đã nạp Embeddings & sẵn sàng phân tích PDF" if embed_model_cache is not None else "Đã dừng và xả khỏi VRAM", active_delta=-1)
            dimension = new_vectors.shape[1] # 384
            
            existing_texts = []
            existing_metas = []
            index = None
            
            if existing_faiss_b64 and existing_pkl_b64:
                try:
                    old_faiss_file = os.path.join(work_dir, "old_index.faiss")
                    old_pkl_file = os.path.join(work_dir, "old_index.pkl")
                    with open(old_faiss_file, "wb") as f:
                        f.write(base64.b64decode(existing_faiss_b64))
                    with open(old_pkl_file, "wb") as f:
                        f.write(base64.b64decode(existing_pkl_b64))
                    
                    old_index = faiss.read_index(old_faiss_file)
                    with open(old_pkl_file, "rb") as f:
                        old_data = pickle.load(f)
                        existing_texts = old_data.get("texts", [])
                        existing_metas = old_data.get("metadatas", [])
                    
                    if old_index.d == dimension:
                        index = old_index
                        print(f"[FAISS] Nap thanh cong {len(existing_texts)} doan cu ({old_index.ntotal} vectors).")
                except Exception as oe:
                    print(f"[FAISS] Canh bao nap cu ({oe}), tao moi.")
                    index = None
            
            if index is None:
                index = faiss.IndexFlatIP(dimension)
                existing_texts = []
                existing_metas = []
                
            index.add(new_vectors.astype(np.float32))
            all_texts = existing_texts + new_chunk_texts
            all_metas = existing_metas + new_chunk_metas
            total_chunks = len(all_texts)
            
            faiss_file = os.path.join(work_dir, "index.faiss")
            pkl_file = os.path.join(work_dir, "index.pkl")
            
            faiss.write_index(index, faiss_file)
            with open(pkl_file, "wb") as f:
                pickle.dump({"texts": all_texts, "metadatas": all_metas, "dimension": dimension}, f)
                
            with open(faiss_file, "rb") as f:
                faiss_b64 = base64.b64encode(f.read()).decode("utf-8")
            with open(pkl_file, "rb") as f:
                pkl_b64 = base64.b64encode(f.read()).decode("utf-8")
                
            faiss_size = os.path.getsize(faiss_file)
            pkl_size = os.path.getsize(pkl_file)
            print(f"[FAISS] Tich luy thanh cong! Tong: {total_chunks} chunks ({index.ntotal} vectors). index.faiss: {faiss_size} bytes")
        except Exception as fe:
            print(f"[FAISS] Build error: {fe}")
            
        return {
            "success": True,
            "filename": filename,
            "doc_type": doc_type,
            "markdown": markdown_content,
            "new_chunks_count": len(new_chunk_texts),
            "chunks_count": total_chunks,
            "faiss_base64": faiss_b64,
            "pkl_base64": pkl_b64
        }
        
    return {"error": f"Unknown tool: {tool_name}"}

# 5. Khoi dong Web Server
def run_app():
    uvicorn.run(app, host="0.0.0.0", port=8000, log_level="warning")

threading.Thread(target=run_app, daemon=True).start()
time.sleep(2)

# 6. Tao Cloudflare Tunnel
print("\n" + "="*65)
print("DANG TAO DUONG HAM CHO ELECTRON APP...")
print("="*65)

subprocess.run("pkill -9 cloudflared", shell=True)
if os.path.exists("/tmp/cf.log"):
    os.remove("/tmp/cf.log")

subprocess.Popen("cloudflared tunnel --url http://localhost:8000 > /tmp/cf.log 2>&1 &", shell=True)

for i in range(25):
    time.sleep(1)
    if os.path.exists("/tmp/cf.log"):
        with open("/tmp/cf.log", "r") as f:
            content = f.read()
            match = re.search(r"https://[a-zA-Z0-9-]+.trycloudflare.com", content)
            if match:
                url = match.group(0)
                print("\n" + "="*65)
                print("COLAB GPU, FAISS & OMNIVOICE SERVER DA SAN SANG!")
                print(f"AITYPE_COLAB_URL: {url}")
                print("="*65 + "\n")
                break
