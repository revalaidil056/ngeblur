// Tracking wajah untuk video:
// - Hysteresis: skor rendah (MIN_FACE_SCORE) menahan track lama, skor tinggi
//   (NEW_TRACK_SCORE) dipakai untuk memulai track baru.
// - Asosiasi memakai prediksi kecepatan konstan + IoU + jarak centroid yang
//   diskalakan dengan diagonal wajah.
// - Gap grace (maxMissed) sebelum track ditutup, lalu interpolasi linear dua arah.
// - Smoothing adaptif: alpha naik saat wajah cepat bergerak, turun saat diam.
// - drop_pendek: buang noise 1 frame, pertahankan track yang melewati celah.
// Stub: Re-ID wajah (SFace) untuk masa depan belum diunduh/dipakai (~37 MB).

export const TRACK_IOU_THRESHOLD = 0.12;
export const TRACK_CENTROID_DIAG = 1.5;
export const TRACK_MAX_MISSED_SEC = 0.75;
export const TRACK_SIZE_RATIO_MAX = 1.9;
export const MIN_FACE_SCORE = 0.32;
export const NEW_TRACK_SCORE = 0.56;
export const IMAGE_MIN_SCORE = 0.45;
export const MIN_FACE_ASPECT = 0.4;
export const MAX_FACE_ASPECT = 2.0;
export const MAX_FACE_AREA_RATIO = 0.4;
export const MAX_FACE_SIDE_RATIO = 0.92;
export const DROP_PENDEK_MIN_HITS = 2;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function area(b) {
  return Math.max(0, b.w) * Math.max(0, b.h);
}

function center(b) {
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
}

function diag(b) {
  return Math.hypot(Math.max(0, b.w), Math.max(0, b.h));
}

export function iou(a, b) {
  const ix1 = Math.max(a.x, b.x);
  const iy1 = Math.max(a.y, b.y);
  const ix2 = Math.min(a.x + a.w, b.x + b.w);
  const iy2 = Math.min(a.y + a.h, b.y + b.h);
  const iw = Math.max(0, ix2 - ix1);
  const ih = Math.max(0, iy2 - iy1);
  const inter = iw * ih;
  if (inter <= 0) return 0;
  const union = area(a) + area(b) - inter;
  return union > 0 ? inter / union : 0;
}

function centroidDistanceInDiags(a, b) {
  const ca = center(a);
  const cb = center(b);
  const dist = Math.hypot(ca.x - cb.x, ca.y - cb.y);
  const scale = Math.max(1, (diag(a) + diag(b)) / 2);
  return dist / scale;
}

function sizeRatio(a, b) {
  const rw = Math.max(a.w, b.w) / Math.max(1e-6, Math.min(a.w, b.w));
  const rh = Math.max(a.h, b.h) / Math.max(1e-6, Math.min(a.h, b.h));
  return Math.max(rw, rh);
}

// Filter skor + rasio aspek + ukuran kotak wajah.
// Bila dimensi frame diberikan, buang kotak raksasa (false positive).
export function passesFaceFilter(
  box,
  frameW = 0,
  frameH = 0,
  { minScore = MIN_FACE_SCORE } = {}
) {
  if (!box) return false;
  const w = Number(box.w);
  const h = Number(box.h);
  if (!(w > 0) || !(h > 0)) return false;
  if ((Number(box.score) || 0) < minScore) return false;
  const aspect = w / h;
  if (aspect < MIN_FACE_ASPECT || aspect > MAX_FACE_ASPECT) return false;
  if (frameW > 0 && frameH > 0) {
    if (w > frameW * MAX_FACE_SIDE_RATIO || h > frameH * MAX_FACE_SIDE_RATIO) return false;
    if (w * h > frameW * frameH * MAX_FACE_AREA_RATIO) return false;
  }
  return true;
}

function predictBox(track, index) {
  const gap = Math.max(0, index - track.lastIndex);
  const b = track.box;
  return {
    x: b.x + track.vx * gap,
    y: b.y + track.vy * gap,
    w: b.w,
    h: b.h,
    score: b.score,
  };
}

/**
 * Bangun track dari hasil deteksi per sampel frame video.
 * @param {Array<Array<{x:number,y:number,w:number,h:number,score:number}>>} sampleBoxes kotak piksel media per sampel
 * @param {{fps?:number, frameCount?:number, width?:number, height?:number}} options
 * @returns {{frames: Record<string, Array<{id:number,x:number,y:number,w:number,h:number,score:number}>>, tracks: Array<object>}}
 */
export function buildTracks(
  sampleBoxes = [],
  { fps = 4, frameCount = sampleBoxes.length, width = 1, height = 1 } = {}
) {
  const framesCount = Math.max(1, frameCount);
  const maxMissed = Math.max(1, Math.round(fps * TRACK_MAX_MISSED_SEC));
  const liveTracks = [];
  let nextId = 1;

  for (let i = 0; i < sampleBoxes.length; i++) {
    const dets = (sampleBoxes[i] || [])
      .filter((d) => passesFaceFilter(d, width, height, { minScore: MIN_FACE_SCORE }))
      .map((d) => ({
        x: d.x,
        y: d.y,
        w: d.w,
        h: d.h,
        score: Number(d.score) || 0,
      }));

    const candidates = liveTracks.filter(
      (t) => i > t.lastIndex && i - t.lastIndex <= maxMissed
    );
    const pairs = [];
    dets.forEach((det, di) => {
      for (const track of candidates) {
        const pred = predictBox(track, i);
        const ov = iou(det, pred);
        const cd = centroidDistanceInDiags(det, pred);
        const ratio = sizeRatio(det, pred);
        if (ratio > TRACK_SIZE_RATIO_MAX) continue;
        if (ov < TRACK_IOU_THRESHOLD && cd > TRACK_CENTROID_DIAG) continue;
        const cost =
          (1 - ov) + 0.5 * Math.min(cd, 3) + 0.35 * Math.log(Math.max(1, ratio));
        pairs.push({ di, track, cost });
      }
    });
    pairs.sort((a, b) => a.cost - b.cost);

    const usedDet = new Set();
    const usedTrack = new Set();
    for (const pair of pairs) {
      if (usedDet.has(pair.di) || usedTrack.has(pair.track.id)) continue;
      usedDet.add(pair.di);
      usedTrack.add(pair.track.id);
      const det = dets[pair.di];
      const track = pair.track;
      const prevHit = track.hits[track.hits.length - 1];
      const gap = Math.max(1, i - prevHit.index);
      const pc = center(prevHit.box);
      const dc = center(det);
      const instVx = (dc.x - pc.x) / gap;
      const instVy = (dc.y - pc.y) / gap;
      // Velocity halus agar prediksi tetap stabil saat gerakan berubah cepat.
      track.vx = track.vx * 0.35 + instVx * 0.65;
      track.vy = track.vy * 0.35 + instVy * 0.65;
      track.box = { ...det };
      track.lastIndex = i;
      track.hits.push({ index: i, box: { ...det } });
    }

    // Hanya deteksi ber-skor tinggi yang boleh memulai track baru (hysteresis).
    dets.forEach((det, di) => {
      if (usedDet.has(di)) return;
      if (det.score < NEW_TRACK_SCORE) return;
      liveTracks.push({
        id: nextId++,
        lastIndex: i,
        box: { ...det },
        vx: 0,
        vy: 0,
        hits: [{ index: i, box: { ...det } }],
      });
    });
  }

  // drop_pendek: buang track noise 1 frame, pertahankan track yang melewati celah.
  const minHits = framesCount >= 4 ? DROP_PENDEK_MIN_HITS : 1;
  const kept = liveTracks.filter((t) => t.hits.length >= minHits);
  kept.sort((a, b) => a.hits[0].index - b.hits[0].index || a.id - b.id);

  const frames = {};
  for (let i = 0; i < framesCount; i++) frames[String(i)] = [];
  const trackMeta = [];

  kept.forEach((track, order) => {
    const finalId = order + 1;
    const hits = [...track.hits].sort((a, b) => a.index - b.index);
    const firstIndex = clamp(hits[0].index, 0, framesCount - 1);
    const lastIndex = clamp(hits[hits.length - 1].index, 0, framesCount - 1);

    // Kotak mentah per index (rentang first..last).
    const raw = new Array(framesCount).fill(null);
    for (const hit of hits) {
      if (hit.index >= 0 && hit.index < framesCount) {
        raw[hit.index] = { ...hit.box };
      }
    }

    // Gap bridging: interpolasi linear antara dua hit yang berjarak > 1 sampel.
    for (let h = 0; h < hits.length - 1; h++) {
      const a = hits[h];
      const b = hits[h + 1];
      const gap = b.index - a.index;
      if (gap <= 1) continue;
      for (let k = 1; k < gap; k++) {
        const idx = a.index + k;
        if (idx >= framesCount) break;
        const ratio = k / gap;
        raw[idx] = {
          x: a.box.x + (b.box.x - a.box.x) * ratio,
          y: a.box.y + (b.box.y - a.box.y) * ratio,
          w: a.box.w + (b.box.w - a.box.w) * ratio,
          h: a.box.h + (b.box.h - a.box.h) * ratio,
          score: a.box.score + (b.box.score - a.box.score) * ratio,
        };
      }
    }

    // Smoothing adaptif (velocity-aware): lag rendah saat cepat, halus saat diam.
    let state = null;
    let prevMeas = null;
    for (let idx = firstIndex; idx <= lastIndex && idx < framesCount; idx++) {
      const box = raw[idx];
      if (!box) continue;
      if (!state) {
        state = { ...box };
      } else {
        const pc = center(prevMeas);
        const cc = center(box);
        const move = Math.hypot(cc.x - pc.x, cc.y - pc.y);
        const d = Math.max(1, diag(box));
        const speedNorm = move / d; // per sampel
        const fast = clamp((speedNorm - 0.035) / 0.28, 0, 1);
        const alphaPos = 0.26 + 0.66 * fast;
        const alphaSize = 0.2 + 0.48 * fast;
        state = {
          x: alphaPos * box.x + (1 - alphaPos) * state.x,
          y: alphaPos * box.y + (1 - alphaPos) * state.y,
          w: alphaSize * box.w + (1 - alphaSize) * state.w,
          h: alphaSize * box.h + (1 - alphaSize) * state.h,
          score: box.score,
        };
      }
      prevMeas = box;
      frames[String(idx)].push({
        id: finalId,
        x: Math.round(state.x),
        y: Math.round(state.y),
        w: Math.max(1, Math.round(state.w)),
        h: Math.max(1, Math.round(state.h)),
        score: Math.round((state.score || 0) * 1000) / 1000,
      });
    }

    // Smart thumb: hit dengan skor * area terbesar.
    let bestHit = hits[0];
    let bestKey = -1;
    for (const hit of hits) {
      const key = (Number(hit.box.score) || 0) * area(hit.box);
      if (key > bestKey) {
        bestKey = key;
        bestHit = hit;
      }
    }
    const bestBox = bestHit.box;
    trackMeta.push({
      id: finalId,
      firstIndex,
      firstSeenSec: firstIndex / fps,
      firstBox: { ...hits[0].box },
      bestIndex: bestHit.index,
      bestTimeSec: bestHit.index / fps,
      bestBox: {
        x: bestBox.x,
        y: bestBox.y,
        w: bestBox.w,
        h: bestBox.h,
      },
      bestScore: Number(bestBox.score) || 0,
      frameCount: hits.length,
      normBox: {
        x: bestBox.x / width,
        y: bestBox.y / height,
        w: bestBox.w / width,
        h: bestBox.h / height,
      },
    });
  });

  for (let i = 0; i < framesCount; i++) {
    frames[String(i)].sort((a, b) => a.x - b.x || a.y - b.y);
  }

  return { frames, tracks: trackMeta };
}
