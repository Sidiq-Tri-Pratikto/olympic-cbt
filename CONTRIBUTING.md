# Panduan Kontribusi — Olympic CBT

Terima kasih telah tertarik berkontribusi ke **Olympic CBT**!

## Prinsip Desain
1. **Zero runtime dependencies:** Core server (`server.js`), library (`lib/`), dan UI (`public/`) harus tetap berjalan murni di Node.js 18+ tanpa `npm install`.
2. **Privasi dulu:** Jangan pernah menyertakan data peserta nyata, token nyata, foto, atau soal rahasia kompetisi aktif dalam Pull Request.
3. **Sederhana untuk guru:** Fitur baru harus mudah dipakai pengawas non-teknis tanpa konfigurasi rumit — termasuk dukungan penyusunan soal tanpa coding lewat `exams/<paket>/exam.json`.

## Cara Berkontribusi
1. Fork repositori ini dan buat branch baru (`git checkout -b feat/nama-fitur`).
2. Bila menambahkan paket soal baru:
   - Letakkan di `exams/<nama-paket>/exam.json` (format deklaratif, direkomendasikan) atau `exams/<nama-paket>/questions.js` (format terparameterisasi).
   - Pastikan total bobot seluruh butir soal tepat **100 poin**, seluruh fakta ilmiah & kunci jawaban terverifikasi, dan diagram `svg` memiliki atribut `viewBox` eksplisit.
   - Uji ekspor PDF dengan `node scripts/export-pdf.js --pack <nama-paket> --out /tmp/uji.pdf`.
3. Pastikan semua tes lulus:
   ```bash
   npm test
   ```
4. Periksa sintaks seluruh berkas JS (`node --check`) dan validitas JSON (`JSON.parse`).
5. Ajukan Pull Request dengan deskripsi jelas beserta contoh penggunaan atau tangkapan layar bila mengubah UI.

## Ide Kontribusi yang Sangat Membantu
- Paket soal `exam.json` atau `questions.js` untuk mata pelajaran lain (Matematika SMA, Fisika, Kimia, Astronomi, Kebumian, Sejarah, Bahasa Inggris, TPS/SNBT).
- Internasionalisasi antarmuka (Bahasa Indonesia & Inggris).
- Peningkatan analitik butir soal (indeks kesukaran, daya pembeda) dan visualisasi audit forensik di Dasbor Guru.
- Dukungan tipe soal tambahan (mis. menjodohkan atau pengurutan langkah) tetap dengan prinsip *zero-dependency*.
