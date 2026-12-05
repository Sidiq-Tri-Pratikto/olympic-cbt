# Panduan Kontribusi — Olympic CBT

Terima kasih telah tertarik berkontribusi ke **Olympic CBT**!

## Prinsip Desain
1. **Zero runtime dependencies:** Core server (`server.js`), library (`lib/`), dan UI (`public/`) harus tetap berjalan murni di Node.js 18+ tanpa `npm install`.
2. **Privasi dulu:** Jangan pernah menyertakan data peserta nyata, token nyata, foto, atau soal rahasia kompetisi aktif dalam Pull Request.
3. **Sederhana untuk guru:** Fitur baru harus mudah dipakai pengawas non-teknis tanpa konfigurasi rumit.

## Cara Berkontribusi
1. Fork repositori ini dan buat branch baru (`git checkout -b feat/nama-fitur`).
2. Pastikan semua tes lulus:
   ```bash
   npm test
   ```
3. Periksa sintaks seluruh berkas JS (`node --check`).
4. Ajukan Pull Request dengan deskripsi jelas beserta contoh penggunaan atau tangkapan layar bila mengubah UI.

## Ide Kontribusi yang Sangat Membantu
- Paket soal contoh untuk mapel lain (Matematika, Fisika, Kimia, Ekonomi, Kebumian, Astronomi).
- Dukungan soal pilihan ganda acak opsi (`kind: 'mcq'`).
- Internasionalisasi antarmuka (Bahasa Indonesia & Inggris).
- Peningkatan deteksi forensik & visualisasi di Dasbor Guru.
