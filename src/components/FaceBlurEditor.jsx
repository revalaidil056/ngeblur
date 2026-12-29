import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  CircleDashed,
  Download,
  Eye,
  Pause,
  Play,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import {
  drawFrameToCanvas,
  getBoxesAtTime,
  renderImageToBlob,
  revokeObjectUrl,
  strokeBoxOutline,
} from "../lib/blurEngine";
import { clampBoxToMedia, sanitizeDownloadName } from "../lib/fileGuard";
import { triggerDownload, canShareFiles, shareFile } from "../lib/download";

const STYLE_OPTIONS = [
  { value: "gaussian", label: "Gaussian" },
  { value: "pixelate", label: "Mozaik" },
  { value: "blackbox", label: "Hitam" },
];

function isImageReady(el) {
  return Boolean(el && el.complete && el.naturalWidth > 0);
}

function cleanErrorMessage(msg) {
  return String(msg || "")
    .replace(/\s+di\s+perangkat/gi, "")
    .replace(/\s+di\s+browser\s+ini/gi, "")
    .replace(/\s+di\s+browser/gi, "")
    .replace(/\s+l[o]kal\b/gi, "")
    .replace(/100\s*%/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// Baris daftar wajah AI di-memo agar tidak ikut render ulang tiap tick playback.
const TrackRow = memo(function TrackRow({
  track,
  isImage,
  isBlurred,
  isHovered,
  onToggle,
  onRemove,
  onHover,
  onJump,
}) {
  return (
    <div
      onMouseEnter={() => onHover(track.id, true)}
      onMouseLeave={() => onHover(track.id, false)}
      className={`group flex items-center gap-2 px-4 py-2.5 transition-colors ${
        isHovered
          ? "bg-[#E8F0FE]"
          : isBlurred
          ? "bg-[#E8F0FE]/40 hover:bg-[#E8F0FE]"
          : "hover:bg-[#E8F0FE]/40"
      }`}
    >
      <button
        type="button"
        onClick={() => onToggle(track.id)}
        aria-pressed={isBlurred}
        aria-label={`${track.label}: ${isBlurred ? "blur aktif" : "jelas"}`}
        className="flex flex-1 min-w-0 items-center gap-3 text-left"
      >
        <span className="block w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-[#ECEEF1] border border-[#CFD5DD]">
          <img
            src={track.thumbnail_url}
            alt=""
            width={40}
            height={40}
            draggable={false}
            className={`w-full h-full object-cover transition-opacity ${
              isBlurred ? "opacity-60" : "opacity-100"
            }`}
          />
        </span>
        <span className="block flex-1 min-w-0">
          <span className="block text-[13px] font-medium text-[#14161A] truncate">
            {track.label}
          </span>
        </span>
      </button>

      {!isImage && (
        <button
          type="button"
          onClick={() => onJump(Number(track.first_seen_sec) || 0)}
          className="font-mono tabular-nums text-[10px] text-[#4B525D] hover:text-[#14161A] px-1.5 py-1 rounded-md hover:bg-[#ECEEF1] transition-colors shrink-0 whitespace-nowrap"
          title="Lompat ke waktu kemunculan pertama"
          aria-label={`Lihat wajah di ${(Number(track.first_seen_sec) || 0).toFixed(1)} detik`}
        >
          Lihat di {(Number(track.first_seen_sec) || 0).toFixed(1)}s
        </button>
      )}

      <button
        type="button"
        onClick={() => onRemove(track.id)}
        className="p-1.5 rounded-md text-[#4B525D] hover:text-[#B42318] hover:bg-[#ECEEF1] transition-colors shrink-0 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100"
        title={`Hapus ${track.label}`}
        aria-label={`Hapus ${track.label}`}
      >
        <Trash2 size={15} strokeWidth={2} aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={() => onToggle(track.id)}
        aria-pressed={isBlurred}
        aria-label={`Ubah ${track.label} menjadi ${isBlurred ? "jelas" : "blur"}`}
        className={`text-[10px] font-semibold px-2 py-1 rounded-lg shrink-0 transition-colors ${
          isBlurred
            ? "bg-[#14161A] text-white hover:bg-[#4B525D]"
            : "bg-white text-[#4B525D] border border-[#CFD5DD] hover:text-[#14161A]"
        }`}
      >
        {isBlurred ? "Blur" : "Jelas"}
      </button>
    </div>
  );
});

const ManualRow = memo(function ManualRow({ item, isBlurred, onToggle, onRemove }) {
  return (
    <div
      className={`group flex items-center gap-2 px-4 py-2.5 transition-colors ${
        isBlurred ? "bg-[#E8F0FE]/40 hover:bg-[#E8F0FE]" : "hover:bg-[#E8F0FE]/40"
      }`}
    >
      <button
        type="button"
        onClick={() => onToggle(item.id)}
        aria-pressed={isBlurred}
        aria-label={`${item.label}: ${isBlurred ? "blur aktif" : "jelas"}`}
        className="flex flex-1 min-w-0 items-center gap-3 text-left"
      >
        <span className="w-10 h-10 rounded-lg border border-dashed border-[#CFD5DD] text-[#4B525D] flex items-center justify-center shrink-0">
          <CircleDashed size={16} strokeWidth={2} aria-hidden="true" />
        </span>
        <span className="block flex-1 min-w-0 text-[13px] font-medium text-[#14161A] truncate">
          {item.label}
        </span>
      </button>
      <button
        type="button"
        onClick={() => onRemove(item.id)}
        className="p-1.5 rounded-md text-[#4B525D] hover:text-[#B42318] hover:bg-[#ECEEF1] transition-colors shrink-0 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100"
        title="Hapus blur manual"
        aria-label={`Hapus ${item.label}`}
      >
        <Trash2 size={15} strokeWidth={2} aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => onToggle(item.id)}
        aria-pressed={isBlurred}
        aria-label={`Ubah ${item.label} menjadi ${isBlurred ? "jelas" : "blur"}`}
        className={`text-[10px] font-semibold px-2 py-1 rounded-lg shrink-0 transition-colors ${
          isBlurred
            ? "bg-[#14161A] text-white hover:bg-[#4B525D]"
            : "bg-white text-[#4B525D] border border-[#CFD5DD] hover:text-[#14161A]"
        }`}
      >
        {isBlurred ? "Blur" : "Jelas"}
      </button>
    </div>
  );
});

export default function FaceBlurEditor({ analysis, onReset, initialStyle = "gaussian" }) {
  const isImage = analysis.media_type === "image";
  const mediaSrc = analysis.media_url || analysis.video_url;
  const safeFps = analysis.fps > 0 ? analysis.fps : isImage ? 1 : 30;
  const safeWidth = analysis.width > 0 ? analysis.width : 1;
  const safeHeight = analysis.height > 0 ? analysis.height : 1;
  const backendLabel = analysis.backend === "WebGPU" ? "WebGPU" : "WASM";

  const videoRef = useRef(null);
  const imgRef = useRef(null);
  const stageRef = useRef(null);
  const stageWrapRef = useRef(null);
  const previewCanvasRef = useRef(null);
  const mountedRef = useRef(true);
  const timeRef = useRef(0);
  const lastUiRef = useRef(0);
  const rafRef = useRef(null);
  const rvfcRef = useRef(null);
  const resultUrlRef = useRef(null);
  const drawAtRef = useRef(() => {});

  const [imageLoaded, setImageLoaded] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [tracks, setTracks] = useState(() => analysis.tracks || []);
  const [removedTrackIds, setRemovedTrackIds] = useState(() => new Set());
  const [selectedBlurIds, setSelectedBlurIds] = useState(
    () => new Set((analysis.tracks || []).map((t) => t.id))
  );
  const [hoveredId, setHoveredId] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(analysis.duration || 0);
  const [filter, setFilter] = useState("all"); // all | blur | clear
  const [compareOriginal, setCompareOriginal] = useState(false);

  const [blurStyle, setBlurStyle] = useState(initialStyle); // gaussian | pixelate | blackbox
  const [blurStrength, setBlurStrength] = useState(38);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [renderResultUrl, setRenderResultUrlState] = useState(null);
  const [resultFilename, setResultFilename] = useState(null);
  const [resultFallback, setResultFallback] = useState(false);
  const [resultBlob, setResultBlob] = useState(null);
  const [errorMsg, setErrorMsg] = useState("");

  // Mode Blur Manual
  const [manualMode, setManualMode] = useState(false);
  const [manualBlurs, setManualBlurs] = useState([]);
  const [dragStart, setDragStart] = useState(null);
  const [dragCurrent, setDragCurrent] = useState(null);

  // Ukuran stage yang pas dengan rasio media (dihitung via ResizeObserver).
  const [stageSize, setStageSize] = useState({ w: 0, h: 0 });

  // Ref cermin untuk draw loop (tanpa re-render per frame).
  const selectedRef = useRef(selectedBlurIds);
  const removedRef = useRef(removedTrackIds);
  const activeIdsRef = useRef(new Set());
  const manualRef = useRef(manualBlurs);
  const styleRef = useRef(blurStyle);
  const strengthRef = useRef(blurStrength);
  const hoveredRef = useRef(hoveredId);
  const compareRef = useRef(compareOriginal);
  const mediaRef = useRef({ analysis, isImage, safeWidth, safeHeight });

  // Ganti hasil render sambil membebaskan Object URL lama dengan aman.
  const setResultUrl = useCallback((url) => {
    const prev = resultUrlRef.current;
    if (prev && prev !== url) {
      window.setTimeout(() => {
        try {
          URL.revokeObjectURL(prev);
        } catch {
          /* noop */
        }
      }, 30000);
    }
    resultUrlRef.current = url || null;
    setRenderResultUrlState(url || null);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const prev = resultUrlRef.current;
      if (prev) {
        window.setTimeout(() => {
          try {
            URL.revokeObjectURL(prev);
          } catch {
            /* noop */
          }
        }, 30000);
      }
      resultUrlRef.current = null;
    };
  }, []);

  useEffect(() => {
    setImageLoaded(Boolean(isImage && isImageReady(imgRef.current)));
    setVideoReady(false);
    setTracks(analysis.tracks || []);
    setRemovedTrackIds(new Set());
    setSelectedBlurIds(new Set((analysis.tracks || []).map((t) => t.id)));
    setManualBlurs([]);
    setManualMode(false);
    setFilter("all");
    setCompareOriginal(false);
    setCurrentTime(0);
    setIsPlaying(false);
    setDuration(analysis.duration || 0);
    setResultFilename(null);
    setResultFallback(false);
    setResultBlob(null);
    setErrorMsg("");
    setResultUrl(null);
    timeRef.current = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaSrc, isImage]);

  const canvasDims = useMemo(() => {
    const scale = Math.min(1, 960 / Math.max(safeWidth, safeHeight));
    return {
      width: Math.max(1, Math.round(safeWidth * scale)),
      height: Math.max(1, Math.round(safeHeight * scale)),
    };
  }, [safeWidth, safeHeight]);

  const activeTrackIds = useMemo(() => new Set(tracks.map((t) => t.id)), [tracks]);

  // --- Draw loop stabil: hanya baca ref, aman dipanggil per frame video ---
  const drawAt = useCallback((timeSec) => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const info = mediaRef.current;
    const source = info.isImage ? imgRef.current : videoRef.current;
    if (!source) return;
    if (info.isImage) {
      if (!source.complete || !(source.naturalWidth > 0)) return;
    } else if (source.readyState < 2) {
      return;
    }

    const raw = info.isImage
      ? getBoxesAtTime(info.analysis, 0)
      : getBoxesAtTime(info.analysis, timeSec);
    const activeIds = activeIdsRef.current;
    const removed = removedRef.current;
    const ai = raw.filter((b) => activeIds.has(b.id) && !removed.has(b.id));
    const manual = manualRef.current
      .map((m) => {
        const safe = clampBoxToMedia(m, info.safeWidth, info.safeHeight);
        return safe ? { id: m.id, ...safe } : null;
      })
      .filter(Boolean);
    const all = [...ai, ...manual];
    const comparing = compareRef.current;
    const selected = comparing ? [] : all.filter((b) => selectedRef.current.has(b.id));

    drawFrameToCanvas(
      canvas,
      source,
      info.safeWidth,
      info.safeHeight,
      selected,
      styleRef.current,
      strengthRef.current
    );

    if (!comparing) {
      const hid = hoveredRef.current;
      if (hid !== null) {
        const hb = all.find((b) => b.id === hid);
        if (hb) strokeBoxOutline(canvas, hb, info.safeWidth, info.safeHeight);
      }
    }
  }, []);

  useEffect(() => {
    drawAtRef.current = drawAt;
  }, [drawAt]);

  // Sinkronkan ref + gambar ulang setiap state berubah (bukan tiap frame).
  useEffect(() => {
    selectedRef.current = selectedBlurIds;
    removedRef.current = removedTrackIds;
    activeIdsRef.current = activeTrackIds;
    manualRef.current = manualBlurs;
    styleRef.current = blurStyle;
    strengthRef.current = blurStrength;
    hoveredRef.current = hoveredId;
    compareRef.current = compareOriginal;
    mediaRef.current = { analysis, isImage, safeWidth, safeHeight };
    drawAt(timeRef.current);
  });

  // Hitung kotak stage agar pas dengan rasio media.
  useEffect(() => {
    const el = stageWrapRef.current;
    if (!el) return;
    const update = () => {
      const cw = el.clientWidth;
      const ch = el.clientHeight;
      if (cw <= 0 || ch <= 0) return;
      const aspect = safeWidth / safeHeight;
      let w = cw;
      let h = cw / aspect;
      if (h > ch) {
        h = ch;
        w = ch * aspect;
      }
      setStageSize((prev) =>
        Math.abs(prev.w - w) < 0.5 && Math.abs(prev.h - h) < 0.5 ? prev : { w, h }
      );
    };
    update();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    ro?.observe(el);
    window.addEventListener("resize", update);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [safeWidth, safeHeight]);

  // 1. Sinkronisasi video + anti-stutter playback loop (rVFC / rAF).
  useEffect(() => {
    if (isImage) return;
    const video = videoRef.current;
    if (!video) return;
    let stopped = false;

    const cancelLoop = () => {
      if (
        rvfcRef.current !== null &&
        typeof video.cancelVideoFrameCallback === "function"
      ) {
        try {
          video.cancelVideoFrameCallback(rvfcRef.current);
        } catch {
          /* noop */
        }
      }
      rvfcRef.current = null;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };

    const tick = () => {
      if (stopped) return;
      const v = videoRef.current;
      if (!v || v.paused || v.ended) return;
      const t = v.currentTime || 0;
      timeRef.current = t;
      drawAtRef.current(t);
      const now = performance.now();
      if (now - lastUiRef.current >= 160) {
        lastUiRef.current = now;
        setCurrentTime(t);
      }
      schedule();
    };

    const schedule = () => {
      const v = videoRef.current;
      if (stopped || !v) return;
      if (typeof v.requestVideoFrameCallback === "function") {
        rvfcRef.current = v.requestVideoFrameCallback(() => tick());
      } else {
        rafRef.current = requestAnimationFrame(() => tick());
      }
    };

    const syncNow = () => {
      const t = video.currentTime || 0;
      timeRef.current = t;
      setCurrentTime(t);
      drawAtRef.current(t);
    };

    const handlePlay = () => {
      setIsPlaying(true);
      lastUiRef.current = 0;
      schedule();
    };
    const handlePause = () => {
      setIsPlaying(false);
      cancelLoop();
      syncNow();
    };
    const handleEnded = () => {
      setIsPlaying(false);
      cancelLoop();
      syncNow();
    };
    const handleSeeked = () => {
      syncNow();
    };
    const handleLoaded = () => {
      setDuration(Number.isFinite(video.duration) ? video.duration : 0);
      syncNow();
    };
    const handleLoadedData = () => {
      setVideoReady(true);
      syncNow();
    };

    if (video.readyState >= 2) {
      setDuration(Number.isFinite(video.duration) ? video.duration : 0);
      setVideoReady(true);
      syncNow();
    }

    video.addEventListener("play", handlePlay);
    video.addEventListener("pause", handlePause);
    video.addEventListener("ended", handleEnded);
    video.addEventListener("seeked", handleSeeked);
    video.addEventListener("loadedmetadata", handleLoaded);
    video.addEventListener("loadeddata", handleLoadedData);

    return () => {
      stopped = true;
      cancelLoop();
      video.removeEventListener("play", handlePlay);
      video.removeEventListener("pause", handlePause);
      video.removeEventListener("ended", handleEnded);
      video.removeEventListener("seeked", handleSeeked);
      video.removeEventListener("loadedmetadata", handleLoaded);
      video.removeEventListener("loadeddata", handleLoadedData);
    };
  }, [isImage, mediaSrc]);

  // Pengaman preview foto: pantau elemen <img> sampai selesai dimuat lalu gambar ulang.
  useEffect(() => {
    if (!isImage) return;
    let rafId = null;
    let tries = 0;
    const check = () => {
      const imgEl = imgRef.current;
      if (isImageReady(imgEl)) {
        setImageLoaded((prev) => (prev ? prev : true));
        drawAtRef.current(0);
        return;
      }
      if (tries < 120 && !(imgEl && imgEl.complete && imgEl.naturalWidth === 0)) {
        tries += 1;
        rafId = requestAnimationFrame(check);
      }
    };
    rafId = requestAnimationFrame(check);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [mediaSrc, isImage]);

  // Kumpulkan kotak aktif pada waktu sekarang (dibaca dari elemen video live).
  const getActiveBoxesNow = useCallback(() => {
    const info = mediaRef.current;
    const t = info.isImage
      ? 0
      : videoRef.current?.currentTime ?? timeRef.current ?? 0;
    const raw = getBoxesAtTime(info.analysis, t);
    const ai = raw.filter(
      (b) => activeIdsRef.current.has(b.id) && !removedRef.current.has(b.id)
    );
    const manual = manualRef.current
      .map((m) => {
        const safe = clampBoxToMedia(m, info.safeWidth, info.safeHeight);
        return safe ? { id: m.id, ...safe, isManual: true } : null;
      })
      .filter(Boolean);
    return [...ai, ...manual];
  }, []);

  // 4. Konversi posisi klik pointer -> koordinat piksel asli media
  const getMediaCoords = (clientX, clientY) => {
    const el = stageRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const info = mediaRef.current;
    const sw = info.safeWidth;
    const sh = info.safeHeight;

    const stageAspect = rect.width / rect.height;
    const mediaAspect = sw / sh;
    let contentW = rect.width;
    let contentH = rect.height;
    let offX = 0;
    let offY = 0;
    if (stageAspect > mediaAspect) {
      contentW = rect.height * mediaAspect;
      offX = (rect.width - contentW) / 2;
    } else if (stageAspect < mediaAspect) {
      contentH = rect.width / mediaAspect;
      offY = (rect.height - contentH) / 2;
    }

    const rx = Math.max(0, Math.min(1, (clientX - rect.left - offX) / contentW));
    const ry = Math.max(0, Math.min(1, (clientY - rect.top - offY) / contentH));
    return { x: rx * sw, y: ry * sh };
  };

  // 5. Hit-testing: klik wajah ATAU badan di bawah wajah -> toggle muka yang tepat
  const findFaceByBodyClick = (px, py, boxes) => {
    const sw = mediaRef.current.safeWidth;
    let bestBox = null;
    let bestDist = Infinity;

    for (const box of boxes) {
      if (removedTrackIds.has(box.id)) continue;
      const cx = box.x + box.w * 0.5;
      const topY = box.y - box.h * 0.35;
      const bodyBottomY = box.y + box.h * 4.2;
      const halfWidth = Math.max(box.w * 1.15, sw * 0.04);

      if (px >= cx - halfWidth && px <= cx + halfWidth && py >= topY && py <= bodyBottomY) {
        const dist = Math.hypot(px - cx, (py - (box.y + box.h * 0.5)) * 0.5);
        if (dist < bestDist) {
          bestDist = dist;
          bestBox = box;
        }
      }
    }
    return bestBox;
  };

  const toggleFaceId = useCallback(
    (trackId) => {
      setResultUrl(null);
      setResultFallback(false);
      setSelectedBlurIds((prev) => {
        const next = new Set(prev);
        if (next.has(trackId)) next.delete(trackId);
        else next.add(trackId);
        return next;
      });
    },
    [setResultUrl]
  );

  const removeTrack = useCallback(
    (trackId) => {
      setResultUrl(null);
      setResultFallback(false);
      setRemovedTrackIds((prev) => new Set(prev).add(trackId));
      setTracks((prev) => prev.filter((t) => t.id !== trackId));
      setSelectedBlurIds((prev) => {
        const next = new Set(prev);
        next.delete(trackId);
        return next;
      });
      setHoveredId((prev) => (prev === trackId ? null : prev));
    },
    [setResultUrl]
  );

  const removeManualBlur = useCallback(
    (id) => {
      setResultUrl(null);
      setResultFallback(false);
      setManualBlurs((prev) => prev.filter((m) => m.id !== id));
      setSelectedBlurIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    },
    [setResultUrl]
  );

  const handleHover = useCallback((id, on) => {
    setHoveredId((prev) => {
      if (on) return id;
      return prev === id ? null : prev;
    });
  }, []);

  const handleStageMouseDown = (e) => {
    if (!manualMode) return;
    e.preventDefault();
    e.stopPropagation();
    const pt = getMediaCoords(e.clientX, e.clientY);
    if (!pt) return;
    setDragStart(pt);
    setDragCurrent(pt);
  };

  const handleStageMouseMove = (e) => {
    if (!manualMode || !dragStart) return;
    const pt = getMediaCoords(e.clientX, e.clientY);
    if (pt) setDragCurrent(pt);
  };

  const handleStageMouseUp = (e) => {
    if (!manualMode || !dragStart) return;
    const end = getMediaCoords(e.clientX, e.clientY) || dragStart;
    const dx = Math.abs(end.x - dragStart.x);
    const dy = Math.abs(end.y - dragStart.y);
    const sw = mediaRef.current.safeWidth;
    const sh = mediaRef.current.safeHeight;

    // Klik singkat (bukan drag) -> lingkaran blur ukuran default di titik klik
    let x, y, w, h;
    if (dx < 10 && dy < 10) {
      const defaultSize = Math.max(48, Math.round(Math.min(sw, sh) * 0.11));
      w = defaultSize;
      h = Math.round(defaultSize * 1.15);
      x = Math.max(0, Math.min(sw - w, dragStart.x - w / 2));
      y = Math.max(0, Math.min(sh - h, dragStart.y - h / 2));
    } else {
      x = Math.min(dragStart.x, end.x);
      y = Math.min(dragStart.y, end.y);
      w = Math.max(20, dx);
      h = Math.max(20, dy);
    }

    const safe = clampBoxToMedia({ x, y, w, h }, sw, sh);
    if (!safe) {
      setDragStart(null);
      setDragCurrent(null);
      return;
    }
    const rounded = clampBoxToMedia(
      {
        x: Math.round(safe.x),
        y: Math.round(safe.y),
        w: Math.max(1, Math.round(safe.w)),
        h: Math.max(1, Math.round(safe.h)),
      },
      sw,
      sh
    );
    if (!rounded) {
      setDragStart(null);
      setDragCurrent(null);
      return;
    }

    const newId = 10000 + (Date.now() % 100000) + Math.floor(Math.random() * 100);
    const item = {
      id: newId,
      ...rounded,
      label: `Manual #${manualBlurs.length + 1}`,
    };

    setResultUrl(null);
    setResultFallback(false);
    setManualBlurs((prev) => [...prev, item]);
    setSelectedBlurIds((prev) => new Set(prev).add(newId));
    setDragStart(null);
    setDragCurrent(null);
  };

  const handleStageClick = (e) => {
    if (manualMode) return;
    const pt = getMediaCoords(e.clientX, e.clientY);
    if (!pt) return;
    const activeBoxes = getActiveBoxesNow();
    const matchedFace = findFaceByBodyClick(pt.x, pt.y, activeBoxes);
    if (matchedFace) {
      e.stopPropagation();
      toggleFaceId(matchedFace.id);
      return;
    }
    togglePlayPause();
  };

  const selectAllFaces = () => {
    setResultUrl(null);
    setResultFallback(false);
    const allIds = [...tracks.map((t) => t.id), ...manualBlurs.map((m) => m.id)];
    setSelectedBlurIds(new Set(allIds));
  };

  const clearAllFaces = () => {
    setResultUrl(null);
    setResultFallback(false);
    setSelectedBlurIds(new Set());
  };

  const jumpToTime = useCallback((sec) => {
    const video = videoRef.current;
    if (!video) return;
    timeRef.current = sec;
    setCurrentTime(sec);
    video.currentTime = sec;
    video.pause();
  }, []);

  const togglePlayPause = () => {
    if (isImage) return;
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  };

  const handleToggleManualMode = () => {
    if (!isImage && videoRef.current && !manualMode) {
      videoRef.current.pause();
    }
    setManualMode((prev) => !prev);
  };

  // Kotak terpilih pada waktu tertentu (untuk export video yang halus).
  const getSelectedBoxesAt = useCallback(
    (timeSec) => {
      const base = isImage ? getBoxesAtTime(analysis, 0) : getBoxesAtTime(analysis, timeSec);
      const ai = base.filter(
        (b) =>
          activeTrackIds.has(b.id) &&
          !removedTrackIds.has(b.id) &&
          selectedBlurIds.has(b.id)
      );
      const manual = manualBlurs
        .filter((m) => selectedBlurIds.has(m.id))
        .map((m) => {
          const safe = clampBoxToMedia(m, safeWidth, safeHeight);
          return safe ? { id: m.id, ...safe } : null;
        })
        .filter(Boolean);
      return [...ai, ...manual];
    },
    [
      analysis,
      isImage,
      activeTrackIds,
      removedTrackIds,
      selectedBlurIds,
      manualBlurs,
      safeWidth,
      safeHeight,
    ]
  );

  const handleRenderExport = async () => {
    if (selectedBlurIds.size === 0) {
      const proceed = window.confirm(
        "Tidak ada wajah yang dipilih untuk di-blur. Tetap export media tanpa sensor?"
      );
      if (!proceed) return;
    }

    setErrorMsg("");
    setResultFilename(null);
    setResultFallback(false);
    setResultBlob(null);
    setResultUrl(null);
    setIsSubmitting(true);
    setExportProgress(0);

    try {
      if (isImage) {
        setExportProgress(30);
        const boxes = getActiveBoxesNow().filter((box) => selectedBlurIds.has(box.id));
        const result = await renderImageToBlob(analysis, {
          boxes,
          style: blurStyle,
          strength: blurStrength,
        });
        if (!mountedRef.current) {
          revokeObjectUrl(result.url);
          return;
        }
        setExportProgress(100);
        setResultFallback(false);
        setResultBlob(result.blob || null);
        setResultFilename(
          sanitizeDownloadName(result.filename || analysis.source_name || "ngeblur-hasil", result.format)
        );
        setResultUrl(result.url);
      } else {
        if (videoRef.current) videoRef.current.pause();
        setExportProgress(1);
        // Muat encoder video (mediabunny + AAC) hanya saat dibutuhkan.
        const { exportVideoToBlob } = await import("../lib/videoExporter");
        const result = await exportVideoToBlob(analysis, {
          getBoxes: getSelectedBoxesAt,
          style: blurStyle,
          strength: blurStrength,
          onProgress: (pct) => {
            if (mountedRef.current) setExportProgress(pct);
          },
        });
        if (!mountedRef.current) {
          revokeObjectUrl(result.url);
          return;
        }
        setResultFallback(Boolean(result.fallback));
        setResultBlob(result.blob || null);
        setResultFilename(
          sanitizeDownloadName(
            result.filename || analysis.source_name || "ngeblur-hasil",
            result.format || (result.fallback ? "webm" : "mp4")
          )
        );
        setResultUrl(result.url);
      }
    } catch (err) {
      if (mountedRef.current) {
        setErrorMsg(
          cleanErrorMessage(err?.message) || "Terjadi kesalahan saat memproses media."
        );
      }
    } finally {
      if (mountedRef.current) {
        setIsSubmitting(false);
        setExportProgress(0);
      }
    }
  };

  const handleSaveResult = () => {
    setErrorMsg("");
    const blob = resultBlob;
    const fallbackName =
      resultFilename ||
      (isImage
        ? "foto_blurred.jpg"
        : resultFallback
        ? "video_blurred.webm"
        : "video_blurred.mp4");
    const name = sanitizeDownloadName(fallbackName);
    if (!blob) {
      if (renderResultUrl) {
        try {
          window.open(renderResultUrl, "_blank", "noopener,noreferrer");
        } catch {
          /* noop */
        }
      }
      return;
    }
    if (canShareFiles(blob, name)) {
      shareFile(blob, name)
        .then((status) => {
          if (status === "shared" || status === "cancelled") return;
          triggerDownload(blob, name);
        })
        .catch(() => triggerDownload(blob, name));
      return;
    }
    triggerDownload(blob, name);
  };

  // Hitungan untuk tab filter
  const totalCount = tracks.length + manualBlurs.length;
  const blurCount = useMemo(() => {
    let n = 0;
    for (const t of tracks) if (selectedBlurIds.has(t.id)) n += 1;
    for (const m of manualBlurs) if (selectedBlurIds.has(m.id)) n += 1;
    return n;
  }, [tracks, manualBlurs, selectedBlurIds]);
  const clearCount = totalCount - blurCount;

  const visibleTracks = useMemo(
    () =>
      tracks.filter((t) =>
        filter === "all" ? true : filter === "blur" ? selectedBlurIds.has(t.id) : !selectedBlurIds.has(t.id)
      ),
    [tracks, filter, selectedBlurIds]
  );
  const visibleManual = useMemo(
    () =>
      manualBlurs.filter((m) =>
        filter === "all" ? true : filter === "blur" ? selectedBlurIds.has(m.id) : !selectedBlurIds.has(m.id)
      ),
    [manualBlurs, filter, selectedBlurIds]
  );

  // Preview area drag manual
  const draftRect = useMemo(() => {
    if (!dragStart || !dragCurrent) return null;
    const x = Math.min(dragStart.x, dragCurrent.x);
    const y = Math.min(dragStart.y, dragCurrent.y);
    const w = Math.abs(dragCurrent.x - dragStart.x);
    const h = Math.abs(dragCurrent.y - dragStart.y);
    if (w < 6 && h < 6) return null;
    return {
      left: `${(x / safeWidth) * 100}%`,
      top: `${(y / safeHeight) * 100}%`,
      width: `${(w / safeWidth) * 100}%`,
      height: `${(h / safeHeight) * 100}%`,
    };
  }, [dragStart, dragCurrent, safeWidth, safeHeight]);

  return (
    <div className="bg-[#ECEEF1] text-[#14161A] flex flex-col lg:grid lg:grid-cols-[1fr_340px] lg:h-[calc(100vh-56px)] lg:overflow-hidden">
      {/* KOLOM KIRI: Header ringkas + stage + transport */}
      <section className="min-w-0 flex flex-col lg:h-full lg:min-h-0 lg:overflow-hidden">
        {/* Header single-line */}
        <div className="shrink-0 h-10 px-3 lg:px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1.5 h-9 sm:h-8 px-1 text-xs font-medium text-[#4B525D] hover:text-[#14161A] transition-colors shrink-0"
            >
              <ArrowLeft size={15} strokeWidth={2} aria-hidden="true" />
              Ganti media
            </button>
            <span
              title="Mesin deteksi wajah YuNet"
              className={`font-mono text-[10px] font-semibold px-2 py-0.5 rounded-lg shrink-0 ${
                analysis.backend === "WebGPU"
                  ? "bg-[#E8F0FE] text-[#14161A]"
                  : "bg-white text-[#4B525D] border border-[#CFD5DD]"
              }`}
            >
              {backendLabel}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                setCompareOriginal(true);
              }}
              onPointerUp={() => setCompareOriginal(false)}
              onPointerLeave={() => setCompareOriginal(false)}
              onPointerCancel={() => setCompareOriginal(false)}
              className={`inline-flex items-center gap-1.5 h-9 sm:h-8 px-3 rounded-lg text-xs font-semibold border transition-colors select-none touch-none ${
                compareOriginal
                  ? "bg-[#14161A] text-white border-[#14161A]"
                  : "bg-white text-[#4B525D] border-[#CFD5DD] hover:text-[#14161A]"
              }`}
              title="Tekan & tahan untuk melihat media asli"
            >
              <Eye size={15} strokeWidth={2} aria-hidden="true" />
              Lihat asli
            </button>
            <button
              type="button"
              onClick={handleToggleManualMode}
              aria-pressed={manualMode}
              className={`inline-flex items-center gap-1.5 h-9 sm:h-8 px-3 rounded-lg text-xs font-semibold border transition-colors ${
                manualMode
                  ? "bg-[#14161A] text-white border-[#14161A]"
                  : "bg-white text-[#14161A] border-[#CFD5DD] hover:bg-[#ECEEF1]"
              }`}
            >
              <CircleDashed size={15} strokeWidth={2} aria-hidden="true" />
              {manualMode ? "Selesai manual" : "+ Blur manual"}
            </button>
          </div>
        </div>

        {/* Stage dominan */}
        <div
          ref={stageWrapRef}
          className="relative mx-3 lg:mx-4 h-[48vh] max-h-[48vh] min-h-[200px] lg:h-auto lg:max-h-none lg:min-h-0 lg:flex-1 flex items-center justify-center bg-[#111317] rounded-lg overflow-hidden"
        >
          <div
            ref={stageRef}
            onClick={handleStageClick}
            onMouseDown={handleStageMouseDown}
            onMouseMove={handleStageMouseMove}
            onMouseUp={handleStageMouseUp}
            onMouseLeave={() => {
              setDragStart(null);
              setDragCurrent(null);
            }}
            className={`relative w-full overflow-hidden select-none ${
              manualMode ? "cursor-crosshair" : "cursor-pointer"
            }`}
            style={{
              width: stageSize.w > 0 ? `${stageSize.w}px` : undefined,
              height: stageSize.h > 0 ? `${stageSize.h}px` : "auto",
              aspectRatio: `${safeWidth} / ${safeHeight}`,
            }}
          >
            {isImage ? (
              <img
                ref={imgRef}
                src={mediaSrc}
                alt=""
                width={canvasDims.width}
                height={canvasDims.height}
                aria-hidden="true"
                draggable={false}
                onLoad={() => {
                  setImageLoaded(true);
                  requestAnimationFrame(() => drawAtRef.current(0));
                }}
                onError={() => setImageLoaded(false)}
                className="absolute w-px h-px opacity-0 pointer-events-none"
              />
            ) : (
              <video
                ref={videoRef}
                src={mediaSrc}
                width={canvasDims.width}
                height={canvasDims.height}
                playsInline
                preload="auto"
                className="absolute w-px h-px opacity-0 pointer-events-none"
                aria-hidden="true"
              />
            )}

            <canvas
              ref={previewCanvasRef}
              width={canvasDims.width}
              height={canvasDims.height}
              className="w-full h-full block pointer-events-none"
            />

            {draftRect && (
              <div
                style={draftRect}
                className="absolute rounded-full border border-[#4688F1] bg-[#4688F1]/15 pointer-events-none"
              />
            )}
          </div>
        </div>

        {/* Transport video */}
        {!isImage && (
          <div className="shrink-0 flex items-center gap-3 px-3 lg:px-5 pt-3">
            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={isPlaying ? "Jeda" : "Putar"}
              className="w-11 h-11 sm:w-9 sm:h-9 rounded-lg bg-[#4688F1] hover:bg-[#3373DC] text-white inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              {isPlaying ? (
                <Pause size={16} strokeWidth={2} aria-hidden="true" />
              ) : (
                <Play size={16} strokeWidth={2} aria-hidden="true" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={duration || 0}
              step={1 / safeFps}
              value={Math.min(currentTime, duration || 0)}
              onChange={(e) => {
                const t = Number(e.target.value);
                timeRef.current = t;
                setCurrentTime(t);
                if (videoRef.current) videoRef.current.currentTime = t;
              }}
              className="flex-1 min-w-0 accent-[#4688F1] cursor-pointer"
              aria-label="Posisi video"
            />
            <span className="font-mono tabular-nums text-[11px] text-[#4B525D] shrink-0 whitespace-nowrap">
              {currentTime.toFixed(1)}s / {duration.toFixed(1)}s
            </span>
          </div>
        )}

        {/* Micro-tip */}
        <p className="shrink-0 px-3 lg:px-5 pt-2 pb-3 text-[11px] text-[#4B525D] truncate">
          {manualMode
            ? "Klik atau seret di preview untuk menambah blur manual."
            : isImage
            ? "Klik wajah atau badan orang untuk menyalakan / mematikan blur."
            : "Klik wajah atau badan untuk toggle blur · tahan \"Lihat asli\" untuk membandingkan."}
        </p>
      </section>

      {/* KOLOM KANAN: Inspector */}
      <aside className="min-w-0 bg-white border-t lg:border-t-0 lg:border-l border-[#CFD5DD] flex flex-col lg:h-full lg:overflow-hidden">
        {/* Sticky header */}
        <div className="shrink-0 bg-white px-4 pt-3 pb-2 space-y-2 border-b border-[#CFD5DD]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-[#14161A] shrink-0">
              Wajah (<span className="font-mono tabular-nums">{totalCount}</span>)
            </h2>
            <div className="flex items-center gap-1 text-[11px] font-semibold min-w-0">
              <button
                type="button"
                onClick={selectAllFaces}
                className="h-8 px-2 rounded-lg text-[#14161A] hover:bg-[#E8F0FE] transition-colors whitespace-nowrap"
              >
                Blur semua
              </button>
              <button
                type="button"
                onClick={clearAllFaces}
                className="h-8 px-2 rounded-lg text-[#4B525D] hover:text-[#14161A] hover:bg-[#ECEEF1] transition-colors"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={handleToggleManualMode}
                aria-pressed={manualMode}
                className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border transition-colors ${
                  manualMode
                    ? "bg-[#14161A] text-white border-[#14161A]"
                    : "bg-white text-[#14161A] border-[#CFD5DD] hover:bg-[#ECEEF1]"
                }`}
              >
                <CircleDashed size={14} strokeWidth={2} aria-hidden="true" />
                Manual
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-0.5 rounded-lg bg-[#ECEEF1] p-0.5">
            {[
              { id: "all", label: "Semua", count: totalCount },
              { id: "blur", label: "Blur", count: blurCount },
              { id: "clear", label: "Jelas", count: clearCount },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                aria-pressed={filter === tab.id}
                className={`h-8 rounded-lg inline-flex items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${
                  filter === tab.id
                    ? "bg-[#14161A] text-white"
                    : "text-[#4B525D] hover:text-[#14161A]"
                }`}
              >
                {tab.label}
                <span
                  className={`font-mono tabular-nums text-[10px] ${
                    filter === tab.id ? "text-white/75" : "text-[#4B525D]"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Hanya daftar ini yang scroll di desktop */}
        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#CFD5DD] max-h-56 lg:max-h-none">
          {totalCount === 0 && (
            <div className="px-4 py-8 text-center space-y-2 text-xs text-[#4B525D]">
              <p>Belum ada wajah terdeteksi.</p>
              <button
                type="button"
                onClick={() => setManualMode(true)}
                className="inline-flex items-center h-9 px-2 text-[#14161A] font-semibold underline decoration-[#CFD5DD] underline-offset-4 hover:decoration-[#4688F1]"
              >
                + Tambah blur manual
              </button>
            </div>
          )}

          {totalCount > 0 && visibleManual.length === 0 && visibleTracks.length === 0 && (
            <div className="px-4 py-8 text-center text-xs text-[#4B525D]">
              Tidak ada wajah pada filter ini.
            </div>
          )}

          {visibleTracks.map((track) => (
            <TrackRow
              key={track.id}
              track={track}
              isImage={isImage}
              isBlurred={selectedBlurIds.has(track.id)}
              isHovered={hoveredId === track.id}
              onToggle={toggleFaceId}
              onRemove={removeTrack}
              onHover={handleHover}
              onJump={jumpToTime}
            />
          ))}

          {visibleManual.map((item) => (
            <ManualRow
              key={item.id}
              item={item}
              isBlurred={selectedBlurIds.has(item.id)}
              onToggle={toggleFaceId}
              onRemove={removeManualBlur}
            />
          ))}
        </div>

        {/* Sticky footer */}
        <div className="shrink-0 border-t border-[#CFD5DD] bg-white px-4 pt-3 pb-4 space-y-3">
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#4B525D]">
              <SlidersHorizontal size={14} strokeWidth={2} aria-hidden="true" />
              Gaya sensor
            </span>
            <div className="grid grid-cols-3 gap-0.5 rounded-lg bg-[#ECEEF1] p-1">
              {STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setResultUrl(null);
                    setResultFallback(false);
                    setBlurStyle(opt.value);
                  }}
                  aria-pressed={blurStyle === opt.value}
                  className={`h-8 rounded-lg text-xs font-semibold transition-colors ${
                    blurStyle === opt.value
                      ? "bg-[#14161A] text-white"
                      : "text-[#4B525D] hover:text-[#14161A]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {blurStyle !== "blackbox" && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-[#4B525D]">
                <span>{blurStyle === "pixelate" ? "Ukuran mozaik" : "Intensitas blur"}</span>
                <span className="font-mono tabular-nums text-[#14161A]">{blurStrength}</span>
              </div>
              <input
                type="range"
                min={15}
                max={75}
                value={blurStrength}
                onChange={(e) => {
                  setResultUrl(null);
                  setResultFallback(false);
                  setBlurStrength(Number(e.target.value));
                }}
                className="w-full accent-[#4688F1] cursor-pointer"
                aria-label="Kekuatan blur"
              />
            </div>
          )}

          <button
            type="button"
            onClick={handleRenderExport}
            disabled={isSubmitting}
            className="relative w-full h-11 rounded-lg bg-[#4688F1] hover:bg-[#3373DC] text-white text-[19px] font-bold overflow-hidden disabled:opacity-70 disabled:cursor-not-allowed transition-colors inline-flex items-center justify-center"
          >
            {isSubmitting && (
              <span
                className="absolute inset-y-0 left-0 bg-white/25 transition-[width] duration-200"
                style={{ width: `${Math.max(2, exportProgress)}%` }}
                aria-hidden="true"
              />
            )}
            <span className="relative inline-flex items-center gap-2">
              <Download size={18} strokeWidth={2} aria-hidden="true" />
              {isSubmitting ? (
                <>
                  {isImage ? "Memproses foto" : "Memproses video"}
                  {exportProgress > 0 && (
                    <span className="font-mono tabular-nums">{exportProgress}%</span>
                  )}
                </>
              ) : (
                <>
                  Export {isImage ? "Foto" : "Video"} (<span className="font-mono tabular-nums">{selectedBlurIds.size}</span>{" blur)"}
                </>
              )}
            </span>
          </button>

          {errorMsg && <p className="text-xs text-[#B42318]">{errorMsg}</p>}

          {renderResultUrl && (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={handleSaveResult}
                className="w-full h-11 rounded-lg bg-[#4688F1] hover:bg-[#3373DC] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Download size={16} strokeWidth={2} aria-hidden="true" />
                {canShareFiles(resultBlob, resultFilename || "")
                  ? "Bagikan / Simpan"
                  : "Unduh"}{" "}
                {isImage ? "Foto" : "Video"} Hasil
              </button>
              <a
                href={renderResultUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-10 rounded-lg border border-[#CFD5DD] bg-white text-[#4B525D] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:text-[#14161A] hover:bg-[#ECEEF1] transition-colors"
              >
                Buka hasil
              </a>
              {resultFallback && (
                <p className="text-[11px] text-[#4B525D] text-center leading-relaxed">
                  Encoder MP4 (WebCodecs) tidak tersedia. Video diekspor sebagai WebM.
                </p>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
