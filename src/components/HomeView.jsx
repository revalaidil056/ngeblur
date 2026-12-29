import { useEffect, useId, useRef, useState } from "react";
import { Upload } from "lucide-react";
import {
  analyzeImageFile,
  analyzeVideoFile,
  revokeObjectUrl,
} from "../lib/blurEngine";
import { isSupportedImageMime, validateMediaFile } from "../lib/fileGuard";

const USE_CASES = ["foto ramai", "vlog perjalanan", "dokumentasi acara"];

const STYLE_OPTIONS = [
  { value: "gaussian", label: "Gaussian" },
  { value: "pixelate", label: "Mozaik" },
  { value: "blackbox", label: "Hitam" },
];

const STYLE_COPY = {
  gaussian:
    "Efek blur wajah dengan tepi memudar lembut mengikuti oval wajah, bukan potongan kotak kaku. Pas saat hasil akhir ingin tetap terasa natural.",
  pixelate:
    "Efek pixelate atau mozaik dengan ukuran blok mengikuti lebar wajah secara proporsional agar tidak meluber ketika subjek mendekat ke kamera.",
  blackbox:
    "Blok hitam tegas yang menutup area wajah tanpa sisa bentuk, tekstur, maupun bayangan.",
};

const LEDGER_ROWS = [
  {
    title: "Kerumunan padat",
    body: "Mode teliti (tile 2×2) memindai area kecil secara bertahap agar wajah di barisan belakang tidak terlewat.",
  },
  {
    title: "Subjek terus bergerak",
    body: "Posisi sensor dijembatani antar-frame sehingga tidak berkedip hilang saat target melintas atau menoleh sejenak.",
  },
  {
    title: "Bukan cuma wajah",
    body: "Tambahkan area manual langsung di atas kanvas untuk objek lain, pantulan kaca, atau sudut yang luput dari deteksi.",
  },
  {
    title: "Ragu sebelum menyimpan",
    body: "Tahan Lihat asli kapan saja untuk membandingkan kondisi awal, lalu lepas untuk kembali memeriksa hasil.",
  },
];

const FORMAT_SPECS = [
  {
    label: "FOTO",
    value: "JPG · PNG · WebP · BMP",
    detail: "Maks. 20 MB · resolusi asli",
  },
  {
    label: "VIDEO",
    value: "MP4 · MOV · WebM · MKV",
    detail: "Maks. 200 MB · s.d. 10 menit",
  },
  {
    label: "PINTASAN",
    value: "Seret ke layar · Ctrl + V",
    detail: "Tempel gambar dari clipboard",
  },
  {
    label: "KELUARAN",
    value: "PNG / asli · MP4",
    detail: "Cadangan WebM",
  },
];

const FAQ_ITEMS = [
  {
    q: "Bagaimana cara blur wajah di foto secara otomatis?",
    a: "Klik Pilih foto atau video, seret file ke layar, atau tempel gambar dengan Ctrl+V. Sistem mendeteksi wajah secara otomatis agar kamu dapat memilih area yang disensor, mengatur gaya blur, lalu menyimpan hasilnya.",
  },
  {
    q: "Apakah ngeblur bisa dipakai untuk sensor wajah di video?",
    a: "Bisa. Masukkan video berformat MP4, MOV, WebM, atau MKV (maksimal 200 MB dan durasi hingga 10 menit). Posisi sensor dijembatani antar-frame agar tetap stabil saat subjek bergerak, lalu hasilnya dapat diekspor ke MP4 atau WebM.",
  },
  {
    q: "Bagaimana jika terdapat banyak wajah atau objek lain yang perlu ditutupi?",
    a: "Aktifkan Mode teliti (tile 2×2) untuk membantu memindai wajah kecil di kerumunan padat. Kamu juga dapat menambahkan area sensor manual di atas kanvas untuk objek lain, pantulan kaca, atau sudut yang terlewat.",
  },
  {
    q: "Format foto dan gaya sensor apa saja yang tersedia?",
    a: "Untuk foto, tersedia dukungan JPG, PNG, WebP, dan BMP hingga 20 MB dengan keluaran PNG atau format asli. Tersedia tiga gaya sensor: Gaussian (blur lembut), Mozaik (pixelate proporsional), dan Hitam (blok penutup tegas).",
  },
];

const DEMO_FACES = [
  {
    id: "w1",
    label: "Wajah 1",
    variant: 0,
    position: "left-[5%] w-[29%] sm:left-[7%] sm:w-[27%]",
  },
  {
    id: "w2",
    label: "Wajah 2",
    variant: 1,
    position: "left-[35%] w-[32%] sm:left-[36%] sm:w-[29%]",
  },
  {
    id: "w3",
    label: "Wajah 3",
    variant: 2,
    position: "right-[5%] w-[29%] sm:right-[7%] sm:w-[27%]",
  },
];

const PERSON_COLORS = [
  { skin: "#D8B08C", shade: "#BC8F6A", hair: "#1C2027", clothes: "#3C4A5E" },
  { skin: "#E3BE9C", shade: "#C69C78", hair: "#2A211C", clothes: "#46545A" },
  { skin: "#B98A67", shade: "#9C7052", hair: "#14161A", clothes: "#574B58" },
];

const PIXEL_ROWS = [
  "hhhhhhhh",
  "hhsssshh",
  "ssssssss",
  "seessees",
  "ssssssss",
  "sssddsss",
  "ssmmmmss",
  "sdssssds",
];

// Scroll-reveal kecil tanpa dependensi. Konten tetap tampil bila observer tidak aktif.
function useScrollReveal({ threshold = 0.15, triggerOnce = true } = {}) {
  const ref = useRef(null);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) {
      setRevealed(true);
      return;
    }
    if (
      typeof window === "undefined" ||
      typeof window.IntersectionObserver !== "function"
    ) {
      setRevealed(true);
      return;
    }

    let fired = false;
    let isDone = false;
    const observer = new window.IntersectionObserver(
      (entries) => {
        fired = true;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          setRevealed(true);
          if (triggerOnce) {
            isDone = true;
            observer.disconnect();
          }
        }
      },
      { threshold }
    );
    observer.observe(node);

    // Fallback: bila observer tidak pernah memberi callback, tampilkan konten.
    const fallbackId = window.setTimeout(() => {
      if (!fired) setRevealed(true);
    }, 1200);

    return () => {
      window.clearTimeout(fallbackId);
      if (!isDone) observer.disconnect();
    };
  }, [threshold, triggerOnce]);

  return [ref, revealed];
}

// Status dari mesin analisis ditampilkan tanpa frasa lokasi atau klaim.
function cleanStatus(msg) {
  return String(msg || "")
    .replace(/\s+di\s+perangkat/gi, "")
    .replace(/\s+di\s+browser\s+ini/gi, "")
    .replace(/\s+di\s+browser/gi, "")
    .replace(/\s+l[o]kal\b/gi, "")
    .replace(/100\s*%/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function DemoFaceFeatures({ shade }) {
  return (
    <>
      <ellipse cx="48" cy="64" rx="3" ry="2.2" fill="#14161A" />
      <ellipse cx="72" cy="64" rx="3" ry="2.2" fill="#14161A" />
      <path
        d="M60 68v8"
        stroke={shade}
        strokeWidth="1.6"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M52 83q8 5 16 0"
        fill="none"
        stroke="#8C5B4A"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </>
  );
}

function DemoPerson({ faceOn, style, variant }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const blurId = `demo-blur-${uid}`;
  const clipId = `demo-clip-${uid}`;
  const c = PERSON_COLORS[variant % PERSON_COLORS.length];

  const pixelColors = {
    h: c.hair,
    s: c.skin,
    d: c.shade,
    e: "#14161A",
    m: "#9B6A55",
  };

  return (
    <svg viewBox="0 0 120 170" className="block w-full h-auto" aria-hidden="true" focusable="false">
      <defs>
        <filter id={blurId} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="4.2" />
        </filter>
        <clipPath id={clipId}>
          <ellipse cx="60" cy="66" rx="26" ry="32" />
        </clipPath>
      </defs>

      {/* Bahu dan leher */}
      <path d="M10 170 C12 132 34 116 60 116 C86 116 108 132 110 170 Z" fill={c.clothes} />
      <rect x="50" y="96" width="20" height="26" rx="8" fill={c.shade} />

      {/* Rambut belakang */}
      <ellipse cx="60" cy="62" rx="30" ry="35" fill={c.hair} />

      {/* Area wajah sesuai efek sensor */}
      {!faceOn && (
        <>
          <ellipse cx="60" cy="66" rx="26" ry="32" fill={c.skin} />
          <DemoFaceFeatures shade={c.shade} />
        </>
      )}

      {faceOn && style === "gaussian" && (
        <g filter={`url(#${blurId})`}>
          <ellipse cx="60" cy="66" rx="26" ry="32" fill={c.skin} />
          <DemoFaceFeatures shade={c.shade} />
        </g>
      )}

      {faceOn && style === "pixelate" && (
        <>
          <ellipse cx="60" cy="66" rx="26" ry="32" fill={c.skin} />
          <g clipPath={`url(#${clipId})`}>
            {PIXEL_ROWS.flatMap((row, ry) =>
              row.split("").map((ch, rx) => (
                <rect
                  key={`${rx}-${ry}`}
                  x={34 + rx * 6.5}
                  y={34 + ry * 8}
                  width={6.6}
                  height={8.1}
                  fill={pixelColors[ch] || c.skin}
                />
              ))
            )}
          </g>
        </>
      )}

      {faceOn && style === "blackbox" && (
        <rect x="34" y="36" width="52" height="62" rx="16" fill="#111317" />
      )}

      {/* Poni rambut tetap tajam di atas area sensor */}
      <path
        d="M31 62 C30 36 44 24 60 24 C76 24 90 36 89 62 C85 49 75 42 60 42 C45 42 35 49 31 62 Z"
        fill={c.hair}
      />
    </svg>
  );
}

function ContactSheetDemo({ style, onStyleChange }) {
  const [blurred, setBlurred] = useState({ w1: true, w2: false, w3: true });

  const blurredCount = DEMO_FACES.filter((face) => blurred[face.id]).length;

  const toggleFace = (id) => {
    setBlurred((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <section aria-label="Demo interaktif sensor wajah">
      <div className="relative overflow-hidden rounded-lg border border-[#CFD5DD] bg-[#111317]">
        <div className="relative aspect-[4/3] overflow-hidden sm:aspect-[16/10]">
          <div className="pointer-events-none absolute inset-0" aria-hidden="true">
            <span className="absolute left-3 top-3 h-5 w-5 border-l-2 border-t-2 border-[#ECEEF1]/60" />
            <span className="absolute right-3 top-3 h-5 w-5 border-r-2 border-t-2 border-[#ECEEF1]/60" />
            <span className="absolute bottom-3 left-3 h-5 w-5 border-b-2 border-l-2 border-[#ECEEF1]/60" />
            <span className="absolute bottom-3 right-3 h-5 w-5 border-b-2 border-r-2 border-[#ECEEF1]/60" />
          </div>

          <div className="absolute left-5 top-4 z-10 font-mono text-[11px] text-[#ECEEF1]">
            <span aria-live="polite">{blurredCount}/3 disensor</span>
          </div>

          {DEMO_FACES.map((face) => {
            const isBlurred = Boolean(blurred[face.id]);
            return (
              <button
                key={face.id}
                type="button"
                onClick={() => toggleFace(face.id)}
                aria-pressed={isBlurred}
                aria-label={`${face.label}: ${isBlurred ? "disensor" : "jelas"}. Klik untuk mengubah.`}
                title="Klik untuk menyalakan atau mematikan sensor"
                className={`absolute bottom-0 ${face.position} rounded-lg transition-opacity hover:opacity-90 cursor-pointer`}
              >
                <DemoPerson faceOn={isBlurred} style={style} variant={face.variant} />
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#CFD5DD] bg-white px-2 py-1.5">
        <div className="flex items-center gap-1" role="group" aria-label="Gaya sensor demo">
          {STYLE_OPTIONS.map((opt) => {
            const isActive = style === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onStyleChange(opt.value)}
                aria-pressed={isActive}
                className={`h-11 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer sm:h-8 ${
                  isActive
                    ? "bg-[#14161A] text-white"
                    : "text-[#4B525D] hover:bg-[#ECEEF1] hover:text-[#14161A]"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        <span className="px-2 text-[11px] text-[#4B525D] sm:text-xs">
          Klik wajah di atas untuk mencoba.
        </span>
      </div>
    </section>
  );
}

export default function HomeView({ onAnalyzed }) {
  const fileInputRef = useRef(null);
  const abortRef = useRef(null);
  const mountedRef = useRef(true);

  const [useTiles, setUseTiles] = useState(true);
  const [phase, setPhase] = useState("idle"); // idle | analyzing
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [demoStyle, setDemoStyle] = useState("gaussian");
  const [samarTersingkap, setSamarTersingkap] = useState(false);
  const [useCaseIndex, setUseCaseIndex] = useState(0);
  const [useCaseShown, setUseCaseShown] = useState(true);
  const [useCaseHover, setUseCaseHover] = useState(false);
  const swapTimerRef = useRef(null);
  const isAnalyzing = phase === "analyzing";

  const [editorialRef, editorialRevealed] = useScrollReveal();
  const [styleRef, styleRevealed] = useScrollReveal();
  const [ledgerRef, ledgerRevealed] = useScrollReveal();
  const [formatRef, formatRevealed] = useScrollReveal();
  const [faqRef, faqRevealed] = useScrollReveal();
  const [closingRef, closingRevealed] = useScrollReveal();
  const [footerRef, footerRevealed] = useScrollReveal();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
    };
  }, []);

  const resetProgress = () => {
    setPhase("idle");
    setProgress(0);
    setStatusText("");
  };

  const handleCancel = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    resetProgress();
    setErrorMsg("Proses dibatalkan.");
  };

  const processFile = async (file) => {
    if (!file || abortRef.current) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setErrorMsg("");
    setPhase("analyzing");
    setProgress(2);
    setStatusText("Memeriksa file...");

    const onProgress = (pct, msg) => {
      if (!mountedRef.current || controller.signal.aborted) return;
      setProgress(pct);
      if (msg) {
        const cleaned = cleanStatus(msg);
        if (cleaned) setStatusText(cleaned);
      }
    };

    const isCurrent = () => mountedRef.current && abortRef.current === controller;

    try {
      const check = await validateMediaFile(file, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!check.ok) {
        if (abortRef.current === controller) abortRef.current = null;
        if (!mountedRef.current) return;
        resetProgress();
        setErrorMsg(check.error);
        return;
      }
      if (!isCurrent()) return;

      setProgress(5);
      setStatusText(
        check.kind === "video" ? "Menyiapkan video..." : "Menyiapkan foto..."
      );

      const result =
        check.kind === "image"
          ? await analyzeImageFile(file, {
              onProgress,
              tiles: useTiles,
              signal: controller.signal,
            })
          : await analyzeVideoFile(file, {
              onProgress,
              tiles: useTiles,
              tileEvery: 2,
              signal: controller.signal,
            });

      if (!isCurrent()) {
        revokeObjectUrl(result.object_url);
        return;
      }
      abortRef.current = null;
      setProgress(100);
      setStatusText("Deteksi selesai.");
      onAnalyzed(result);
    } catch (err) {
      if (abortRef.current === controller) abortRef.current = null;
      if (!mountedRef.current || controller.signal.aborted) return;
      resetProgress();
      const raw =
        err?.name === "AbortError"
          ? "Proses dibatalkan."
          : err?.message || "Gagal memproses media.";
      setErrorMsg(cleanStatus(raw) || "Gagal memproses media.");
    }
  };

  // Fokus satu kali pada kata "samar" saat bagian penutup masuk layar.
  useEffect(() => {
    if (closingRevealed) setSamarTersingkap(true);
  }, [closingRevealed]);

  // Ganti contoh penggunaan tiap 3,5 detik. Jeda saat tab tersembunyi, hover, atau memindai file.
  useEffect(() => {
    if (isAnalyzing || useCaseHover) return;
    const motionQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    if (motionQuery?.matches) return;

    let intervalId = null;

    const clearSwap = () => {
      if (swapTimerRef.current) {
        window.clearTimeout(swapTimerRef.current);
        swapTimerRef.current = null;
      }
    };

    const start = () => {
      if (intervalId || document.hidden) return;
      intervalId = window.setInterval(() => {
        setUseCaseShown(false);
        swapTimerRef.current = window.setTimeout(() => {
          setUseCaseIndex((prev) => (prev + 1) % USE_CASES.length);
          setUseCaseShown(true);
          swapTimerRef.current = null;
        }, 200);
      }, 3500);
    };

    const stop = () => {
      if (intervalId) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
      clearSwap();
    };

    const onVisibility = () => {
      if (document.hidden) {
        stop();
        setUseCaseShown(true);
      } else {
        start();
      }
    };

    const onMotion = () => {
      if (motionQuery?.matches) {
        stop();
        setUseCaseShown(true);
      } else {
        start();
      }
    };

    start();
    document.addEventListener("visibilitychange", onVisibility);
    motionQuery?.addEventListener?.("change", onMotion);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
      motionQuery?.removeEventListener?.("change", onMotion);
    };
  }, [isAnalyzing, useCaseHover]);

  useEffect(() => {
    if (!isAnalyzing && !useCaseHover) return;
    if (swapTimerRef.current) {
      window.clearTimeout(swapTimerRef.current);
      swapTimerRef.current = null;
    }
    setUseCaseShown(true);
  }, [isAnalyzing, useCaseHover]);

  // Drop file di mana pun pada Beranda.
  useEffect(() => {
    const hasFiles = (e) =>
      Array.from(e.dataTransfer?.types || []).includes("Files");
    let depth = 0;

    const onDragEnter = (e) => {
      if (!hasFiles(e) || phase !== "idle") return;
      e.preventDefault();
      depth += 1;
      setIsDragging(true);
    };
    const onDragOver = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
    };
    const onDragLeave = (e) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setIsDragging(false);
    };
    const onDrop = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setIsDragging(false);
      if (phase !== "idle") return;
      const file = e.dataTransfer?.files?.[0];
      if (file) processFile(file);
    };

    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, useTiles]);

  // Ctrl+V gambar dari clipboard pada Beranda.
  useEffect(() => {
    const onWindowPaste = (e) => {
      if (phase !== "idle") return;
      const clipboard = e.clipboardData;
      if (!clipboard) return;
      let pastedFile = Array.from(clipboard.files || [])[0] || null;
      if (!pastedFile) {
        const firstFileItem = Array.from(clipboard.items || []).find(
          (item) => item.kind === "file"
        );
        pastedFile = firstFileItem ? firstFileItem.getAsFile() : null;
      }
      if (!pastedFile || !isSupportedImageMime(pastedFile.type)) return;
      e.preventDefault();
      processFile(pastedFile);
    };
    window.addEventListener("paste", onWindowPaste);
    return () => window.removeEventListener("paste", onWindowPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, useTiles]);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) processFile(file);
  };

  const handleScrollTop = () => {
    const reduce =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  };

  return (
    <main className="relative bg-[#ECEEF1] text-[#14161A]">
      {isDragging && (
        <div
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center border-dashed border-2 border-[#4688F1] bg-[#E8F0FE]/70"
          aria-hidden="true"
        >
          <p className="px-4 text-center font-display text-lg font-bold tracking-tight text-[#14161A] sm:text-2xl">
            Lepas foto atau video di sini
          </p>
        </div>
      )}

      <section className="mx-auto flex min-h-[calc(100vh-56px)] w-full max-w-6xl items-center px-4 py-8 sm:px-6 sm:py-10 lg:py-12">
        <div className="grid w-full items-center gap-8 lg:grid-cols-[1fr_1.05fr] lg:gap-12">
          {/* Kolom kiri: judul, CTA file pintar, batas, toggle, progres pindai */}
          <div>
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-[#4B525D]">
              FOTO · VIDEO
            </p>

            <h1 className="mt-4 font-display text-[34px] font-bold leading-[1.04] tracking-[-0.045em] text-[#14161A] sm:text-[44px] lg:text-[52px]">
              Blur foto dan sensor wajah otomatis.
            </h1>

            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-[#4B525D] sm:text-[17px]">
              Face blur untuk foto maupun video. Deteksi otomatis, pilih wajah yang disensor, lalu ekspor.
            </p>

            <p
              className="mt-4 flex h-6 max-w-md items-center gap-1 overflow-hidden text-[13px] leading-6 text-[#4B525D]"
              onMouseEnter={() => setUseCaseHover(true)}
              onMouseLeave={() => setUseCaseHover(false)}
            >
              <span className="sr-only">
                Cocok untuk foto ramai, vlog perjalanan, atau dokumentasi acara.
              </span>
              <span aria-hidden="true">Cocok untuk</span>
              <span
                aria-hidden="true"
                className="relative inline-flex h-6 min-w-0 flex-1 items-center overflow-hidden"
              >
                <span
                  className={`use-case-word inline-block whitespace-nowrap font-medium text-[#14161A] ${
                    useCaseShown
                      ? "translate-y-0 opacity-100"
                      : "translate-y-[6px] opacity-0"
                  }`}
                >
                  {USE_CASES[useCaseIndex]}
                </span>
              </span>
            </p>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*"
              onChange={handleFileChange}
              disabled={isAnalyzing}
              className="hidden"
              aria-hidden="true"
              tabIndex={-1}
            />

            {isAnalyzing ? (
              <div
                className="mt-7 max-w-md rounded-lg border border-[#CFD5DD] bg-white p-4"
                role="status"
                aria-live="polite"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate text-sm font-semibold text-[#14161A]">
                    {statusText || "Memproses media..."}
                  </span>
                  <span className="shrink-0 font-mono tabular-nums text-sm font-semibold text-[#14161A]">
                    {progress}%
                  </span>
                </div>
                <div className="mt-3 h-2 w-full overflow-hidden rounded-lg bg-[#E8F0FE]">
                  <div
                    className="h-full bg-[#4688F1] transition-[width] duration-300"
                    style={{ width: `${Math.max(2, progress)}%` }}
                  />
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={handleCancel}
                    className="inline-flex h-11 items-center rounded-lg border border-[#CFD5DD] bg-white px-4 text-xs font-semibold text-[#4B525D] transition-colors hover:bg-[#ECEEF1] hover:text-[#14161A] cursor-pointer sm:h-9"
                  >
                    Batal
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="mt-7">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#4688F1] px-5 text-[19px] font-bold text-white transition-colors hover:bg-[#3373DC] cursor-pointer"
                  >
                    <Upload size={18} strokeWidth={2} aria-hidden="true" />
                    Pilih foto atau video
                  </button>
                </div>

                <p className="mt-4 font-mono text-[11px] leading-relaxed text-[#4B525D]">
                  JPG · PNG · WebP · BMP (≤20 MB) · MP4 · MOV · WebM · MKV (≤200 MB / 10 mnt)
                </p>
                <p className="mt-1 text-[11px] text-[#4B525D]">atau seret file / Ctrl+V</p>

                <label className="mt-2 inline-flex min-h-[44px] select-none items-center gap-2 text-xs text-[#4B525D] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useTiles}
                    onChange={(e) => setUseTiles(e.target.checked)}
                    className="h-4 w-4 accent-[#4688F1]"
                  />
                  <span className="font-semibold text-[#14161A]">Mode teliti (tile 2×2)</span>
                </label>

                {errorMsg && (
                  <p role="alert" className="mt-2 max-w-md text-xs text-[#B42318]">
                    {errorMsg}
                  </p>
                )}
              </>
            )}
          </div>

          {/* Kolom kanan: demo contact sheet interaktif */}
          <ContactSheetDemo style={demoStyle} onStyleChange={setDemoStyle} />
        </div>
      </section>

      {/* 1. Editorial Lead */}
      <section
        ref={editorialRef}
        className={`reveal border-t border-[#CFD5DD] ${editorialRevealed ? "is-revealed" : ""}`}
      >
        <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-8 px-4 py-16 sm:px-6 lg:grid-cols-[1fr_1.15fr] lg:gap-16 lg:py-20">
          <div>
            <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#4B525D]">
              CATATAN
            </p>
            <h2 className="mt-4 max-w-md font-display text-2xl font-bold tracking-tight text-[#14161A] sm:text-3xl">
              Tidak semua orang di dalam frame perlu ikut tampil.
            </h2>
          </div>
          <p className="max-w-prose text-[15px] leading-relaxed text-[#4B525D] sm:text-base">
            Ada momen yang pantas dibagikan, ada juga wajah yang cukup lewat begitu saja. ngeblur
            memisahkan keduanya, supaya bagian yang ingin kamu ceritakan tetap utuh, tanpa memotong
            suasana asli foto maupun video.
          </p>
        </div>
      </section>

      {/* 2. Style Specimen Strip */}
      <section
        ref={styleRef}
        className={`reveal border-t border-[#CFD5DD] ${styleRevealed ? "is-revealed" : ""}`}
      >
        <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 lg:py-16">
          <h2 className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#4B525D]">
            GAYA SENSOR
          </h2>
          <div className="mt-8 grid grid-cols-1 gap-8 md:grid-cols-3">
            {STYLE_OPTIONS.map((opt, idx) => {
              const isActive = demoStyle === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDemoStyle(opt.value)}
                  aria-pressed={isActive}
                  aria-label={`Gunakan gaya ${opt.label} pada demo di atas`}
                  className="group flex w-full flex-col text-left cursor-pointer"
                >
                  <span
                    className={`relative block aspect-[16/10] overflow-hidden rounded-lg border bg-[#111317] transition-colors ${
                      isActive ? "border-[#4688F1]" : "border-[#CFD5DD]"
                    }`}
                  >
                    <span className="absolute inset-0 flex items-end justify-center">
                      <span className="block w-[40%] min-w-[104px] max-w-[172px]">
                        <DemoPerson faceOn style={opt.value} variant={idx} />
                      </span>
                    </span>
                  </span>

                  <span className="mt-4 flex w-full items-center justify-between gap-3">
                    <span className="font-display text-lg font-semibold tracking-tight text-[#14161A]">
                      {opt.label}
                    </span>
                    <span
                      className={`font-mono text-[10px] font-medium uppercase tracking-wider ${
                        isActive ? "text-[#14161A]" : "text-[#4B525D]"
                      }`}
                    >
                      {isActive ? "Aktif di demo" : "Coba di demo"}
                    </span>
                  </span>

                  <span className="mt-2 block text-sm leading-relaxed text-[#4B525D]">
                    {STYLE_COPY[opt.value]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Real-World Ledger */}
      <section
        ref={ledgerRef}
        className={`reveal border-t border-[#CFD5DD] ${ledgerRevealed ? "is-revealed" : ""}`}
      >
        <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 lg:py-16">
          <h2 className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#4B525D]">
            SAAT DI LAPANGAN
          </h2>
          <div className="mt-6 divide-y divide-[#CFD5DD]">
            {LEDGER_ROWS.map((row) => (
              <div
                key={row.title}
                className="grid grid-cols-1 gap-2 py-5 md:grid-cols-[260px_1fr] md:gap-8"
              >
                <h3 className="font-display text-base font-semibold tracking-tight text-[#14161A]">
                  {row.title}
                </h3>
                <p className="text-sm leading-relaxed text-[#4B525D]">{row.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Format Spec Strip */}
      <section
        ref={formatRef}
        className={`reveal border-t border-[#CFD5DD] ${formatRevealed ? "is-revealed" : ""}`}
      >
        <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
          <h2 className="sr-only">Format dan keluaran</h2>
          <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
            {FORMAT_SPECS.map((spec) => (
              <div key={spec.label}>
                <p className="font-mono text-[11px] font-medium uppercase text-[#4B525D]">
                  {spec.label}
                </p>
                <p className="mt-2 text-sm font-semibold tracking-tight text-[#14161A]">
                  {spec.value}
                </p>
                <p className="mt-1 text-xs text-[#4B525D]">{spec.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5. FAQ (selaras dengan JSON-LD FAQPage di index.html) */}
      <section
        ref={faqRef}
        aria-labelledby="judul-faq"
        className={`reveal border-t border-[#CFD5DD] ${faqRevealed ? "is-revealed" : ""}`}
      >
        <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 lg:py-16">
          <h2
            id="judul-faq"
            className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#4B525D]"
          >
            PERTANYAAN UMUM
          </h2>
          <div className="mt-6 divide-y divide-[#CFD5DD] border-y border-[#CFD5DD]">
            {FAQ_ITEMS.map((item) => (
              <details key={item.q} className="group">
                <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-4 py-5 text-left font-display text-base font-semibold tracking-tight text-[#14161A] [&::-webkit-details-marker]:hidden">
                  <span>{item.q}</span>
                  <span
                    aria-hidden="true"
                    className="shrink-0 font-mono text-sm font-normal text-[#4B525D] transition-transform duration-150 group-open:rotate-45"
                  >
                    +
                  </span>
                </summary>
                <p className="max-w-prose pb-5 pr-8 text-sm leading-relaxed text-[#4B525D]">
                  {item.a}
                </p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* 6. Closing Editorial CTA */}
      <section
        ref={closingRef}
        className={`reveal border-t border-[#CFD5DD] ${closingRevealed ? "is-revealed" : ""}`}
      >
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-14 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:py-16">
          <h2 className="font-display text-xl font-semibold tracking-tight text-[#14161A] sm:text-2xl">
            Fokus pada ceritanya.{" "}
            <span className="text-[#4B525D]">
              Selebihnya cukup{" "}
              <button
                type="button"
                onClick={() => setSamarTersingkap((prev) => !prev)}
                aria-pressed={samarTersingkap}
                aria-label={
                  samarTersingkap
                    ? "Samarkan kembali kata samar"
                    : "Tampilkan kata samar tanpa blur"
                }
                className={`focus-pull relative inline-block rounded-sm px-0.5 align-baseline hover:blur-0 focus-visible:blur-0 cursor-pointer after:absolute after:-inset-2 after:content-[''] ${
                  samarTersingkap ? "blur-0" : "blur-[3px] hover:blur-0"
                }`}
              >
                samar
              </button>.
            </span>
          </h2>
        </div>
      </section>

      <footer
        ref={footerRef}
        className={`reveal border-t border-[#CFD5DD] bg-[#ECEEF1] text-[#14161A] ${
          footerRevealed ? "is-revealed" : ""
        }`}
      >
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
          <div className="flex flex-col gap-6 py-10 sm:flex-row sm:items-start sm:justify-between">
            <div className="max-w-md space-y-2">
              <p className="font-display text-base font-bold lowercase leading-none tracking-[-0.035em] text-[#14161A]">
                ngeblur
              </p>
              <p className="text-sm leading-relaxed text-[#4B525D]">
                Alat blur dan sensor wajah untuk foto maupun video. Pilih bagian yang tetap
                jelas, atur gaya sensor, lalu simpan hasilnya.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-[#4B525D]">
              <button
                type="button"
                onClick={handleScrollTop}
                className="inline-flex min-h-[44px] items-center transition-colors hover:text-[#14161A] focus-visible:text-[#14161A] cursor-pointer"
              >
                Ke atas
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-2 border-t border-[#CFD5DD]/80 py-5 text-xs text-[#4B525D] sm:flex-row sm:items-center sm:justify-between">
            <p>© 2026 ngeblur. Seluruh hak cipta dilindungi.</p>
            <p className="font-mono text-[11px] uppercase tracking-wider">
              PNG · MP4 · WEBM
            </p>
          </div>
        </div>
      </footer>
    </main>
  );
}