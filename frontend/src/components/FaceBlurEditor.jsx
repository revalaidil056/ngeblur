import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  drawFrameToCanvas,
  exportVideoToBlob,
  renderImageToBlob,
  strokeBoxOutline,
} from "../lib/blurEngine";

export default function FaceBlurEditor({ analysis, onReset, initialStyle = "gaussian" }) {
  const isImage = analysis.media_type === "image";
  const mediaSrc = analysis.media_url || analysis.video_url;
  const safeFps = analysis.fps > 0 ? analysis.fps : isImage ? 1 : 30;
  const safeWidth = analysis.width > 0 ? analysis.width : 1;
  const safeHeight = analysis.height > 0 ? analysis.height : 1;
  const stageHeightOffset = isImage ? 104 : 140;
  const frameKeysCount = Math.max(1, Object.keys(analysis.frames || {}).length);

  const videoRef = useRef(null);
  const imgRef = useRef(null);
  const stageRef = useRef(null);
  const previewCanvasRef = useRef(null);
  const drawPreviewRef = useRef(() => {});
  const mountedRef = useRef(true);

  const [imageLoaded, setImageLoaded] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [tracks, setTracks] = useState(() => analysis.tracks || []);
  const [removedTrackIds, setRemovedTrackIds] = useState(() => new Set());
  const [selectedBlurIds, setSelectedBlurIds] = useState(
    () => new Set((analysis.tracks || []).map((t) => t.id))
  );
  const [hoveredId, setHoveredId] = useState(null);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(analysis.duration || 0);

  const [blurStyle, setBlurStyle] = useState(initialStyle); // gaussian | pixelate | blackbox
  const [blurStrength, setBlurStrength] = useState(38);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [renderResultUrl, setRenderResultUrlState] = useState(null);
  const [resultFilename, setResultFilename] = useState(null);
  const [errorMsg, setErrorMsg] = useState("");
  const resultUrlRef = useRef(null);

  // Ganti hasil render sambil membebaskan Object URL lama.
  const setResultUrl = useCallback((url) => {
    const prev = resultUrlRef.current;
    if (prev && prev !== url && prev.startsWith("blob:")) {
      URL.revokeObjectURL(prev);
    }
    resultUrlRef.current = url || null;
    setRenderResultUrlState(url || null);
  }, []);

  // --- Mode Blur Manual ---
  const [manualMode, setManualMode] = useState(false);
  // manualBlurs: [{ id, x, y, w, h, label }] koordinat piksel media asli
  const [manualBlurs, setManualBlurs] = useState([]);
  const [dragStart, setDragStart] = useState(null);
  const [dragCurrent, setDragCurrent] = useState(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const prev = resultUrlRef.current;
      if (prev && prev.startsWith("blob:")) URL.revokeObjectURL(prev);
      resultUrlRef.current = null;
    };
  }, []);

  useEffect(() => {
    const imgEl = imgRef.current;
    setImageLoaded(Boolean(isImage && imgEl && imgEl.complete && imgEl.naturalWidth > 0));
    setVideoReady(false);
    setTracks(analysis.tracks || []);
    setRemovedTrackIds(new Set());
    setSelectedBlurIds(new Set((analysis.tracks || []).map((t) => t.id)));
    setManualBlurs([]);
    setManualMode(false);
    setCurrentFrame(0);
    setCurrentTime(0);
    setDuration(analysis.duration || 0);
    setResultFilename(null);
    setResultUrl(null);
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

  // 1. Sinkronisasi waktu/frame video
  useEffect(() => {
    if (isImage) return;
    const video = videoRef.current;
    if (!video) return;

    const syncFrame = () => {
      const time = video.currentTime || 0;
      setCurrentTime(time);
      setCurrentFrame(Math.round(time * safeFps));
      drawPreviewRef.current();
    };

    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => {
      setIsPlaying(false);
      syncFrame();
    };
    const handleEnded = () => {
      setIsPlaying(false);
      syncFrame();
    };
    const handleSeeked = () => {
      syncFrame();
      requestAnimationFrame(() => drawPreviewRef.current());
    };
    const handleLoaded = () => {
      setDuration(Number.isFinite(video.duration) ? video.duration : 0);
      syncFrame();
    };
    const handleLoadedData = () => {
      setVideoReady(true);
      syncFrame();
    };

    if (video.readyState >= 2) {
      setDuration(Number.isFinite(video.duration) ? video.duration : 0);
      setVideoReady(true);
      syncFrame();
    }

    video.addEventListener("play", handlePlay);
    video.addEventListener("pause", handlePause);
    video.addEventListener("ended", handleEnded);
    video.addEventListener("seeked", handleSeeked);
    video.addEventListener("loadedmetadata", handleLoaded);
    video.addEventListener("loadeddata", handleLoadedData);

    return () => {
      video.removeEventListener("play", handlePlay);
      video.removeEventListener("pause", handlePause);
      video.removeEventListener("ended", handleEnded);
      video.removeEventListener("seeked", handleSeeked);
      video.removeEventListener("loadedmetadata", handleLoaded);
      video.removeEventListener("loadeddata", handleLoadedData);
    };
  }, [safeFps, isImage]);

  // Loop render halus selama video diputar.
  useEffect(() => {
    if (isImage || !isPlaying) return;
    let rafId = null;
    let lastFrame = -1;
    let lastTime = -1;

    const tick = () => {
      const video = videoRef.current;
      if (!video) return;
      drawPreviewRef.current();
      const t = video.currentTime || 0;
      const f = Math.round(t * safeFps);
      if (f !== lastFrame) {
        lastFrame = f;
        setCurrentFrame(f);
      }
      if (Math.abs(t - lastTime) >= 0.05) {
        lastTime = t;
        setCurrentTime(t);
      }
      if (video.paused || video.ended) {
        setIsPlaying(false);
        return;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [isImage, isPlaying, safeFps]);

  // 2. Kotak AI aktif (frame saat ini) + kotak manual
  const activeBoxes = useMemo(() => {
    const frameIndex = isImage ? 0 : Math.max(0, Math.min(frameKeysCount - 1, currentFrame));
    const aiBoxes = (analysis.frames?.[String(frameIndex)] || []).filter(
      (b) => activeTrackIds.has(b.id) && !removedTrackIds.has(b.id)
    );
    const activeManual = manualBlurs.map((m) => ({
      id: m.id,
      x: m.x,
      y: m.y,
      w: m.w,
      h: m.h,
      isManual: true,
    }));
    return [...aiBoxes, ...activeManual];
  }, [analysis.frames, activeTrackIds, removedTrackIds, currentFrame, frameKeysCount, isImage, manualBlurs]);

  // 3. Render preview ke canvas (foto/video + efek)
  const drawPreview = useCallback(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const source = isImage ? imgRef.current : videoRef.current;
    if (!source) return;
    if (isImage && (!source.complete || source.naturalWidth === 0)) return;
    if (!isImage && (!videoReady || source.readyState < 2)) return;

    const selected = activeBoxes.filter((box) => selectedBlurIds.has(box.id));
    drawFrameToCanvas(canvas, source, safeWidth, safeHeight, selected, blurStyle, blurStrength);

    if (hoveredId !== null) {
      const hoveredBox = activeBoxes.find((box) => box.id === hoveredId);
      if (hoveredBox) strokeBoxOutline(canvas, hoveredBox, safeWidth, safeHeight);
    }
  }, [
    activeBoxes,
    blurStyle,
    blurStrength,
    hoveredId,
    imageLoaded,
    isImage,
    safeHeight,
    safeWidth,
    selectedBlurIds,
    videoReady,
  ]);

  useEffect(() => {
    drawPreviewRef.current = drawPreview;
  }, [drawPreview]);

  useEffect(() => {
    drawPreview();
  }, [drawPreview]);

  // 4. Konversi posisi klik pointer -> koordinat piksel asli media
  // Aman untuk media portrait yang ter-letterbox di area gelap.
  const getMediaCoords = (clientX, clientY) => {
    const el = stageRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const stageAspect = rect.width / rect.height;
    const mediaAspect = safeWidth / safeHeight;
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
    return { x: rx * safeWidth, y: ry * safeHeight };
  };

  // 5. Hit-testing: klik wajah ATAU badan di bawah wajah -> toggle muka yang tepat
  const findFaceByBodyClick = (px, py) => {
    let bestBox = null;
    let bestDist = Infinity;

    for (const box of activeBoxes) {
      if (removedTrackIds.has(box.id)) continue;
      const cx = box.x + box.w * 0.5;
      const topY = box.y - box.h * 0.35;
      const bodyBottomY = box.y + box.h * 4.2;
      const halfWidth = Math.max(box.w * 1.15, safeWidth * 0.04);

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

  const toggleFaceId = (trackId) => {
    setResultUrl(null);
    setSelectedBlurIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) next.delete(trackId);
      else next.add(trackId);
      return next;
    });
  };

  // Hapus deteksi wajah yang salah (kartu ×)
  const removeTrack = (trackId) => {
    setResultUrl(null);
    setRemovedTrackIds((prev) => new Set(prev).add(trackId));
    setTracks((prev) => prev.filter((t) => t.id !== trackId));
    setSelectedBlurIds((prev) => {
      const next = new Set(prev);
      next.delete(trackId);
      return next;
    });
    setHoveredId((prev) => (prev === trackId ? null : prev));
  };

  const removeManualBlur = (id) => {
    setResultUrl(null);
    setManualBlurs((prev) => prev.filter((m) => m.id !== id));
    setSelectedBlurIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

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

    // Klik singkat (bukan drag) -> lingkaran blur ukuran default di titik klik
    let x, y, w, h;
    if (dx < 10 && dy < 10) {
      const defaultSize = Math.max(48, Math.round(Math.min(safeWidth, safeHeight) * 0.11));
      w = defaultSize;
      h = Math.round(defaultSize * 1.15);
      x = Math.max(0, Math.min(safeWidth - w, dragStart.x - w / 2));
      y = Math.max(0, Math.min(safeHeight - h, dragStart.y - h / 2));
    } else {
      x = Math.min(dragStart.x, end.x);
      y = Math.min(dragStart.y, end.y);
      w = Math.max(20, dx);
      h = Math.max(20, dy);
    }

    const newId = 10000 + (Date.now() % 100000) + Math.floor(Math.random() * 100);
    const item = {
      id: newId,
      x: Math.round(x),
      y: Math.round(y),
      w: Math.round(w),
      h: Math.round(h),
      label: `Manual #${manualBlurs.length + 1}`,
    };

    setResultUrl(null);
    setManualBlurs((prev) => [...prev, item]);
    setSelectedBlurIds((prev) => new Set(prev).add(newId));
    setDragStart(null);
    setDragCurrent(null);
  };

  const handleStageClick = (e) => {
    if (manualMode) return;
    const pt = getMediaCoords(e.clientX, e.clientY);
    if (!pt) return;

    const matchedFace = findFaceByBodyClick(pt.x, pt.y);
    if (matchedFace) {
      e.stopPropagation();
      toggleFaceId(matchedFace.id);
      return;
    }

    togglePlayPause();
  };

  const selectAllFaces = () => {
    setResultUrl(null);
    const allIds = [...tracks.map((t) => t.id), ...manualBlurs.map((m) => m.id)];
    setSelectedBlurIds(new Set(allIds));
  };

  const clearAllFaces = () => {
    setResultUrl(null);
    setSelectedBlurIds(new Set());
  };

  const jumpToTime = (sec) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = sec;
    video.pause();
  };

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

  // Peta frame video terfilter (tanpa track yang dihapus) untuk export.
  const filteredFrames = useMemo(() => {
    const out = {};
    for (const [key, list] of Object.entries(analysis.frames || {})) {
      out[key] = (list || []).filter(
        (b) => activeTrackIds.has(b.id) && !removedTrackIds.has(b.id)
      );
    }
    return out;
  }, [analysis.frames, activeTrackIds, removedTrackIds]);

  const handleRenderExport = async () => {
    if (selectedBlurIds.size === 0) {
      const proceed = window.confirm(
        "Tidak ada wajah yang dipilih untuk di-blur. Tetap export media tanpa sensor?"
      );
      if (!proceed) return;
    }

    setErrorMsg("");
    setResultFilename(null);
    setResultUrl(null);
    setIsSubmitting(true);
    setExportProgress(0);

    try {
      if (isImage) {
        const boxes = activeBoxes.filter((box) => selectedBlurIds.has(box.id));
        const result = await renderImageToBlob(analysis, {
          boxes,
          style: blurStyle,
          strength: blurStrength,
        });
        if (!mountedRef.current) {
          URL.revokeObjectURL(result.url);
          return;
        }
        setResultFilename(result.filename);
        setResultUrl(result.url);
      } else {
        if (videoRef.current) videoRef.current.pause();
        const boxesByFrame = {};
        for (const [key, list] of Object.entries(filteredFrames)) {
          boxesByFrame[key] = list.filter((b) => selectedBlurIds.has(b.id));
        }
        const manualBoxes = manualBlurs.filter((m) => selectedBlurIds.has(m.id));
        const result = await exportVideoToBlob(analysis, {
          boxesByFrame,
          manualBoxes,
          style: blurStyle,
          strength: blurStrength,
          onProgress: (pct) => {
            if (mountedRef.current) setExportProgress(pct);
          },
        });
        if (!mountedRef.current) {
          URL.revokeObjectURL(result.url);
          return;
        }
        setResultFilename(result.filename);
        setResultUrl(result.url);
      }
    } catch (err) {
      if (mountedRef.current) {
        setErrorMsg(err.message || "Terjadi kesalahan saat memproses media.");
      }
    } finally {
      if (mountedRef.current) {
        setIsSubmitting(false);
        setExportProgress(0);
      }
    }
  };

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
    <div className="min-h-[calc(100vh-64px)] bg-[#F5F6FA] text-[#22252A] px-4 py-5 sm:px-6">
      <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6 lg:gap-8 lg:items-start">
        {/* KOLOM KIRI: Stage Media + Blur Halus Tanpa Kotak */}
        <section className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={onReset}
                className="text-xs text-[#5F6672] hover:text-[#4688F1] transition-colors shrink-0"
              >
                ← Ganti media
              </button>
              <h2 className="text-lg font-semibold tracking-tight text-[#22252A] truncate">
                Preview {isImage ? "Foto" : "Video"}
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleToggleManualMode}
                className={`text-xs px-3 py-1.5 rounded-full font-medium transition-colors ${
                  manualMode
                    ? "bg-[#4688F1] text-white"
                    : "bg-[#EBF2FE] text-[#4688F1] hover:bg-[#DCE8FD]"
                }`}
              >
                {manualMode ? "✓ Mode Manual Aktif (Klik / Drag)" : "+ Tambah Blur Manual"}
              </button>
            </div>
          </div>

          <div className="w-full flex justify-center bg-[#22252A] rounded-xl overflow-hidden">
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
                aspectRatio: `${safeWidth} / ${safeHeight}`,
                maxWidth: `min(100%, calc(max(240px, 100vh - ${stageHeightOffset}px) * ${safeWidth} / ${safeHeight}))`,
              }}
            >
              {isImage ? (
                <img
                  ref={imgRef}
                  src={mediaSrc}
                  alt=""
                  aria-hidden="true"
                  onLoad={() => setImageLoaded(true)}
                  className="absolute w-px h-px opacity-0 pointer-events-none"
                />
              ) : (
                <video
                  ref={videoRef}
                  src={mediaSrc}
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

          <p className="text-xs text-[#5F6672]">
            {manualMode
              ? "Klik langsung pada wajah (atau drag) untuk menambah blur manual baru."
              : "Tip: klik wajah atau badan orangnya untuk menyalakan / mematikan blur wajahnya."}
          </p>

          <p className="text-xs text-[#5F6672]">
            File asli tidak disimpan dan blur dirender di browser; frame resolusi rendah dipakai sementara di memori server untuk deteksi wajah.
          </p>

          {!isImage && (
            <div className="flex items-center gap-4 pt-0.5">
              <button
                type="button"
                onClick={togglePlayPause}
                className="px-4 py-1.5 rounded bg-[#4688F1] text-white text-sm font-medium hover:bg-[#3373DC] transition-colors shrink-0"
              >
                {isPlaying ? "Pause" : "Play"}
              </button>
              <input
                type="range"
                min={0}
                max={duration || 0}
                step={1 / safeFps}
                value={Math.min(currentTime, duration || 0)}
                onChange={(e) => {
                  const t = Number(e.target.value);
                  setCurrentTime(t);
                  setCurrentFrame(Math.round(t * safeFps));
                  if (videoRef.current) videoRef.current.currentTime = t;
                }}
                className="flex-1 accent-[#4688F1] min-w-0"
              />
              <span className="text-xs tabular-nums text-[#5F6672] w-24 text-right shrink-0">
                {currentTime.toFixed(1)}s / {duration.toFixed(1)}s
              </span>
            </div>
          )}
        </section>

        {/* KOLOM KANAN: Daftar Wajah AI + Manual & Export */}
        <aside className="flex flex-col gap-5 bg-white border border-[#E2E6ED] rounded-2xl p-4 sm:p-5 lg:sticky lg:top-20 lg:self-start min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-[#22252A]">
              Wajah ({tracks.length + manualBlurs.length})
            </h3>
            <div className="flex gap-3 text-xs">
              <button
                type="button"
                onClick={handleToggleManualMode}
                className="text-[#4688F1] hover:underline"
              >
                Tambah manual
              </button>
              {tracks.length + manualBlurs.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={selectAllFaces}
                    className="text-[#4688F1] hover:underline"
                  >
                    Blur semua
                  </button>
                  <button
                    type="button"
                    onClick={clearAllFaces}
                    className="text-[#5F6672] hover:text-[#22252A] hover:underline"
                  >
                    Reset
                  </button>
                </>
              )}
            </div>
          </div>

          {tracks.length === 0 && manualBlurs.length === 0 ? (
            <div className="py-8 text-center space-y-2 text-sm text-[#5F6672]">
              <p>Belum ada wajah terdeteksi.</p>
              <button
                type="button"
                onClick={() => setManualMode(true)}
                className="text-xs text-[#4688F1] hover:underline"
              >
                + Tambah blur manual
              </button>
            </div>
          ) : (
            <div className="flex-1 space-y-2 max-h-[360px] overflow-y-auto pr-1">
              {manualBlurs.map((m) => {
                const isBlurred = selectedBlurIds.has(m.id);
                return (
                  <div
                    key={m.id}
                    onClick={() => toggleFaceId(m.id)}
                    className={`flex items-center gap-3 p-2 rounded-lg cursor-pointer transition-colors ${
                      isBlurred ? "bg-[#EBF2FE]" : "hover:bg-[#F5F6FA]"
                    }`}
                  >
                    <div className="w-11 h-11 rounded-md bg-[#EBF2FE] flex items-center justify-center text-xs font-semibold text-[#4688F1] shrink-0">
                      M
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{m.label}</p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeManualBlur(m.id);
                      }}
                      className="text-xs text-[#D14343] hover:text-[#B22222] px-1.5"
                      title="Hapus blur manual"
                    >
                      ✕
                    </button>
                  </div>
                );
              })}

              {tracks.map((track) => {
                const isBlurred = selectedBlurIds.has(track.id);
                const isHovered = hoveredId === track.id;

                return (
                  <div
                    key={track.id}
                    onMouseEnter={() => setHoveredId(track.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={() => toggleFaceId(track.id)}
                    className={`flex items-center gap-3 p-2 rounded-lg cursor-pointer transition-colors ${
                      isHovered
                        ? "bg-[#EBF2FE]"
                        : isBlurred
                        ? "bg-[#F5F6FA]"
                        : "bg-transparent hover:bg-[#F5F6FA]"
                    }`}
                  >
                    <div className="relative w-11 h-11 rounded-md overflow-hidden shrink-0 bg-[#F5F6FA] border border-[#E2E6ED]">
                      <img
                        src={track.thumbnail_url}
                        alt={track.label}
                        className={`w-full h-full object-cover transition-opacity ${
                          isBlurred ? "opacity-60" : "opacity-100"
                        }`}
                      />
                    </div>

                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{track.label}</p>
                      {!isImage && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            jumpToTime(track.first_seen_sec);
                          }}
                          className="text-xs text-[#5F6672] hover:text-[#4688F1] transition-colors"
                        >
                          Lihat di {track.first_seen_sec.toFixed(1)}s
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeTrack(track.id);
                      }}
                      className="text-xs text-[#5F6672] hover:text-[#D14343] px-1.5 py-1 shrink-0"
                      title="Hapus deteksi wajah ini"
                      aria-label={`Hapus ${track.label}`}
                    >
                      ×
                    </button>

                    <span
                      className={`text-xs px-2.5 py-1 rounded-full font-medium shrink-0 ${
                        isBlurred
                          ? "bg-[#4688F1] text-white"
                          : "bg-[#F5F6FA] text-[#5F6672]"
                      }`}
                    >
                      {isBlurred ? "Blur" : "Jelas"}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="space-y-4 border-t border-[#E2E6ED] pt-4">
            <div className="flex items-center justify-between gap-3">
              <label className="text-xs text-[#5F6672]">Gaya sensor</label>
              <select
                value={blurStyle}
                onChange={(e) => {
                  setResultUrl(null);
                  setBlurStyle(e.target.value);
                }}
                className="bg-white border border-[#E2E6ED] rounded-lg px-2.5 py-1.5 text-xs text-[#22252A] focus:outline-none focus:border-[#4688F1]"
              >
                <option value="gaussian">Gaussian Blur</option>
                <option value="pixelate">Mozaik / Pixelate</option>
                <option value="blackbox">Blok Hitam</option>
              </select>
            </div>

            {blurStyle !== "blackbox" && (
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-[#5F6672]">
                  <span>{blurStyle === "pixelate" ? "Ukuran mozaik" : "Intensitas blur"}</span>
                  <span>{blurStrength}</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={75}
                  value={blurStrength}
                  onChange={(e) => {
                    setResultUrl(null);
                    setBlurStrength(Number(e.target.value));
                  }}
                  className="w-full accent-[#4688F1]"
                />
              </div>
            )}

            <button
              type="button"
              onClick={handleRenderExport}
              disabled={isSubmitting}
              className="w-full py-3 rounded-full bg-[#4688F1] text-white font-medium text-sm hover:bg-[#3373DC] disabled:opacity-50 transition-colors"
            >
              {isSubmitting
                ? isImage
                  ? "Memproses foto..."
                  : `Memproses video...${exportProgress > 0 ? ` ${exportProgress}%` : ""}`
                : `Export ${isImage ? "Foto" : "Video"} (${selectedBlurIds.size} blur)`}
            </button>

            {errorMsg && <p className="text-xs text-[#D14343]">{errorMsg}</p>}

            {renderResultUrl && (
              <a
                href={renderResultUrl}
                download={resultFilename || (isImage ? "foto_blurred.jpg" : "video_blurred.webm")}
                target="_blank"
                rel="noreferrer"
                className="block text-center py-2.5 rounded-full border border-[#4688F1] text-[#4688F1] text-sm hover:bg-[#4688F1]/10 transition-colors"
              >
                Unduh {isImage ? "Foto" : "Video"} Hasil
              </a>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}