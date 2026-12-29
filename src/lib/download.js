// Helper unduh yang aman untuk browser HP.
// - Membuat Object URL lalu memicu klik <a download>.
// - Tidak mencabut URL seketika; tunda 30 detik agar browser HP selesai membaca blob.
// - Menyediakan fallback share (navigator.share) untuk iOS / in-app browser.

import { sanitizeDownloadName } from "./fileGuard";

const MIME_EXT = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/webm": "webm",
};

export function extensionForBlob(blob) {
  const type = String(blob?.type || "")
    .toLowerCase()
    .split(";")[0]
    .trim();
  return MIME_EXT[type] || "";
}

export function triggerDownload(blob, filename) {
  if (!blob) return false;
  const ext = extensionForBlob(blob);
  const name = sanitizeDownloadName(filename, ext || undefined);

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  window.setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* noop */
    }
  }, 30000);

  return true;
}

export function canShareFiles(blob, filename) {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function") {
    return false;
  }
  if (typeof navigator.canShare !== "function") return false;
  try {
    const ext = extensionForBlob(blob);
    const name = sanitizeDownloadName(filename, ext || undefined);
    const file = new File([blob], name, { type: blob.type });
    return Boolean(navigator.canShare({ files: [file] }));
  } catch {
    return false;
  }
}

export async function shareFile(blob, filename) {
  const ext = extensionForBlob(blob);
  const name = sanitizeDownloadName(filename, ext || undefined);
  const file = new File([blob], name, { type: blob.type });

  if (!navigator.canShare?.({ files: [file] })) {
    return "unsupported";
  }

  try {
    await navigator.share({ files: [file] });
    return "shared";
  } catch (err) {
    if (err && err.name === "AbortError") return "cancelled";
    throw err;
  }
}