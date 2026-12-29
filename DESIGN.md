# Design Direction

Arah visual: **Camera Viewfinder / Contact Sheet**.

Dial: **ENERGY 1 / RHYTHM 2 / MOTION 1**.

## Mode

- **Beranda**: tenang, product-first. Satu fokus, banyak ruang kosong, demo interaktif yang benar-benar bekerja.
- **Editor**: presisi tipe `Operate`. Kontrol rapat, jelas, semua berfungsi.

## Palet

| Token | Warna | Pakai |
|---|---|---|
| Latar kanvas | `#ECEEF1` | Latar solid datar semua halaman |
| Permukaan | `#FFFFFF` | Panel, input, kartu baris |
| Garis | `#CFD5DD` | Border 1px dan pemisah |
| Teks | `#14161A` | Judul dan isi utama |
| Redup | `#4B525D` | Keterangan, label sekunder (kontras >= 4.5:1 di `#ECEEF1` dan `#FFFFFF`) |
| Panggung gelap | `#111317` | Area pratinjau media dan demo |
| Aksen utama | `#4688F1` | Tombol aksi utama dan garis aktif |
| Aksen lembut | `#E8F0FE` | Sorotan baris terpilih dan drag-over |
| Error | `#B42318` | Pesan kesalahan (kontras >= 4.5:1) |

Latar `#ECEEF1` harus **solid datar**. Tidak ada titik, grid, garis latar, gradien, atau pola noise. Tidak ada gradien hiasan, tidak ada lencana warna-warni, tidak ada sparkle.

## Bentuk dan konsistensi

- Bentuk mengikuti logo `ngeblur` yang rounded-square.
- Tombol aksi dan kontrol memakai radius `rounded-lg` (8px), bukan pil `rounded-full`.
- Aksi ikon kecil di baris memakai `rounded-md`.
- Kedalaman hanya dari border `1px solid #CFD5DD`. Tanpa bayangan, tanpa kotak di dalam kotak (maksimal satu lapis border).
- Panggung gelap memakai warna `#111317` dan sudut viewfinder tipis.

## Tipografi

- `Plus Jakarta Sans`: judul dan nama merek.
- `Inter Variable`: isi antarmuka.
- `JetBrains Mono Variable` dengan `tabular-nums`: format, timer, jumlah, persen, dan lencana mesin.

Semua font dibundel langsung oleh `@fontsource`, tanpa CDN.

## Aturan tetap (hard rules)

- **Latar solid datar `#ECEEF1` saja.** Jangan pernah menambah pola titik, garis grid, gradien radial, atau tekstur latar.
- **Hanya 2 tampilan** (`Beranda` dengan pemilih file pintar terpadu -> `Editor`). Jangan menambah halaman unggah Foto/Video terpisah atau tab navigasi berulang.
- **Tanpa klaim perlindungan data atau janji pemrosesan sisi pengguna** di UI maupun `<meta>`. Fokus pada fungsi alat.
- **Tanpa titik indikator hijau atau aksen hijau di UI maupun logo.**
- Nama merek selalu huruf kecil: `ngeblur`. Jangan menulis `Ngeblur` di footer atau judul.
- **Tanpa kotak di dalam kotak.** Maksimal satu lapis border. Pisahkan dengan ruang kosong, keselarasan, garis rambut, dan skala huruf.
- **Tanpa kontrol palsu.** Setiap tombol, filter, tautan, dan toggle harus benar-benar bekerja.
- **Salinan jujur.** Tanpa metrik karangan, tanpa pujian kosong, tanpa label "AI" yang tidak menjelaskan fungsi.
- **Satu aksen.** Warna aksen hanya untuk aksi utama dan sorotan aktif.
- **Ikon** hanya dari `lucide-react` dengan `strokeWidth={2}`.

## Alur

`home` (Beranda dengan pemilih file pintar) -> `editor` (FaceBlurEditor). Logo selalu kembali ke `home` dengan membersihkan media sementara secara aman. Di Beranda, file yang dipilih, dijatuhkan di halaman, atau ditempel lewat Ctrl+V dideteksi otomatis sebagai foto atau video dari `file.type`, dipindai dengan progres di Beranda, lalu langsung membuka `editor`.
