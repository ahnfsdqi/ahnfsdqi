# Fonts (`profile/fonts/`)

Folder ini menyimpan file font `.woff2` yang akan dibaca oleh `profile/generate.mjs` dan di-embed langsung sebagai **Base64 Data URI** (`@font-face { src: url("data:font/woff2;base64,..."); }`) ke dalam `<defs><style>` di `hero.svg` dan `metrics.svg`.

| File | Font Family | Weight | Sumber Otomatis |
| :--- | :--- | :--- | :--- |
| `Inter-Bold.woff2` | `InterEmbedded` | `700` | `@fontsource/inter` (latin-700-normal) |
| `Inter-ExtraBold.woff2` | `InterEmbedded` | `800` | `@fontsource/inter` (latin-800-normal) |
| `JetBrainsMono-Bold.woff2` | `JetBrainsMonoEmbedded` | `700` | `@fontsource/jetbrains-mono` (latin-700-normal) |

Jika file di atas belum ada saat `node profile/generate.mjs` dijalankan (misalnya saat GitHub Actions berjalan di `ubuntu-latest`), script akan **otomatis mengunduhnya dari jsDelivr CDN**, menyimpannya ke folder ini, lalu menanamkannya sebagai Base64 ke dalam SVG.
