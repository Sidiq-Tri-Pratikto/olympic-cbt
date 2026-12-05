'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const { makeRng, popcount, bitlen, comb, gcd, lcm } = require('../lib/rng');
const {
  isAutoGradedKind,
  checkPart,
  checkPartStrict,
  normalizeMcma,
  normalizeTf,
} = require('../lib/grading');
const { loadExamPack, listExamPacks } = require('../lib/exam-loader');
const { analyzeCohort, detectAiArtifacts } = require('../lib/forensics');

const ROOT = path.resolve(__dirname, '..');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log('Running Olympic CBT test suite...\n');

// ---------------------------------------------------------------------------
// 1. PRNG & Math Helpers
// ---------------------------------------------------------------------------
test('PRNG is deterministic for identical seeds and varies across tokens', () => {
  const r1 = makeRng('seed-a|TOK1');
  const r2 = makeRng('seed-a|TOK1');
  const r3 = makeRng('seed-a|TOK2');
  const seq1 = Array.from({ length: 10 }, () => r1.int(1, 1000));
  const seq2 = Array.from({ length: 10 }, () => r2.int(1, 1000));
  const seq3 = Array.from({ length: 10 }, () => r3.int(1, 1000));
  assert.deepStrictEqual(seq1, seq2);
  assert.notDeepStrictEqual(seq1, seq3);
  assert.strictEqual(popcount(0b101101), 4);
  assert.strictEqual(bitlen(0b101101), 6);
  assert.strictEqual(comb(8, 3), 56);
  assert.strictEqual(gcd(12, 18), 6);
  assert.strictEqual(lcm(4, 6), 12);
});

// ---------------------------------------------------------------------------
// 2. Universal Grading Engine (mcq, mcma, tf, short + aliases, long)
// ---------------------------------------------------------------------------
test('Grading handles mcq, mcma (order-independent), tf, short with aliases, format tolerance, and zero false positives', () => {
  // MCQ
  const mcqPart = { kind: 'mcq', answer: 'B', points: 10 };
  assert.strictEqual(isAutoGradedKind('mcq'), true);
  assert.strictEqual(checkPartStrict(mcqPart, 'B'), 10);
  assert.strictEqual(checkPartStrict(mcqPart, 'b'), 10);
  assert.strictEqual(checkPart(mcqPart, '(b)'), 10);
  assert.strictEqual(checkPart(mcqPart, 'B.'), 10);
  assert.strictEqual(checkPart(mcqPart, 'A'), 0);
  assert.strictEqual(checkPart(mcqPart, 'B C'), 0);
  assert.strictEqual(checkPart(mcqPart, ''), 0);

  // MCMA (order-independent exact set match)
  const mcmaPart = { kind: 'mcma', answer: 'A C', points: 15 };
  assert.strictEqual(isAutoGradedKind('mcma'), true);
  assert.strictEqual(normalizeMcma('C A'), 'A C');
  assert.strictEqual(checkPartStrict(mcmaPart, 'A C'), 15);
  assert.strictEqual(checkPartStrict(mcmaPart, 'C A'), 15);
  assert.strictEqual(checkPart(mcmaPart, 'c, a'), 15);
  assert.strictEqual(checkPart(mcmaPart, 'C;A'), 15);
  assert.strictEqual(checkPart(mcmaPart, 'CA'), 15);
  assert.strictEqual(checkPart(mcmaPart, 'A'), 0, 'Partial MCMA must not receive full score');
  assert.strictEqual(checkPart(mcmaPart, 'A B C'), 0, 'Superset MCMA must not pass');
  assert.strictEqual(checkPart(mcmaPart, 'B D'), 0);
  assert.strictEqual(checkPart(mcmaPart, ''), 0);

  // True/False
  const tfTrue = { kind: 'tf', answer: 'B', points: 10 };
  const tfFalse = { kind: 'tf', answer: 'S', points: 10 };
  assert.strictEqual(isAutoGradedKind('tf'), true);
  assert.strictEqual(normalizeTf('Benar'), 'B');
  assert.strictEqual(normalizeTf('Salah'), 'S');
  assert.strictEqual(checkPartStrict(tfTrue, 'B'), 10);
  assert.strictEqual(checkPart(tfTrue, 'benar'), 10);
  assert.strictEqual(checkPart(tfTrue, 'True'), 10);
  assert.strictEqual(checkPart(tfTrue, 'S'), 0);
  assert.strictEqual(checkPart(tfTrue, 'Salah'), 0);
  assert.strictEqual(checkPart(tfFalse, 'S'), 10);
  assert.strictEqual(checkPart(tfFalse, 'salah'), 10);
  assert.strictEqual(checkPart(tfFalse, 'false'), 10);
  assert.strictEqual(checkPart(tfFalse, 'B'), 0);
  assert.strictEqual(checkPart(tfFalse, 'mungkin'), 0);

  // Short with aliases
  const bioShort = {
    kind: 'short',
    answer: 'Mitokondria',
    aliases: ['mitochondria', 'mitokondrion', 'mitochondrion'],
    points: 10,
  };
  assert.strictEqual(checkPartStrict(bioShort, 'Mitokondria'), 10);
  assert.strictEqual(checkPartStrict(bioShort, 'mitochondria'), 10);
  assert.strictEqual(checkPart(bioShort, 'Mitokondrion.'), 10);
  assert.strictEqual(checkPart(bioShort, 'Ribosom'), 0);
  assert.strictEqual(checkPart(bioShort, 'Kloroplas'), 0);

  const unitShort = {
    kind: 'short',
    answer: '25',
    aliases: ['25 kkal', '25 kkal/m2/tahun'],
    points: 10,
  };
  assert.strictEqual(checkPart(unitShort, '25'), 10);
  assert.strictEqual(checkPart(unitShort, '25 kkal'), 10);
  assert.strictEqual(checkPart(unitShort, '25 kkal/m2/tahun'), 10);
  assert.strictEqual(checkPart(unitShort, '250'), 0);
  assert.strictEqual(checkPart(unitShort, '2500'), 0);

  // Short numeric & sequence format tolerance without false positives
  const numPart = { kind: 'short', answer: '6', points: 4 };
  assert.strictEqual(checkPartStrict(numPart, '6'), 4);
  assert.strictEqual(checkPartStrict(numPart, '6 petak.'), 0);
  assert.strictEqual(checkPart(numPart, '6 petak.'), 4);
  assert.strictEqual(checkPart(numPart, 'hasilnya adalah 6 kombinasi'), 4);
  assert.strictEqual(checkPart(numPart, '12 - 6 = 6'), 4);
  assert.strictEqual(checkPart(numPart, '16'), 0);

  const seqPart = { kind: 'short', answer: '92 -2', points: 4, format: 'deret' };
  assert.strictEqual(checkPart(seqPart, '92 -2'), 4);
  assert.strictEqual(checkPart(seqPart, '92, -2'), 4);
  assert.strictEqual(checkPart(seqPart, 'output: 92 -2'), 4);
  assert.strictEqual(checkPart(seqPart, '92 2'), 0);

  // Long essay returns null
  const longPart = { kind: 'long', points: 20, rubric: ['Poin 1'] };
  assert.strictEqual(isAutoGradedKind('long'), false);
  assert.strictEqual(checkPart(longPart, 'Penjelasan panjang'), null);
  assert.strictEqual(checkPartStrict(longPart, 'Penjelasan panjang'), null);
});

// ---------------------------------------------------------------------------
// 3. Universal Exam Loader (JS & JSON packs, determinism, shuffling, zero leakage)
// ---------------------------------------------------------------------------
test('Exam loader lists and loads demo-olympiad (JS), biologi-sma (JSON), and sains-umum (JSON)', () => {
  const packs = listExamPacks(ROOT);
  const byName = Object.fromEntries(packs.map((p) => [p.name, p]));
  assert.ok(byName['demo-olympiad'], 'demo-olympiad must be listed');
  assert.strictEqual(byName['demo-olympiad'].format, 'js');
  assert.ok(byName['demo-olympiad'].subject, 'demo-olympiad should expose subject metadata');

  assert.ok(byName['biologi-sma'], 'biologi-sma must be listed');
  assert.strictEqual(byName['biologi-sma'].format, 'json');
  assert.strictEqual(byName['biologi-sma'].subject, 'Biologi');

  assert.ok(byName['sains-umum'], 'sains-umum must be listed');
  assert.strictEqual(byName['sains-umum'].format, 'json');
  assert.ok(byName['sains-umum'].subject, 'sains-umum should expose subject metadata');

  for (const packName of ['demo-olympiad', 'biologi-sma', 'sains-umum']) {
    const Q = loadExamPack(packName, ROOT);
    assert.strictEqual(Q.TOTAL_POINTS, 100, `${packName} TOTAL_POINTS must be 100`);
    assert.strictEqual(Q.EXAM_SUMMARY.totalPoin, 100, `${packName} EXAM_SUMMARY.totalPoin must be 100`);
    assert.ok(Q.EXAM_SUMMARY.byKind, `${packName} must provide byKind breakdown`);
    assert.ok(Q.meta && Q.meta.title && Q.meta.subject, `${packName} must expose meta.title & meta.subject`);

    // Determinism check for identical seed + token
    const a1 = Q.buildExam('seed-det', 'TOKEN01');
    const a2 = Q.buildExam('seed-det', 'TOKEN01');
    assert.deepStrictEqual(a1, a2, `${packName} buildExam must be deterministic per token`);

    const secAOrders = new Set();
    const mcqOptionOrders = new Set();
    const mcmaOptionOrders = new Set();

    for (let i = 0; i < 20; i++) {
      const tok = `TOK${String(i).padStart(2, '0')}`;
      const items = Q.buildExam('verify-seed', tok);
      const total = items.reduce((s, it) => s + it.parts.reduce((a, p) => a + p.points, 0), 0);
      assert.strictEqual(total, 100, `${packName} variant ${tok} must total 100 pts`);

      const secA = items.filter((it) => it.section === 'A');
      const secB = items.filter((it) => it.section === 'B');
      secAOrders.add(secA.map((it) => it.id).join(','));
      assert.ok(secB.length >= 1, `${packName} should have Section B`);

      for (const it of items) {
        for (const p of it.parts) {
          if (p.kind === 'mcq') {
            assert.ok(Array.isArray(p.options) && p.options.length >= 2);
            mcqOptionOrders.add(`${it.id}:${p.options.map((o) => o.text).join('|')}`);
            const ansOpt = p.options.find((o) => o.key === p.answer);
            assert.ok(ansOpt, `${packName} ${it.id} MCQ answer key "${p.answer}" must match an option`);
            assert.strictEqual(Q.checkPart(p, p.answer), p.points);
          } else if (p.kind === 'mcma') {
            assert.ok(Array.isArray(p.options) && p.options.length >= 2);
            mcmaOptionOrders.add(`${it.id}:${p.options.map((o) => o.text).join('|')}`);
            const keys = p.answer.split(' ').filter(Boolean);
            assert.ok(keys.length >= 2, `${packName} ${it.id} MCMA should have >=2 correct keys`);
            for (const k of keys) {
              assert.ok(p.options.some((o) => o.key === k), `${packName} ${it.id} MCMA key ${k} must exist`);
            }
            assert.strictEqual(Q.checkPart(p, keys.slice().reverse().join(' ')), p.points);
          } else if (p.kind === 'tf') {
            assert.ok(Array.isArray(p.options) && p.options.length === 2);
            assert.ok(p.answer === 'B' || p.answer === 'S');
            assert.strictEqual(Q.checkPart(p, p.answer), p.points);
          }
        }
      }

      // Zero key/rubric leakage in publicItems
      const pub = Q.publicItems(items);
      assert.strictEqual(pub.length, items.length);
      for (let idx = 0; idx < pub.length; idx++) {
        const q = pub[idx];
        const src = items[idx];
        assert.strictEqual(q.passage, src.passage || null);
        assert.strictEqual(q.svg, src.svg || null);
        assert.strictEqual(q.bab, src.bab || null);
        for (let j = 0; j < q.parts.length; j++) {
          const p = q.parts[j];
          const srcP = src.parts[j];
          assert.strictEqual(p.answer, undefined, `${packName} publicItems leaked answer`);
          assert.strictEqual(p.aliases, undefined, `${packName} publicItems leaked aliases`);
          assert.strictEqual(p.rubric, undefined, `${packName} publicItems leaked rubric`);
          assert.strictEqual(p.correctIndex, undefined, `${packName} publicItems leaked correctIndex`);
          assert.strictEqual(p.correctIndices, undefined, `${packName} publicItems leaked correctIndices`);
          if (srcP.kind === 'mcq' || srcP.kind === 'mcma' || srcP.kind === 'tf') {
            assert.ok(Array.isArray(p.options) && p.options.length >= 2, `${packName} publicItems must expose options`);
          }
        }
      }
    }

    assert.ok(secAOrders.size > 3, `${packName} Section A order should vary across tokens`);
    assert.ok(mcqOptionOrders.size > 2, `${packName} MCQ options should shuffle across tokens`);
    if (Q.EXAM_SUMMARY.byKind.mcma > 0) {
      assert.ok(mcmaOptionOrders.size > 2, `${packName} MCMA options should shuffle across tokens`);
    }
  }
});

test('JSON option shuffling preserves exact scientific answer mapping across tokens', () => {
  const bio = loadExamPack('biologi-sma', ROOT);
  for (let i = 0; i < 15; i++) {
    const items = bio.buildExam('bio-check', `STD${i}`);
    const bio01 = items.find((x) => x.id === 'BIO01').parts[0];
    const ans01 = bio01.options.find((o) => o.key === bio01.answer);
    assert.ok(ans01.text.includes('Badan Golgi'), `BIO01 answer must map to Badan Golgi, got ${ans01.text}`);

    const bio04 = items.find((x) => x.id === 'BIO04').parts[0];
    const ans04Texts = bio04.answer.split(' ').map((k) => bio04.options.find((o) => o.key === k).text);
    assert.strictEqual(ans04Texts.length, 2);
    assert.ok(ans04Texts.some((t) => t.includes('tilakoid')));
    assert.ok(ans04Texts.some((t) => t.includes('RuBisCO')));
  }
});

// ---------------------------------------------------------------------------
// 4. Forensics Engine (demo-olympiad + universal MCQ/MCMA/TF packs)
// ---------------------------------------------------------------------------
test('Forensics separates clean human pacing, rapid burst + AI artifacts, and cross-variant collusion', () => {
  const demo = loadExamPack('demo-olympiad', ROOT);
  const seed = 'forensic-test';
  const examOf = (t) => demo.buildExam(seed, t);
  const exClean = examOf('CLEAN1');
  const exFast = examOf('FAST01');
  const exCopy = examOf('COPY01');

  const t0 = 1700000000000;
  const makeAns = (items, deltasSec) => {
    const j = {};
    let cur = t0;
    items.filter((it) => it.section === 'A').forEach((it, idx) => {
      cur += (deltasSec[idx] || 180) * 1000;
      j[it.parts[0].pid] = { v: it.parts[0].answer, t: cur };
    });
    return j;
  };

  // Clean student: takes 2-5 min per question across all 5 Section A questions, 0 violations, has photos
  const cleanJ = makeAns(exClean, [240, 210, 300, 190, 150]);
  // Fast AI student: finishes all 5 in 55 seconds total + LaTeX in essay
  const fastJ = makeAns(exFast, [12, 10, 14, 9, 10]);
  fastJ['E01-d'] = { v: 'Rumusnya $F(n) = 2 \\cdot \\text{popcount}(n) + L - 1$', t: t0 + 70000 };

  // Collusion student: pastes another student's distinctive E01-a answer
  let donorTok = 'CLEAN1';
  let donorExam = exClean;
  const copyE01a = exCopy.find((x) => x.id === 'E01').parts[0].answer;
  for (let k = 1; k <= 20; k++) {
    const cand = `DONOR${k}`;
    const ex = examOf(cand);
    if (ex.find((x) => x.id === 'E01').parts[0].answer !== copyE01a) {
      donorTok = cand;
      donorExam = ex;
      break;
    }
  }
  const donorE01a = donorExam.find((x) => x.id === 'E01').parts[0].answer;
  const copyJ = {
    'E01-a': { v: donorE01a, t: t0 + 180000 },
  };

  const siswaMap = {
    CLEAN1: { token: 'CLEAN1', nama: 'Clean' },
    FAST01: { token: 'FAST01', nama: 'Fast' },
    COPY01: { token: 'COPY01', nama: 'Copy' },
    [donorTok]: { token: donorTok, nama: 'Donor' },
  };
  const stateSiswa = {
    CLEAN1: { mulai: t0, pelanggaran: 0, jumlahFoto: 120, log: [], jawaban: cleanJ },
    FAST01: { mulai: t0, pelanggaran: 2, jumlahFoto: 0, log: [], jawaban: fastJ },
    COPY01: { mulai: t0, pelanggaran: 0, jumlahFoto: 100, log: [], jawaban: copyJ },
    [donorTok]: { mulai: t0, pelanggaran: 0, jumlahFoto: 100, log: [], jawaban: {} },
  };

  const res = analyzeCohort({
    siswaMap,
    stateSiswa,
    examOf,
    checkPart,
    checkPartStrict,
    kameraWajib: true,
  });

  assert.strictEqual(res.CLEAN1.risiko, 'RENDAH', `Expected RENDAH, got ${res.CLEAN1.risiko}: ${res.CLEAN1.alasan}`);
  assert.strictEqual(res.FAST01.risiko, 'KUAT', `Expected KUAT for FAST01, got ${res.FAST01.risiko}`);
  assert.ok(res.FAST01.burst, 'Expected burst detection for FAST01');
  assert.ok(res.FAST01.aiFlags.length > 0, 'Expected AI LaTeX artifact detection for FAST01');
  assert.strictEqual(res.COPY01.risiko, 'KUAT', `Expected KUAT for COPY01, got ${res.COPY01.risiko}`);
  assert.ok(res.COPY01.copyFlags.length > 0, 'Expected cross-variant copy flag for COPY01');
});

test('Forensics produces zero false AI/collusion flags on MCQ/MCMA/TF while still catching bursts & essay AI', () => {
  // Direct unit check on detectAiArtifacts for objective kinds
  assert.deepStrictEqual(detectAiArtifacts('A', false, 'mcq'), []);
  assert.deepStrictEqual(detectAiArtifacts('A C', false, 'mcma'), []);
  assert.deepStrictEqual(detectAiArtifacts('B', false, 'tf'), []);
  assert.deepStrictEqual(detectAiArtifacts('$\\frac{1}{2}$ **bold**', false, 'mcq'), []);
  assert.deepStrictEqual(detectAiArtifacts('• item', false, 'mcma'), []);
  assert.ok(detectAiArtifacts('$\\frac{1}{2}$', true, 'long').length > 0);

  const bio = loadExamPack('biologi-sma', ROOT);
  const examOf = (t) => bio.buildExam('bio-forensic', t);
  const t0 = 1700000000000;

  const buildObjAnswers = (items, deltaSec) => {
    const j = {};
    let cur = t0;
    for (const it of items) {
      for (const p of it.parts) {
        if (p.kind === 'long') continue;
        cur += deltaSec * 1000;
        j[p.pid] = { v: p.answer, t: cur };
      }
    }
    return j;
  };

  const exClean = examOf('BIO_OK');
  const exBurst = examOf('BIO_FAST');
  const cleanJ = buildObjAnswers(exClean, 75);
  cleanJ['BIO08-a'] = {
    v: 'Limpasan pupuk nitrat dan fosfat memicu ledakan alga yang menghalangi cahaya matahari lalu dekomposer aerob menghabiskan oksigen terlarut.',
    t: t0 + 900000,
  };

  const burstJ = buildObjAnswers(exBurst, 5);
  burstJ['BIO08-a'] = {
    v: '**Eutrofikasi**: • Nutrien $NO_3^-$ meningkat • Dekomposer menghabiskan DO.',
    t: t0 + 80000,
  };

  // Also test wrong MCQ/MCMA/TF answers matching another student's shuffled key -> must NOT trigger collusion
  const exWrong = examOf('BIO_WRG');
  const wrongJ = {};
  let cur = t0;
  for (const it of exWrong) {
    for (const p of it.parts) {
      if (p.kind === 'mcq' || p.kind === 'mcma' || p.kind === 'tf') {
        cur += 60000;
        const otherPart = exClean.find((x) => x.id === it.id).parts[0];
        wrongJ[p.pid] = { v: otherPart.answer, t: cur };
      }
    }
  }

  const res = analyzeCohort({
    siswaMap: {
      BIO_OK: { token: 'BIO_OK', nama: 'Clean Bio' },
      BIO_FAST: { token: 'BIO_FAST', nama: 'Fast Bio' },
      BIO_WRG: { token: 'BIO_WRG', nama: 'Wrong Obj' },
    },
    stateSiswa: {
      BIO_OK: { mulai: t0, pelanggaran: 0, jumlahFoto: 30, log: [], jawaban: cleanJ },
      BIO_FAST: { mulai: t0, pelanggaran: 0, jumlahFoto: 30, log: [], jawaban: burstJ },
      BIO_WRG: { mulai: t0, pelanggaran: 0, jumlahFoto: 30, log: [], jawaban: wrongJ },
    },
    examOf,
    checkPart,
    checkPartStrict,
    kameraWajib: true,
  });

  assert.strictEqual(res.BIO_OK.risiko, 'RENDAH', `Expected RENDAH for BIO_OK, got ${res.BIO_OK.risiko}: ${res.BIO_OK.alasan}`);
  assert.strictEqual(res.BIO_OK.aiFlags.length, 0);
  assert.strictEqual(res.BIO_OK.copyFlags.length, 0);

  assert.strictEqual(res.BIO_WRG.copyFlags.length, 0, 'Objective letter answers must never trigger false collusion');
  assert.strictEqual(res.BIO_WRG.aiFlags.length, 0, 'Objective letter answers must never trigger AI artifacts');

  assert.strictEqual(res.BIO_FAST.risiko, 'KUAT', `Expected KUAT for BIO_FAST, got ${res.BIO_FAST.risiko}`);
  assert.ok(res.BIO_FAST.burst, 'Expected burst detection on rapid objective answers');
  assert.ok(res.BIO_FAST.aiFlags.length > 0, 'Expected AI flag on essay BIO08-a');
  assert.ok(res.BIO_FAST.aiFlags.every((f) => f.includes('BIO08-a')), `AI flags should only come from essay, got ${res.BIO_FAST.aiFlags}`);
});

// ---------------------------------------------------------------------------
// 5. Server Integration (isolated temp dirs for all 3 exam packs)
// ---------------------------------------------------------------------------
function runServerPackSmoke(packName) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `olympic-cbt-${packName}-`));
  try {
    const dataDir = path.join(tmpDir, 'data');
    const cfgFile = path.join(tmpDir, 'config.json');
    const siswaFile = path.join(tmpDir, 'siswa.csv');

    fs.writeFileSync(cfgFile, JSON.stringify({
      judul: `Smoke Test ${packName}`,
      examPack: packName,
      durasiMenit: 60,
      port: 0,
      passwordGuru: 'test-guru-pw',
      pinPengawas: '1234',
      seedUjian: 'smoke-seed-2026',
      wajibSEB: false,
      kamera: false,
      daftarMandiri: false,
    }, null, 2));
    fs.writeFileSync(siswaFile, 'token,nama,asal_sekolah\nTEST01,Peserta Uji,Sekolah Demo\n');

    const probeScript = `
      'use strict';
      const assert = require('assert');
      const http = require('http');
      const { server, Q, CFG } = require(${JSON.stringify(path.join(ROOT, 'server.js'))});
      assert.strictEqual(CFG.examPack, ${JSON.stringify(packName)});
      assert.strictEqual(Q.TOTAL_POINTS, 100);

      function req(port, method, urlPath, body, headers = {}) {
        return new Promise((resolve, reject) => {
          const payload = body != null ? (typeof body === 'string' ? body : JSON.stringify(body)) : null;
          const hdrs = { ...headers };
          if (payload != null) {
            hdrs['Content-Type'] = hdrs['Content-Type'] || 'application/json';
            hdrs['Content-Length'] = Buffer.byteLength(payload);
          }
          const r = http.request({ hostname: '127.0.0.1', port, path: urlPath, method, headers: hdrs }, (res) => {
            let data = '';
            res.on('data', (c) => { data += c; });
            res.on('end', () => resolve({
              status: res.statusCode,
              headers: res.headers,
              text: data,
              json: () => JSON.parse(data),
            }));
          });
          r.on('error', reject);
          if (payload != null) r.write(payload);
          r.end();
        });
      }

      server.listen(0, '127.0.0.1', async () => {
        try {
          const { port } = server.address();

          // 1. Public /api/info
          const infoRes = await req(port, 'GET', '/api/info');
          assert.strictEqual(infoRes.status, 200);
          const info = infoRes.json();
          assert.strictEqual(info.ringkasanSoal.totalPoin, 100);
          assert.ok(info.ringkasanSoal.byKind);

          // 2. Teacher login & overview
          const gLogin = await req(port, 'POST', '/api/guru/login', { password: 'test-guru-pw' });
          assert.strictEqual(gLogin.status, 200);
          const setCookie = gLogin.headers['set-cookie'];
          const cookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie).split(';')[0];

          const ovRes = await req(port, 'GET', '/api/guru/overview', null, { Cookie: cookie });
          assert.strictEqual(ovRes.status, 200);
          const ov = ovRes.json();
          assert.strictEqual(ov.examPack, ${JSON.stringify(packName)});
          assert.strictEqual(ov.totalPoin, 100);
          assert.ok(Array.isArray(ov.examPacks) && ov.examPacks.length >= 3);

          // 3. Open exam
          const openRes = await req(port, 'POST', '/api/guru/ujian', { aksi: 'mulai' }, { Cookie: cookie });
          assert.strictEqual(openRes.status, 200);

          // 4. Student login & start exam
          const sLogin = await req(port, 'POST', '/api/login', { token: 'TEST01' });
          assert.strictEqual(sLogin.status, 200);
          const sAuth = sLogin.json();

          const mulaiRes = await req(port, 'POST', '/api/mulai', {}, { 'X-Sesi': sAuth.sesi });
          assert.strictEqual(mulaiRes.status, 200);
          const mulai = mulaiRes.json();
          assert.ok(Array.isArray(mulai.soal) && mulai.soal.length >= 6);
          for (const it of mulai.soal) {
            for (const p of it.parts) {
              assert.strictEqual(p.answer, undefined, 'API /api/mulai must not leak answer');
              assert.strictEqual(p.aliases, undefined, 'API /api/mulai must not leak aliases');
              assert.strictEqual(p.rubric, undefined, 'API /api/mulai must not leak rubric');
            }
          }

          // 5. Submit all auto-graded answers (with reversed MCMA and first alias when available)
          const fullItems = Q.buildExam(CFG.seedUjian, 'TEST01');
          const jawaban = {};
          let expectedAuto = 0;
          for (const it of fullItems) {
            for (const p of it.parts) {
              if (p.kind === 'long') {
                jawaban[p.pid] = 'Jawaban uraian terstruktur.';
              } else {
                expectedAuto += p.points;
                if (p.kind === 'mcma') {
                  jawaban[p.pid] = p.answer.split(' ').reverse().join(', ');
                } else if (p.kind === 'short' && Array.isArray(p.aliases) && p.aliases.length) {
                  jawaban[p.pid] = p.aliases[0];
                } else {
                  jawaban[p.pid] = p.answer;
                }
              }
            }
          }
          const syncRes = await req(port, 'POST', '/api/sync', { jawaban }, { 'X-Sesi': sAuth.sesi });
          assert.strictEqual(syncRes.status, 200);

          // 6. Verify teacher detail & grading & print sheet
          const detRes = await req(port, 'GET', '/api/guru/detail?token=TEST01', null, { Cookie: cookie });
          assert.strictEqual(detRes.status, 200);
          const det = detRes.json();
          assert.strictEqual(det.nilai.auto, expectedAuto, 'Auto-graded total must equal full auto points');
          assert.strictEqual(det.nilai.maxAuto, expectedAuto);

          const cetakRes = await req(port, 'GET', '/guru/cetak?token=TEST01&kunci=1', null, { Cookie: cookie });
          assert.strictEqual(cetakRes.status, 200);
          assert.ok(cetakRes.text.includes('TEST01') && cetakRes.text.includes('Kunci:'));
          assert.ok(!cetakRes.text.includes('**'), 'renderCetak must render markdown bold cleanly');

          server.close(() => process.exit(0));
        } catch (err) {
          console.error(err);
          server.close(() => process.exit(1));
        }
      });
    `;

    execFileSync(process.execPath, ['-e', probeScript], {
      cwd: ROOT,
      env: {
        ...process.env,
        OLYMPIC_DATA_DIR: dataDir,
        OLYMPIC_CONFIG: cfgFile,
        OLYMPIC_SISWA_FILE: siswaFile,
      },
      stdio: 'pipe',
      timeout: 15000,
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

for (const pack of ['biologi-sma', 'sains-umum', 'demo-olympiad']) {
  test(`Server boots cleanly and grades full flow for examPack "${pack}" in isolated temp dir`, () => {
    runServerPackSmoke(pack);
  });
}

console.log(`\nAll ${passed} tests passed!`);
