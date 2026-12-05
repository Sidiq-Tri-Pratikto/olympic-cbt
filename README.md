# Olympic CBT

**Olympic CBT** adalah platform ujian berbasis komputer (*Computer-Based Testing*) **ringan, *zero-dependency* (pure Node.js)** yang mendukung **berbagai mata pelajaran** — mulai dari **Informatika & Olimpiade Sains, Biologi, Fisika, Kimia, Ekonomi, Geografi, hingga Literasi Bahasa** — dengan fitur pengawasan aktif dan audit forensik anti-joki.

Platform ini lahir dari kebutuhan lapangan di ujian nyata (~100 peserta): cukup jalankan `node server.js` di laptop biasa (tanpa MySQL, Docker, atau `npm install`), dan setiap peserta otomatis mendapatkan **urutan soal, urutan opsi, serta varian angka & kunci berbeda** secara deterministik.

---

## Fitur Utama

- **Zero-Dependency & Siap Pakai dalam 1 Menit** — Hanya butuh Node.js 18+. Tidak perlu database eksternal atau `npm install`. Data tersimpan aman dengan *atomic write* (`state.json` + `.bak` + `log.jsonl`).
- **Tipe Soal Universal untuk Semua Mata Pelajaran** — Mendukung penuh:
  - `mcq`: Pilihan Ganda tunggal (dengan pengacakan urutan opsi deterministik per peserta)
  - `mcma`: Pilihan Ganda Kompleks / *multi-select* (penilaian himpunan tak-terurut, mis. `C A` = `A C`)
  - `tf`: Benar / Salah (`B` / `S`)
  - `short`: Isian Singkat dengan toleransi format & daftar `aliases` (mis. `Mitokondria`, `mitochondria`)
  - `long`: Uraian / Esai ber-rubrik yang dinilai di Dasbor Guru
  - Dilengkapi dukungan **wacana / studi kasus (`passage`)**, **kode ber-highlight (`code`)**, dan **diagram SVG inline (`svg`)**.
- **Paket Soal Tanpa Coding (`exam.json`) maupun Terparameterisasi (`questions.js`)** — Guru non-programmer cukup menulis satu berkas `exam.json`; sementara pembina olimpiade dapat memanfaatkan `questions.js` untuk mengacak angka & kunci deterministik per `seed + token`.
- **Integrasi Safe Exam Browser (SEB) + Mode Darurat HP** — Menghasilkan file `ujian.seb` otomatis, mendukung verifikasi kriptografis **`X-SafeExamBrowser-ConfigKeyHash`** opsional, serta tautan darurat `/hp/<kodeHP>` bagi siswa tanpa laptop.
- **Pengawasan Aktif & Anti-Kecurangan** — Layar penuh wajib, deteksi pindah tab/jendela, blokir *copy/paste* & pintasan keyboard, kunci layar otomatis ber-PIN pengawas, *watermark* nama/token, serta foto webcam berkala (menggunakan elemen video aktif agar bebas *frame freeze*).
- **Audit Forensik Bawaan (`🛡️ Forensik`)** — Dasbor Guru otomatis menghitung:
  - Kecepatan pengerjaan per soal ($\Delta t$) dibandingkan batas wajar manusia (`minSeconds`)
  - Deteksi *burst* ($\ge 3$ jawaban cepat beruntun dalam jendela 5 menit)
  - Deteksi kolusi lintas-varian (jawaban salah peserta A cocok dengan kunci varian peserta B)
  - Deteksi artefak AI pada jawaban isian/uraian (sintaks LaTeX mentah, bullet/markdown, kalimat penjelasan terpotong) tanpa *false positive* pada jawaban pilihan ganda
  - Klasifikasi risiko otomatis (`RENDAH` / `SEDANG` / `KUAT`) + ekspor `audit-forensik.csv`
- **Ekspor Lengkap** — Unduh `nilai.csv`, `jawaban.csv`, `log-kejadian.csv`, `audit-forensik.csv`, cetak kartu token, dan kompilasi **PDF Naskah Soal + Kunci Jawaban** lewat `scripts/export-pdf.js` untuk paket `.json` maupun `.js`.

---

## Paket Soal Bawaan

Tersedia **3 paket soal siap pakai** di folder `exams/` (masing-masing tepat **100 poin**):

| Paket (`examPack`) | Format | Mata Pelajaran & Isi |
| --- | --- | --- |
| `demo-olympiad` | `questions.js` (terparameterisasi) | **Informatika & Matematika** (6 soal): Pencacahan, Logika Proposisi, Tracing C++, Simulasi Grid Robot + SVG, Pilihan Ganda Kompleksitas *Binary Search* (`mcq` acak opsi), dan Uraian Rekursi Biner. |
| `biologi-sma` | `exam.json` (deklaratif) | **Biologi SMA** (8 soal): Biologi Sel & Organel, Transpor Membran, Fotosintesis & Respirasi Seluler, Genetika Mendel (Kotak Punnett SVG), Sistem Peredaran Darah & Imun, Ekologi & Piramida Energi (studi kasus + SVG), serta Uraian Eutrofikasi ber-rubrik. |
| `sains-umum` | `exam.json` (deklaratif) | **Lintas Mapel — Fisika, Kimia, Ekonomi, Geografi & Literasi Bahasa** (8 soal): Mekanika + diagram SVG, pH Asam Kuat, Ikatan Kimia, Inflasi (*passage*), Tektonik Lempeng, Skala Peta, Literasi Energi, dan Uraian Analisis Pesisir ber-rubrik. |

Untuk mengganti paket ujian, cukup ubah `"examPack"` di `config.json` (mis. `"examPack": "biologi-sma"` atau `"examPack": "sains-umum"`) lalu jalankan ulang `node server.js`.

---

## Mulai Cepat (Quick Start)

### 1. Siapkan Konfigurasi

```bash
cp config.example.json config.json
```

Edit `config.json` lalu ganti minimal:
- `judul`: nama ujian Anda
- `examPack`: pilih `demo-olympiad`, `biologi-sma`, `sains-umum`, atau paket buatan sendiri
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

Olympic CBT mendukung **dua cara** menyusun paket soal di dalam folder `exams/<nama-paket>/`:

### Opsi A — Zero-Code JSON (`exams/<nama-paket>/exam.json`) — *Direkomendasikan untuk Guru*

Cukup buat satu file `exam.json` tanpa menulis kode JavaScript sama sekali. Urutan soal Bagian A dan urutan opsi `mcq`/`mcma` tetap **diacak secara deterministik per token peserta** oleh `lib/exam-loader.js`.

```json
{
  "title": "Ulangan Harian Biologi Sel",
  "subject": "Biologi",
  "description": "Contoh paket ujian deklaratif",
  "shuffleSections": { "A": true, "B": false },
  "items": [
    {
      "id": "BIO01",
      "bab": "Biologi Sel",
      "topik": "Organel penghasil ATP",
      "section": "A",
      "minSeconds": 25,
      "passage": "(opsional) Teks wacana atau studi kasus...",
      "intro": "Organel bermembran ganda penghasil utama ATP pada sel eukariotik adalah...",
      "svg": "(opsional) <svg viewBox=\"0 0 400 180\">...</svg>",
      "pembahasan": "Mitokondria menjalankan siklus Krebs dan fosforilasi oksidatif.",
      "parts": [
        {
          "kind": "mcq",
          "options": ["Mitokondria", "Ribosom", "Sentriol", "Lisosom"],
          "correctIndex": 0,
          "shuffleOptions": true,
          "points": 10
        }
      ]
    }
  ]
}
```

Ringkasan tipe `parts` yang didukung dalam `exam.json`:

| `kind` | Properti Kunci | Keterangan |
| --- | --- | --- |
| `mcq` | `options: [...]`, `correctIndex: 0`, `shuffleOptions?: true` | Pilihan ganda tunggal; kunci huruf (`A`–`E`) disesuaikan otomatis setelah opsi diacak per peserta. |
| `mcma` | `options: [...]`, `correctIndices: [0, 2]`, `shuffleOptions?: true` | Pilihan ganda kompleks (*checkbox*); dinilai berdasarkan kecocokan himpunan pilihan. |
| `tf` | `answer: "B"` atau `"S"` | Benar (`B`) atau Salah (`S`); opsi `Benar`/`Salah` dibuat otomatis. |
| `short` | `answer: "Mitokondria"`, `aliases?: ["mitochondria"]`, `format?: "deret"` | Isian singkat otomatis dengan dukungan daftar alias *case-insensitive*. |
| `long` | `prompt: "..."`, `rubric: ["Kriteria 1 [5 poin]", ...]` | Uraian ber-rubrik yang dinilai manual di Dasbor Guru. |

Lihat contoh lengkap pada [exams/biologi-sma/exam.json](exams/biologi-sma/exam.json) dan [exams/sains-umum/exam.json](exams/sains-umum/exam.json).

### Opsi B — Paket Terparameterisasi (`exams/<nama-paket>/questions.js`)

Untuk ujian olimpiade yang mengacak angka soal secara algoritmik:

1. Salin folder `exams/demo-olympiad/` menjadi `exams/ujian-saya/`.
2. Ubah generator soal di `exams/ujian-saya/questions.js`. Setiap soal mendefinisikan `id`, `bab`, `topik`, `minSeconds`, `pembahasan`, dan fungsi `gen(r)` memakai PRNG deterministik `r` (`r.int`, `r.pick`, `r.shuffle`) yang mengembalikan `{ intro, passage, code, visual, svg, parts, keyNotes }`.
3. Arahkan `"examPack": "ujian-saya"` pada `config.json`, lalu jalankan ulang `node server.js`.

---

## Ekspor PDF Naskah Soal & Kunci Jawaban

Kompilasi paket soal apa pun (`.json` maupun `.js`) menjadi PDF siap cetak lengkap dengan wacana, diagram SVG, opsi pilihan ganda/MCMA/Benar-Salah, *syntax highlighting* C++, tabel kunci cepat, pembahasan, dan rubrik penilaian:

```bash
node scripts/export-pdf.js --pack biologi-sma --out output/biologi-sma-soal-kunci.pdf
node scripts/export-pdf.js --pack sains-umum --out output/sains-umum-soal-kunci.pdf
node scripts/export-pdf.js --pack demo-olympiad --out output/demo-soal-kunci.pdf
```

*(Menggunakan Chrome/Chromium headless bila terpasang; bila tidak, menghasilkan file HTML siap cetak).*

---

## Pengujian Otomatis

```bash
npm test
```

Menjalankan seluruh uji unit (loader paket `.js` & `.json`, PRNG deterministik, pengacakan opsi, penilaian `mcq`/`mcma`/`tf`/`short+aliases`, deteksi *burst* & kolusi forensik) serta simulasi *end-to-end* HTTP server lintas paket soal.

---

## Keamanan & Privasi

- File `.gitignore` secara bawaan mengecualikan `config.json`, `siswa.csv`, `data/`, `output/`, `*.pdf`, dan `*.seb` agar data peserta & password tidak pernah ikut ter-commit.
- Untuk pengamanan SEB tingkat lanjut, isi `sebConfigKey` di `config.json` dengan *Config Key* 64-karakter hex dari SEB Config Tool agar server memverifikasi header `X-SafeExamBrowser-ConfigKeyHash` secara kriptografis.

---

## Lisensi

Dirilis di bawah lisensi **MIT** — bebas digunakan, dimodifikasi, dan dibagikan oleh sekolah, guru, pembina olimpiade, maupun komunitas pendidikan. Lihat [LICENSE](LICENSE).
