// Validasi file sisi klien tanpa dependensi eksternal.

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
export const MAX_IMAGE_SIDE = 8192;
export const MAX_IMAGE_PIXELS = 40_000_000;
export const MAX_VIDEO_DURATION_SEC = 600;

export const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/bmp",
  "image/x-ms-bmp",
]);

export const ALLOWED_VIDEO_MIMES = new Set([
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-matroska",
]);

const ALLOWED_EXTS = new Set(["png", "jpg", "jpeg", "webp", "mp4", "webm"]);

const MP4_BRANDS = new Set([
  "ISOM",
  "ISO2",
  "ISO3",
  "ISO4",
  "ISO5",
  "ISO6",
  "MP41",
  "MP42",
  "MP71",
  "AVC1",
  "AVC3",
  "M4V",
  "M4A",
  "QT",
  "MSNV",
  "NDAS",
  "NDSC",
  "NDSH",
  "NDSM",
  "NDSP",
  "NDSS",
  "NDXC",
  "NDXH",
  "NDXM",
  "NDXP",
  "NDXS",
  "DASH",
  "F4V",
  "3GP4",
  "3GP5",
  "3GP6",
  "3GP7",
  "3G2A",
  "MMP4",
]);

const DANGEROUS_MIME_RE =
  /(?:image\/svg\+xml|text\/html|application\/xhtml\+xml|javascript|ecmascript)/i;
const DANGEROUS_EXT_RE =
  /\.(?:svg|svgz|html?|xhtml|js|mjs|cjs|php|exe|sh|bat|cmd|ps1)$/i;

const ERROR_UNSUPPORTED =
  "Isi file tidak cocok dengan format yang didukung. Gunakan JPG, PNG, WebP, BMP, MP4, MOV, WebM, atau MKV.";
const ERROR_DANGEROUS = "File SVG, HTML, atau skrip tidak didukung.";

function normalizeMime(type) {
  return String(type || "").toLowerCase().split(";")[0].trim();
}

export function isSupportedImageMime(mime) {
  return ALLOWED_IMAGE_MIMES.has(normalizeMime(mime));
}

function ascii(bytes, start, length) {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    const code = bytes[start + i];
    if (code === undefined) return out;
    out += String.fromCharCode(code);
  }
  return out;
}

function matchesBytes(bytes, signature, offset = 0) {
  if (bytes.length < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i += 1) {
    if (bytes[offset + i] !== signature[i]) return false;
  }
  return true;
}

function readHeadBytes(file, length = 32) {
  const slice = file.slice(0, length);
  if (typeof slice.arrayBuffer === "function") {
    return slice.arrayBuffer().then((buffer) => new Uint8Array(buffer));
  }
  return new Response(slice).arrayBuffer().then((buffer) => new Uint8Array(buffer));
}

export function sniffKindFromBytes(bytes) {
  if (!bytes || bytes.length < 2) return null;

  if (matchesBytes(bytes, [0xff, 0xd8, 0xff])) return "image";
  if (matchesBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "image";
  }
  if (
    bytes.length >= 12 &&
    ascii(bytes, 0, 4) === "RIFF" &&
    ascii(bytes, 8, 4) === "WEBP"
  ) {
    return "image";
  }
  if (matchesBytes(bytes, [0x42, 0x4d])) return "image";

  if (bytes.length >= 12 && ascii(bytes, 4, 4) === "ftyp") {
    for (const offset of [8, 16, 20, 24, 28]) {
      if (offset + 4 > bytes.length) break;
      const brand = ascii(bytes, offset, 4).trim().toUpperCase();
      if (MP4_BRANDS.has(brand)) return "video";
    }
  }

  if (matchesBytes(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return "video";

  return null;
}

function looksLikeDangerousText(bytes) {
  const head = ascii(bytes, 0, Math.min(bytes.length, 32)).trim().toLowerCase();
  return (
    head.startsWith("<svg") ||
    head.startsWith("<?xml") ||
    head.startsWith("<!doctype") ||
    head.startsWith("<html") ||
    head.startsWith("<script") ||
    head.startsWith("#!")
  );
}

function readImageDimensions(file, signal) {
  return new Promise((resolve, reject) => {
    if (typeof Image === "undefined") {
      reject(new Error("Foto tidak dapat dibaca."));
      return;
    }
    if (signal?.aborted) {
      reject(new DOMException("Dibatalkan", "AbortError"));
      return;
    }

    const url = URL.createObjectURL(file);
    const img = new Image();
    let settled = false;
    let timer = null;

    const cleanup = () => {
      if (timer !== null) clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      signal?.removeEventListener?.("abort", onAbort);
      URL.revokeObjectURL(url);
    };

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn(value);
    };

    const onAbort = () => {
      finish(reject, new DOMException("Dibatalkan", "AbortError"));
    };

    timer = setTimeout(() => {
      finish(reject, new Error("Waktu membaca foto habis."));
    }, 15000);

    img.onload = () => {
      finish(resolve, { width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      finish(reject, new Error("Gagal membaca foto."));
    };
    signal?.addEventListener?.("abort", onAbort, { once: true });
    img.decoding = "async";
    img.src = url;
  });
}

function readVideoMetadata(file, signal) {
  return new Promise((resolve, reject) => {
    if (typeof document === "undefined") {
      reject(new Error("Video tidak dapat dibaca."));
      return;
    }
    if (signal?.aborted) {
      reject(new DOMException("Dibatalkan", "AbortError"));
      return;
    }

    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    let settled = false;
    let timer = null;

    const cleanup = () => {
      if (timer !== null) clearTimeout(timer);
      video.removeEventListener("loadedmetadata", onLoaded);
      video.removeEventListener("error", onError);
      signal?.removeEventListener?.("abort", onAbort);
      video.removeAttribute("src");
      URL.revokeObjectURL(url);
    };

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn(value);
    };

    const onAbort = () => {
      finish(reject, new DOMException("Dibatalkan", "AbortError"));
    };
    const onLoaded = () => {
      finish(resolve, {
        width: video.videoWidth,
        height: video.videoHeight,
        duration: video.duration,
      });
    };
    const onError = () => {
      finish(reject, new Error("Gagal membaca video."));
    };

    timer = setTimeout(() => {
      finish(reject, new Error("Waktu membaca video habis."));
    }, 15000);

    video.addEventListener("loadedmetadata", onLoaded, { once: true });
    video.addEventListener("error", onError, { once: true });
    signal?.addEventListener?.("abort", onAbort, { once: true });
    video.src = url;
  });
}

export async function validateMediaFile(file, { signal } = {}) {
  if (!file || typeof file.size !== "number") {
    return { ok: false, error: "File tidak valid." };
  }
  if (signal?.aborted) {
    throw new DOMException("Dibatalkan", "AbortError");
  }
  if (file.size === 0) {
    return { ok: false, error: "File yang dipilih kosong." };
  }

  const declaredType = normalizeMime(file.type);
  const name = String(file.name || "");
  if (DANGEROUS_MIME_RE.test(declaredType) || DANGEROUS_EXT_RE.test(name)) {
    return { ok: false, error: ERROR_DANGEROUS };
  }

  let bytes;
  try {
    bytes = await readHeadBytes(file, 32);
  } catch {
    return { ok: false, error: "Gagal membaca file." };
  }
  if (signal?.aborted) {
    throw new DOMException("Dibatalkan", "AbortError");
  }
  if (looksLikeDangerousText(bytes)) {
    return { ok: false, error: ERROR_DANGEROUS };
  }

  const kind = sniffKindFromBytes(bytes);
  if (!kind) {
    return { ok: false, error: ERROR_UNSUPPORTED };
  }

  const typeUnknown = !declaredType || declaredType === "application/octet-stream";

  if (kind === "image") {
    if (!typeUnknown && !isSupportedImageMime(declaredType)) {
      return { ok: false, error: ERROR_UNSUPPORTED };
    }
    if (file.size > MAX_IMAGE_BYTES) {
      return { ok: false, error: "Ukuran foto melebihi batas 20 MB." };
    }
    let dims;
    try {
      dims = await readImageDimensions(file, signal);
    } catch (err) {
      if (signal?.aborted || err?.name === "AbortError") {
        throw new DOMException("Dibatalkan", "AbortError");
      }
      return { ok: false, error: "Gagal membaca foto. Pastikan file valid." };
    }
    if (
      !Number.isFinite(dims.width) ||
      !Number.isFinite(dims.height) ||
      dims.width <= 0 ||
      dims.height <= 0
    ) {
      return { ok: false, error: "Dimensi foto tidak valid." };
    }
    if (
      dims.width > MAX_IMAGE_SIDE ||
      dims.height > MAX_IMAGE_SIDE ||
      dims.width * dims.height > MAX_IMAGE_PIXELS
    ) {
      return {
        ok: false,
        error: "Dimensi foto melebihi batas 8192×8192 piksel atau 40 MP.",
      };
    }
    return { ok: true, kind };
  }

  if (!typeUnknown && !ALLOWED_VIDEO_MIMES.has(declaredType)) {
    return { ok: false, error: ERROR_UNSUPPORTED };
  }
  if (file.size > MAX_VIDEO_BYTES) {
    return { ok: false, error: "Ukuran video melebihi batas 200 MB." };
  }
  let meta;
  try {
    meta = await readVideoMetadata(file, signal);
  } catch (err) {
    if (signal?.aborted || err?.name === "AbortError") {
      throw new DOMException("Dibatalkan", "AbortError");
    }
    return { ok: false, error: "Gagal membaca video. Pastikan file valid." };
  }
  if (
    !Number.isFinite(meta.width) ||
    !Number.isFinite(meta.height) ||
    meta.width <= 0 ||
    meta.height <= 0
  ) {
    return { ok: false, error: "Dimensi video tidak valid." };
  }
  if (!Number.isFinite(meta.duration) || meta.duration <= 0) {
    return { ok: false, error: "Durasi video tidak valid." };
  }
  if (meta.duration > MAX_VIDEO_DURATION_SEC) {
    return { ok: false, error: "Durasi video melebihi batas 10 menit." };
  }
  return { ok: true, kind };
}

export function sanitizeDownloadName(rawName, ext = "") {
  const raw = String(rawName || "").trim();
  let chosenExt = String(ext || "").replace(/^\./, "").toLowerCase();
  if (!ALLOWED_EXTS.has(chosenExt)) {
    const match = raw.toLowerCase().match(/\.([a-z0-9]+)$/);
    chosenExt = match && ALLOWED_EXTS.has(match[1]) ? match[1] : "png";
  }

  let base = raw.replace(/\.[^./\\]*$/, "");
  base = base.replace(/[\u0000-\u001f\u007f]/g, "");
  base = base.replace(/[\\/]/g, "-");
  base = base.replace(/^\.+/, "");
  base = base.replace(/[^a-zA-Z0-9._-]+/g, "-");
  base = base.replace(/\.{2,}/g, ".");
  base = base.replace(/^[.-]+|[.-]+$/g, "");
  base = base.slice(0, 64).replace(/[.-]+$/g, "");
  if (!base) base = "ngeblur-hasil";
  return `${base}.${chosenExt}`;
}

export function clampBoxToMedia(box, width, height) {
  const W = Number(width);
  const H = Number(height);
  if (!Number.isFinite(W) || !Number.isFinite(H) || W <= 0 || H <= 0) {
    return null;
  }
  if (!box || typeof box !== "object") return null;
  const x = Number(box.x);
  const y = Number(box.y);
  const w = Number(box.w);
  const h = Number(box.h);
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(w) ||
    !Number.isFinite(h)
  ) {
    return null;
  }
  const cw = Math.min(W, Math.max(0, w));
  const ch = Math.min(H, Math.max(0, h));
  if (cw <= 0 || ch <= 0) return null;
  const cx = Math.min(W - cw, Math.max(0, x));
  const cy = Math.min(H - ch, Math.max(0, y));
  return { x: cx, y: cy, w: cw, h: ch };
}
