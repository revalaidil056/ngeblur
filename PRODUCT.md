# Product

**Ngeblur** adalah alat blur wajah untuk foto dan video yang berjalan 100% di browser.

## Apa yang dilakukan

- Mendeteksi wajah memakai model YuNet ONNX lewat `onnxruntime-web` (WebGPU, fallback WASM) di Web Worker.
- Memburamkan wajah dengan gaya Gaussian (elips bertepi lembut), Mozaik, atau Blok Hitam.
- Mengekspor foto pada resolusi asli dan video ke MP4 (H.264 + AAC) memakai Mediabunny/WebCodecs, dengan fallback WebM lewat MediaRecorder.
- Menyediakan kontrol per wajah: klik untuk menyalakan atau mematikan blur, hapus salah deteksi, dan tambah blur manual.

## Prinsip

- **Zero upload.** File dibaca lewat Object URL lokal dan tidak pernah dikirim ke server.
- **Tanpa backend.** Tidak ada akun, database, analytics, atau CDN pihak ketiga.
- **Jujur.** Tidak ada statistik karangan, tidak ada angka performa tanpa pengukuran, tidak ada kontrol hiasan, tidak ada pengunduh URL.
- **Hosting statis.** Di-deploy gratis di Cloudflare Pages dengan header COOP/COEP dari `public/_headers`.

## Batasan nyata

- Foto: JPG, PNG, WebP, BMP, maksimal 20 MB.
- Video: MP4, MOV, WebM, MKV, maksimal 200 MB dan 10 menit.
- Deteksi dan ekspor video berjalan di perangkat pengguna, jadi kecepatan bergantung pada perangkat dan browser.
