// Worker deteksi wajah YuNet (onnxruntime-web) - 100% di browser.
// Model: public/models/face_detection_yunet_2023mar.onnx
// Input tensor : "input"  float32 [1, 3, 640, 640]  (BGR, 0-255, NCHW)
// Output tensor: cls_{8,16,32} [1, N, 1], obj_{8,16,32} [1, N, 1],
//                bbox_{8,16,32} [1, N, 4], kps_{8,16,32} [1, N, 10]
// Decode: score = sqrt(clamp(cls) * clamp(obj)); cx = (col + dx) * stride;
//         cy = (row + dy) * stride; w = exp(dw) * stride; h = exp(dh) * stride.
import * as ort from "onnxruntime-web";

const MODEL_URL = "/models/face_detection_yunet_2023mar.onnx";
const INPUT_SIZE = 640;
const STRIDES = [8, 16, 32];
const HEADS = ["cls", "obj", "bbox", "kps"];
// Urutan output aktual model face_detection_yunet_2023mar.onnx.
const EXPECTED_OUTPUTS = [
  "cls_8",
  "cls_16",
  "cls_32",
  "obj_8",
  "obj_16",
  "obj_32",
  "bbox_8",
  "bbox_16",
  "bbox_32",
  "kps_8",
  "kps_16",
  "kps_32",
];

// Ambang dasar rendah agar track lama tetap hidup saat motion blur / profil samping.
// Ambang tinggi untuk memulai track baru diterapkan di tracker.js (hysteresis).
const SCORE_THRESHOLD = 0.32;
const NMS_IOU = 0.3;
const CROSS_PASS_NMS_IOU = 0.35;
const CROSS_PASS_CONTAINMENT = 0.75;
// Tile 2x2 saling tumpang tindih (rasio terhadap lebar/tinggi frame).
const TILE_OVERLAP_RATIO = 0.06;
const MIN_TILE_SIDE = 480;

let session = null;
let backend = null;
let modelBytes = null;
let inputName = "input";
let outputMap = {};
let initPromise = null;

let workCanvas = null;
let workCtx = null;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function getWorkContext() {
  if (!workCanvas) {
    workCanvas = new OffscreenCanvas(INPUT_SIZE, INPUT_SIZE);
    workCtx = workCanvas.getContext("2d", { willReadFrequently: true });
  }
  if (!workCtx) throw new Error("OffscreenCanvas 2D tidak tersedia di browser ini.");
  return workCtx;
}

function configureOrt() {
  ort.env.wasm.wasmPaths = "/ort/";
  ort.env.wasm.proxy = false;
  const isolated =
    typeof self !== "undefined" && Boolean(self.crossOriginIsolated);
  const cores =
    (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 2;
  // Multi-thread hanya aman saat crossOriginIsolated (SharedArrayBuffer aktif).
  ort.env.wasm.numThreads = isolated ? Math.max(1, Math.min(4, cores)) : 1;
  ort.env.wasm.simd = true;
}

function resolveOutputMap() {
  const names = Array.from(session.outputNames || []);
  const map = {};
  for (let i = 0; i < EXPECTED_OUTPUTS.length; i++) {
    const expected = EXPECTED_OUTPUTS[i];
    map[expected] = names.includes(expected) ? expected : names[i];
  }
  const missing = EXPECTED_OUTPUTS.filter((key) => !map[key]);
  if (missing.length > 0) {
    throw new Error(`Output model YuNet tidak lengkap: ${missing.join(", ")}`);
  }
  inputName = session.inputNames?.[0] || "input";
  outputMap = map;
}

async function createSession(executionProvider) {
  const created = await ort.InferenceSession.create(modelBytes, {
    executionProviders: [executionProvider],
    graphOptimizationLevel: "all",
  });
  session = created;
  resolveOutputMap();
}

async function initSession() {
  if (session) return backend;
  if (initPromise) return initPromise;
  initPromise = (async () => {
    configureOrt();
    const res = await fetch(MODEL_URL);
    if (!res.ok) {
      throw new Error(`Gagal memuat model YuNet (${res.status}).`);
    }
    modelBytes = new Uint8Array(await res.arrayBuffer());

    const hasWebGpu =
      typeof navigator !== "undefined" && "gpu" in navigator && navigator.gpu;
    if (hasWebGpu) {
      try {
        await createSession("webgpu");
        backend = "WebGPU";
      } catch (err) {
        console.warn(
          "[detectWorker] WebGPU tidak tersedia, beralih ke WASM:",
          err?.message || err
        );
        session = null;
      }
    }
    if (!session) {
      await createSession("wasm");
      backend = "WASM";
    }
    return backend;
  })();
  try {
    return await initPromise;
  } finally {
    initPromise = null;
  }
}

async function runSession(planeData) {
  const tensor = new ort.Tensor("float32", planeData, [
    1,
    3,
    INPUT_SIZE,
    INPUT_SIZE,
  ]);
  try {
    return await session.run({ [inputName]: tensor });
  } catch (err) {
    // Bila WebGPU gagal saat inferensi, coba sekali lagi dengan WASM.
    if (backend === "WebGPU" && modelBytes) {
      console.warn(
        "[detectWorker] Inferensi WebGPU gagal, beralih ke WASM:",
        err?.message || err
      );
      await createSession("wasm");
      backend = "WASM";
      return await session.run({ [inputName]: tensor });
    }
    throw err;
  }
}

function boxArea(b) {
  return Math.max(0, b.w) * Math.max(0, b.h);
}

function intersectionArea(a, b) {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  return Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
}

function nms(boxes, iouThreshold, containmentThreshold = 1.01) {
  const sorted = [...boxes].sort((a, b) => b.score - a.score);
  const kept = [];
  for (const box of sorted) {
    let duplicate = false;
    for (const k of kept) {
      const inter = intersectionArea(box, k);
      if (inter <= 0) continue;
      const union = boxArea(box) + boxArea(k) - inter;
      const ov = union > 0 ? inter / union : 0;
      const contain = inter / Math.max(1e-6, Math.min(boxArea(box), boxArea(k)));
      if (
        ov > iouThreshold ||
        (containmentThreshold < 1 && contain > containmentThreshold)
      ) {
        duplicate = true;
        break;
      }
    }
    if (!duplicate) kept.push(box);
  }
  return kept;
}

// Decode 12 head output YuNet menjadi kotak wajah di ruang input 640x640.
function decodeYunet(outputs) {
  const boxes = [];
  for (const stride of STRIDES) {
    const clsTensor = outputs[outputMap[`cls_${stride}`]];
    const objTensor = outputs[outputMap[`obj_${stride}`]];
    const bboxTensor = outputs[outputMap[`bbox_${stride}`]];
    if (!clsTensor || !objTensor || !bboxTensor) continue;
    const cls = clsTensor.data;
    const obj = objTensor.data;
    const bbox = bboxTensor.data;
    const grid = INPUT_SIZE / stride;
    const cells = grid * grid;
    for (let idx = 0; idx < cells; idx++) {
      const clsScore = clamp(cls[idx], 0, 1);
      const objScore = clamp(obj[idx], 0, 1);
      const score = Math.sqrt(clsScore * objScore);
      if (!Number.isFinite(score) || score < SCORE_THRESHOLD) continue;
      const row = Math.floor(idx / grid);
      const col = idx - row * grid;
      const off = idx * 4;
      const dx = bbox[off];
      const dy = bbox[off + 1];
      const dw = bbox[off + 2];
      const dh = bbox[off + 3];
      if (!Number.isFinite(dx + dy + dw + dh)) continue;
      const cx = (col + dx) * stride;
      const cy = (row + dy) * stride;
      const w = Math.exp(dw) * stride;
      const h = Math.exp(dh) * stride;
      if (!(w > 0) || !(h > 0)) continue;
      boxes.push({ x: cx - w / 2, y: cy - h / 2, w, h, score });
    }
  }
  return boxes;
}

// Jalankan YuNet pada satu region (letterbox ke 640x640, BGR 0-255).
// Mengembalikan kotak ternormalisasi (0-1) relatif ke frame penuh.
async function runPass(source, region, frameW, frameH) {
  const { sx, sy, sw, sh } = region;
  if (!(sw > 0) || !(sh > 0)) return [];
  const ctx = getWorkContext();
  const scale = Math.min(INPUT_SIZE / sw, INPUT_SIZE / sh);
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));
  const ox = Math.floor((INPUT_SIZE - dw) / 2);
  const oy = Math.floor((INPUT_SIZE - dh) / 2);

  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, INPUT_SIZE, INPUT_SIZE);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, sx, sy, sw, sh, ox, oy, dw, dh);

  const pixels = ctx.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE).data;
  const plane = INPUT_SIZE * INPUT_SIZE;
  const data = new Float32Array(plane * 3);
  for (let i = 0, p = 0; i < plane; i++, p += 4) {
    // Model YuNet dilatih dengan piksel BGR 0-255 (tanpa normalisasi).
    data[i] = pixels[p + 2];
    data[plane + i] = pixels[p + 1];
    data[plane * 2 + i] = pixels[p];
  }

  const outputs = await runSession(data);
  const decoded = decodeYunet(outputs);
  const mapped = [];
  for (const b of decoded) {
    const x1 = clamp((b.x - ox) / scale + sx, 0, frameW);
    const y1 = clamp((b.y - oy) / scale + sy, 0, frameH);
    const x2 = clamp((b.x + b.w - ox) / scale + sx, 0, frameW);
    const y2 = clamp((b.y + b.h - oy) / scale + sy, 0, frameH);
    const w = x2 - x1;
    const h = y2 - y1;
    if (w < 4 || h < 4) continue;
    mapped.push({
      x: x1 / frameW,
      y: y1 / frameH,
      w: w / frameW,
      h: h / frameH,
      score: b.score,
    });
  }
  return nms(mapped, NMS_IOU);
}

async function detectBitmap(bitmap, width, height, options, postProgress) {
  const { tiles, tileEvery = 1, frameIndex = 0 } = options;
  const wantTiles =
    Boolean(tiles) &&
    Math.max(width, height) >= MIN_TILE_SIDE &&
    (tileEvery <= 1 || frameIndex % tileEvery === 0);
  const totalSteps = wantTiles ? 5 : 1;
  let step = 0;
  const tick = (stage) => {
    step += 1;
    postProgress(step, totalSteps, stage);
  };

  const all = [];
  // 1) Frame penuh.
  const full = await runPass(
    bitmap,
    { sx: 0, sy: 0, sw: width, sh: height },
    width,
    height
  );
  all.push(...full);
  tick("full-frame");

  // 2) Tile 2x2 tumpang tindih untuk wajah kecil / berkerumun.
  if (wantTiles) {
    const ovX = Math.round(width * TILE_OVERLAP_RATIO);
    const ovY = Math.round(height * TILE_OVERLAP_RATIO);
    for (let ty = 0; ty < 2; ty++) {
      for (let tx = 0; tx < 2; tx++) {
        const x0 = Math.max(0, Math.round((tx * width) / 2) - ovX);
        const x1 = Math.min(width, Math.round(((tx + 1) * width) / 2) + ovX);
        const y0 = Math.max(0, Math.round((ty * height) / 2) - ovY);
        const y1 = Math.min(height, Math.round(((ty + 1) * height) / 2) + ovY);
        const sw = x1 - x0;
        const sh = y1 - y0;
        if (sw >= 16 && sh >= 16) {
          const tileBoxes = await runPass(
            bitmap,
            { sx: x0, sy: y0, sw, sh },
            width,
            height
          );
          all.push(...tileBoxes);
        }
        tick(`tile-${ty * 2 + tx + 1}`);
      }
    }
  }

  // NMS lintas-pass (gabungkan hasil frame penuh + semua tile).
  const merged = nms(all, CROSS_PASS_NMS_IOU, CROSS_PASS_CONTAINMENT);
  merged.sort((a, b) => a.x - b.x || a.y - b.y);
  return merged;
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  const { id } = msg;

  if (msg.type === "init") {
    try {
      const activeBackend = await initSession();
      self.postMessage({ type: "ready", id, backend: activeBackend });
    } catch (err) {
      self.postMessage({
        type: "error",
        id,
        message: err?.message || "Gagal memuat model deteksi wajah.",
      });
    }
    return;
  }

  if (msg.type === "detect") {
    let bitmap = msg.bitmap;
    try {
      await initSession();
      const faces = await detectBitmap(
        bitmap,
        msg.width,
        msg.height,
        {
          tiles: msg.tiles,
          tileEvery: msg.tileEvery,
          frameIndex: msg.frameIndex,
        },
        (step, total, stage) =>
          self.postMessage({ type: "progress", id, step, total, stage })
      );
      bitmap?.close?.();
      bitmap = null;
      self.postMessage({ type: "result", id, faces, backend });
    } catch (err) {
      try {
        bitmap?.close?.();
      } catch {
        /* noop */
      }
      self.postMessage({
        type: "error",
        id,
        message: err?.message || "Deteksi wajah gagal.",
      });
    }
  }
};

// Daftar head dipakai untuk memastikan pemetaan output sesuai tensor model.
export const YUNET_HEADS = HEADS;
