"""FaceBlur hybrid backend.

Hanya 3 endpoint:
  GET  /health         -> status + nama backend detektor aktif
  POST /detect-frame   -> 1 frame gambar (raw body) -> koordinat wajah ternormalisasi
  POST /detect-frames  -> batch frame (JSON base64)  -> koordinat wajah ternormalisasi

Bytes di-decode langsung di RAM (np.frombuffer + cv2.imdecode).
Tidak ada file media yang ditulis ke disk.
"""
import base64
import binascii
import logging
import os
import threading
from contextlib import asynccontextmanager
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
log = logging.getLogger("faceblur")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.path.join(BASE_DIR, "models")

ALLOWED_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
MAX_FRAME_BYTES = 15 * 1024 * 1024
MAX_BATCH_FRAMES = 120


# ---------------------------------------------------------------------------
# Detektor (singleton, dimuat sekali saat startup)
# ---------------------------------------------------------------------------

def _normalize_boxes(
    boxes: List[Tuple[float, float, float, float, float]], img_w: int, img_h: int
) -> List[Dict[str, float]]:
    out: List[Dict[str, float]] = []
    for x, y, w, h, score in boxes:
        nx = max(0.0, min(1.0, x / img_w))
        ny = max(0.0, min(1.0, y / img_h))
        nw = max(0.0, min(1.0 - nx, w / img_w))
        nh = max(0.0, min(1.0 - ny, h / img_h))
        if nw <= 0.002 or nh <= 0.002:
            continue
        out.append(
            {
                "x": round(float(nx), 6),
                "y": round(float(ny), 6),
                "w": round(float(nw), 6),
                "h": round(float(nh), 6),
                "score": round(float(score), 4),
            }
        )
    return out


class ScrfdDetector:
    name = "scrfd"

    def __init__(self) -> None:
        from insightface.app import FaceAnalysis  # type: ignore

        model_name = os.getenv("SCRFD_MODEL", "buffalo_l")
        self._app = FaceAnalysis(name=model_name, providers=["CPUExecutionProvider"])
        self._app.prepare(ctx_id=-1, det_size=(1280, 1280), det_thresh=0.45)

    def detect(self, img_bgr: np.ndarray) -> List[Tuple[float, float, float, float, float]]:
        faces = self._app.get(img_bgr)
        out = []
        for f in faces:
            x1, y1, x2, y2 = [float(v) for v in f.bbox[:4]]
            score = float(getattr(f, "det_score", 1.0))
            out.append((x1, y1, x2 - x1, y2 - y1, score))
        return out


class YoloDetector:
    name = "yolo"

    def __init__(self, weights: str) -> None:
        from ultralytics import YOLO  # type: ignore

        self._model = YOLO(weights)
        self._kwargs = dict(imgsz=1280, conf=0.32, iou=0.45, verbose=False)

    def detect(self, img_bgr: np.ndarray) -> List[Tuple[float, float, float, float, float]]:
        results = self._model.predict(img_bgr, **self._kwargs)
        out = []
        for r in results:
            boxes = getattr(r, "boxes", None)
            if boxes is None:
                continue
            for row in boxes:
                x1, y1, x2, y2 = [float(v) for v in row.xyxy[0].tolist()]
                score = float(row.conf[0])
                out.append((x1, y1, x2 - x1, y2 - y1, score))
        return out


class YunetDetector:
    name = "yunet"

    def __init__(self, model_path: str) -> None:
        if not os.path.isfile(model_path):
            raise FileNotFoundError(f"Model YuNet tidak ditemukan: {model_path}")
        self._model_path = model_path
        self._det = cv2.FaceDetectorYN.create(
            model_path,
            "",
            (320, 320),
            score_threshold=0.45,
            nms_threshold=0.3,
            top_k=5000,
        )

    def detect(self, img_bgr: np.ndarray) -> List[Tuple[float, float, float, float, float]]:
        h, w = img_bgr.shape[:2]
        self._det.setInputSize((w, h))
        _, faces = self._det.detect(img_bgr)
        out = []
        if faces is None:
            return out
        for row in faces:
            x, y, bw, bh = [float(v) for v in row[:4]]
            score = float(row[-1])
            out.append((x, y, bw, bh, score))
        return out


class DetectorManager:
    def __init__(self) -> None:
        self.backend: Optional[Any] = None
        self.backend_name: str = "none"
        self._lock = threading.Lock()

    def load(self) -> None:
        attempts = []

        # 1) SCRFD (InsightFace)
        try:
            self.backend = ScrfdDetector()
            self.backend_name = "scrfd"
            log.info("[startup] Detector aktif: scrfd (InsightFace, det_size=1280, det_thresh=0.45)")
            return
        except Exception as exc:  # noqa: BLE001
            attempts.append(f"scrfd: {type(exc).__name__}: {exc}")

        # 2) YOLO (models/yolov8n-face.pt)
        yolo_path = os.path.join(MODELS_DIR, "yolov8n-face.pt")
        try:
            if not os.path.isfile(yolo_path):
                raise FileNotFoundError("models/yolov8n-face.pt tidak ada")
            self.backend = YoloDetector(yolo_path)
            self.backend_name = "yolo"
            log.info("[startup] Detector aktif: yolo (yolov8n-face, imgsz=1280, conf=0.32, iou=0.45)")
            return
        except Exception as exc:  # noqa: BLE001
            attempts.append(f"yolo: {type(exc).__name__}: {exc}")

        # 3) YuNet (fallback terakhir)
        yunet_path = os.path.join(MODELS_DIR, "face_detection_yunet_2023mar.onnx")
        try:
            self.backend = YunetDetector(yunet_path)
            self.backend_name = "yunet"
            log.info("[startup] Detector aktif: yunet (face_detection_yunet_2023mar.onnx)")
            return
        except Exception as exc:  # noqa: BLE001
            attempts.append(f"yunet: {type(exc).__name__}: {exc}")

        log.error("[startup] Tidak ada detektor yang berhasil dimuat: %s", " | ".join(attempts))
        raise RuntimeError("Tidak ada detektor wajah yang tersedia.")

    def detect(self, img_bgr: np.ndarray) -> List[Dict[str, float]]:
        if self.backend is None:
            raise RuntimeError("Detektor belum dimuat.")
        h, w = img_bgr.shape[:2]
        with self._lock:
            boxes = self.backend.detect(img_bgr)
        return _normalize_boxes(boxes, w, h)


manager = DetectorManager()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    manager.load()
    yield


app = FastAPI(title="FaceBlur Detect API", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.middleware("http")
async def no_store(request: Request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    return response


def _decode_bytes(data: bytes) -> Optional[np.ndarray]:
    if not data:
        return None
    buf = np.frombuffer(data, dtype=np.uint8)
    img = cv2.imdecode(buf, cv2.IMREAD_COLOR)
    if img is None or img.size == 0:
        return None
    return img


def _json_error(status: int, detail: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"detail": detail})


@app.get("/health")
async def health() -> Dict[str, str]:
    return {"status": "ok", "backend": manager.backend_name}


@app.post("/detect-frame")
async def detect_frame(request: Request):
    content_type = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
    if content_type not in ("image/jpeg", "image/jpg", "image/png", "image/webp"):
        return _json_error(415, "Gunakan Content-Type image/jpeg, image/png, atau image/webp.")

    data = await request.body()
    if len(data) > MAX_FRAME_BYTES:
        return _json_error(413, "Frame terlalu besar.")
    img = _decode_bytes(data)
    if img is None:
        return _json_error(400, "Frame tidak bisa di-decode.")

    faces = manager.detect(img)
    h, w = img.shape[:2]
    log.info("[detect-frame] backend=%s faces=%d size=%dx%d", manager.backend_name, len(faces), w, h)
    return {
        "backend": manager.backend_name,
        "width": w,
        "height": h,
        "faces": faces,
    }


@app.post("/detect-frames")
async def detect_frames(request: Request):
    try:
        payload = await request.json()
    except Exception:  # noqa: BLE001
        return _json_error(400, "Body harus JSON: {\"frames\": [\"<base64>\", ...]}.")

    raw_frames = payload.get("frames") if isinstance(payload, dict) else None
    if not isinstance(raw_frames, list) or not raw_frames:
        return _json_error(422, "Field 'frames' harus berisi daftar frame base64.")
    if len(raw_frames) > MAX_BATCH_FRAMES:
        return _json_error(413, f"Maksimal {MAX_BATCH_FRAMES} frame per batch.")

    results: List[Dict[str, Any]] = []
    total_faces = 0
    for index, raw in enumerate(raw_frames):
        if not isinstance(raw, str) or not raw:
            results.append({"index": index, "width": 0, "height": 0, "faces": []})
            continue
        encoded = raw.split(",", 1)[1] if raw.startswith("data:") else raw
        try:
            data = base64.b64decode(encoded, validate=False)
        except (binascii.Error, ValueError):
            results.append({"index": index, "width": 0, "height": 0, "faces": []})
            continue
        img = _decode_bytes(data)
        if img is None:
            results.append({"index": index, "width": 0, "height": 0, "faces": []})
            continue
        faces = manager.detect(img)
        total_faces += len(faces)
        h, w = img.shape[:2]
        results.append({"index": index, "width": w, "height": h, "faces": faces})

    log.info(
        "[detect-frames] backend=%s frames=%d total_faces=%d",
        manager.backend_name,
        len(results),
        total_faces,
    )
    return {"backend": manager.backend_name, "frames": results}
