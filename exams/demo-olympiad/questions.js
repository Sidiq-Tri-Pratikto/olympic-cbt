'use strict';

/**
 * Demo Exam Pack — Olympic CBT
 * 6 parameterized, deterministic questions (100 points total):
 *   - Bagian A (Objektif & Isian Singkat, 5 soal = 70 poin):
 *       Q01 (Matematika / Pencacahan, 12 poin, short)
 *       Q02 (Logika Proposisi, 12 poin, short)
 *       Q03 (Tracing Kode C++, 16 poin, short)
 *       Q04 (Simulasi Grid Robot + Ilustrasi SVG, 15 poin, short)
 *       Q05 (Kompleksitas & Pencarian Biner, 15 poin, mcq acak opsi)
 *   - Bagian B (Uraian Multi-Bagian, 1 soal = 30 poin):
 *       E01 (Rekursi Biner: a, b, c otomatis + d uraian ber-rubrik)
 *
 * Copy this folder to `exams/<your-exam-name>/` to author your own JS exam pack,
 * or create `exams/<your-exam-name>/exam.json` for zero-code declarative exams.
 */
const { makeRng, popcount, bitlen, comb } = require('../../lib/rng');
const { checkPart, checkPartStrict, normalize } = require('../../lib/grading');

const SHORT = [];
const ESSAY = [];

// Q01 — Matematika / Kombinatorika (12 poin)
SHORT.push({
  id: 'Q01',
  bab: 'Matematika',
  topik: 'Pencacahan pasangan bilangan dengan syarat keterbagian',
  minSeconds: 60,
  pembahasan: 'Kelompokkan bilangan 1..N berdasarkan sisa pembagian terhadap p. Pasangkan kelas sisa 0 dengan dirinya sendiri (C(n0, 2)) serta kelas sisa r dengan p−r.',
  gen(r) {
    const p = r.pick([5, 7, 11]);
    const N = r.int(40, 120);
    let cnt = 0;
    for (let i = 1; i <= N; i++) {
      for (let j = i + 1; j <= N; j++) {
        if ((i + j) % p === 0) cnt++;
      }
    }
    return {
      intro: `Dari himpunan bilangan bulat {1, 2, …, ${N}}, dipilih dua bilangan berbeda secara acak. Ada berapa banyak pasangan tak-terurut {a, b} sehingga (a + b) habis dibagi ${p}?`,
      code: null,
      parts: [{ kind: 'short', answer: String(cnt), points: 12 }],
    };
  },
});

// Q02 — Logika Proposisi 4 Variabel (12 poin)
SHORT.push({
  id: 'Q02',
  bab: 'Logika',
  topik: 'Ekspresi boolean dengan implikasi dan XOR',
  minSeconds: 60,
  pembahasan: 'A -> B bernilai SALAH hanya jika A benar dan B salah; A xor B benar jika tepat satu benar. Pecah kasus pada variabel yang paling sering muncul dari 16 kombinasi (P, Q, R, S).',
  gen(r) {
    const V = ['P', 'Q', 'R', 'S'];
    const ls = (l) => (l.neg ? `not ${l.v}` : l.v);
    const ev = (l, e) => (l.neg ? !e[l.v] : e[l.v]);
    const imp = (a, b) => !a || b;
    let expr = '';
    let count = 0;
    for (let tries = 0; tries < 200; tries++) {
      const vars = r.shuffle(V).concat([r.pick(V)]);
      const x = r.shuffle(vars).map((v) => ({ v, neg: r.next() < 0.35 }));
      count = 0;
      for (let m = 0; m < 16; m++) {
        const env = { P: !!(m & 8), Q: !!(m & 4), R: !!(m & 2), S: !!(m & 1) };
        const val = imp(ev(x[0], env) !== ev(x[1], env), (ev(x[2], env) && ev(x[3], env)) || ev(x[4], env));
        if (val) count++;
      }
      expr = `(${ls(x[0])} xor ${ls(x[1])}) -> (${ls(x[2])} and ${ls(x[3])} or ${ls(x[4])})`;
      if (count >= 4 && count <= 12 && count !== 8) break;
    }
    return {
      intro: 'Variabel P, Q, R, S masing-masing bernilai benar atau salah (total 16 kombinasi). `A -> B` bernilai SALAH hanya jika A benar dan B salah. `A xor B` bernilai BENAR jika tepat satu benar. Prioritas: `not`, `and`, `or`, lalu tanda kurung. Berapa banyak kombinasi yang membuat ekspresi berikut bernilai BENAR?',
      code: expr,
      parts: [{ kind: 'short', answer: String(count), points: 12 }],
    };
  },
});

// Q03 — Tracing Kode C++ (Siklus Modulo, 16 poin)
SHORT.push({
  id: 'Q03',
  bab: 'Pemrograman C++',
  topik: 'Penelusuran loop & siklus aritmetika modulo',
  minSeconds: 90,
  pembahasan: 'Telusuri nilai x langkah demi langkah sampai ditemukan pengulangan nilai x. Catat panjang ekor (tail) dan panjang siklus (cyc), lalu hitung x pada langkah ke-(tail + (K − tail) mod cyc).',
  gen(r) {
    let A, B, M, x0, tail, cyc;
    for (let tries = 0; tries < 200; tries++) {
      A = r.int(2, 7);
      B = r.int(1, 9);
      M = r.int(19, 37);
      x0 = r.int(1, 8);
      const seen = new Map();
      let x = x0, i = 0;
      while (!seen.has(x)) { seen.set(x, i); x = (A * x + B) % M; i++; }
      tail = seen.get(x);
      cyc = i - tail;
      if (cyc >= 4 && cyc <= 14) break;
    }
    const K = r.int(1000, 9999);
    let x = x0;
    const steps = K <= tail ? K : tail + ((K - tail) % cyc);
    for (let i = 0; i < steps; i++) x = (A * x + B) % M;
    const code =
`int x = ${x0};
for (int i = 1; i <= ${K}; i++)
    x = (${A} * x + ${B}) % ${M};
cout << x;`;
    return {
      intro: 'Apa keluaran program C++ berikut?',
      code,
      parts: [{ kind: 'short', answer: String(x), points: 16 }],
    };
  },
});

// Q04 — Simulasi Grid Robot (15 poin, dengan ilustrasi SVG adaptif)
SHORT.push({
  id: 'Q04',
  bab: 'Simulasi',
  topik: 'Jejak relatif robot di papan grid',
  minSeconds: 60,
  pembahasan: 'Simulasikan pergerakan relatif robot dari (0, 0) menghadap Utara untuk seluruh rangkaian perintah. Catat tinggi kotak jejak h = maxY − minY + 1 dan lebar w = maxX − minX + 1; banyak petak awal valid adalah (R − h + 1) × (C − w + 1).',
  gen(r) {
    let R, C, base, rep, ans;
    for (let tries = 0; tries < 200; tries++) {
      R = r.int(6, 9);
      C = r.int(6, 9);
      base = Array.from({ length: 5 }, () => r.pick(['M', 'M', 'L', 'K']));
      rep = r.pick([2, 3]);
      const dirs = [[-1, 0], [0, 1], [1, 0], [0, -1]];
      let dir = 0, y = 0, x = 0, minY = 0, maxY = 0, minX = 0, maxX = 0;
      for (let k = 0; k < rep; k++) {
        for (const c of base) {
          if (c === 'L') dir = (dir + 3) % 4;
          else if (c === 'K') dir = (dir + 1) % 4;
          else {
            y += dirs[dir][0]; x += dirs[dir][1];
            minY = Math.min(minY, y); maxY = Math.max(maxY, y);
            minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          }
        }
      }
      const h = maxY - minY + 1, w = maxX - minX + 1;
      ans = Math.max(0, R - h + 1) * Math.max(0, C - w + 1);
      if (h >= 3 && w >= 3 && ans > 0) break;
    }
    const kata = { M: 'maju 1 petak', L: 'putar kiri', K: 'putar kanan' };
    return {
      intro: `Sebuah robot berada di papan kosong berukuran ${R} baris × ${C} kolom dan mula-mula menghadap Utara. Robot menjalankan rangkaian perintah (${base.map((c) => kata[c]).join(', ')}) sebanyak ${rep} kali berturut-turut. Putar kiri/kanan mengubah arah hadap 90° tanpa berpindah petak. Robot tidak boleh keluar papan pada langkah mana pun. Ada berapa petak awal yang valid?`,
      code: null,
      visual: 'robot-grid',
      parts: [{ kind: 'short', answer: String(ans), points: 15 }],
    };
  },
});

// Q05 — Kompleksitas & Pencarian Biner (15 poin, Pilihan Ganda Acak Opsi)
SHORT.push({
  id: 'Q05',
  bab: 'Algoritma & Kompleksitas',
  topik: 'Batas perbandingan kasus terburuk pada binary search',
  minSeconds: 30,
  pembahasan: 'Pada larik berukuran N = 2^k − 1, setiap langkah binary search memeriksa elemen tengah dan membagi sisa elemen menjadi paling banyak 2^(m−1) − 1. Setelah k langkah perbandingan, seluruh ruang pencarian habis, sehingga kasus terburuk tepat k langkah dengan kompleksitas O(log N).',
  gen(r) {
    const k = r.pick([8, 9, 10, 11, 12, 13]);
    const N = (2 ** k) - 1;
    const rawOpts = r.shuffle([
      { text: `${k} langkah perbandingan — kompleksitas O(log N)`, ok: true },
      { text: `${k - 2} langkah perbandingan — kompleksitas O(log N)`, ok: false },
      { text: `${2 * k} langkah perbandingan — kompleksitas O(log² N)`, ok: false },
      { text: `${Math.floor(N / 2)} langkah perbandingan — kompleksitas O(N)`, ok: false },
    ]);
    const keys = ['A', 'B', 'C', 'D'];
    const options = rawOpts.map((o, idx) => ({ key: keys[idx], text: o.text }));
    const correctKey = keys[rawOpts.findIndex((o) => o.ok)];
    return {
      intro: `Algoritma binary search (pencarian biner) dijalankan pada larik terurut berisi ${N} elemen berbeda dengan selalu memeriksa elemen tengah lalu membuang separuh bagian yang tidak mungkin. Pada kasus terburuk (elemen target tidak ada di dalam larik), berapa jumlah perbandingan maksimum yang dilakukan beserta kompleksitas waktunya?`,
      code: null,
      parts: [{ kind: 'mcq', options, answer: correctKey, points: 15 }],
      keyNotes: `N = ${N} = 2^${k} − 1 → tepat ${k} perbandingan pada kasus terburuk (${correctKey}).`,
    };
  },
});

// E01 — Uraian Multi-Bagian: Rekursi Biner (30 poin)
ESSAY.push({
  id: 'E01',
  bab: 'Rekursi & Kombinatorika',
  topik: 'Analisis fungsi rekursif biner dan pencacahan',
  minSeconds: 180,
  pembahasan: 'Setiap bit 1 pada biner n memicu cabang ganjil (+c) dan setiap pergeseran ke kanan (selain bit teratas) memicu cabang genap (+1), sehingga F(n) = c·popcount(n) + (panjang biner n − 1).',
  gen(r) {
    const c = r.pick([2, 3]);
    const F = (n) => (n === 0 ? 0 : n % 2 === 1 ? F(n - 1) + c : F(Math.floor(n / 2)) + 1);
    const N1 = r.int(500, 15000);
    const f1 = F(N1);
    const K = 9;
    let T = 10, cntT = 0;
    for (let tries = 0; tries < 200; tries++) {
      T = r.int(c + 3, c * 5 + 5);
      cntT = 0;
      for (let n = 1; n < 2 ** K; n++) if (F(n) === T) cntT++;
      if (cntT >= 8) break;
    }
    const tbl = [];
    for (let n = 1; n <= 6; n++) tbl.push(F(n));
    const code =
`int F(int n) {
    if (n == 0) return 0;
    if (n % 2 == 1) return F(n - 1) + ${c};
    return F(n / 2) + 1;
}`;
    const cases = [];
    for (let L = 1; L <= K; L++) {
      for (let p = 1; p <= L; p++) {
        if (c * p + L - 1 === T) cases.push(`(L=${L}, p=${p}) → C(${L - 1},${p - 1}) = ${comb(L - 1, p - 1)}`);
      }
    }
    return {
      intro: 'Perhatikan fungsi rekursif C++ berikut. Kerjakan sub-bagian (a)–(c) lalu jelaskan alasanmu secara terstruktur pada bagian (d).',
      code,
      parts: [
        { key: 'a', kind: 'short', prompt: 'Tuliskan nilai F(1), F(2), …, F(6) berurutan, dipisah spasi.', answer: tbl.join(' '), points: 5, format: 'deret' },
        { key: 'b', kind: 'short', prompt: `Berapa nilai F(${N1})?`, answer: String(f1), points: 5 },
        { key: 'c', kind: 'short', prompt: `Ada berapa bilangan bulat n dengan 1 ≤ n ≤ ${(2 ** K) - 1} yang memenuhi F(n) = ${T}?`, answer: String(cntT), points: 8 },
        {
          key: 'd',
          kind: 'long',
          prompt: 'Jelaskan: (1) rumus umum F(n) dalam representasi biner n, (2) cara memperoleh jawaban (b) dari biner angkanya, dan (3) rincian kasus untuk menghitung (c).',
          points: 12,
          rubric: [
            `Rumus benar: F(n) = ${c}·(banyak bit 1) + (panjang biner − 1) beserta alasan [4 poin].`,
            `Konversi biner ${N1} = ${N1.toString(2)} (${popcount(N1)} bit 1, panjang ${bitlen(N1)}) dan substitusinya [3 poin].`,
            `Persamaan ${c}·p + L − 1 = ${T} dengan 1 ≤ p ≤ L ≤ ${K}, daftar pasangan (L, p), dan jumlah C(L−1, p−1) [5 poin].`,
          ],
        },
      ],
      keyNotes: `F(n) = ${c}·popcount(n) + bitlen(n) − 1. Kasus (c): ${cases.join('; ')}; total ${cntT}.`,
    };
  },
});

function buildExam(examSeed, token) {
  const r = makeRng(`${examSeed}|${token}`);
  const order = r.shuffle(SHORT.map((_, i) => i));
  const items = [];
  order.forEach((i) => {
    const q = SHORT[i];
    const g = q.gen(makeRng(`${examSeed}|${token}|${q.id}`));
    items.push({ id: q.id, bab: q.bab, topik: q.topik, minSeconds: q.minSeconds || 45, pembahasan: q.pembahasan || '', section: 'A', ...g });
  });
  ESSAY.forEach((q) => {
    const g = q.gen(makeRng(`${examSeed}|${token}|${q.id}`));
    items.push({ id: q.id, bab: q.bab, topik: q.topik, minSeconds: q.minSeconds || 120, pembahasan: q.pembahasan || '', section: 'B', ...g });
  });
  items.forEach((it, n) => {
    it.no = n + 1;
    it.parts.forEach((p, j) => {
      p.pid = `${it.id}${p.key ? '-' + p.key : ''}`;
      if (!p.key) p.key = String(j);
    });
  });
  return items;
}

function publicItems(items) {
  return items.map((it) => ({
    no: it.no,
    id: it.id,
    bab: it.bab || null,
    section: it.section,
    passage: it.passage || null,
    intro: it.intro,
    code: it.code || null,
    visual: it.visual || null,
    svg: it.svg || null,
    parts: it.parts.map((p) => {
      const pub = {
        pid: p.pid,
        key: p.key,
        kind: p.kind,
        prompt: p.prompt || null,
        points: p.points,
        format: p.format || null,
      };
      if (Array.isArray(p.options)) {
        pub.options = p.options.map((o) => ({ key: o.key, text: o.text }));
      }
      return pub;
    }),
  }));
}

const SAMPLE_ITEMS = buildExam('preview', 'preview');
const TOTAL_POINTS = SAMPLE_ITEMS.reduce((s, q) => s + q.parts.reduce((a, p) => a + p.points, 0), 0);
const BY_KIND = { mcq: 0, mcma: 0, tf: 0, short: 0, long: 0 };
SAMPLE_ITEMS.forEach((q) => q.parts.forEach((p) => {
  if (Object.prototype.hasOwnProperty.call(BY_KIND, p.kind)) BY_KIND[p.kind]++;
}));
const EXAM_SUMMARY = {
  totalPoin: TOTAL_POINTS,
  jumlahA: SAMPLE_ITEMS.filter((q) => q.section === 'A').length,
  poinA: SAMPLE_ITEMS.filter((q) => q.section === 'A').reduce((s, q) => s + q.parts.reduce((a, p) => a + p.points, 0), 0),
  jumlahB: SAMPLE_ITEMS.filter((q) => q.section === 'B').length,
  poinB: SAMPLE_ITEMS.filter((q) => q.section === 'B').reduce((s, q) => s + q.parts.reduce((a, p) => a + p.points, 0), 0),
  poinBOtomatis: SAMPLE_ITEMS.filter((q) => q.section === 'B').reduce((s, q) => s + q.parts.filter((p) => p.kind !== 'long').reduce((a, p) => a + p.points, 0), 0),
  poinBManual: SAMPLE_ITEMS.filter((q) => q.section === 'B').reduce((s, q) => s + q.parts.filter((p) => p.kind === 'long').reduce((a, p) => a + p.points, 0), 0),
  byKind: BY_KIND,
};

const title = 'Demo Olimpiade Informatika & Matematika — Olympic CBT';
const subject = 'Informatika & Matematika';
const description = 'Paket ujian terparameterisasi (6 soal, 100 poin): Pencacahan, Logika Proposisi, Tracing C++, Simulasi Grid Robot + SVG, Pilihan Ganda Kompleksitas Binary Search (MCQ acak opsi), dan Uraian Rekursi Biner.';

module.exports = { title, subject, description, buildExam, publicItems, checkPart, checkPartStrict, normalize, TOTAL_POINTS, EXAM_SUMMARY, SHORT, ESSAY };
