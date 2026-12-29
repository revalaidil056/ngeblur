// Export video 100% di browser:
// 1) Utama: mediabunny + WebCodecs -> MP4 (H.264 + audio AAC) dengan progress.
// 2) Fallback: MediaRecorder -> WebM (VP9/VP8 + Opus) bila WebCodecs tidak tersedia/gagal.
import {
  Output,
  Mp4OutputFormat,
  BufferTarget,
  CanvasSource,
  AudioBufferSource,
  Input,
  BlobSource,
  ALL_FORMATS,
  AudioBufferSink,
  VideoSampleSink,
  QUALITY_HIGH,
  canEncodeAudio,
  getFirstEncodableVideoCodec,
} from "mediabunny";
import {
  drawFrameToCanvas,
  MAX_EXPORT_SIDE,
  createVideoElement,
  waitForMediaEvent,
} from "./blurEngine";

function buildOutputFilename(analysis, ext) {
  const raw = analysis.source_name || "media";
  const base = raw.replace(/\.[^.]+$/, "") || "media";
  return `${base}_blurred.${ext}`;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

// Pakai renderer cepat yang sama dengan preview (satu lintasan, kanvas offscreen
// modul) pada resolusi penuh/ekspor. Frame sumber sudah ada di kanvas.
function drawBoxes(ctx, canvas, mediaW, mediaH, boxes, style, strength) {
  if (!boxes || boxes.length === 0) return;
  drawFrameToCanvas(canvas, canvas, mediaW, mediaH, boxes, style, strength);
}

// ---------------------------------------------------------------------------
// 1) mediabunny -> MP4 (H.264 + AAC)
// ---------------------------------------------------------------------------

async function exportMp4(analysis, { getBoxes, style, strength, onProgress }) {
  if (typeof VideoEncoder === "undefined" || typeof VideoDecoder === "undefined") {
    throw new Error("WebCodecs tidak tersedia di browser ini.");
  }
  const source = analysis.source_file;
  if (!source) throw new Error("File video sumber tidak tersedia.");

  const mediaW = analysis.width || 0;
  const mediaH = analysis.height || 0;
  if (!mediaW || !mediaH) throw new Error("Dimensi video tidak valid.");

  const scale = Math.min(1, MAX_EXPORT_SIDE / Math.max(mediaW, mediaH));
  // H.264 butuh dimensi genap.
  let outW = Math.max(2, Math.round(mediaW * scale));
  let outH = Math.max(2, Math.round(mediaH * scale));
  outW -= outW % 2;
  outH -= outH % 2;

  const codec = await getFirstEncodableVideoCodec(["avc"], {
    width: outW,
    height: outH,
    quality: QUALITY_HIGH,
  });
  if (!codec) throw new Error("Encoder H.264 (WebCodecs) tidak didukung.");

  // Sediakan encoder AAC (bundel lokal @mediabunny/aac-encoder) bila browser tidak punya.
  let aacReady = false;
  try {
    aacReady = await canEncodeAudio("aac");
    if (!aacReady) {
      const { registerAacEncoder } = await import("@mediabunny/aac-encoder");
      registerAacEncoder();
      aacReady = true;
    }
  } catch {
    aacReady = false;
  }

  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(source) });
  let output = null;
  let videoSource = null;
  let audioSource = null;

  try {
    const readable = await input.canRead();
    if (!readable) throw new Error("Format video tidak bisa dibaca mediabunny.");
    const vTrack = await input.getPrimaryVideoTrack();
    if (!vTrack) throw new Error("Track video tidak ditemukan.");
    if (!(await vTrack.canDecode())) {
      throw new Error("Browser tidak bisa men-decode video ini lewat WebCodecs.");
    }

    let duration = analysis.duration || 0;
    if (!(duration > 0)) duration = await input.computeDuration();
    if (!(duration > 0)) throw new Error("Durasi video tidak valid.");

    let srcFps = 30;
    try {
      const stats = await vTrack.computePacketStats(60);
      if (stats?.averagePacketRate > 0) srcFps = stats.averagePacketRate;
    } catch {
      /* pakai 30 fps default */
    }
    const targetFps = clamp(srcFps, 1, 30);
    const frameDur = 1 / targetFps;

    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Browser tidak mendukung Canvas 2D.");

    const target = new BufferTarget();
    output = new Output({
      format: new Mp4OutputFormat({ fastStart: "in-memory" }),
      target,
    });
    videoSource = new CanvasSource(canvas, { codec, quality: QUALITY_HIGH });

    const aTrack = await input.getPrimaryAudioTrack();
    let audioUsable = false;
    if (aTrack && aacReady) {
      try {
        audioUsable = await aTrack.canDecode();
      } catch {
        audioUsable = false;
      }
    }
    if (audioUsable) {
      audioSource = new AudioBufferSource({ codec: "aac", quality: QUALITY_HIGH });
    }

    output.addVideoTrack(videoSource, { frameRate: targetFps });
    if (audioSource) output.addAudioTrack(audioSource);
    await output.start();

    // --- Video: decode frame sumber -> canvas + blur -> encode H.264 ---
    const sink = new VideoSampleSink(vTrack);
    let firstTs = null;
    let lastOutTs = -1;
    let drawnFrames = 0;

    for await (const sample of sink.samples(0, duration)) {
      try {
        const ts = Number.isFinite(sample.timestamp) ? Math.max(0, sample.timestamp) : 0;
        if (firstTs === null) firstTs = ts;
        const rel = Math.max(0, ts - firstTs);
        const outTs = Math.round(rel * targetFps) / targetFps;
        // Lewati frame berlebih bila fps sumber > targetFps.
        if (outTs <= lastOutTs + 1e-6) continue;
        if (drawnFrames > 0 && outTs >= duration) continue;

        ctx.fillStyle = "#000000";
        ctx.fillRect(0, 0, outW, outH);
        sample.draw(ctx, 0, 0, outW, outH);
        drawBoxes(ctx, canvas, mediaW, mediaH, getBoxes?.(ts) || [], style, strength);
        await videoSource.add(outTs, frameDur);
        lastOutTs = outTs;
        drawnFrames += 1;
        if (onProgress) {
          onProgress(Math.min(95, Math.round((outTs / duration) * 95)));
        }
      } finally {
        sample.close();
      }
    }

    if (drawnFrames === 0) {
      throw new Error("Tidak ada frame video yang berhasil di-decode.");
    }
    videoSource.close();
    videoSource = null;

    // --- Audio: decode track audio -> encode AAC (opsional) ---
    if (audioSource && aTrack) {
      const audioSink = new AudioBufferSink(aTrack);
      for await (const wrapped of audioSink.buffers(0, duration)) {
        await audioSource.add(wrapped.buffer);
        if (onProgress) {
          onProgress(
            Math.min(99, 95 + Math.round((wrapped.timestamp / Math.max(0.1, duration)) * 4))
          );
        }
      }
      audioSource.close();
      audioSource = null;
    }

    await output.finalize();
    const buffer = target.buffer;
    if (!buffer || buffer.byteLength === 0) {
      throw new Error("Hasil encode MP4 kosong.");
    }
    if (onProgress) onProgress(100);
    const blob = new Blob([buffer], { type: "video/mp4" });
    return {
      blob,
      url: URL.createObjectURL(blob),
      mime: "video/mp4",
      filename: buildOutputFilename(analysis, "mp4"),
      format: "mp4",
      fallback: false,
    };
  } catch (err) {
    try {
      await output?.cancel();
    } catch {
      /* noop */
    }
    throw err;
  } finally {
    try {
      videoSource?.close();
    } catch {
      /* noop */
    }
    try {
      audioSource?.close();
    } catch {
      /* noop */
    }
    try {
      input.dispose();
    } catch {
      /* noop */
    }
  }
}

// ---------------------------------------------------------------------------
// 2) Fallback MediaRecorder -> WebM (VP9/VP8 + Opus)
// ---------------------------------------------------------------------------

async function exportWebmFallback(
  analysis,
  { getBoxes, style, strength, onProgress }
) {
  if (typeof MediaRecorder === "undefined") {
    throw new Error("MediaRecorder tidak tersedia.");
  }
  const src = analysis.media_url || analysis.video_url;
  if (!src) throw new Error("Sumber video lokal tidak ditemukan.");

  const video = createVideoElement(src);
  let audioCtx = null;
  let stream = null;
  let recorder = null;

  try {
    await waitForMediaEvent(video, "loadedmetadata", "Gagal memuat video untuk export.");
    const mediaW = video.videoWidth || analysis.width;
    const mediaH = video.videoHeight || analysis.height;
    const duration = Number.isFinite(video.duration)
      ? video.duration
      : analysis.duration || 0;

    const scale = Math.min(1, MAX_EXPORT_SIDE / Math.max(mediaW, mediaH));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(2, Math.round(mediaW * scale));
    canvas.height = Math.max(2, Math.round(mediaH * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Browser tidak mendukung Canvas 2D.");

    stream = canvas.captureStream(30);

    // Audio lokal lewat WebAudio (tidak dikirim ke mana pun).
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
    const mime =
      candidates.find((t) => MediaRecorder.isTypeSupported?.(t)) || "video/webm";

    const chunks = [];
    recorder = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: 6_000_000,
    });
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const stopped = new Promise((resolve, reject) => {
      recorder.onstop = () => resolve();
      recorder.onerror = () => reject(new Error("Gagal merekam video hasil."));
    });

    const drawAt = (time) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      drawBoxes(ctx, canvas, mediaW, mediaH, getBoxes?.(time) || [], style, strength);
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
          onProgress(
            Math.min(99, Math.round((video.currentTime / Math.max(0.1, duration)) * 100))
          );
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
      mime: "video/webm",
      filename: buildOutputFilename(analysis, "webm"),
      format: "webm",
      fallback: true,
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

// ---------------------------------------------------------------------------
// API publik
// ---------------------------------------------------------------------------

export async function exportVideoToBlob(analysis, options = {}) {
  const { onProgress } = options;
  try {
    return await exportMp4(analysis, options);
  } catch (mp4Err) {
    if (onProgress) onProgress(0);
    try {
      const result = await exportWebmFallback(analysis, options);
      return {
        ...result,
        fallback: true,
        fallbackReason: mp4Err?.message || "",
      };
    } catch (webmErr) {
      const mp4Msg = mp4Err?.message || "Export MP4 gagal.";
      const webmMsg = webmErr?.message || "Fallback WebM gagal.";
      throw new Error(`${mp4Msg} Fallback WebM juga gagal: ${webmMsg}`);
    }
  }
}
