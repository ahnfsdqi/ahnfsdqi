# Assets Guide (`profile/assets/`)

Semua file di folder ini otomatis dibaca oleh `profile/generate.mjs` dan di-embed ke dalam `hero.svg` dan `metrics.svg` sebagai **Base64 Data URI** (`<image href="data:image/...;base64,...">`). Ini membuat SVG 100% aman dari blokir gambar eksternal di GitHub.

| Nama File | Fungsi / Posisi | Ukuran Piksel Disarankan | Status di Paket Ini |
| :--- | :--- | :--- | :--- |
| `denim-bg.jpg` | Latar tekstur denim biru tua kedua kartu | `980 x 920` (JPG, quality 75–85) | Sudah terpasang dari referensi |
| `lego-swing.png` | Karakter 3D LEGO Spider-Man berayun (kanan `hero.svg`) | `360 x 360` (PNG transparan) | Sudah terpasang & di-crop transparan |
| `lego-upside.png` | Karakter 3D LEGO Spider-Man terbalik (atas kotak merah `Contributions`) | `220 x 260` (PNG transparan) | Sudah terpasang & diputar 180° |
| `logo-spiderman.png` | Logo komik SPIDER-MAN (tengah atas `hero.svg`) | `260 x 140` (PNG transparan) | Sudah terpasang |
| `lightning-left.png` | Petir Spider-Sense kiri atas `hero.svg` | `180 x 140` (PNG transparan) | Fallback bersih — silakan ganti jika punya versi crop |
| `lightning-right.png` | Petir Spider-Sense kanan `hero.svg` | `180 x 180` (PNG transparan) | Fallback bersih — silakan ganti jika punya versi crop |
| `sticker-eyes.png` | Stiker mata Spidey + tanda seru kuning (kiri bawah kotak merah) | `160 x 160` (PNG transparan) | Sudah terpasang |
| `sticker-head.png` | Stiker kepala Spidey pixel (kanan kotak kuning `PUBLIC REPOS`) | `120 x 150` (PNG transparan) | Sudah terpasang |
| `marvel-starboy.png` | Logo footer `MARVEL STARBOY` (kiri bawah `metrics.svg`) | `420 x 124` (PNG transparan) | Gabungan `MARVEL` asli + teks `STARBOY` |
| `chibi-spidey.png` | Stiker pojok kanan bawah `metrics.svg` | `180 x 180` (PNG transparan) | Memakai bintang merah jahit asli — silakan ganti chibi jika ada |
| `friendly-bubble.png` | Bonus stiker balon komik Spider-Man | `220 x 140` (PNG transparan) | Tersedia opsional |
