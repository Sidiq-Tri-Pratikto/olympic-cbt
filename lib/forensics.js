'use strict';

const { normalize } = require('./grading');

/**
 * Automated anti-cheating forensic analyzer for Olympic CBT.
 * Evaluates four independent evidence dimensions:
 *   1. Per-question solving speed vs realistic human minimum floor (minSeconds)
 *   2. Rapid bursts (>=3 correct answers in a 5-minute window under floor)
 *   3. Cross-student variant collusion (a student's wrong answer equals another student's key)
 *   4. AI / copy-paste artifacts (raw LaTeX, bullet lists, cut-off sentences) + security logs
 */
const OBJECTIVE_KINDS = new Set(['mcq', 'mcma', 'tf']);

function defaultMinSeconds(kind) {
  if (kind === 'tf' || kind === 'mcq') return 15;
  if (kind === 'mcma') return 20;
  if (kind === 'long') return 120;
  return 45;
}

function detectAiArtifacts(text, isLong, kind) {
  if (OBJECTIVE_KINDS.has(kind)) return [];
  const s = String(text || '').trim();
  if (!s) return [];
  const hits = [];
  if (/\$[^$\n]{3,}\$|\\(?:frac|binom|lfloor|rfloor|cdot|times|leq|geq|log_)/.test(s)) {
    hits.push('sintaks LaTeX mentah');
  }
  if (!isLong && s.length >= 24 && /^(?:kode ini|hasil akhir|keluaran dari program|jawaban(?:nya)? adalah|jadi,?\s)/i.test(s)) {
    hits.push('kalimat penjelasan AI di kotak isian singkat');
  }
  if (/[•●▪]|^\s*\*\*[^*]+\*\*/m.test(s)) {
    hits.push('format bullet/markdown AI');
  }
  if (/\bdisjoint\s+cycles?\b|\bfloor\s*\(\s*long/i.test(s)) {
    hits.push('istilah/artefak transkripsi AI');
  }
  return hits;
}

function analyzeCohort({ siswaMap, stateSiswa, examOf, checkPart, checkPartStrict, kameraWajib }) {
  const tokens = Object.keys(siswaMap).filter((t) => stateSiswa[t] && stateSiswa[t].mulai);

  // Build index of distinctive answer keys per question ID across all active students
  // Used to detect when Student A copies Student B's variant answer!
  const keysByPid = {};
  for (const tok of tokens) {
    const items = examOf(tok);
    for (const it of items) {
      for (const p of it.parts) {
        if (p.kind !== 'short') continue;
        const normK = normalize(p.answer, p.format);
        // Only index sufficiently distinctive keys (multi-value or >=4 chars) to avoid accidental numeric collisions
        if (normK.length < 4 && !normK.includes(' ')) continue;
        if (!keysByPid[p.pid]) keysByPid[p.pid] = new Map();
        if (!keysByPid[p.pid].has(normK)) keysByPid[p.pid].set(normK, []);
        keysByPid[p.pid].get(normK).push(tok);
      }
    }
  }

  const results = {};
  for (const tok of tokens) {
    const s = stateSiswa[tok];
    const items = examOf(tok);
    const partMap = {};
    items.forEach((it) => it.parts.forEach((p) => { partMap[p.pid] = { it, p }; }));

    const evs = Object.entries(s.jawaban || {})
      .filter(([, o]) => o && o.t && String(o.v || '').trim() !== '')
      .map(([pid, o]) => ({ pid, t: o.t, v: String(o.v) }))
      .sort((a, b) => a.t - b.t);

    let prev = s.mulai;
    const timeline = [];
    const okShorts = [];
    let fastCount = 0;
    let extremeCount = 0;
    let shortOkCount = 0;
    let totalShortDt = 0;
    let totalShortFloor = 0;
    const aiFlags = new Set();
    const copyFlags = [];

    for (const e of evs) {
      const dt = Math.max(0, Math.round((e.t - prev) / 1000));
      prev = e.t;
      const info = partMap[e.pid];
      if (!info) continue;
      const { it, p } = info;
      const tMin = Number(((e.t - s.mulai) / 60000).toFixed(1));
      const isLong = p.kind === 'long';

      if (!OBJECTIVE_KINDS.has(p.kind)) {
        for (const hit of detectAiArtifacts(e.v, isLong, p.kind)) {
          aiFlags.add(`${hit} (${p.pid})`);
        }
      }

      if (isLong) {
        timeline.push({ pid: p.pid, id: it.id, no: it.no, tMin, dt, kind: 'long', len: e.v.length });
        continue;
      }

      const ok = (checkPart(p, e.v) || 0) > 0;
      const strictOk = (checkPartStrict(p, e.v) || 0) > 0;
      const floor = Number(p.minSeconds || it.minSeconds || defaultMinSeconds(p.kind));
      const fast = ok && dt < floor;
      const extreme = ok && dt < floor * 0.5;

      if (ok) {
        shortOkCount++;
        totalShortDt += dt;
        totalShortFloor += floor;
        if (fast) fastCount++;
        if (extreme) extremeCount++;
        okShorts.push({ pid: p.pid, id: it.id, no: it.no, tMin, dt, floor, fast, extreme });
      } else if (p.kind === 'short') {
        // Check if wrong answer matches another student's distinctive key for the same part
        const normA = normalize(e.v, p.format);
        const normOwn = normalize(p.answer, p.format);
        if (normA && normA !== normOwn && keysByPid[p.pid] && keysByPid[p.pid].has(normA)) {
          const owners = keysByPid[p.pid].get(normA).filter((o) => o !== tok);
          if (owners.length > 0 && owners.length <= 3) {
            copyFlags.push(`${p.pid} cocok kunci ${owners.join('/')}`);
          }
        }
      }

      timeline.push({ pid: p.pid, id: it.id, no: it.no, tMin, dt, kind: p.kind, ok, strictOk, floor, fast, extreme });
    }

    // Sliding 5-minute window burst detection (among correct fast short answers)
    let bestBurst = null;
    for (let i = 0; i < okShorts.length; i++) {
      const win = okShorts.filter((x) => x.tMin >= okShorts[i].tMin && x.tMin <= okShorts[i].tMin + 5.0);
      const fastInWin = win.filter((x) => x.fast).length;
      if (win.length >= 3 && fastInWin >= 2) {
        if (!bestBurst || fastInWin > bestBurst.fastCount || (fastInWin === bestBurst.fastCount && win.length > bestBurst.count)) {
          bestBurst = {
            count: win.length,
            fastCount: fastInWin,
            spanMin: Number((win[win.length - 1].tMin - win[0].tMin).toFixed(1)),
            startMin: win[0].tMin,
            endMin: win[win.length - 1].tMin,
            ids: win.map((x) => `${x.pid}:${x.dt}s`),
          };
        }
      }
    }

    const pel = s.pelanggaran || 0;
    const putus = (s.log || []).filter((l) => l.jenis === 'PUTUS KONEKSI').length;
    const pintasan = (s.log || []).filter((l) => l.jenis === 'PINTASAN DIBLOKIR' || l.jenis === 'TEMPEL DIBLOKIR').length;
    const tanpaKamera = !!kameraWajib && !(s.jumlahFoto > 0);

    // Weighted risk scoring
    let skorRisiko = 0;
    const alasan = [];

    if (copyFlags.length > 0) {
      skorRisiko += 60;
      alasan.push(`Kolusi varian: ${copyFlags.slice(0, 2).join('; ')}`);
    }
    if (aiFlags.size > 0) {
      skorRisiko += 35 + Math.min(25, (aiFlags.size - 1) * 15);
      alasan.push(`Artefak AI: ${[...aiFlags].slice(0, 2).join('; ')}`);
    }
    if (extremeCount >= 2) {
      skorRisiko += 35 + (extremeCount - 2) * 10;
      alasan.push(`${extremeCount} jawaban benar <50% batas waktu manusia`);
    } else if (extremeCount === 1) {
      skorRisiko += 15;
      alasan.push(`1 jawaban benar <50% batas waktu manusia`);
    }
    if (bestBurst) {
      skorRisiko += bestBurst.fastCount >= 3 ? 35 : 20;
      alasan.push(`Burst ${bestBurst.count} soal (${bestBurst.fastCount} cepat) dlm ${bestBurst.spanMin} mnt (+${bestBurst.startMin}..+${bestBurst.endMin}m)`);
    }
    if (shortOkCount >= 3 && totalShortDt < totalShortFloor) {
      skorRisiko += 25;
      alasan.push(`Total waktu isian benar (${(totalShortDt / 60).toFixed(1)} mnt) di bawah batas minimum (${(totalShortFloor / 60).toFixed(1)} mnt)`);
    }
    if (pel >= 2) {
      skorRisiko += 35;
      alasan.push(`${pel}× pelanggaran serius`);
    } else if (pel === 1) {
      skorRisiko += 15;
      alasan.push(`1× pelanggaran serius`);
    }
    if (putus >= 4) {
      skorRisiko += 20;
      alasan.push(`${putus}× putus koneksi`);
    }
    if (pintasan >= 2) {
      skorRisiko += 15;
      alasan.push(`${pintasan}× pintasan/tempel diblokir`);
    }
    if (tanpaKamera) {
      skorRisiko += 15;
      alasan.push('Tanpa foto kamera (0 foto)');
    }

    const risiko = skorRisiko >= 50 ? 'KUAT' : skorRisiko >= 20 ? 'SEDANG' : 'RENDAH';
    results[tok] = {
      token: tok,
      risiko,
      skorRisiko,
      alasan,
      fastCount,
      extremeCount,
      shortOkCount,
      totalShortDt,
      totalShortFloor,
      burst: bestBurst,
      copyFlags,
      aiFlags: [...aiFlags],
      pelanggaran: pel,
      putusKoneksi: putus,
      tanpaKamera,
      timeline,
    };
  }

  return results;
}

module.exports = { analyzeCohort, detectAiArtifacts };
