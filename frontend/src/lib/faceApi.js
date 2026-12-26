// Klien untuk backend deteksi wajah FaceBlur.
// Hanya memanggil /detect-frame dan /detect-frames. File asli tidak pernah diunggah.
export const API_BASE = "http://localhost:8000";

const BATCH_SIZE = 40;

async function parseError(res) {
  const data = await res.json().catch(() => ({}));
  return data.detail || `Permintaan gagal (${res.status}).`;
}

// Kirim 1 frame JPEG/PNG/WebP sebagai raw body. Backend mengembalikan koordinat ternormalisasi.
export async function detectFrame(blob) {
  let res;
  try {
    res = await fetch(`${API_BASE}/detect-frame`, {
      method: "POST",
      headers: { "Content-Type": blob.type || "image/jpeg" },
      body: blob,
    });
  } catch {
    throw new Error(`Tidak bisa terhubung ke server deteksi (${API_BASE}). Pastikan backend aktif.`);
  }
  if (!res.ok) throw new Error(await parseError(res));
  const data = await res.json();
  return {
    backend: data.backend || "unknown",
    width: data.width || 0,
    height: data.height || 0,
    faces: Array.isArray(data.faces) ? data.faces : [],
  };
}

async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

// Kirim batch frame video (base64 JSON, tanpa file di disk server).
// Mengembalikan array { backend, frames: [{ index, faces }] } yang sudah diurutkan.
export async function detectFrames(blobs, { onBatch } = {}) {
  const results = new Array(blobs.length);
  let backend = "unknown";
  let done = 0;

  for (let start = 0; start < blobs.length; start += BATCH_SIZE) {
    const slice = blobs.slice(start, start + BATCH_SIZE);
    const encoded = [];
    for (const blob of slice) {
      encoded.push(await blobToBase64(blob));
    }

    let res;
    try {
      res = await fetch(`${API_BASE}/detect-frames`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ frames: encoded }),
      });
    } catch {
      throw new Error(`Tidak bisa terhubung ke server deteksi (${API_BASE}). Pastikan backend aktif.`);
    }
    if (!res.ok) throw new Error(await parseError(res));

    const data = await res.json();
    backend = data.backend || backend;
    for (const item of data.frames || []) {
      const idx = start + Number(item.index);
      if (idx >= 0 && idx < results.length) {
        results[idx] = { faces: Array.isArray(item.faces) ? item.faces : [] };
      }
    }
    done += slice.length;
    if (onBatch) onBatch(done, blobs.length);
  }

  for (let i = 0; i < results.length; i++) {
    if (!results[i]) results[i] = { faces: [] };
  }
  return { backend, frames: results };
}
