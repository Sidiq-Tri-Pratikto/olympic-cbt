'use strict';
const assert = require('assert');
const { makeRng, popcount, bitlen, comb, gcd, lcm } = require('../lib/rng');
const { checkPart, checkPartStrict } = require('../lib/grading');
const { analyzeCohort } = require('../lib/forensics');
const demo = require('../exams/demo-olympiad/questions');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log('Running Olympic CBT test suite...\n');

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

test('Grading supports strict and format-tolerant matching without false positives', () => {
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
});

test('Demo exam builds 20 unique valid variants totaling 100 pts and strips keys in publicItems', () => {
  assert.strictEqual(demo.TOTAL_POINTS, 100);
  const seenAnswers = new Set();
  for (let i = 0; i < 20; i++) {
    const items = demo.buildExam('test-seed', `TOK${i}`);
    const total = items.reduce((s, it) => s + it.parts.reduce((a, p) => a + p.points, 0), 0);
    assert.strictEqual(total, 100);
    seenAnswers.add(items.find((x) => x.id === 'Q01').parts[0].answer);
    const pub = demo.publicItems(items);
    for (const q of pub) {
      for (const p of q.parts) {
        assert.strictEqual(p.answer, undefined, 'publicItems must never expose answer keys');
        assert.strictEqual(p.rubric, undefined, 'publicItems must never expose rubrics');
      }
    }
  }
  assert.ok(seenAnswers.size > 5, 'variants should produce diverse answers');
});

test('Forensics separates clean human pacing, rapid burst + AI artifacts, and cross-variant collusion', () => {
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
      cur += deltasSec[idx] * 1000;
      j[it.parts[0].pid] = { v: it.parts[0].answer, t: cur };
    });
    return j;
  };

  // Clean student: takes 3-5 min per question, 0 violations, has photos
  const cleanJ = makeAns(exClean, [240, 210, 300, 190]);
  // Fast AI student: finishes all 4 in 45 seconds total + LaTeX in essay
  const fastJ = makeAns(exFast, [12, 10, 14, 9]);
  fastJ['E01-d'] = { v: 'Rumusnya $F(n) = 2 \\cdot \\text{popcount}(n) + L - 1$', t: t0 + 60000 };
  // Collusion student: pastes CLEAN1's distinctive E01-a answer (force a differing E01-a by picking a different token if needed)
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

console.log(`\nAll ${passed} tests passed!`);
