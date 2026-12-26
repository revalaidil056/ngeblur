// Mesin analisis + render hybrid untuk FaceBlur.
// - File asli dibaca lokal lewat Object URL; tidak pernah diunggah penuh.
// - Hanya frame resolusi rendah (JPEG) yang dikirim ke /detect-frame atau /detect-frames.
// - Pemetaan koordinat, thumbnail, tracking, interpolasi, dan render blur 100% di browser.
import { detectFrame, detectFrames } from "./faceApi";

export const SAMPLE_FPS = 4;
export const PADDING_RATIO = 0.14;

const MAX_IMAGE_DETECT_SIDE = 1280;
const MAX_VIDEO_DETECT_SIDE = 960;
const MAX_VIDEO_DURATION_SEC = 600;
const THUMB_SIZE = 160;
const DETECT_JPEG_QUALITY = 0.85;
const SAMPLE_JPEG_QUALITY = 0.8;
const MAX_EXPORT_SIDE = 1920;
const TRACK_IOU_THRESHOLD = 0.3;
const MAX_INTERP_GAP = 3;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function revokeObjectUrl(url) {
  if (url && typeof url === "string" && url.startsWith("blob:")) {
    URL.revokeObjectURL(url);
  }
}

export function cleanupLocalAnalysis(analysis) {
  if (!analysis || !analysis.client_side) return;
  revokeObjectUrl(analysis.object_url || analysis.media_url);
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Gagal membaca file foto. Pastikan format gambar valid."));
    img.src = src;
  });
}

export function createVideoElement(src) {
  const video = document.createElement("video");
  video.preload = "auto";
  video.playsInline = true;
  video.muted = false;
  video.src = src;
  return video;
}

function waitForMediaEvent(el, eventName, errorMessage, timeoutMs = 20000) {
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

function makeThumbnail(source, naturalW, naturalH, box) {
  const canvas = document.createElement("canvas");
  canvas.width = THUMB_SIZE;
  canvas.height = THUMB_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const padX = box.w * 0.1;
  const padY = box.h * 0.1;
  const sx = clamp(box.x - padX, 0, naturalW);
  const sy = clamp(box.y - padY, 0, naturalH);
  const sw = Math.max(1, clamp(box.x + box.w + padX, 0, naturalW) - sx);
  const sh = Math.max(1, clamp(box.y + box.h + padY, 0, naturalH) - sy);
  const side = Math.min(sw, sh);
  const cx = sx + (sw - side) / 2;
  const cy = sy + (sh - side) / 2;
  ctx.drawImage(source, cx, cy, side, side, 0, 0, THUMB_SIZE, THUMB_SIZE);
  return canvas.toDataURL("image/jpeg", 0.85);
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

// ---------------------------------------------------------------------------
// Analisis FOTO
// ---------------------------------------------------------------------------

export async function analyzeImageFile(file, { onProgress } = {}) {
  const report = (pct, msg) => {
    if (onProgress) onProgress(pct, msg);
  };

  report(8, "Membaca foto di perangkat...");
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
    report(30, "Menyiapkan frame deteksi...");
    const { canvas } = makeDetectCanvas(img, width, height, MAX_IMAGE_DETECT_SIDE);
    const jpegBlob = await canvasToBlob(canvas, "image/jpeg", DETECT_JPEG_QUALITY);

    report(50, "Mendeteksi wajah...");
    const detected = await detectFrame(jpegBlob);

    report(82, "Menyiapkan thumbnail wajah...");
    const rawBoxes = normalizedToPixelBoxes(detected.faces, width, height);
    const tracks = [];
    const boxes = [];
    rawBoxes.forEach((b, index) => {
      const id = index + 1;
      const box = { id, x: b.x, y: b.y, w: b.w, h: b.h };
      const thumbnailUrl = makeThumbnail(img, width, height, box);
      if (!thumbnailUrl) return;
      boxes.push(box);
      tracks.push({
        id,
        label: `Wajah #${id}`,
        thumbnail_url: thumbnailUrl,
        first_seen_sec: 0,
        frame_count: 1,
      });
    });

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
      backend: detected.backend,
      client_side: true,
      object_url: objectUrl,
      source_name: file.name || "foto",
      source_type: file.type || "",
    };
  } catch (err) {
    revokeObjectUrl(objectUrl);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Analisis VIDEO (sampling lokal + batch server + tracking IoU + interpolasi)
// ---------------------------------------------------------------------------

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

function iou(a, b) {
  const ix1 = Math.max(a.x, b.x);
  const iy1 = Math.max(a.y, b.y);
  const ix2 = Math.min(a.x + a.w, b.x + b.w);
  const iy2 = Math.min(a.y + a.h, b.y + b.h);
  const iw = Math.max(0, ix2 - ix1);
  const ih = Math.max(0, iy2 - iy1);
  const inter = iw * ih;
  if (inter <= 0) return 0;
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

function trackDetections(sampleBoxes, fps, frameCount) {
  const tracks = [];
  let nextId = 1;

  for (let i = 0; i < sampleBoxes.length; i++) {
    const dets = sampleBoxes[i];
    const active = tracks.filter((t) => t.lastIndex === i - 1);
    const pairs = [];
    dets.forEach((d, di) => {
      for (const t of active) {
        const overlap = iou(d, t.box);
        if (overlap >= TRACK_IOU_THRESHOLD) pairs.push({ overlap, di, track: t });
      }
    });
    pairs.sort((a, b) => b.overlap - a.overlap);

    const usedDet = new Set();
    const usedTrack = new Set();
    for (const pair of pairs) {
      if (usedDet.has(pair.di) || usedTrack.has(pair.track.id)) continue;
      usedDet.add(pair.di);
      usedTrack.add(pair.track.id);
      const det = dets[pair.di];
      pair.track.box = { x: det.x, y: det.y, w: det.w, h: det.h };
      pair.track.lastIndex = i;
      pair.track.hits.push({ index: i, box: { ...det } });
    }

    dets.forEach((det, di) => {
      if (usedDet.has(di)) return;
      const track = {
        id: nextId++,
        lastIndex: i,
        box: { x: det.x, y: det.y, w: det.w, h: det.h },
        hits: [{ index: i, box: { ...det } }],
      };
      tracks.push(track);
    });
  }

  const frames = {};
  for (let i = 0; i < frameCount; i++) frames[String(i)] = [];

  const trackMeta = [];
  for (const track of tracks) {
    const hits = track.hits;
    if (hits.length === 0) continue;
    const first = hits[0];
    trackMeta.push({
      id: track.id,
      firstIndex: first.index,
      firstSeenSec: first.index / fps,
      firstBox: first.box,
      frameCount: hits.length,
    });

    for (const hit of hits) {
      frames[String(hit.index)].push({
        id: track.id,
        x: Math.round(hit.box.x),
        y: Math.round(hit.box.y),
        w: Math.round(hit.box.w),
        h: Math.round(hit.box.h),
        score: hit.box.score,
      });
    }

    // Interpolasi linear sederhana untuk celah pendek antar sampel.
    for (let h = 0; h < hits.length - 1; h++) {
      const a = hits[h];
      const b = hits[h + 1];
      const gap = b.index - a.index;
      if (gap <= 1 || gap > MAX_INTERP_GAP) continue;
      for (let k = 1; k < gap; k++) {
        const t = k / gap;
        const box = {
          id: track.id,
          x: Math.round(a.box.x + (b.box.x - a.box.x) * t),
          y: Math.round(a.box.y + (b.box.y - a.box.y) * t),
          w: Math.round(a.box.w + (b.box.w - a.box.w) * t),
          h: Math.round(a.box.h + (b.box.h - a.box.h) * t),
          score: Math.round((a.box.score + (b.box.score - a.box.score) * t) * 1000) / 1000,
        };
        frames[String(a.index + k)].push(box);
      }
    }
  }

  for (let i = 0; i < frameCount; i++) {
    frames[String(i)].sort((a, b) => a.x - b.x || a.y - b.y);
  }

  return { frames, trackMeta };
}

export async function analyzeVideoFile(file, { onProgress } = {}) {
  const report = (pct, msg) => {
    if (onProgress) onProgress(pct, msg);
  };

  report(5, "Membaca video di perangkat...");
  const objectUrl = URL.createObjectURL(file);
  const video = createVideoElement(objectUrl);
  video.muted = true;

  try {
    await waitForMediaEvent(video, "loadedmetadata", "Gagal membaca file video. Pastikan format video valid.");
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height || duration <= 0) {
      throw new Error("Dimensi atau durasi video tidak valid.");
    }
    if (duration > MAX_VIDEO_DURATION_SEC) {
      throw new Error("Durasi video melebihi batas 10 menit.");
    }

    const fps = SAMPLE_FPS;
    const frameCount = Math.max(1, Math.min(Math.floor(duration * fps), Math.round(MAX_VIDEO_DURATION_SEC * fps)));
    const sampleTimes = [];
    for (let i = 0; i < frameCount; i++) {
      sampleTimes.push(Math.min(i / fps, Math.max(0, duration - 0.02)));
    }

    const { canvas, ctx } = makeDetectCanvas(video, width, height, MAX_VIDEO_DETECT_SIDE);
    const blobs = [];

    for (let i = 0; i < frameCount; i++) {
      await seekVideo(video, sampleTimes[i]);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await canvasToBlob(canvas, "image/jpeg", SAMPLE_JPEG_QUALITY);
      blobs.push(blob);
      report(8 + Math.round((i / frameCount) * 38), `Mengambil sampel frame ${i + 1}/${frameCount}...`);
    }

    report(50, "Mendeteksi wajah pada frame video...");
    const { backend, frames: detectedFrames } = await detectFrames(blobs, {
      onBatch: (done, total) => {
        report(50 + Math.round((done / total) * 30), `Mendeteksi wajah ${done}/${total} frame...`);
      },
    });

    const sampleBoxes = detectedFrames.map((f) => normalizedToPixelBoxes(f.faces, width, height));
    const { frames, trackMeta } = trackDetections(sampleBoxes, fps, frameCount);

    report(84, "Menyiapkan thumbnail wajah...");
    const tracks = [];
    for (const meta of trackMeta) {
      await seekVideo(video, meta.firstSeenSec);
      const thumb = makeThumbnail(video, width, height, meta.firstBox);
      if (!thumb) continue;
      tracks.push({
        id: meta.id,
        label: `Wajah #${meta.id}`,
        thumbnail_url: thumb,
        first_seen_sec: meta.firstSeenSec,
        frame_count: meta.frameCount,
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
      backend,
      client_side: true,
      object_url: objectUrl,
      source_name: file.name || "video",
      source_type: file.type || "",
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
// Render efek ke canvas (Gaussian elips feathered / Pixelate / Blackbox)
// ---------------------------------------------------------------------------

function drawEllipsePath(ctx, cx, cy, rx, ry) {
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
}

function drawEdgeExtended(targetCtx, source, x, y, w, h) {
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      targetCtx.drawImage(source, 0, 0, w, h, x + ox * w, y + oy * h, w, h);
    }
  }
}

export function applyFaceEffect(canvas, box, style, strength, paddingRatio = PADDING_RATIO) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const fw = canvas.width;
  const fh = canvas.height;

  const px = box.w * paddingRatio;
  const py = box.h * paddingRatio;
  const x1 = clamp(Math.round(box.x - px), 0, fw);
  const y1 = clamp(Math.round(box.y - py), 0, fh);
  const x2 = clamp(Math.round(box.x + box.w + px), 0, fw);
  const y2 = clamp(Math.round(box.y + box.h + py), 0, fh);
  const rw = x2 - x1;
  const rh = y2 - y1;
  if (rw < 2 || rh < 2) return;

  const roi = document.createElement("canvas");
  roi.width = rw;
  roi.height = rh;
  const roiCtx = roi.getContext("2d");
  roiCtx.drawImage(canvas, x1, y1, rw, rh, 0, 0, rw, rh);

  if (style === "blackbox") {
    ctx.save();
    drawEllipsePath(ctx, x1 + rw / 2, y1 + rh / 2, rw / 2, rh / 2);
    ctx.clip();
    ctx.fillStyle = "#000000";
    ctx.fillRect(x1, y1, rw, rh);
    ctx.restore();
    return;
  }

  if (style === "pixelate") {
    const blockSize = Math.max(4, Math.round(Math.min(rw, rh) * (strength / 280)));
    const smallW = Math.max(1, Math.floor(rw / blockSize));
    const smallH = Math.max(1, Math.floor(rh / blockSize));

    const small = document.createElement("canvas");
    small.width = smallW;
    small.height = smallH;
    const sCtx = small.getContext("2d");
    sCtx.imageSmoothingEnabled = true;
    sCtx.drawImage(roi, 0, 0, rw, rh, 0, 0, smallW, smallH);

    const effect = document.createElement("canvas");
    effect.width = rw;
    effect.height = rh;
    const eCtx = effect.getContext("2d");
    eCtx.imageSmoothingEnabled = false;
    eCtx.drawImage(small, 0, 0, smallW, smallH, 0, 0, rw, rh);

    ctx.save();
    drawEllipsePath(ctx, x1 + rw / 2, y1 + rh / 2, rw / 2, rh / 2);
    ctx.clip();
    ctx.drawImage(effect, x1, y1);
    ctx.restore();
    return;
  }

  // gaussian (default)
  const k = Math.min(151, Math.max(3, Math.round(Math.min(rw, rh) * (strength / 100)) | 1));
  const sigma = 0.15 * (k - 1) + 0.5;
  const feather = Math.min(51, Math.max(3, Math.round(Math.min(rw, rh) * 0.12) | 1));
  const featherSigma = 0.15 * (feather - 1) + 0.5;

  const pad = Math.ceil(sigma * 2) + 1;
  const padded = document.createElement("canvas");
  padded.width = rw + pad * 2;
  padded.height = rh + pad * 2;
  const pCtx = padded.getContext("2d");
  drawEdgeExtended(pCtx, roi, pad, pad, rw, rh);

  const effect = document.createElement("canvas");
  effect.width = rw;
  effect.height = rh;
  const eCtx = effect.getContext("2d");
  eCtx.filter = `blur(${sigma}px)`;
  eCtx.drawImage(padded, -pad, -pad);
  eCtx.filter = "none";

  const mask = document.createElement("canvas");
  mask.width = rw;
  mask.height = rh;
  const mCtx = mask.getContext("2d");
  mCtx.fillStyle = "#000000";
  mCtx.fillRect(0, 0, rw, rh);
  mCtx.fillStyle = "#FFFFFF";
  drawEllipsePath(mCtx, rw / 2, rh / 2, rw / 2, rh / 2);
  mCtx.fill();

  const softMask = document.createElement("canvas");
  softMask.width = rw;
  softMask.height = rh;
  const smCtx = softMask.getContext("2d");
  smCtx.filter = `blur(${featherSigma}px)`;
  smCtx.drawImage(mask, 0, 0);
  smCtx.filter = "none";

  eCtx.globalCompositeOperation = "destination-in";
  eCtx.drawImage(softMask, 0, 0);
  ctx.drawImage(effect, x1, y1);
}

// Gambar 1 frame (foto/video) ke canvas lalu terapkan blur pada kotak terpilih.
export function drawFrameToCanvas(canvas, source, mediaWidth, mediaHeight, boxes, style, strength) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const scaleX = canvas.width / mediaWidth;
  const scaleY = canvas.height / mediaHeight;
  for (const box of boxes || []) {
    applyFaceEffect(
      canvas,
      { x: box.x * scaleX, y: box.y * scaleY, w: box.w * scaleX, h: box.h * scaleY },
      style,
      strength,
      PADDING_RATIO
    );
  }
}

export function strokeBoxOutline(canvas, box, mediaWidth, mediaHeight) {
  const ctx = canvas.getContext("2d");
  if (!ctx || !box) return;
  const scaleX = canvas.width / mediaWidth;
  const scaleY = canvas.height / mediaHeight;
  const padX = box.w * PADDING_RATIO;
  const padY = box.h * PADDING_RATIO;
  const x1 = clamp(box.x - padX, 0, mediaWidth) * scaleX;
  const y1 = clamp(box.y - padY, 0, mediaHeight) * scaleY;
  const x2 = clamp(box.x + box.w + padX, 0, mediaWidth) * scaleX;
  const y2 = clamp(box.y + box.h + padY, 0, mediaHeight) * scaleY;
  ctx.save();
  ctx.strokeStyle = "rgba(70,136,241,0.95)";
  ctx.lineWidth = Math.max(1.5, canvas.width / 500);
  ctx.beginPath();
  ctx.ellipse(
    (x1 + x2) / 2,
    (y1 + y2) / 2,
    Math.max(1, (x2 - x1) / 2),
    Math.max(1, (y2 - y1) / 2),
    0,
    0,
    Math.PI * 2
  );
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Export foto (canvas.toBlob) & video (MediaRecorder WebM + audio lokal)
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

export async function renderImageToBlob(analysis, { boxes = [], style = "gaussian", strength = 38 } = {}) {
  const src = analysis.media_url || analysis.video_url;
  if (!src) throw new Error("Sumber foto lokal tidak ditemukan.");
  const img = await loadImageElement(src);
  const width = analysis.width || img.naturalWidth || img.width;
  const height = analysis.height || img.naturalHeight || img.height;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Browser tidak mendukung Canvas 2D.");
  ctx.drawImage(img, 0, 0, width, height);
  for (const box of boxes) {
    applyFaceEffect(canvas, box, style, strength, PADDING_RATIO);
  }

  const { mime, ext } = pickOutputType(analysis);
  const blob = await canvasToBlob(canvas, mime, 0.95);
  return {
    blob,
    url: URL.createObjectURL(blob),
    mime,
    filename: buildOutputFilename(analysis, ext),
  };
}

export async function exportVideoToBlob(
  analysis,
  { boxesByFrame = {}, manualBoxes = [], style = "gaussian", strength = 38, onProgress } = {}
) {
  if (typeof MediaRecorder === "undefined") {
    throw new Error("Browser ini tidak mendukung export video (MediaRecorder).");
  }
  const src = analysis.media_url || analysis.video_url;
  if (!src) throw new Error("Sumber video lokal tidak ditemukan.");

  const fps = analysis.fps > 0 ? analysis.fps : SAMPLE_FPS;
  const video = createVideoElement(src);
  let audioCtx = null;
  let stream = null;
  let recorder = null;

  try {
    await waitForMediaEvent(video, "loadedmetadata", "Gagal memuat video untuk export.");
    const mediaW = video.videoWidth || analysis.width;
    const mediaH = video.videoHeight || analysis.height;
    const duration = Number.isFinite(video.duration) ? video.duration : analysis.duration || 0;

    const scale = Math.min(1, MAX_EXPORT_SIDE / Math.max(mediaW, mediaH));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(2, Math.round(mediaW * scale));
    canvas.height = Math.max(2, Math.round(mediaH * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Browser tidak mendukung Canvas 2D.");

    stream = canvas.captureStream(30);

    // Audio lokal: routing lewat WebAudio bila didukung, fallback ke captureStream video.
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        audioCtx = new AC();
        if (audioCtx.state === "suspended") await audioCtx.resume().catch(() => {});
        const source = audioCtx.createMediaElementSource(video);
        const dest = audioCtx.createMediaStreamDestination();
        source.connect(dest);
        for (const track of dest.stream.getAudioTracks()) stream.addTrack(track);
      } else if (typeof video.captureStream === "function") {
        for (const track of video.captureStream().getAudioTracks()) stream.addTrack(track);
      }
    } catch {
      try {
        if (typeof video.captureStream === "function") {
          for (const track of video.captureStream().getAudioTracks()) stream.addTrack(track);
        }
      } catch {
        /* lanjut tanpa audio */
      }
    }

    const candidates = [
      "video/webm;codecs=vp9,opus",
      "video/webm;codecs=vp8,opus",
      "video/webm",
    ];
    const mime = candidates.find((t) => MediaRecorder.isTypeSupported?.(t)) || "video/webm";

    const chunks = [];
    recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const stopped = new Promise((resolve, reject) => {
      recorder.onstop = () => resolve();
      recorder.onerror = () => reject(new Error("Gagal merekam video hasil."));
    });

    const boxesAt = (time) => {
      const idx = clamp(Math.round(time * fps), 0, Math.max(0, Math.round(duration * fps) - 1));
      const ai = boxesByFrame[String(idx)] || [];
      return [...ai, ...manualBoxes];
    };

    const drawAt = (time) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const sx = canvas.width / mediaW;
      const sy = canvas.height / mediaH;
      for (const box of boxesAt(time)) {
        applyFaceEffect(
          canvas,
          { x: box.x * sx, y: box.y * sy, w: box.w * sx, h: box.h * sy },
          style,
          strength,
          PADDING_RATIO
        );
      }
    };

    drawAt(0);
    recorder.start(1000);
    video.currentTime = 0;
    await video.play();

    await new Promise((resolve, reject) => {
      let rafId = null;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (rafId !== null) cancelAnimationFrame(rafId);
        video.removeEventListener("error", onError);
        resolve();
      };
      const onError = () => {
        if (finished) return;
        finished = true;
        if (rafId !== null) cancelAnimationFrame(rafId);
        reject(new Error("Video berhenti karena error saat export."));
      };
      const tick = () => {
        if (finished) return;
        if (video.ended) {
          drawAt(duration);
          finish();
          return;
        }
        drawAt(video.currentTime);
        if (onProgress) {
          onProgress(Math.min(99, Math.round((video.currentTime / Math.max(0.1, duration)) * 100)));
        }
        rafId = requestAnimationFrame(tick);
      };
      video.addEventListener("error", onError, { once: true });
      tick();
    });

    recorder.stop();
    await stopped;
    const blob = new Blob(chunks, { type: "video/webm" });
    if (!blob.size) throw new Error("Hasil rekaman video kosong.");
    if (onProgress) onProgress(100);
    return {
      blob,
      url: URL.createObjectURL(blob),
      mime: blob.type || "video/webm",
      filename: buildOutputFilename(analysis, "webm"),
    };
  } finally {
    try {
      if (recorder && recorder.state !== "inactive") recorder.stop();
    } catch {
      /* noop */
    }
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          /* noop */
        }
      }
    }
    try {
      video.pause();
    } catch {
      /* noop */
    }
    video.removeAttribute("src");
    try {
      video.load();
    } catch {
      /* noop */
    }
    if (audioCtx) {
      try {
        await audioCtx.close();
      } catch {
        /* noop */
      }
    }
  }
}
