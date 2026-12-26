# Ngeblur

**Blur wajah foto & video di browser — privacy-first, arsitektur hybrid.**

Ngeblur memakai arsitektur **hybrid**:

- **File asli tetap di browser.** Foto/video dibaca lokal lewat `URL.createObjectURL`, tidak pernah diunggah penuh ke server.
- **Backend Python hanya untuk deteksi.** Hanya frame resolusi rendah (JPEG kecil) yang dikirim ke backend, lalu di-decode dan diproses langsung di **RAM** (`np.frombuffer` + `cv2.imdecode`). Tidak ada file media yang ditulis ke disk.
- **Render & export di browser.** Pemetaan koordinat, thumbnail, tracking, interpolasi, efek blur (Gaussian, mozaik, blok hitam), dan export foto/video dirender 100% di **HTML5 Canvas** perangkat pengguna.

---

## Fitur Utama

- **Deteksi wajah otomatis** dengan prioritas backend:
  1. **SCRFD** (InsightFace, `buffalo_l`, `det_size=1280`, `det_thresh=0.45`)
  2. **YOLOv8n-Face** (`backend/models/yolov8n-face.pt`, `imgsz=1280`, `conf=0.32`, `iou=0.45`)
  3. **YuNet** (`backend/models/face_detection_yunet_2023mar.onnx`) — fallback terakhir, selalu tersedia dengan dependensi dasar.

  Backend dicoba berurutan saat startup. Detektor pertama yang berhasil dimuat dipakai sampai server berhenti.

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
  - Untuk video: tombol **Play/Pause**, timeline, dan tautan lompat ke waktu kemunculan wajah (`Lihat di Ns`).

- **Upload fleksibel:**
  - Pilih file atau **drag & drop**.
  - **Tempel dari clipboard** (`Ctrl + V`), gambar langsung diproses, link video mengisi kolom URL.
  - **Dari Link**: browser mengambil langsung URL video publik (tanpa endpoint backend). Bisa gagal jika server sumber memblokir CORS.

- **Batasan file:**
  - Foto: JPG, PNG, WebP, BMP — maksimal **20 MB**.
  - Video: MP4, MOV, WebM, MKV — maksimal **200 MB** dan **10 menit**.

- **Export di browser:**
  - Foto: `canvas.toBlob` pada resolusi asli (JPEG/PNG/WebP mengikuti format sumber), nama file `<nama>_blurred.<ext>`.
  - Video: `MediaRecorder` berformat **WebM** (VP9/VP8 + Opus) dengan audio lokal lewat WebAudio, sisi maksimal 1920 px, nama file `<nama>_blurred.webm`.

- **Alur video:** frame disampel lokal sekitar **4 fps** (sisi maksimal 960 px), dikirim per batch ke `/detect-frames`, lalu di-tracking dengan IoU dan interpolasi linear di browser.

---

## Struktur Folder

```text
ngeblur/
├── .gitignore
├── README.md
├── backend/
│   ├── main.py                # FastAPI: 3 endpoint + DetectorManager (SCRFD → YOLO → YuNet)
│   ├── requirements.txt       # Dependensi inti + komentar dependensi opsional
│   └── models/
│       └── face_detection_yunet_2023mar.onnx   # (tidak ikut di-commit ke Git)
└── frontend/
    ├── index.html
    ├── package.json
    ├── package-lock.json
    ├── vite.config.js         # Port dev 5173 (strictPort)
    ├── tailwind.config.js
    ├── postcss.config.js
    └── src/
        ├── main.jsx
        ├── App.jsx            # State tampilan: home | upload | editor
        ├── index.css          # Token desain + direktif Tailwind
        ├── components/
        │   ├── Navbar.jsx
        │   ├── HomeView.jsx
        │   ├── UploadDropzone.jsx
        │   └── FaceBlurEditor.jsx
        └── lib/
            ├── faceApi.js     # Klien fetch ke backend
            └── blurEngine.js  # Analisis, tracking, render Canvas, export
```

**Catatan `backend/models/`:** folder ini berisi bobot model detektor dan **tidak ikut di-commit ke Git** (`.gitignore` mengabaikan `backend/models/*.onnx`, `backend/models/*.pt`, dan `backend/models/insightface/`).

- **YuNet** wajib ada di `backend/models/face_detection_yunet_2023mar.onnx` agar backend selalu punya fallback. Unduh manual dari sumber resmi OpenCV Zoo (atau salin dari mesin lokal).
- **YOLOv8n-Face** opsional: taruh bobot di `backend/models/yolov8n-face.pt` lalu pasang `ultralytics`.
- **SCRFD** opsional: tidak butuh file di `backend/models/` (InsightFace mengunduh/memuat model `buffalo_l` sendiri); pasang `insightface` + `onnxruntime`.

---

## Prasyarat & Cara Menjalankan Secara Lokal

**Prasyarat:** Python 3.10+ dan Node.js 18+.

### 1. Backend (FastAPI)

```bash
cd backend

# (Opsional) buat virtual environment
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS/Linux:
source .venv/bin/activate

# Dependensi inti: fastapi, uvicorn[standard], opencv-python, numpy
pip install -r requirements.txt
```

**Pilihan detektor** (pasang manual, backend otomatis memilih sesuai prioritas):

| Prioritas | Detektor | Paket yang dipasang | File model yang dibutuhkan |
|---|---|---|---|
| 1 | SCRFD (InsightFace) | `pip install insightface onnxruntime` | Tidak ada (model `buffalo_l` diatur lewat `SCRFD_MODEL`) |
| 2 | YOLOv8n-Face | `pip install ultralytics` | `backend/models/yolov8n-face.pt` |
| 3 | YuNet (fallback) | Cukup `opencv-python` | `backend/models/face_detection_yunet_2023mar.onnx` |

Jika tidak ada detektor yang berhasil dimuat, server berhenti dengan error `Tidak ada detektor wajah yang tersedia.`

**Jalankan server** di port **8000**:

```bash
uvicorn main:app --host 127.0.0.1 --port 8000
```

Saat startup, log akan menampilkan detektor aktif, contoh:

```text
[startup] Detektor aktif: yunet (face_detection_yunet_2023mar.onnx)
```

Dokumentasi otomatis (`/docs`, `/redoc`, `/openapi.json`) sengaja dinonaktifkan.

### 2. Frontend (React + Vite)

```bash
cd frontend
npm install
npm run dev
```

Buka **http://localhost:5173**. Port dikunci ke 5173 (`strictPort: true`).

Perintah lain: `npm run build` (build produksi ke `dist/`) dan `npm run preview`.

> Frontend memanggil `http://localhost:8000` secara langsung (lihat `API_BASE` di `frontend/src/lib/faceApi.js`). Pastikan backend sudah berjalan sebelum memproses foto/video.

---

## Daftar Endpoint Backend

| Method | Path | Fungsi singkat |
|---|---|---|
| `GET` | `/health` | Mengembalikan status server dan nama detektor aktif: `{"status":"ok","backend":"yunet"}`. |
| `POST` | `/detect-frame` | Menerima **raw body** 1 gambar (`Content-Type`: `image/jpeg`, `image/png`, atau `image/webp`, maks. 15 MB). Mengembalikan `backend`, `width`, `height`, dan daftar `faces` dengan koordinat ternormalisasi `{x, y, w, h, score}` (0–1). |
| `POST` | `/detect-frames` | Menerima JSON `{"frames": ["<base64>", ...]}` (maks. **120 frame** per batch; prefix data URL boleh disertakan). Mengembalikan `backend` dan `frames: [{index, width, height, faces}]`. Frame yang gagal di-decode dikembalikan dengan `faces: []`. |

Semua respons memakai header `Cache-Control: no-store`.

**Kode error:** `415` (Content-Type tidak didukung), `413` (frame terlalu besar / batch lebih dari 120 frame), `400` (frame tidak bisa di-decode / body bukan JSON), `422` (field `frames` kosong atau bukan list).

---

## Variabel Environment

Semua pengaturan lain ditulis langsung di kode. Yang benar-benar dibaca dari environment hanya:

| Nama | Lokasi | Default | Fungsi |
|---|---|---|---|
| `SCRFD_MODEL` | `backend/main.py` (`ScrfdDetector`) | `buffalo_l` | Nama model InsightFace yang dipakai jika detektor SCRFD aktif. |

Catatan keakuratan kode saat ini:

- **Tidak ada** `DETECTOR_BACKEND`; urutan detektor selalu `scrfd` → `yolo` → `yunet` dan ditentukan oleh paket/model yang tersedia.
- **Tidak ada** `CORS_ORIGINS`; origin yang diizinkan di-hardcode di `backend/main.py`: `http://localhost:5173` dan `http://127.0.0.1:5173`.
- **Tidak ada** `VITE_API_BASE`; alamat backend di-hardcode sebagai `API_BASE = "http://localhost:8000"` di `frontend/src/lib/faceApi.js`. Jika backend dipindah port/host, ubah konstanta tersebut.

---

## Ringkasan Privasi

1. **File asli tidak pernah diunggah penuh.** Browser membuat Object URL lokal untuk foto/video dan memakainya untuk `drawImage` ke Canvas.
2. **Foto:** browser menggambar foto ke canvas sementara berukuran maksimal 1280 px pada sisi terpanjang, lalu mengirim 1 JPEG (kualitas 0.85) ke `/detect-frame`.
3. **Video:** browser mengambil sampel frame lokal ~4 fps (sisi maksimal 960 px, JPEG kualitas 0.8) dan mengirimnya per batch ke `/detect-frames`.
4. **Di server:** frame di-decode di RAM dengan `np.frombuffer` + `cv2.imdecode`, dideteksi wajahnya, lalu dibuang. Tidak ada file media yang ditulis ke disk.
5. **Header `Cache-Control: no-store`** dipasang pada semua respons backend agar frame/respons tidak disimpan cache.
6. **Render blur dan export** terjadi di Canvas browser. Tidak ada panggilan ke backend saat mengganti gaya, menggeser slider, menghapus/menambah kotak, atau mengekspor hasil.

Tidak ada akun, database, atau penyimpanan hasil di server.
