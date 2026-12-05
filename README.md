# Olympic CBT

**Olympic CBT** adalah platform ujian berbasis komputer (*Computer-Based Testing*) **ringan, *zero-dependency* (pure Node.js)** yang dirancang khusus untuk **seleksi olimpiade sains/informatika, tryout sekolah, dan ujian anti-joki**.

Platform ini lahir dari kebutuhan lapangan di ujian nyata (~100 peserta): cukup jalankan `node server.js` di laptop biasa (tanpa MySQL, Docker, atau `npm install`), dan setiap peserta otomatis mendapatkan **angka, urutan, dan kunci soal berbeda** secara deterministik.

---

## Fitur Utama

- **Zero-Dependency & Siap Pakai dalam 1 Menit** — Hanya butuh Node.js 18+. Tidak perlu database eksternal atau `npm install`. Data tersimpan aman dengan *atomic write* (`state.json` + `.bak` + `log.jsonl`).
- **Generator Soal Deterministik per Peserta (`seed + token`)** — Setiap siswa mendapat varian soal & kunci sendiri. Menyalin jawaban teman otomatis terdeteksi tidak cocok.
- **Integrasi Safe Exam Browser (SEB) + Mode Darurat HP** — Menghasilkan file `ujian.seb` otomatis, mendukung verifikasi kriptografis **`X-SafeExamBrowser-ConfigKeyHash`** opsional, serta tautan darurat `/hp/<kodeHP>` bagi siswa tanpa laptop.
- **Pengawasan Aktif & Anti-Kecurangan** — Layar penuh wajib, deteksi pindah tab/jendela, blokir *copy/paste* & pintasan keyboard, kunci layar otomatis ber-PIN pengawas, *watermark* nama/token, serta foto webcam berkala (menggunakan elemen video aktif agar bebas *frame freeze*).
- **Penilaian Hybrid (Otomatis + Rubrik Uraian)** — Isian singkat dinilai otomatis dengan toleransi format (spasi/satuan/tanda baca), sedangkan uraian dinilai di Dasbor Guru lengkap dengan rubrik yang menyesuaikan angka varian tiap siswa.
- **Audit Forensik Bawaan (`🛡️ Forensik`)** — Dasbor Guru otomatis menghitung:
  - Kecepatan pengerjaan per soal ($\Delta t$) dibandingkan batas wajar manusia (`minSeconds`)
  - Deteksi *burst* ($\ge 3$ jawaban cepat beruntun dalam jendela 5 menit)
  - Deteksi kolusi lintas-varian (jawaban salah peserta A cocok dengan kunci varian peserta B)
  - Deteksi artefak AI (sintaks LaTeX mentah, bullet/markdown, kalimat penjelasan terpotong)
  - Klasifikasi risiko otomatis (`RENDAH` / `SEDANG` / `KUAT`) + ekspor `audit-forensik.csv`
- **Ekspor Lengkap** — Unduh `nilai.csv`, `jawaban.csv`, `log-kejadian.csv`, `audit-forensik.csv`, cetak kartu token, dan kompilasi **PDF Naskah Soal + Kunci Jawaban** lewat `scripts/export-pdf.js`.

---

## Mulai Cepat (Quick Start)

### 1. Siapkan Konfigurasi

```bash
cp config.example.json config.json
```

Edit `config.json` lalu ganti minimal:
- `judul`: nama ujian Anda
- `passwordGuru`: password masuk Dasbor Guru (`/guru`)
- `pinPengawas`: PIN untuk membuka layar peserta yang terkunci
- `seedUjian`: acak baru untuk tiap sesi ujian

### 2. Jalankan Server

```bash
node server.js
```

Atau buat daftar token siswa terlebih dahulu bila tidak memakai pendaftaran mandiri:

```bash
node server.js --buat-token 50
node server.js
```

Buka di browser:
- **Halaman Peserta:** `http://localhost:18080/`
- **Dasbor Guru / Pengawas:** `http://localhost:18080/guru`

### 3. Menjalankan Secara Online (Tanpa VPS)

Pasang [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/), lalu jalankan:

```bash
bash scripts/start-tunnel.sh
```

Bagikan alamat `https://....trycloudflare.com` kepada peserta (atau unduh file `ujian.seb` langsung dari Dasbor Guru).

---

## Membuat Paket Soal Sendiri

Seluruh bank soal bersifat modular di folder `exams/<nama-paket>/questions.js`. Paket bawaan `exams/demo-olympiad/questions.js` berisi 5 soal contoh (Matematika, Logika, C++ Tracing, Simulasi Robot dengan ilustrasi SVG, dan Uraian Rekursi).

Untuk membuat ujian baru:

1. Salin folder `exams/demo-olympiad/` menjadi `exams/ujian-saya/`.
2. Ubah generator soal di `exams/ujian-saya/questions.js`. Setiap soal mendefinisikan:
   - `id`, `bab`, `topik`, `minSeconds` (batas waktu wajar manusia untuk audit forensik), `pembahasan`
   - `gen(r)` yang memakai PRNG deterministik `r` (`r.int`, `r.pick`, `r.shuffle`) dan mengembalikan `{ intro, code, visual, parts, keyNotes }`.
3. Arahkan `"examPack": "ujian-saya"` pada `config.json`, lalu jalankan ulang `node server.js`.

---

## Ekspor PDF Naskah Soal & Kunci Jawaban

Kompilasi satu paket naskah soal rapi lengkap dengan syntax highlighting C++, ilustrasi SVG, tabel kunci cepat, pembahasan, dan rubrik penilaian:

```bash
node scripts/export-pdf.js --pack demo-olympiad --out output/demo-soal-kunci.pdf
```

*(Menggunakan Chrome/Chromium headless bila terpasang; bila tidak, menghasilkan file HTML siap cetak).*

---

## Pengujian Otomatis

```bash
npm test
```

Menjalankan seluruh uji unit (PRNG deterministik, toleransi penilaian, deteksi *burst* & kolusi forensik) serta simulasi *end-to-end* HTTP server (daftar, login, mulai, jawab, pelanggaran, penilaian manual, audit forensik, dan ekspor CSV).

---

## Keamanan & Privasi

- File `.gitignore` secara bawaan mengecualikan `config.json`, `siswa.csv`, `data/`, `output/`, `*.pdf`, dan `*.seb` agar data peserta & password tidak pernah ikut ter-commit.
- Untuk pengamanan SEB tingkat lanjut, isi `sebConfigKey` di `config.json` dengan *Config Key* 64-karakter hex dari SEB Config Tool agar server memverifikasi header `X-SafeExamBrowser-ConfigKeyHash` secara kriptografis.

---

## Lisensi

Dirilis di bawah lisensi **MIT** — bebas digunakan, dimodifikasi, dan dibagikan oleh sekolah, guru, pembina olimpiade, maupun komunitas pendidikan. Lihat [LICENSE](LICENSE).
