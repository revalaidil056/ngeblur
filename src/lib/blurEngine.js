// Mesin deteksi + render 100% di browser untuk Ngeblur (tanpa server).
// - File asli dibaca lokal lewat Object URL; tidak pernah diunggah ke mana pun.
// - Deteksi wajah memakai YuNet di Web Worker (WebGPU, fallback WASM).
// - Render blur, thumbnail, tracking, dan export foto terjadi di Canvas perangkat.
// Stub: Re-ID wajah (SFace) untuk masa depan belum diunduh/dipakai (~37 MB).
import { buildTracks, passesFaceFilter, MIN_FACE_SCORE, IMAGE_MIN_SCORE } from "./tracker";

export const SAMPLE_FPS = 4;
export const PADDING_RATIO = 0.14;
export const MAX_EXPORT_SIDE = 1920;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024; // 20 MB
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024; // 200 MB
export const MAX_VIDEO_DURATION_SEC = 600; // 10 menit

const MAX_IMAGE_DETECT_SIDE = 1280;
const MAX_VIDEO_DETECT_SIDE = 960;
const THUMB_SIZE = 160;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

// ---------------------------------------------------------------------------
// Revoke Object URL yang aman (hanya blob:, tidak dobel)
// ---------------------------------------------------------------------------

const revokedUrls = new Set();

export function revokeObjectUrl(url) {
  if (!url || typeof url !== "string" || !url.startsWith("blob:")) return;
  if (revokedUrls.has(url)) return;
  revokedUrls.add(url);
  try {
    URL.revokeObjectURL(url);
  } catch {
    /* noop */
  }
}

export function cleanupLocalAnalysis(analysis) {
  if (!analysis) return;
  const urls = new Set(
    [analysis.object_url, analysis.media_url, analysis.video_url].filter(Boolean)
  );
  for (const url of urls) revokeObjectUrl(url);
}

// ---------------------------------------------------------------------------
// Klien Web Worker deteksi (YuNet / onnxruntime-web)
// ---------------------------------------------------------------------------

let detectorWorker = null;
let detectorReady = null;
let detectorSeq = 0;
const detectorPending = new Map();

function handleWorkerMessage(event) {
  const msg = event.data || {};
  const entry = detectorPending.get(msg.id);
  if (!entry) return;
  if (msg.type === "progress") {
    entry.onProgress?.(msg.step, msg.total, msg.stage);
    return;
  }
  if (msg.type === "ready") {
    detectorPending.delete(msg.id);
    entry.resolve({ backend: msg.backend });
    return;
  }
  if (msg.type === "result") {
    detectorPending.delete(msg.id);
    entry.resolve({ faces: msg.faces || [], backend: msg.backend });
    return;
  }
  if (msg.type === "error") {
    detectorPending.delete(msg.id);
    entry.reject(new Error(msg.message || "Deteksi wajah gagal."));
  }
}

function rejectAllDetectorPending(err) {
  for (const entry of detectorPending.values()) entry.reject(err);
  detectorPending.clear();
}

function getDetectorWorker() {
  if (detectorWorker) return detectorWorker;
  const worker = new Worker(new URL("../workers/detectWorker.js", import.meta.url), {
    type: "module",
  });
  worker.onmessage = handleWorkerMessage;
  worker.onerror = (event) => {
    const err = new Error(
      event?.message || "Worker deteksi wajah gagal dimuat."
    );
    rejectAllDetectorPending(err);
    try {
      worker.terminate();
    } catch {
      /* noop */
    }
    if (detectorWorker === worker) {
      detectorWorker = null;
      detectorReady = null;
    }
  };
  detectorWorker = worker;
  return worker;
}

function sendWorkerRequest(payload, { transfer = [], onProgress } = {}) {
  return new Promise((resolve, reject) => {
    let worker;
    try {
      worker = getDetectorWorker();
    } catch (err) {
      reject(err);
      return;
    }
    const id = ++detectorSeq;
    detectorPending.set(id, { resolve, reject, onProgress });
    try {
      worker.postMessage({ ...payload, id }, transfer);
    } catch (err) {
      detectorPending.delete(id);
      reject(err);
    }
  });
}

// Muat model + sesi ORT sekali (WebGPU -> fallback WASM).
export function ensureDetector() {
  if (detectorReady) return detectorReady;
  detectorReady = sendWorkerRequest({ type: "init" })
    .then((res) => ({ backend: res.backend }))
    .catch((err) => {
      detectorReady = null;
      throw err;
    });
  return detectorReady;
}

export function disposeDetector() {
  if (detectorWorker) {
    try {
      detectorWorker.terminate();
    } catch {
      /* noop */
    }
  }
  detectorWorker = null;
  detectorReady = null;
  rejectAllDetectorPending(new Error("Detektor dihentikan."));
}

function detectBitmapWithWorker(bitmap, width, height, options = {}) {
  const { onProgress, tiles = true, tileEvery = 1, frameIndex = 0, signal } = options;
  return ensureDetector().then(() => {
    if (signal?.aborted) {
      try {
        bitmap?.close?.();
      } catch {
        /* noop */
      }
      throw new DOMException("Dibatalkan", "AbortError");
    }
    return sendWorkerRequest(
      { type: "detect", bitmap, width, height, tiles, tileEvery, frameIndex },
      { transfer: [bitmap], onProgress }
    );
  });
}

// ---------------------------------------------------------------------------
// Utilitas media lokal
// ---------------------------------------------------------------------------

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error("Gagal membaca file foto. Pastikan format gambar valid."));
    img.src = src;
  });
}

export function createVideoElement(src) {
  const video = document.createElement("video");
  video.preload = "auto";
  video.playsInline = true;
  video.src = src;
  return video;
}

export function waitForMediaEvent(el, eventName, errorMessage, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    let timer = null;
    const cleanup = () => {
      clearTimeout(timer);
      el.removeEventListener(eventName, onOk);
      el.removeEventListener("error", onErr);
    };
    const onOk = () => {
      cleanup();
      resolve();
    };
    const onErr = () => {
      cleanup();
      reject(new Error(errorMessage));
    };
    timer = setTimeout(() => {
      cleanup();
      reject(new Error(errorMessage));
    }, timeoutMs);
    el.addEventListener(eventName, onOk, { once: true });
    el.addEventListener("error", onErr, { once: true });
  });
}

function canvasToBlob(canvas, mime, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Gagal membuat data gambar dari canvas."))),
      mime,
      quality
    );
  });
}

function makeDetectCanvas(source, srcW, srcH, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Browser tidak mendukung Canvas 2D.");
  ctx.drawImage(source, 0, 0, w, h);
  return { canvas, ctx };
}

// Thumbnail lokal: crop kotak ternormalisasi (0-1) dari sumber media.
export function makeThumbnail(source, naturalW, naturalH, normBox) {
  if (!source || !normBox || naturalW <= 0 || naturalH <= 0) return "";
  const canvas = document.createElement("canvas");
  canvas.width = THUMB_SIZE;
  canvas.height = THUMB_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const padX = normBox.w * 0.1;
  const padY = normBox.h * 0.1;
  const nx0 = clamp(normBox.x - padX, 0, 1);
  const ny0 = clamp(normBox.y - padY, 0, 1);
  const nx1 = clamp(normBox.x + normBox.w + padX, 0, 1);
  const ny1 = clamp(normBox.y + normBox.h + padY, 0, 1);
  const px = nx0 * naturalW;
  const py = ny0 * naturalH;
  const pw = Math.max(1, nx1 * naturalW - px);
  const ph = Math.max(1, ny1 * naturalH - py);
  const side = Math.max(1, Math.min(pw, ph));
  const cx = px + (pw - side) / 2;
  const cy = py + (ph - side) / 2;
  const sx = clamp(cx, 0, Math.max(0, naturalW - side));
  const sy = clamp(cy, 0, Math.max(0, naturalH - side));

  try {
    ctx.drawImage(source, sx, sy, side, side, 0, 0, THUMB_SIZE, THUMB_SIZE);
    return canvas.toDataURL("image/jpeg", 0.85);
  } catch {
    return "";
  }
}

function normalizedToPixelBoxes(faces, width, height) {
  const boxes = [];
  for (const f of faces || []) {
    if (!f) continue;
    const x = clamp(Math.round(f.x * width), 0, width);
    const y = clamp(Math.round(f.y * height), 0, height);
    const w = clamp(Math.round(f.w * width), 0, width - x);
    const h = clamp(Math.round(f.h * height), 0, height - y);
    if (w < 4 || h < 4) continue;
    boxes.push({ x, y, w, h, score: Number(f.score) || 0 });
  }
  boxes.sort((a, b) => a.x - b.x || a.y - b.y);
  return boxes;
}

function seekVideo(video, time) {
  return new Promise((resolve) => {
    const maxTime = Math.max(0, (video.duration || 0) - 0.001);
    const target = clamp(time, 0, maxTime);
    if (!video.seeking && Math.abs(video.currentTime - target) < 0.001) {
      resolve();
      return;
    }
    let timer = null;
    const finish = () => {
      if (timer) clearTimeout(timer);
      video.removeEventListener("seeked", finish);
      requestAnimationFrame(() => resolve());
    };
    timer = setTimeout(finish, 4000);
    video.addEventListener("seeked", finish);
    try {
      video.currentTime = target;
    } catch {
      finish();
    }
  });
}

// ---------------------------------------------------------------------------
// Analisis FOTO (lokal penuh)
// ---------------------------------------------------------------------------

export async function analyzeImageFile(file, { onProgress, tiles = true, signal } = {}) {
  const report = (pct, msg) => {
    if (onProgress) onProgress(clamp(Math.round(pct), 0, 100), msg);
  };

  report(5, "Membaca foto di perangkat...");
  const objectUrl = URL.createObjectURL(file);
  let img;
  try {
    img = await loadImageElement(objectUrl);
  } catch (err) {
    revokeObjectUrl(objectUrl);
    throw err;
  }

  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  if (!width || !height) {
    revokeObjectUrl(objectUrl);
    throw new Error("Dimensi foto tidak valid.");
  }

  try {
    if (signal?.aborted) throw new DOMException("Dibatalkan", "AbortError");
    report(15, "Menyiapkan frame deteksi...");
    const { canvas } = makeDetectCanvas(img, width, height, MAX_IMAGE_DETECT_SIDE);
    if (typeof createImageBitmap !== "function") {
      throw new Error("Browser tidak mendukung createImageBitmap.");
    }
    const bitmap = await createImageBitmap(canvas);

    report(25, "Memuat model YuNet di browser...");
    const ready = await ensureDetector();

    report(40, "Mendeteksi wajah...");
    const { faces } = await detectBitmapWithWorker(bitmap, canvas.width, canvas.height, {
      tiles,
      signal,
      onProgress: (step, total) =>
        report(40 + (step / Math.max(1, total)) * 40, "Mendeteksi wajah..."),
    });
    if (signal?.aborted) throw new DOMException("Dibatalkan", "AbortError");

    report(85, "Menyiapkan thumbnail wajah...");
    const rawBoxes = normalizedToPixelBoxes(faces, width, height).filter((b) =>
      passesFaceFilter(b, width, height, { minScore: IMAGE_MIN_SCORE })
    );

    const tracks = [];
    const boxes = [];
    for (const b of rawBoxes) {
      const normBox = {
        x: b.x / width,
        y: b.y / height,
        w: b.w / width,
        h: b.h / height,
      };
      const thumbnailUrl = makeThumbnail(img, width, height, normBox);
      if (!thumbnailUrl) continue;
      const id = tracks.length + 1;
      boxes.push({ id, x: b.x, y: b.y, w: b.w, h: b.h });
      tracks.push({
        id,
        label: `Wajah #${id}`,
        thumbnail_url: thumbnailUrl,
        first_seen_sec: 0,
        frame_count: 1,
        score: b.score,
        norm_box: normBox,
      });
    }

    report(92, "Menyiapkan hasil...");
    report(100, "Deteksi selesai.");
    return {
      job_id: `local_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      media_type: "image",
      video_url: objectUrl,
      media_url: objectUrl,
      width,
      height,
      fps: 1,
      duration: 0,
      tracks,
      frames: { "0": boxes },
      backend: ready.backend,
      client_side: true,
      object_url: objectUrl,
      source_name: file.name || "foto",
      source_type: file.type || "",
      source_file: file,
    };
  } catch (err) {
    revokeObjectUrl(objectUrl);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Analisis VIDEO (sampling lokal + deteksi di worker + tracking)
// ---------------------------------------------------------------------------

export async function analyzeVideoFile(
  file,
  { onProgress, tiles = true, tileEvery = 2, signal } = {}
) {
  const report = (pct, msg) => {
    if (onProgress) onProgress(clamp(Math.round(pct), 0, 100), msg);
  };

  report(3, "Membaca video di perangkat...");
  if (file.size > MAX_VIDEO_BYTES) {
    throw new Error("Ukuran video melebihi batas 200 MB.");
  }
  const objectUrl = URL.createObjectURL(file);
  const video = createVideoElement(objectUrl);
  video.muted = true;

  try {
    await waitForMediaEvent(
      video,
      "loadedmetadata",
      "Gagal membaca file video. Pastikan format video valid.",
      30000
    );
    // Pastikan frame pertama sudah ter-decode sebelum sampling dimulai.
    if (video.readyState < 2) {
      await waitForMediaEvent(
        video,
        "loadeddata",
        "Gagal membaca frame video. Pastikan format video valid.",
        30000
      );
    }
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height || duration <= 0) {
      throw new Error("Dimensi atau durasi video tidak valid.");
    }
    if (duration > MAX_VIDEO_DURATION_SEC) {
      throw new Error("Durasi video melebihi batas 10 menit.");
    }
    if (signal?.aborted) throw new DOMException("Dibatalkan", "AbortError");

    const fps = SAMPLE_FPS;
    const frameCount = Math.max(
      1,
      Math.min(
        Math.floor(duration * fps),
        Math.round(MAX_VIDEO_DURATION_SEC * fps)
      )
    );
    const sampleTimes = [];
    for (let i = 0; i < frameCount; i++) {
      sampleTimes.push(Math.min(i / fps, Math.max(0, duration - 0.02)));
    }

    report(6, "Memuat model YuNet di browser...");
    const ready = await ensureDetector();

    if (typeof createImageBitmap !== "function") {
      throw new Error("Browser tidak mendukung createImageBitmap.");
    }
    const { canvas, ctx } = makeDetectCanvas(video, width, height, MAX_VIDEO_DETECT_SIDE);
    const sampleBoxes = [];

    for (let i = 0; i < frameCount; i++) {
      if (signal?.aborted) throw new DOMException("Dibatalkan", "AbortError");
      const base = 8 + (i / frameCount) * 52;
      const span = 52 / frameCount;
      report(base, `Mendeteksi wajah frame ${i + 1}/${frameCount}...`);

      await seekVideo(video, sampleTimes[i]);
      if (signal?.aborted) throw new DOMException("Dibatalkan", "AbortError");
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const bitmap = await createImageBitmap(canvas);
      const { faces } = await detectBitmapWithWorker(bitmap, canvas.width, canvas.height, {
        tiles,
        tileEvery,
        frameIndex: i,
        signal,
        onProgress: (step, total) =>
          report(
            base + (step / Math.max(1, total)) * span,
            `Mendeteksi wajah frame ${i + 1}/${frameCount}...`
          ),
      });
      sampleBoxes.push(
        normalizedToPixelBoxes(faces, width, height).filter((b) =>
          passesFaceFilter(b, width, height, { minScore: MIN_FACE_SCORE })
        )
      );
    }

    report(64, "Melacak & menghaluskan wajah...");
    const { frames, tracks: trackMeta } = buildTracks(sampleBoxes, {
      fps,
      frameCount,
      width,
      height,
    });

    const tracks = [];
    for (const meta of trackMeta) {
      if (signal?.aborted) throw new DOMException("Dibatalkan", "AbortError");
      const bestTime = clamp(
        (meta.bestIndex ?? meta.firstIndex) / fps,
        0,
        Math.max(0, duration - 0.05)
      );
      await seekVideo(video, bestTime);
      const thumbnailUrl = makeThumbnail(video, width, height, meta.normBox);
      if (!thumbnailUrl) continue;
      tracks.push({
        id: meta.id,
        label: `Wajah #${meta.id}`,
        thumbnail_url: thumbnailUrl,
        first_seen_sec: meta.firstSeenSec,
        frame_count: meta.frameCount,
        score: meta.bestScore,
        norm_box: meta.normBox,
      });
    }

    video.pause();
    report(100, "Deteksi selesai.");

    return {
      job_id: `local_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      media_type: "video",
      video_url: objectUrl,
      media_url: objectUrl,
      width,
      height,
      fps,
      duration,
      tracks,
      frames,
      backend: ready.backend,
      client_side: true,
      object_url: objectUrl,
      source_name: file.name || "video",
      source_type: file.type || "",
      source_file: file,
    };
  } catch (err) {
    revokeObjectUrl(objectUrl);
    throw err;
  } finally {
    video.removeAttribute("src");
    try {
      video.load();
    } catch {
      /* noop */
    }
  }
}

// ---------------------------------------------------------------------------
// Ambil kotak pada waktu tertentu (video: binary search + interpolasi kontinu)
// ---------------------------------------------------------------------------

// Cache timeline per objek analysis agar lookup per frame tetap cepat.
const timelineCache = new WeakMap();

function buildTimeline(analysis) {
  const frames = analysis?.frames || {};
  const fps = analysis?.fps > 0 ? analysis.fps : SAMPLE_FPS;
  const frameW = analysis?.width || 0;
  const frameH = analysis?.height || 0;
  let frameCount = 1;
  for (const key of Object.keys(frames)) {
    const idx = Number(key);
    if (Number.isFinite(idx) && idx + 1 > frameCount) frameCount = idx + 1;
  }
  const byId = new Map();
  for (let i = 0; i < frameCount; i++) {
    const list = frames[String(i)] || [];
    for (const box of list) {
      if (!box || box.id == null) continue;
      // Lapisan pengaman: kotak AI yang tidak wajar tidak pernah dirender.
      if (!passesFaceFilter(box, frameW, frameH, { minScore: 0 })) continue;
      let arr = byId.get(box.id);
      if (!arr) {
        arr = [];
        byId.set(box.id, arr);
      }
      arr.push({ index: i, box });
    }
  }
  const tracks = [];
  for (const [, keys] of byId) {
    keys.sort((a, b) => a.index - b.index);
    tracks.push(keys);
  }
  return { fps, frameCount, tracks };
}

function getTimeline(analysis) {
  let timeline = timelineCache.get(analysis);
  if (!timeline) {
    timeline = buildTimeline(analysis);
    timelineCache.set(analysis, timeline);
  }
  return timeline;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpBox(a, b, t) {
  return {
    id: a.id,
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    w: lerp(a.w, b.w, t),
    h: lerp(a.h, b.h, t),
    score: lerp(Number(a.score) || 0, Number(b.score) || 0, t),
  };
}

const VEL_PAD_MIN_SPEED = 0.35; // diagonal wajah per detik
const VEL_PAD_MAX_SPEED = 1.4;
const VEL_PAD_RATIO = 0.12;
const VEL_LOOKAHEAD_SEC = 0.04;

// Pad kecil hanya saat wajah bergerak cepat agar tetap tertutup tanpa membesar saat diam.
function applyVelocityPad(box, vx, vy) {
  const d = Math.max(1, Math.hypot(box.w, box.h));
  const speedNorm = Math.hypot(vx, vy) / d;
  const fast = clamp(
    (speedNorm - VEL_PAD_MIN_SPEED) / (VEL_PAD_MAX_SPEED - VEL_PAD_MIN_SPEED),
    0,
    1
  );
  if (fast <= 0) return box;
  const pad = VEL_PAD_RATIO * fast;
  const cx = box.x + box.w / 2 + vx * VEL_LOOKAHEAD_SEC * fast;
  const cy = box.y + box.h / 2 + vy * VEL_LOOKAHEAD_SEC * fast;
  const w = box.w * (1 + pad);
  const h = box.h * (1 + pad);
  return {
    ...box,
    x: cx - w / 2,
    y: cy - h / 2,
    w,
    h,
  };
}

export function getBoxesAtTime(analysis, timeSec = 0) {
  const frames = analysis?.frames || {};
  if (!analysis || analysis.media_type === "image") {
    return frames["0"] || [];
  }
  const timeline = getTimeline(analysis);
  const { fps, frameCount, tracks } = timeline;
  const exact = clamp((Number(timeSec) || 0) * fps, 0, frameCount - 1);
  const out = [];

  for (const keys of tracks) {
    const n = keys.length;
    if (n === 0) continue;
    if (exact < keys[0].index - 1e-6) continue;
    if (exact > keys[n - 1].index + 1e-6) continue;

    // Binary search: keyframe terakhir dengan index <= exact.
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (keys[mid].index <= exact) lo = mid;
      else hi = mid - 1;
    }
    const a = keys[lo];
    const b = keys[lo + 1] || null;
    let box;
    let vx = 0;
    let vy = 0;

    if (b && b.index > a.index) {
      const span = b.index - a.index;
      const t = clamp((exact - a.index) / span, 0, 1);
      box = lerpBox(a.box, b.box, t);
      const dtSec = span / fps;
      vx = (b.box.x - a.box.x) / dtSec;
      vy = (b.box.y - a.box.y) / dtSec;
    } else {
      box = { ...a.box };
    }

    out.push(applyVelocityPad(box, vx, vy));
  }

  return out;
}

// ---------------------------------------------------------------------------
// Render efek ke canvas (Gaussian elips feathered / Pixelate / Blackbox)
// ---------------------------------------------------------------------------

function drawEllipsePath(ctx, cx, cy, rx, ry) {
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
}

// ---------------------------------------------------------------------------
// Renderer cepat satu-lintasan (single-pass) dengan kanvas offscreen modul.
// - Kanvas offscreen dipakai ulang (tidak ada createElement per frame).
// - Gaussian: seluruh frame di-downscale + di-blur SEKALI, lalu semua elips
//   wajah di-stamp lewat mask elips bertepi lembut (feathered) yang di-cache.
//   Jadi 1 wajah vs 50 wajah biayanya hampir sama.
// ---------------------------------------------------------------------------

const scratch = {
  blurSrc: null,
  blurDst: null,
  mask: null,
  stamp: null,
  small: null,
  effect: null,
  maskKey: "",
};

function getScratch(name, w, h) {
  let c = scratch[name];
  if (!c) {
    c = document.createElement("canvas");
    scratch[name] = c;
  }
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return c;
}

function getCtx(canvas) {
  const ctx = canvas.getContext("2d");
  if (ctx) ctx.globalCompositeOperation = "source-over";
  return ctx;
}

function fillFeatheredEllipse(mCtx, cx, cy, rx, ry) {
  mCtx.save();
  mCtx.translate(cx, cy);
  mCtx.scale(Math.max(0.5, rx), Math.max(0.5, ry));
  const g = mCtx.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.62, "rgba(255,255,255,1)");
  g.addColorStop(0.84, "rgba(255,255,255,0.62)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  mCtx.fillStyle = g;
  mCtx.beginPath();
  mCtx.arc(0, 0, 1, 0, Math.PI * 2);
  mCtx.fill();
  mCtx.restore();
}

// Padding elips proporsional terhadap w/h kotak (bukan lingkaran), dengan batas aman.
function paddedRect(box, mediaW, mediaH, paddingRatio) {
  const ratio = clamp(Number(paddingRatio) || 0, 0, 0.2);
  const px = Math.min(Math.max(0, box.w) * ratio, Math.max(0, box.w) * 0.2);
  const py = Math.min(Math.max(0, box.h) * ratio, Math.max(0, box.h) * 0.2);
  const x1 = clamp(box.x - px, 0, mediaW);
  const y1 = clamp(box.y - py, 0, mediaH);
  const x2 = clamp(box.x + box.w + px, 0, mediaW);
  const y2 = clamp(box.y + box.h + py, 0, mediaH);
  return { x1, y1, x2, y2, w: Math.max(0, x2 - x1), h: Math.max(0, y2 - y1) };
}

function renderGaussianAll(ctx, source, outW, outH, boxes, strength, mediaW, mediaH, paddingRatio) {
  const maxSide = Math.max(outW, outH);
  const lowMax = clamp(Math.round(maxSide * 0.5), 160, 720);
  const scale = Math.min(1, lowMax / maxSide);
  const bw = Math.max(8, Math.round(outW * scale));
  const bh = Math.max(8, Math.round(outH * scale));

  // 1) Gambar seluruh frame sekali ke buffer kecil.
  const srcC = getScratch("blurSrc", bw, bh);
  const srcCtx = getCtx(srcC);
  if (!srcCtx) return;
  srcCtx.clearRect(0, 0, bw, bh);
  srcCtx.imageSmoothingEnabled = true;
  srcCtx.drawImage(source, 0, 0, bw, bh);

  // 2) Blur buffer kecil SEKALI (bukan per wajah). Tidak pakai ctx.filter karena
  //    Safari iOS / WebKit sering mengabaikannya. Pakai multi-pass downscale /
  //    upscale dengan imageSmoothingEnabled=true agar konsisten di semua browser.
  const dstC = getScratch("blurDst", bw, bh);
  const dstCtx = getCtx(dstC);
  if (!dstCtx) return;
  dstCtx.clearRect(0, 0, bw, bh);
  dstCtx.imageSmoothingEnabled = true;
  dstCtx.drawImage(srcC, 0, 0);
  const radius = clamp(1 + strength * 0.13, 2, 20);
  // Multi-pass blur: perkecil lalu perbesar kembali dengan smoothing, berulang.
  // Jumlah pass mengikuti intensitas (radius) agar slider tetap berpengaruh.
  const passes = clamp(Math.round(radius / 2.5), 1, 6);
  const smallC = getScratch("blurSmall", Math.max(4, Math.round(bw * 0.6)), Math.max(4, Math.round(bh * 0.6)));
  for (let p = 0; p < passes; p++) {
    const factor = 0.6;
    const sw = Math.max(4, Math.round(dstC.width * factor));
    const sh = Math.max(4, Math.round(dstC.height * factor));
    if (smallC.width !== sw || smallC.height !== sh) {
      smallC.width = sw;
      smallC.height = sh;
    }
    const sCtx = smallC.getContext("2d");
    if (!sCtx) return;
    sCtx.imageSmoothingEnabled = true;
    sCtx.imageSmoothingQuality = "high";
    sCtx.clearRect(0, 0, sw, sh);
    sCtx.drawImage(dstC, 0, 0, sw, sh);
    dstCtx.imageSmoothingEnabled = true;
    dstCtx.imageSmoothingQuality = "high";
    dstCtx.clearRect(0, 0, dstC.width, dstC.height);
    dstCtx.drawImage(smallC, 0, 0, dstC.width, dstC.height);
  }

  // 3) Mask elips feathered (cache key dari posisi elips di buffer kecil).
  const sx = bw / mediaW;
  const sy = bh / mediaH;
  const ellipses = [];
  let key = `${bw}x${bh}`;
  for (const box of boxes) {
    const r = paddedRect(box, mediaW, mediaH, paddingRatio);
    if (r.w < 2 || r.h < 2) continue;
    const cx = ((r.x1 + r.x2) / 2) * sx;
    const cy = ((r.y1 + r.y2) / 2) * sy;
    const rx = (r.w / 2) * sx;
    const ry = (r.h / 2) * sy;
    ellipses.push([cx, cy, rx, ry]);
    key += `|${cx.toFixed(1)},${cy.toFixed(1)},${rx.toFixed(1)},${ry.toFixed(1)}`;
  }
  if (ellipses.length === 0) return;

  const maskC = getScratch("mask", bw, bh);
  const mCtx = getCtx(maskC);
  if (!mCtx) return;
  if (key !== scratch.maskKey) {
    mCtx.clearRect(0, 0, bw, bh);
    for (const [cx, cy, rx, ry] of ellipses) {
      fillFeatheredEllipse(mCtx, cx, cy, rx * 1.08, ry * 1.08);
    }
    scratch.maskKey = key;
  }

  // 4) Stamp frame-blur lewat mask lalu tempel ke kanvas output (1 drawImage).
  const stampC = getScratch("stamp", bw, bh);
  const sCtx = getCtx(stampC);
  if (!sCtx) return;
  sCtx.clearRect(0, 0, bw, bh);
  sCtx.drawImage(dstC, 0, 0);
  sCtx.globalCompositeOperation = "destination-in";
  sCtx.drawImage(maskC, 0, 0);
  sCtx.globalCompositeOperation = "source-over";

  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(stampC, 0, 0, outW, outH);
}

function renderPixelateAll(ctx, source, outW, outH, boxes, strength, mediaW, mediaH, paddingRatio, srcW, srcH) {
  const sxOut = outW / mediaW;
  const syOut = outH / mediaH;
  const sxSrc = srcW / mediaW;
  const sySrc = srcH / mediaH;
  const strengthNorm = clamp(Number(strength) || 1, 1, 100) / 100;

  for (const box of boxes) {
    const r = paddedRect(box, mediaW, mediaH, paddingRatio);
    const x1 = clamp(Math.round(r.x1 * sxOut), 0, outW);
    const y1 = clamp(Math.round(r.y1 * syOut), 0, outH);
    const x2 = clamp(Math.round(r.x2 * sxOut), 0, outW);
    const y2 = clamp(Math.round(r.y2 * syOut), 0, outH);
    const rw = x2 - x1;
    const rh = y2 - y1;
    if (rw < 2 || rh < 2) continue;

    const sx1 = clamp(Math.round(r.x1 * sxSrc), 0, srcW);
    const sy1 = clamp(Math.round(r.y1 * sySrc), 0, srcH);
    const sw2 = clamp(Math.round(r.w * sxSrc), 1, srcW - sx1);
    const sh2 = clamp(Math.round(r.h * sySrc), 1, srcH - sy1);

    // Ukuran blok berbasis lebar wajah, dibatasi 6-28px agar tidak raksasa.
    const faceW = Math.max(1, box.w * sxOut);
    const blockSize = Math.max(
      6,
      Math.min(28, Math.round(faceW * (0.025 + 0.06 * strengthNorm)))
    );
    const smallW = Math.max(1, Math.round(rw / blockSize));
    const smallH = Math.max(1, Math.round(rh / blockSize));

    const smallC = getScratch("small", smallW, smallH);
    const sCtx = getCtx(smallC);
    if (!sCtx) continue;
    sCtx.imageSmoothingEnabled = true;
    sCtx.clearRect(0, 0, smallW, smallH);
    sCtx.drawImage(source, sx1, sy1, sw2, sh2, 0, 0, smallW, smallH);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    drawEllipsePath(ctx, x1 + rw / 2, y1 + rh / 2, rw / 2, rh / 2);
    ctx.clip();
    ctx.drawImage(smallC, 0, 0, smallW, smallH, x1, y1, rw, rh);
    ctx.restore();
  }
}

function renderBlackboxAll(ctx, outW, outH, boxes, mediaW, mediaH, paddingRatio) {
  const sx = outW / mediaW;
  const sy = outH / mediaH;
  ctx.save();
  ctx.fillStyle = "#000000";
  for (const box of boxes) {
    const r = paddedRect(box, mediaW, mediaH, paddingRatio);
    const x1 = r.x1 * sx;
    const y1 = r.y1 * sy;
    const rw = r.w * sx;
    const rh = r.h * sy;
    if (rw < 2 || rh < 2) continue;
    drawEllipsePath(ctx, x1 + rw / 2, y1 + rh / 2, rw / 2, rh / 2);
    ctx.fill();
  }
  ctx.restore();
}

// Gambar ulang frame + semua efek dalam satu lintasan.
// Bila `source === canvas`, frame dianggap sudah ada di kanvas (mis. frame video).
export function drawFrameToCanvas(
  canvas,
  source,
  mediaWidth,
  mediaHeight,
  boxes,
  style,
  strength,
  paddingRatio = PADDING_RATIO
) {
  const ctx = canvas.getContext("2d");
  if (!ctx || !source) return;
  const outW = canvas.width;
  const outH = canvas.height;
  const selfSource = source === canvas;
  const mw = mediaWidth > 0 ? mediaWidth : 1;
  const mh = mediaHeight > 0 ? mediaHeight : 1;

  if (!selfSource) {
    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.filter = "none";
    ctx.clearRect(0, 0, outW, outH);
    ctx.drawImage(source, 0, 0, outW, outH);
    ctx.restore();
  }

  const list = boxes || [];
  if (list.length === 0) return;

  if (style === "blackbox") {
    renderBlackboxAll(ctx, outW, outH, list, mw, mh, paddingRatio);
    return;
  }
  if (style === "pixelate") {
    const srcW = selfSource ? outW : source.videoWidth || source.naturalWidth || source.width || mw;
    const srcH = selfSource ? outH : source.videoHeight || source.naturalHeight || source.height || mh;
    renderPixelateAll(ctx, source, outW, outH, list, strength, mw, mh, paddingRatio, srcW, srcH);
    return;
  }
  renderGaussianAll(ctx, source, outW, outH, list, strength, mw, mh, paddingRatio);
}

// Kompatibilitas: efek untuk satu kotak pada kanvas yang sudah berisi frame.
export function applyFaceEffect(canvas, box, style, strength, paddingRatio = PADDING_RATIO) {
  if (!canvas || !box) return;
  drawFrameToCanvas(
    canvas,
    canvas,
    canvas.width,
    canvas.height,
    [box],
    style,
    strength,
    paddingRatio
  );
}

export function strokeBoxOutline(canvas, box, mediaWidth, mediaHeight) {
  const ctx = canvas.getContext("2d");
  if (!ctx || !box) return;
  const r = paddedRect(box, mediaWidth, mediaHeight, PADDING_RATIO);
  const scaleX = canvas.width / mediaWidth;
  const scaleY = canvas.height / mediaHeight;
  ctx.save();
  ctx.strokeStyle = "rgba(70,136,241,0.95)";
  ctx.lineWidth = Math.max(1.5, canvas.width / 500);
  ctx.beginPath();
  ctx.ellipse(
    ((r.x1 + r.x2) / 2) * scaleX,
    ((r.y1 + r.y2) / 2) * scaleY,
    Math.max(1, (r.w / 2) * scaleX),
    Math.max(1, (r.h / 2) * scaleY),
    0,
    0,
    Math.PI * 2
  );
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Export foto full-res (canvas.toBlob)
// ---------------------------------------------------------------------------

function pickOutputType(analysis) {
  const name = (analysis.source_name || "").toLowerCase();
  const type = (analysis.source_type || "").toLowerCase();
  if (type === "image/png" || name.endsWith(".png")) return { mime: "image/png", ext: "png" };
  if (type === "image/webp" || name.endsWith(".webp")) return { mime: "image/webp", ext: "webp" };
  return { mime: "image/jpeg", ext: "jpg" };
}

function buildOutputFilename(analysis, ext) {
  const raw = analysis.source_name || "media";
  const base = raw.replace(/\.[^.]+$/, "") || "media";
  return `${base}_blurred.${ext}`;
}

export async function renderImageToBlob(
  analysis,
  { boxes = [], style = "gaussian", strength = 38 } = {}
) {
  const src = analysis.media_url || analysis.video_url;
  if (!src) throw new Error("Sumber foto tidak ditemukan.");
  const img = await loadImageElement(src);
  const width = analysis.width || img.naturalWidth || img.width;
  const height = analysis.height || img.naturalHeight || img.height;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Browser tidak mendukung Canvas 2D.");
  drawFrameToCanvas(canvas, img, width, height, boxes, style, strength);

  const { mime, ext } = pickOutputType(analysis);
  const blob = await canvasToBlob(canvas, mime, 0.95);
  return {
    blob,
    url: URL.createObjectURL(blob),
    mime,
    filename: buildOutputFilename(analysis, ext),
    format: ext,
    fallback: false,
  };
}
