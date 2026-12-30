# Local Fonts (Offline Base64 Embedding)

Taruh dua file font berikut di folder ini agar `profile/generate.mjs` membacanya langsung via `fs.readFileSync()` tanpa koneksi internet:

- `SpaceGrotesk-Bold.woff2` (Space Grotesk Bold 700, Latin subset)
- `SpaceMono-Bold.woff2` (Space Mono Bold 700, Latin subset)

## Otomatis lewat GitHub Actions
Workflow `.github/workflows/update-wrapped.yml` otomatis mengecek apakah kedua file `.woff2` di atas sudah ada. Jika belum, workflow akan mengunduhnya sekali ke `profile/fonts/` lalu meng-commit-nya ke repo.

## Manual (opsional)
Jika ingin mengunduh manual sebelum push:
```bash
curl -L "https://cdn.jsdelivr.net/npm/@fontsource/space-grotesk@5.0.16/files/space-grotesk-latin-700-normal.woff2" -o profile/fonts/SpaceGrotesk-Bold.woff2
curl -L "https://cdn.jsdelivr.net/npm/@fontsource/space-mono@5.0.18/files/space-mono-latin-700-normal.woff2" -o profile/fonts/SpaceMono-Bold.woff2
```
