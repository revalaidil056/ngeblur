# Ngeblur

**Blur wajah foto & video 100% di browser — zero-backend, privacy-first.**

Ngeblur adalah aplikasi web statis untuk mendeteksi dan memburamkan wajah di foto maupun video. **Tidak ada server pemrosesan**: model deteksi wajah (YuNet ONNX) berjalan di Web Worker memakai `onnxruntime-web`, efek blur dirender di Canvas, dan export video memakai WebCodecs (`mediabunny`) dengan fallback `MediaRecorder`. File asli tidak pernah diunggah ke mana pun.

---

## Arsitektur Zero-Backend

```text
File pengguna (lokal)
   │
   ├─ Foto/Video → Canvas lokal → ImageBitmap
   │        │
   │        ▼
   │  Web Worker (src/workers/detectWorker.js)
   │    onnxruntime-web: WebGPU → fallback WASM
   │    YuNet: frame penuh + 4 tile 2×2 tumpang tindih → NMS lintas-pass
   │        │
   │        ▼
   │  src/lib/tracker.js (khusus video)
   │    IoU + centroid, filter skor/aspek, buang track pendek,
   │    interpolasi linear + EMA smoothing, smart thumb (skor × area)
   │        │
   │        ▼
   │  src/lib/blurEngine.js
   │    gaussian (elips feathered), pixelate, blackbox
   │    crop thumbnail lokal (koordinat 0-1), export foto full-res (canvas.toBlob)
   │        │
   │        ▼
   │  src/lib/videoExporter.js
   │    mediabunny + WebCodecs → MP4 (H.264 + AAC) dengan progress
   │    fallback MediaRecorder → WebM (VP9/VP8 + Opus)
```

- **Isolasi origin (COOP/COEP):** `public/_headers` dan `vite.config.js` memasang `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp` agar `SharedArrayBuffer` aktif. Dengan begitu WASM dapat multi-thread saat `crossOriginIsolated` bernilai true.
- **Tanpa CDN / font eksternal:** semua aset (model, runtime ORT, encoder AAC) disajikan lokal agar tidak diblokir COEP.
- **Runtime ORT lokal:** skrip `scripts/copy-ort.mjs` menyalin `.wasm`/`.mjs` dari `node_modules/onnxruntime-web/dist` ke `public/ort/` sebelum `dev`/`build`. Di worker, `ort.env.wasm.wasmPaths = "/ort/"`.
- **Stub Re-ID (SFace):** re-identifikasi wajah lintas-frame untuk masa depan sengaja belum diunduh/dipakai (model ~37 MB). Saat ini tracking memakai IoU + centroid.

### Tensor I/O YuNet (`face_detection_yunet_2023mar.onnx`)

- **Input:** `input`, `float32`, bentuk `[1, 3, 640, 640]` — gambar BGR 0–255, NCHW, di-letterbox ke 640×640.
- **Output (12 tensor):**
  - `cls_8`, `cls_16`, `cls_32`: `[1, N, 1]` (`N` = 6400, 1600, 400)
  - `obj_8`, `obj_16`, `obj_32`: `[1, N, 1]`
  - `bbox_8`, `bbox_16`, `bbox_32`: `[1, N, 4]`
  - `kps_8`, `kps_16`, `kps_32`: `[1, N, 10]`
- **Decode:** `score = sqrt(clamp(cls,0,1) * clamp(obj,0,1))`; `cx = (kolom + dx) * stride`, `cy = (baris + dy) * stride`; `w = exp(dw) * stride`, `h = exp(dh) * stride`; lalu NMS (IoU 0.3) dan NMS lintas-pass untuk menggabungkan hasil frame penuh + tile.

---

## Fitur Utama

- **Deteksi wajah otomatis di browser** dengan YuNet via WebGPU, fallback otomatis ke WASM.
- **Mode teliti (tile 2×2):** frame penuh + 4 tile saling tumpang tindih untuk wajah kecil/berjauhan, lalu NMS lintas-tile. Bisa dimatikan lewat toggle. Untuk video, tile dijalankan tiap 2 frame sampel.
- **Tiga gaya sensor:**
  - **Gaussian Blur** — blur elips dengan tepi lembut (*feathered*).
  - **Mozaik / Pixelate** — piksel besar.
  - **Blok Hitam** — area wajah ditutup hitam.
- **Kontrol intensitas** lewat slider (15–75, default 38). Untuk gaya blok hitam, slider disembunyikan.
- **Kontrol manual per wajah:**
  - Klik wajah di preview atau klik kartu `Wajah #N` untuk menyalakan/mematikan blur (`Blur` / `Jelas`).
  - Tombol **×** pada kartu untuk menghapus salah deteksi.
  - **Tambah manual** untuk membuat kotak blur baru dengan klik atau drag (berlaku untuk semua frame di video).
  - **Blur semua**, **Reset**, dan thumbnail wajah 160×160 di panel kanan.
  - Untuk video: tombol **Play/Pause**, timeline, dan tautan lompat ke waktu kemunculan wajah (`Lihat di N.Ns`).
- **Upload lokal saja:**
  - Pilih file atau **drag & drop**.
  - **Tempel gambar dari clipboard** (`Ctrl + V`).
  - Tanpa tab/link URL dan tanpa panggilan jaringan ke server mana pun.
- **Batasan file:**
  - Foto: JPG, PNG, WebP, BMP — maksimal **20 MB**.
  - Video: MP4, MOV, WebM, MKV — maksimal **200 MB** dan **10 menit**. Video > 100 MB bisa lebih lambat diproses di browser.
- **Export di browser:**
  - Foto: `canvas.toBlob` pada resolusi asli (JPEG/PNG/WebP mengikuti format sumber), nama file `<nama>_blurred.<ext>`.
  - Video: `mediabunny` + WebCodecs → **MP4 (H.264 + audio AAC)** dengan progress dan sisi maksimal 1920 px. Jika WebCodecs/encoder tidak tersedia, otomatis fallback ke `MediaRecorder` **WebM** (VP9/VP8 + Opus) dengan catatan di UI. Nama file `<nama>_blurred.mp4` atau `<nama>_blurred.webm`.
- **Alur video:** frame disampel lokal sekitar **4 fps** (sisi maksimal 960 px), dideteksi di worker, lalu di-tracking dengan IoU + centroid, interpolasi linear, EMA smoothing, dan `drop_pendek` (track singkat dibuang). Preview dan export menginterpolasi kotak antar-sampel agar gerakan halus.
- **Badge `WebGPU` / `WASM`** menunjukkan mesin deteksi yang sedang dipakai.

---

## Struktur Folder

```text
ngeblur/
├── .gitignore
├── README.md
├── index.html
├── package.json
├── package-lock.json
├── vite.config.js              # COOP/COEP dev & preview, worker ES, exclude onnxruntime-web
├── tailwind.config.js
├── postcss.config.js
├── scripts/
│   └── copy-ort.mjs            # Salin runtime ORT (.wasm/.mjs) ke public/ort/
├── public/
│   ├── _headers                # COOP/COEP + Cache-Control immutable untuk /models/* dan /ort/*
│   ├── models/
│   │   └── face_detection_yunet_2023mar.onnx
│   └── ort/                    # (dibuat otomatis oleh predev/prebuild, tidak di-commit)
└── src/
    ├── main.jsx
    ├── App.jsx                 # State tampilan: home | upload | editor
    ├── index.css               # Token desain + direktif Tailwind (font sistem)
    ├── components/
    │   ├── Navbar.jsx
    │   ├── HomeView.jsx
    │   ├── UploadDropzone.jsx
    │   └── FaceBlurEditor.jsx
    ├── lib/
    │   ├── blurEngine.js       # Analisis lokal, worker client, render Canvas, export foto
    │   ├── tracker.js          # Tracking IoU+centroid, filter, interpolasi, EMA, smart thumb
    │   └── videoExporter.js    # Export MP4 (mediabunny/WebCodecs) + fallback WebM
    └── workers/
        └── detectWorker.js     # YuNet ONNX di worker (WebGPU → WASM), tile 2×2, NMS
```

**Catatan model:** `public/models/face_detection_yunet_2023mar.onnx` **di-commit** (dikecualikan dari `.gitignore`). Model bobot lain (`*.pt`, `*sface*.onnx`) dan folder `public/ort/` (hasil salin otomatis) diabaikan Git.

---

## Prasyarat & Menjalankan Secara Lokal

**Prasyarat:** Node.js 18+ dan npm.

```bash
npm install
npm run dev
```

Buka **http://localhost:5173**. Port dikunci ke 5173 (`strictPort: true`). Script `predev` otomatis menyalin runtime ORT ke `public/ort/`.

Perintah lain:

```bash
npm run build     # prebuild salin ORT → build produksi ke dist/
npm run preview   # pratinjau dist/ di http://localhost:4173 (dengan header COOP/COEP)
```

> Proses pertama memuat model YuNet (~230 KB) dan runtime ORT dari `/ort/` secara lokal. Jika browser mendukung WebGPU, badge menampilkan `WebGPU`; jika tidak, otomatis memakai `WASM`. Proses multi-thread hanya aktif bila halaman berjalan dalam kondisi `crossOriginIsolated` (COOP/COEP terpasang).

---

## Deploy ke Cloudflare Pages

Aplikasi ini murni statis — tidak butuh server, fungsi, atau variabel environment.

1. Hubungkan repo ke Cloudflare Pages.
2. Build command: `npm run build`
3. Build output directory: `dist`
4. Deploy. File `dist/_headers` otomatis memasang:
   - `Cross-Origin-Opener-Policy: same-origin` dan `Cross-Origin-Embedder-Policy: require-corp` untuk semua path (`/*`).
   - `Cache-Control: public, max-age=31536000, immutable` untuk `/models/*` dan `/ort/*`.
5. Pastikan hasil build (`dist/`) berisi `_headers`, `models/face_detection_yunet_2023mar.onnx`, dan `ort/`.

Catatan ukuran: `onnxruntime-web` dipatok ke versi `1.22.0` agar file WASM terbesar (JSEP ±21,9 MB) tetap di bawah batas 25 MiB per file Cloudflare Pages.

---

## Keamanan & Privasi

1. **Tidak ada upload.** Foto/video dibaca lewat `URL.createObjectURL` dan diproses di memori browser.
2. **Deteksi lokal.** Inferensi YuNet berjalan di Web Worker perangkat pengguna; tidak ada permintaan ke API eksternal.
3. **Tanpa akun, database, analytics, atau CDN pihak ketiga.** Font memakai font sistem.
4. **Export lokal.** Foto dan video hasil dibuat sebagai Blob di browser lalu diunduh langsung.
5. **Object URL dibersihkan** (`URL.revokeObjectURL`) saat media/hasil diganti agar memori tidak bocor.
