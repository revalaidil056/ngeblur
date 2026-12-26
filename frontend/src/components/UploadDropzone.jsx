import { useCallback, useEffect, useRef, useState } from "react";
import { analyzeImageFile, analyzeVideoFile, revokeObjectUrl } from "../lib/blurEngine";

const MAX_IMAGE_BYTES = 20 * 1024 * 1024; // 20 MB
const MAX_VIDEO_BYTES = 200 * 1024 * 1024; // 200 MB

const IMAGE_EXTS = [".jpg", ".jpeg", ".png", ".webp", ".bmp"];
const VIDEO_EXTS = [".mp4", ".mov", ".webm", ".mkv"];
const IMAGE_MIME_TO_EXT = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/bmp": ".bmp",
  "image/x-ms-bmp": ".bmp",
};
const VIDEO_MIMES = [
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-matroska",
];
const IMAGE_ACCEPT = ["image/jpeg", "image/png", "image/webp", "image/bmp", ...IMAGE_EXTS].join(",");
const VIDEO_ACCEPT = [...VIDEO_MIMES, ...VIDEO_EXTS].join(",");

function getFileExt(name) {
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx).toLowerCase() : "";
}

function extractHttpUrl(raw) {
  const candidate = (raw || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line && !line.startsWith("#"));
  return candidate && /^https?:\/\//i.test(candidate) ? candidate : "";
}

function LinkIcon() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M10 13a5 5 0 0 0 7.07 0l2.12-2.12a5 5 0 0 0-7.07-7.07L11 4.93" strokeLinecap="round" />
      <path d="M14 11a5 5 0 0 0-7.07 0L4.81 13.12a5 5 0 0 0 7.07 7.07L13 19.07" strokeLinecap="round" />
    </svg>
  );
}

export default function UploadDropzone({
  mode = "image",
  linkOpen = false,
  onLinkOpenChange,
  onAnalyzed,
  onBackHome,
}) {
  const inputRef = useRef(null);
  const urlInputRef = useRef(null);
  const abortRef = useRef(null);
  const mountedRef = useRef(true);
  const cancelledRef = useRef(false);
  const phaseRef = useRef("idle");
  const copyTimerRef = useRef(null);
  const noticeTimerRef = useRef(null);

  const [isDragging, setIsDragging] = useState(false);
  const [urlInput, setUrlInput] = useState("");
  const [phase, setPhase] = useState("idle"); // idle | analyzing
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState("");
  const [subText, setSubText] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [noticeMsg, setNoticeMsg] = useState("");
  const [copied, setCopied] = useState(false);

  const isImageMode = mode === "image";
  const isVideoMode = !isImageMode;
  const showLinkPanel = isVideoMode && linkOpen;

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const focusUrlInput = useCallback(() => {
    setTimeout(() => {
      urlInputRef.current?.focus();
    }, 0);
  }, []);

  const showNotice = useCallback((msg) => {
    setNoticeMsg(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => {
      if (mountedRef.current) setNoticeMsg("");
    }, 3500);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelledRef.current = true;
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  // Bersihkan pesan saat mode atau panel link berganti.
  useEffect(() => {
    setErrorMsg("");
    setNoticeMsg("");
  }, [mode, linkOpen]);

  const resetProgress = () => {
    setPhase("idle");
    setProgress(0);
    setStatusText("");
    setSubText("");
  };

  const handleCancel = (e) => {
    e.stopPropagation();
    cancelledRef.current = true;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    resetProgress();
    setNoticeMsg("");
    setErrorMsg("Proses dibatalkan.");
  };

  const getFileKind = (file) => {
    const ext = getFileExt(file.name || "");
    const ctype = (file.type || "").toLowerCase();
    const isImage =
      IMAGE_EXTS.includes(ext) || Object.keys(IMAGE_MIME_TO_EXT).includes(ctype);
    const isVideo = VIDEO_EXTS.includes(ext) || VIDEO_MIMES.includes(ctype);
    if (isImage) return "image";
    if (isVideo) return "video";
    return null;
  };

  const validateFile = (file) => {
    const kind = getFileKind(file);
    if (!kind) {
      return "Format file tidak didukung. Gunakan JPG, PNG, WebP, BMP, MP4, MOV, WebM, atau MKV.";
    }
    if (file.size === 0) {
      return "File yang dipilih kosong.";
    }
    if (kind === "image" && file.size > MAX_IMAGE_BYTES) {
      return "Ukuran foto melebihi batas 20 MB.";
    }
    if (kind === "video" && file.size > MAX_VIDEO_BYTES) {
      return "Ukuran video melebihi batas 200 MB.";
    }
    return null;
  };

  // Foto: file asli tetap lokal, hanya 1 JPEG kecil yang dikirim ke /detect-frame.
  const analyzeImageHybrid = async (file) => {
    cancelledRef.current = false;
    setErrorMsg("");
    setNoticeMsg("");
    setPhase("analyzing");
    setProgress(5);
    setStatusText("Menyiapkan foto di perangkat...");
    setSubText("File asli tidak diunggah; hanya 1 frame kecil untuk deteksi wajah.");

    try {
      const result = await analyzeImageFile(file, {
        onProgress: (pct, msg) => {
          if (!mountedRef.current || cancelledRef.current) return;
          setProgress(pct);
          setStatusText(msg || "Mendeteksi wajah...");
          setSubText("File asli tidak diunggah; hanya 1 frame kecil untuk deteksi wajah.");
        },
      });

      if (!mountedRef.current || cancelledRef.current) {
        revokeObjectUrl(result.object_url);
        return;
      }

      setProgress(100);
      setStatusText("Deteksi selesai.");
      onAnalyzed(result);
    } catch (err) {
      if (!mountedRef.current || cancelledRef.current) return;
      resetProgress();
      setErrorMsg(err.message || "Gagal memproses foto.");
    }
  };

  // Video: sampel frame lokal dikirim batch ke /detect-frames, sisanya di browser.
  const analyzeVideoHybrid = async (file) => {
    cancelledRef.current = false;
    setErrorMsg("");
    setNoticeMsg("");
    setPhase("analyzing");
    setProgress(3);
    setStatusText("Menyiapkan video di perangkat...");
    setSubText("File asli tidak diunggah; hanya frame resolusi rendah untuk deteksi wajah.");

    try {
      const result = await analyzeVideoFile(file, {
        onProgress: (pct, msg) => {
          if (!mountedRef.current || cancelledRef.current) return;
          setProgress(pct);
          setStatusText(msg || "Mendeteksi wajah pada video...");
          setSubText("File asli tidak diunggah; hanya frame resolusi rendah untuk deteksi wajah.");
        },
      });

      if (!mountedRef.current || cancelledRef.current) {
        revokeObjectUrl(result.object_url);
        return;
      }

      setProgress(100);
      setStatusText("Deteksi selesai.");
      onAnalyzed(result);
    } catch (err) {
      if (!mountedRef.current || cancelledRef.current) return;
      resetProgress();
      setErrorMsg(err.message || "Gagal memproses video.");
    }
  };

  const processFile = (file) => {
    const validationError = validateFile(file);
    if (validationError) {
      setNoticeMsg("");
      setErrorMsg(validationError);
      return;
    }

    if (getFileKind(file) === "image") {
      analyzeImageHybrid(file);
    } else {
      analyzeVideoHybrid(file);
    }
  };

  // Shortcut Ctrl+V global: gambar langsung diproses, link mengisi kolom URL.
  useEffect(() => {
    const onWindowPaste = (e) => {
      if (phaseRef.current !== "idle") return;
      const clipboard = e.clipboardData;
      if (!clipboard) return;

      const directFile = Array.from(clipboard.files || [])[0];
      let pastedFile = directFile || null;
      if (!pastedFile) {
        for (const item of Array.from(clipboard.items || [])) {
          if (item.kind === "file") {
            const candidate = item.getAsFile();
            if (candidate) {
              pastedFile = candidate;
              break;
            }
          }
        }
      }

      if (pastedFile) {
        e.preventDefault();
        processFile(pastedFile);
        return;
      }

      const tag = e.target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || e.target?.isContentEditable) {
        return;
      }

      const url = extractHttpUrl(clipboard.getData("text/plain"));
      if (url) {
        e.preventDefault();
        if (isVideoMode) {
          onLinkOpenChange?.(true);
          setUrlInput(url);
          setErrorMsg("");
          showNotice("Link ditempel dari clipboard. Klik Proses Link.");
          focusUrlInput();
        } else {
          showNotice("Link video terdeteksi. Buka menu BLUR VIDEO atau DARI LINK untuk memprosesnya.");
        }
      }
    };

    window.addEventListener("paste", onWindowPaste);
    return () => window.removeEventListener("paste", onWindowPaste);
  }, [focusUrlInput, showNotice, isVideoMode, onLinkOpenChange]);

  const handlePasteFromClipboard = async (e) => {
    e?.stopPropagation?.();
    if (phase !== "idle") return;
    setErrorMsg("");

    if (!navigator.clipboard) {
      setErrorMsg("Browser membatasi akses clipboard otomatis. Tekan Ctrl + V atau pilih file.");
      return;
    }

    if (typeof navigator.clipboard.read === "function") {
      try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imgType = item.types.find((t) => t in IMAGE_MIME_TO_EXT);
          if (imgType) {
            const blob = await item.getType(imgType);
            const ext = IMAGE_MIME_TO_EXT[imgType];
            const file = new File([blob], `clipboard${ext}`, { type: imgType });
            processFile(file);
            return;
          }
        }
      } catch (err) {
        if (err?.name === "NotAllowedError" || err?.name === "SecurityError") {
          setErrorMsg("Izin clipboard ditolak browser. Tekan Ctrl + V langsung di halaman atau pilih file.");
          return;
        }
      }
    }

    if (typeof navigator.clipboard.readText === "function") {
      try {
        const text = (await navigator.clipboard.readText()).trim();
        if (!text) {
          setErrorMsg("Clipboard kosong. Salin gambar atau link video terlebih dahulu.");
          return;
        }
        const url = extractHttpUrl(text);
        if (url && isVideoMode) {
          onLinkOpenChange?.(true);
          setUrlInput(url);
          showNotice("Link ditempel dari clipboard. Klik Proses Link.");
          focusUrlInput();
          return;
        }
        if (url) {
          showNotice("Link video terdeteksi. Buka menu BLUR VIDEO atau DARI LINK untuk memprosesnya.");
          return;
        }
        setErrorMsg("Clipboard tidak berisi gambar atau link http:// / https://.");
      } catch {
        setErrorMsg("Tidak bisa membaca clipboard otomatis. Tekan Ctrl + V atau pilih file.");
      }
    }
  };

  const handlePasteUrlOnly = async () => {
    if (phase !== "idle") return;
    setErrorMsg("");

    if (!navigator.clipboard || typeof navigator.clipboard.readText !== "function") {
      focusUrlInput();
      setErrorMsg("Browser membatasi baca clipboard. Klik kolom link lalu tekan Ctrl + V.");
      return;
    }

    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        setErrorMsg("Clipboard kosong. Salin link video terlebih dahulu.");
        return;
      }
      setUrlInput(text);
      if (/^https?:\/\//i.test(text)) {
        showNotice("Link berhasil ditempel. Klik Proses Link.");
      } else {
        setErrorMsg("Teks yang ditempel bukan link http:// atau https://.");
      }
      focusUrlInput();
    } catch {
      focusUrlInput();
      setErrorMsg("Izin clipboard ditolak. Klik kolom link lalu tekan Ctrl + V.");
    }
  };

  const handleCopyUrl = async () => {
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(trimmed);
      } else {
        urlInputRef.current?.select();
        const ok = document.execCommand("copy");
        if (!ok) throw new Error("copy failed");
      }
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setCopied(false);
      }, 2000);
    } catch {
      urlInputRef.current?.select();
      setErrorMsg("Gagal menyalin otomatis. Gunakan Ctrl + C.");
    }
  };

  const handleClearUrl = () => {
    setUrlInput("");
    setErrorMsg("");
    setNoticeMsg("");
    setCopied(false);
    focusUrlInput();
  };

  // Link video diambil langsung di browser (tanpa endpoint backend), lalu diproses lokal.
  const handleUrlSubmit = async (e) => {
    e.preventDefault();
    if (phase !== "idle") return;

    const trimmed = urlInput.trim();
    if (!trimmed) {
      setErrorMsg("Tempelkan link video publik terlebih dahulu.");
      return;
    }
    if (!/^https?:\/\//i.test(trimmed)) {
      setErrorMsg("Link harus diawali http:// atau https://.");
      return;
    }

    cancelledRef.current = false;
    setErrorMsg("");
    setNoticeMsg("");
    setPhase("analyzing");
    setProgress(1);
    setStatusText("Mengambil video dari link...");
    setSubText("Link diambil langsung di browser; tidak diunggah ke server.");

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch(trimmed, { signal: controller.signal });
      abortRef.current = null;
      if (!mountedRef.current || cancelledRef.current) return;
      if (!res.ok) {
        throw new Error(`Gagal mengambil video dari link (${res.status}).`);
      }
      const blob = await res.blob();
      if (!mountedRef.current || cancelledRef.current) return;
      if (!blob.type.startsWith("video/") && blob.type !== "") {
        throw new Error("Link tidak mengarah ke file video langsung.");
      }
      let name = "video_link";
      try {
        const path = new URL(trimmed).pathname;
        const last = path.split("/").filter(Boolean).pop();
        if (last) name = decodeURIComponent(last);
      } catch {
        /* noop */
      }
      if (!getFileExt(name)) name = `${name}.mp4`;
      const file = new File([blob], name, { type: blob.type || "video/mp4" });
      resetProgress();
      analyzeVideoHybrid(file);
    } catch (err) {
      abortRef.current = null;
      if (err.name === "AbortError" || !mountedRef.current || cancelledRef.current) return;
      resetProgress();
      setErrorMsg(
        err.message ||
          "Browser tidak bisa mengambil video dari link ini (diblokir CORS). Unduh videonya lalu pilih file."
      );
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) processFile(file);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (phase !== "idle") return;

    const file = e.dataTransfer.files?.[0];
    if (file) {
      processFile(file);
      return;
    }

    const droppedUrl = extractHttpUrl(
      e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain")
    );
    if (droppedUrl && isVideoMode) {
      onLinkOpenChange?.(true);
      setUrlInput(droppedUrl);
      setErrorMsg("");
      showNotice("Link terdeteksi dari drag & drop. Klik Proses Link.");
      focusUrlInput();
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    if (phase === "idle") setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget)) {
      setIsDragging(false);
    }
  };

  const isBusy = phase !== "idle";
  const acceptAttr = isImageMode ? IMAGE_ACCEPT : VIDEO_ACCEPT;

  return (
    <main
      className="relative min-h-[calc(100vh-64px)] bg-[#F5F6FA] flex flex-col items-center justify-center px-4 sm:px-6 py-14"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input
        ref={inputRef}
        type="file"
        accept={acceptAttr}
        onChange={handleFileChange}
        disabled={isBusy}
        className="hidden"
      />

      {/* Highlight drag & drop seluruh layar */}
      {isDragging && !isBusy && (
        <div className="fixed inset-0 z-30 bg-[#EBF2FE]/80 backdrop-blur-[2px] flex items-center justify-center p-6 pointer-events-none">
          <div className="w-full max-w-xl rounded-3xl border-2 border-dashed border-[#4688F1] bg-white/90 px-8 py-10 text-center">
            <p className="text-base sm:text-lg font-semibold text-[#22252A]">
              Lepaskan {isImageMode ? "foto" : "video atau link"} di sini
            </p>
            <p className="mt-1.5 text-sm text-[#5F6672]">
              {isImageMode
                ? "File asli tetap di perangkat. Hanya frame kecil untuk deteksi wajah."
                : "File asli tetap di perangkat. Hanya frame resolusi rendah untuk deteksi wajah."}
            </p>
          </div>
        </div>
      )}

      <div className="w-full max-w-2xl text-center">
        <h1 className="text-3xl sm:text-4xl lg:text-[2.75rem] font-extrabold tracking-tight text-[#22252A]">
          {isImageMode ? "Blur wajah di foto" : "Blur wajah di video"}
        </h1>
        <p className="mt-4 text-sm sm:text-base leading-relaxed text-[#5F6672] max-w-xl mx-auto">
          {isImageMode
            ? "Anonimkan wajah di foto secara otomatis dengan sekali klik. Blur semua wajah atau pilih wajah tertentu; blur dirender di browser."
            : "Deteksi dan buramkan wajah di video secara otomatis atau dari link video langsung. Blur dirender di browser Anda."}
        </p>

        <div className="mt-10">
          {isBusy ? (
            <div className="mx-auto max-w-lg rounded-2xl border border-[#E2E6ED] bg-white px-5 sm:px-6 py-6 text-left space-y-3.5 shadow-[0_1px_2px_rgba(34,37,42,0.04)]">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="font-semibold text-[#22252A] truncate">{statusText}</span>
                <span className="tabular-nums text-[#4688F1] font-semibold shrink-0">{progress}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-[#EBF2FE] overflow-hidden">
                <div
                  className="h-full bg-[#4688F1] transition-[width] duration-300"
                  style={{ width: `${Math.max(2, progress)}%` }}
                />
              </div>
              <div className="flex items-center justify-between gap-3 text-xs text-[#5F6672]">
                <span className="truncate">{subText}</span>
                <button
                  type="button"
                  onClick={handleCancel}
                  className="text-[#5F6672] hover:text-[#22252A] underline underline-offset-2 shrink-0"
                >
                  Batal
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-center gap-3 sm:gap-4 flex-wrap">
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-2 min-h-[56px] px-9 sm:px-11 rounded-full bg-[#4688F1] hover:bg-[#3373DC] text-white text-base sm:text-lg font-semibold transition-colors"
                >
                  {isImageMode ? "Pilih foto" : "Pilih video"}
                </button>

                {isVideoMode && (
                  <button
                    type="button"
                    title="Pakai link video"
                    aria-label="Pakai link video"
                    aria-expanded={showLinkPanel}
                    onClick={() => onLinkOpenChange?.(!linkOpen)}
                    className={`w-[52px] h-[52px] rounded-full flex items-center justify-center border transition-colors shrink-0 ${
                      showLinkPanel
                        ? "bg-[#4688F1] border-[#4688F1] text-white"
                        : "bg-white border-[#E2E6ED] text-[#4688F1] hover:bg-[#EBF2FE] hover:border-[#4688F1]"
                    }`}
                  >
                    <LinkIcon />
                  </button>
                )}
              </div>

              <p className="mt-4 text-sm text-[#5F6672]">
                {isImageMode
                  ? "atau seret & lepas foto di sini"
                  : "atau seret & lepas video di sini"}
              </p>

              {isVideoMode && showLinkPanel && (
                <form
                  onSubmit={handleUrlSubmit}
                  className="mt-8 mx-auto max-w-xl text-left rounded-2xl border border-[#E2E6ED] bg-white p-4 sm:p-5 space-y-3 shadow-[0_1px_2px_rgba(34,37,42,0.04)]"
                >
                  <label htmlFor="media-url" className="block text-xs font-semibold text-[#22252A]">
                    Link video publik
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <div className="flex-1 flex items-center rounded-full border border-[#E2E6ED] bg-[#F5F6FA] focus-within:border-[#4688F1] focus-within:bg-white transition-colors overflow-hidden min-w-0">
                      <input
                        id="media-url"
                        ref={urlInputRef}
                        type="url"
                        value={urlInput}
                        onChange={(e) => {
                          setUrlInput(e.target.value);
                          if (errorMsg) setErrorMsg("");
                        }}
                        placeholder="Tempel link video langsung (mp4/webm)..."
                        className="flex-1 bg-transparent px-4 py-3 text-sm text-[#22252A] placeholder:text-[#9AA2AE] focus:outline-none min-w-0"
                      />
                      <button
                        type="button"
                        onClick={handlePasteUrlOnly}
                        className="px-3 py-1.5 mr-2 rounded-full text-xs font-medium text-[#4688F1] hover:bg-[#EBF2FE] transition-colors shrink-0"
                      >
                        Tempel
                      </button>
                    </div>
                    <button
                      type="submit"
                      className="px-6 py-3 rounded-full bg-[#4688F1] hover:bg-[#3373DC] text-white text-sm font-semibold transition-colors shrink-0 min-h-[46px]"
                    >
                      Proses Link
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5F6672]">
                    <span>Link diambil langsung di browser · Maks. 10 menit / 200 MB.</span>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={handleCopyUrl}
                        disabled={!urlInput.trim()}
                        className="hover:text-[#22252A] disabled:opacity-40 transition-colors"
                      >
                        {copied ? "Tersalin" : "Salin"}
                      </button>
                      <button
                        type="button"
                        onClick={handleClearUrl}
                        disabled={!urlInput}
                        className="hover:text-[#22252A] disabled:opacity-40 transition-colors"
                      >
                        Hapus
                      </button>
                    </div>
                  </div>
                </form>
              )}

              <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-[#5F6672]">
                <span>JPG, PNG, WebP, BMP (maks. 20 MB) · MP4, MOV, WebM, MKV (maks. 200 MB)</span>
                <button
                  type="button"
                  onClick={handlePasteFromClipboard}
                  className="text-[#4688F1] hover:text-[#3373DC] font-medium"
                >
                  Tempel dari Clipboard (Ctrl + V)
                </button>
              </div>

              <p className="mt-3 text-xs text-[#4688F1]">
                File asli tidak diunggah ke server; hanya frame resolusi rendah untuk deteksi wajah.
              </p>
            </>
          )}

          {noticeMsg && !errorMsg && (
            <p className="mt-4 text-xs text-[#4688F1] text-center">{noticeMsg}</p>
          )}
          {errorMsg && (
            <p className="mt-4 text-xs text-[#D14343] text-center max-w-lg mx-auto">{errorMsg}</p>
          )}
        </div>

        <div className="mt-10">
          <button
            type="button"
            onClick={onBackHome}
            className="text-sm text-[#5F6672] hover:text-[#4688F1] transition-colors py-2"
          >
            ← Kembali ke Beranda
          </button>
        </div>
      </div>
    </main>
  );
}
