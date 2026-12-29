# Interface System

## Hard rules (never violate)

- **Latar solid datar `#ECEEF1` saja.** Jangan pernah menambah pola titik, garis grid, gradien radial, atau tekstur latar.
- **Hanya 2 tampilan** (`Beranda` dengan pemilih file pintar terpadu -> `Editor`). Jangan menambah halaman unggah Foto/Video terpisah atau tab navigasi berulang.
- **Tanpa klaim perlindungan data atau janji pemrosesan sisi pengguna** di UI maupun `<meta>`. Fokus pada fungsi alat.
- **Tanpa titik indikator hijau atau aksen hijau di UI maupun logo.**
- Nama merek selalu huruf kecil: `ngeblur`.

## Kedalaman

- Border-only: satu lapis `1px solid #CFD5DD` untuk memisahkan area.
- Tanpa bayangan. Panggung media memakai `#111317`, bukan bayangan.
- Tanpa kotak di dalam kotak (maksimal satu lapis border).

## Palet

- Latar kanvas: `#ECEEF1` (solid datar, tanpa titik, grid, pola, atau gradien).
- Permukaan: `#FFFFFF`.
- Border: `#CFD5DD`.
- Teks: `#14161A`.
- Redup: `#4B525D` (kontras >= 4.5:1 di `#ECEEF1` dan `#FFFFFF`).
- Panggung gelap: `#111317`.
- Aksen utama: `#4688F1` (hover `#3373DC`).
- Aksen lembut: `#E8F0FE`.
- Error: `#B42318`.

## Spasi

Basis 4px: `4, 8, 12, 16, 24, 32, 48, 64`.

## Tinggi kontrol

| Peran | Tinggi | Radius |
|---|---|---|
| CTA utama | 44px | `rounded-lg` |
| Sekunder / toolbar | 36-40px | `rounded-lg` |
| Segmented / chip ringkas | 32px | `rounded-lg` |
| Aksi ikon baris | 28px | `rounded-md` |

Target sentuh minimum 44px untuk navigasi dan aksi utama di mobile. Aksi ikon kecil diberi `aria-label`.

## Tipografi

- `Plus Jakarta Sans`: judul dan nama merek.
- `Inter Variable`: isi antarmuka.
- `JetBrains Mono Variable` dengan `tabular-nums`: format, timer, jumlah, persen, lencana mesin.
- Nama merek selalu huruf kecil: `ngeblur`.

## Ikon

- Satu keluarga: `lucide-react`, `strokeWidth={2}`.
- Ukuran 14-16px untuk baris dan toolbar, 18px untuk CTA utama.
- Ikon dekoratif diberi `aria-hidden="true"`.
- Tanpa pembungkus ikon berwarna atau kotak ikon tambahan.

## Salinan

- Bahasa Indonesia.
- Jangan menulis klaim perlindungan data atau janji pemrosesan sisi pengguna di UI maupun `<meta>`. Fokus pada fungsi alat.
- Tanpa em dash. Gunakan koma, titik, titik dua, atau tanda kurung.

## Alur 2 tampilan

- `Beranda` (`home`): hero asimetris, CTA file pintar, drop overlay dan Ctrl+V, toggle `Mode teliti (tile 2×2)` dengan satu checkbox, progres pindai inline.
- `Editor`: pratinjau, daftar wajah, gaya `Gaussian | Mozaik | Hitam`, ekspor.
- Navbar: logo `ngeblur` kiri (selalu ke `home`), kanan kosong atau label mono `FOTO`/`VIDEO` hanya di editor. Tanpa tab `Beranda | Blur Foto | Blur Video`.

## Fokus dan aksesibilitas

- `:focus-visible` global: outline 2px `#4688F1` dengan offset 2px.
- Semua kontrol interaktif memakai `cursor: pointer`.
- Teks normal minimal kontras 4.5:1, teks besar dan ikon minimal 3:1.
- `prefers-reduced-motion: reduce` mematikan transisi non-esensial.
