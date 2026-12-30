# Custom Assets (Optional)

Taruh file PNG (background transparan disarankan) atau JPG di folder ini agar `profile/generate.mjs` otomatis mengonversinya menjadi Base64 Data URI di dalam SVG (100% aman dari blokir gambar eksternal GitHub).

Daftar nama file yang didukung:
- `denim-bg.jpg` — Tekstur kain denim biru gelap untuk background kedua kartu (opsional; otomatis fallback ke SVG twill pattern realistis)
- `lego-swing.png` — Potongan karakter LEGO Spider-Man berayun (kanan `hero.svg`)
- `lego-hanging.png` — Potongan karakter LEGO Spider-Man bergelantungan terbalik (atas kotak merah `metrics.svg`)
- `sticker-eyes.png` — Stiker mata Spidey kuning (pojok kiri bawah kotak merah `metrics.svg`)
- `sticker-pixel.png` — Stiker kepala Spidey pixel (kanan kotak kuning `Public Repos`)
- `sticker-mask.png` — Stiker topeng/wajah Spidey (kanan kotak cokelat `Total Stars`)
- `sticker-chibi.png` — Stiker chibi Spider-Man (pojok kanan bawah `metrics.svg`)
- `logo-spiderman.png` — Logo komik SPIDER-MAN (tengah atas `hero.svg`)
- `logo-marvel-starboy.png` — Logo stiker MARVEL STARBOY (kiri bawah `metrics.svg`)

Jika salah satu file belum ada, script otomatis menggunakan ilustrasi vektor bawaan sehingga SVG tetap tampil lengkap dan valid.
