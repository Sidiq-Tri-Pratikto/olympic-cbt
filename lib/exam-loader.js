'use strict';

/**
 * Universal Exam Pack Loader for Olympic CBT.
 * Supports BOTH:
 *   - Programmatic exam packs: exams/<pack>/questions.js
 *   - Declarative JSON exam packs: exams/<pack>/exam.json
 */
const fs = require('fs');
const path = require('path');
const { makeRng } = require('./rng');
const {
  isAutoGradedKind,
  normalize,
  normalizeTf,
  normalizeMcma,
  checkPart,
  checkPartStrict,
} = require('./grading');

const DEFAULT_ROOT = path.resolve(__dirname, '..');
const DEFAULT_TF_OPTIONS = [
  { key: 'B', text: 'Benar' },
  { key: 'S', text: 'Salah' },
];

function optionKey(idx) {
  return idx < 26 ? String.fromCharCode(65 + idx) : `O${idx + 1}`;
}

function publicItems(items) {
  return items.map((it) => ({
    no: it.no,
    id: it.id,
    bab: it.bab || null,
    section: it.section,
    intro: it.intro,
    passage: it.passage || null,
    code: it.code || null,
    visual: it.visual || null,
    svg: it.svg || null,
    parts: it.parts.map((p) => {
      const out = {
        pid: p.pid,
        key: p.key,
        kind: p.kind,
        prompt: p.prompt || null,
        points: p.points,
        format: p.format || null,
      };
      if (Array.isArray(p.options)) {
        out.options = p.options.map((o) => ({ key: o.key, text: o.text }));
      }
      return out;
    }),
  }));
}

function safePublicItems(items, customFn) {
  if (typeof customFn !== 'function') return publicItems(items);
  const res = customFn(items);
  return res.map((pubIt, idx) => {
    const srcIt = items[idx] || {};
    return {
      ...pubIt,
      bab: pubIt.bab !== undefined ? pubIt.bab : (srcIt.bab || null),
      passage: pubIt.passage !== undefined ? pubIt.passage : (srcIt.passage || null),
      code: pubIt.code !== undefined ? pubIt.code : (srcIt.code || null),
      visual: pubIt.visual !== undefined ? pubIt.visual : (srcIt.visual || null),
      svg: pubIt.svg !== undefined ? pubIt.svg : (srcIt.svg || null),
      parts: (pubIt.parts || []).map((pubP, j) => {
        const srcP = (srcIt.parts || [])[j] || {};
        const p = { ...pubP };
        delete p.answer;
        delete p.aliases;
        delete p.rubric;
        delete p.correctIndex;
        delete p.correctIndices;
        if (p.options === undefined && Array.isArray(srcP.options)) {
          p.options = srcP.options.map((o) => ({ key: o.key, text: o.text }));
        } else if (Array.isArray(p.options)) {
          p.options = p.options.map((o) => ({ key: o.key, text: o.text }));
        }
        return p;
      }),
    };
  });
}

function computeExamSummary(items) {
  const byKind = { mcq: 0, mcma: 0, tf: 0, short: 0, long: 0 };
  let totalPoin = 0;
  let jumlahA = 0;
  let poinA = 0;
  let jumlahB = 0;
  let poinB = 0;
  let poinBOtomatis = 0;
  let poinBManual = 0;

  for (const q of items) {
    const qPts = q.parts.reduce((a, p) => a + Number(p.points || 0), 0);
    totalPoin += qPts;
    if (q.section === 'A') {
      jumlahA++;
      poinA += qPts;
    } else {
      jumlahB++;
      poinB += qPts;
    }
    for (const p of q.parts) {
      const pts = Number(p.points || 0);
      if (Object.prototype.hasOwnProperty.call(byKind, p.kind)) {
        byKind[p.kind]++;
      }
      if (q.section === 'B') {
        if (isAutoGradedKind(p.kind)) poinBOtomatis += pts;
        else poinBManual += pts;
      }
    }
  }

  return {
    totalPoin,
    jumlahA,
    poinA,
    jumlahB,
    poinB,
    poinBOtomatis,
    poinBManual,
    byKind,
  };
}

function normalizeRawOptions(rawOpts) {
  if (!Array.isArray(rawOpts)) return [];
  return rawOpts.map((opt, idx) => {
    if (typeof opt === 'string') {
      return { origKey: optionKey(idx), text: opt, origIdx: idx };
    }
    return {
      origKey: String(opt && opt.key != null ? opt.key : optionKey(idx)).trim().toUpperCase(),
      text: String(opt && opt.text != null ? opt.text : ''),
      origIdx: idx,
    };
  });
}

function buildJsonPart(rawPart, rItem, itemId, partIdx, totalParts) {
  const kind = String(rawPart.kind || 'short').trim().toLowerCase();
  const points = Number(rawPart.points || 0);
  const explicitKey = rawPart.key != null && String(rawPart.key).trim() !== '' ? String(rawPart.key).trim() : null;
  let pid;
  let key;
  if (explicitKey) {
    key = explicitKey;
    pid = `${itemId}-${key}`;
  } else if (totalParts > 1) {
    key = String.fromCharCode(97 + partIdx);
    pid = `${itemId}-${key}`;
  } else {
    key = String(partIdx);
    pid = itemId;
  }

  const out = {
    pid,
    key,
    kind,
    prompt: rawPart.prompt || null,
    points,
    format: rawPart.format || null,
  };
  if (rawPart.minSeconds != null) {
    out.minSeconds = Number(rawPart.minSeconds);
  }

  if (kind === 'mcq') {
    const entries = normalizeRawOptions(rawPart.options);
    let hasCorrect = false;
    if (typeof rawPart.correctIndex === 'number') {
      entries.forEach((e) => {
        e.isCorrect = e.origIdx === rawPart.correctIndex;
        if (e.isCorrect) hasCorrect = true;
      });
    } else if (rawPart.answer != null) {
      const ansKey = String(rawPart.answer).trim().toUpperCase();
      entries.forEach((e) => {
        e.isCorrect = e.origKey === ansKey;
        if (e.isCorrect) hasCorrect = true;
      });
      if (!hasCorrect) {
        entries.forEach((e) => {
          e.isCorrect = e.text.trim().toUpperCase() === ansKey;
          if (e.isCorrect) hasCorrect = true;
        });
      }
    }
    const doShuffle = rawPart.shuffleOptions !== false;
    const ordered = doShuffle ? rItem.shuffle(entries) : entries.slice();
    out.options = ordered.map((e, i) => ({
      key: doShuffle ? optionKey(i) : (e.origKey || optionKey(i)),
      text: e.text,
    }));
    const correctIdx = ordered.findIndex((e) => e.isCorrect);
    out.answer = correctIdx >= 0 ? out.options[correctIdx].key : (rawPart.answer != null ? String(rawPart.answer).trim().toUpperCase() : '');
  } else if (kind === 'mcma') {
    const entries = normalizeRawOptions(rawPart.options);
    if (Array.isArray(rawPart.correctIndices)) {
      const idxSet = new Set(rawPart.correctIndices.map(Number));
      entries.forEach((e) => { e.isCorrect = idxSet.has(e.origIdx); });
    } else if (rawPart.answer != null) {
      const keySet = new Set(normalizeMcma(rawPart.answer).split(' ').filter(Boolean));
      entries.forEach((e) => { e.isCorrect = keySet.has(e.origKey); });
    } else {
      entries.forEach((e) => { e.isCorrect = false; });
    }
    const doShuffle = rawPart.shuffleOptions !== false;
    const ordered = doShuffle ? rItem.shuffle(entries) : entries.slice();
    out.options = ordered.map((e, i) => ({
      key: doShuffle ? optionKey(i) : (e.origKey || optionKey(i)),
      text: e.text,
    }));
    const correctKeys = [];
    ordered.forEach((e, i) => {
      if (e.isCorrect) correctKeys.push(out.options[i].key);
    });
    out.answer = correctKeys.sort().join(' ');
  } else if (kind === 'tf') {
    if (Array.isArray(rawPart.options) && rawPart.options.length > 0) {
      out.options = rawPart.options.map((opt, idx) => {
        const defKey = idx === 0 ? 'B' : idx === 1 ? 'S' : optionKey(idx);
        if (typeof opt === 'string') return { key: defKey, text: opt };
        return {
          key: String(opt && opt.key != null ? opt.key : defKey).trim().toUpperCase(),
          text: String(opt && opt.text != null ? opt.text : ''),
        };
      });
    } else {
      out.options = DEFAULT_TF_OPTIONS.map((o) => ({ ...o }));
    }
    if (typeof rawPart.correctIndex === 'number' && out.options[rawPart.correctIndex]) {
      out.answer = out.options[rawPart.correctIndex].key;
    } else {
      out.answer = normalizeTf(rawPart.answer);
    }
  } else if (kind === 'short') {
    out.answer = String(rawPart.answer == null ? '' : rawPart.answer);
    if (Array.isArray(rawPart.aliases) && rawPart.aliases.length > 0) {
      out.aliases = rawPart.aliases.map((x) => String(x)).filter((x) => x.trim() !== '');
    }
  } else if (kind === 'long') {
    out.rubric = Array.isArray(rawPart.rubric) ? rawPart.rubric.slice() : null;
  }

  return out;
}

function buildJsonExamPack(packName, spec) {
  if (!spec || !Array.isArray(spec.items)) {
    throw new Error(`exam.json pada paket "${packName}" tidak valid: properti "items" (array) wajib ada.`);
  }
  const shuffleA = !(spec.shuffleSections && spec.shuffleSections.A === false);
  const shuffleB = !!(spec.shuffleSections && spec.shuffleSections.B === true);
  const meta = {
    title: spec.title || packName,
    subject: spec.subject || '',
    description: spec.description || '',
  };

  function buildExam(examSeed, token) {
    const r = makeRng(`${examSeed}|${token}`);
    const secA = spec.items.filter((q) => String(q.section || 'A').toUpperCase() === 'A');
    const secB = spec.items.filter((q) => String(q.section || 'A').toUpperCase() !== 'A');
    const ordered = (shuffleA ? r.shuffle(secA) : secA.slice()).concat(
      shuffleB ? r.shuffle(secB) : secB.slice()
    );

    return ordered.map((q, idx) => {
      const id = String(q.id || `Q${String(idx + 1).padStart(2, '0')}`);
      const rItem = makeRng(`${examSeed}|${token}|${id}`);
      const rawParts = Array.isArray(q.parts) ? q.parts : [];
      const parts = rawParts.map((p, j) => buildJsonPart(p, rItem, id, j, rawParts.length));
      const item = {
        no: idx + 1,
        id,
        bab: q.bab || '',
        topik: q.topik || '',
        section: String(q.section || 'A').toUpperCase() === 'B' ? 'B' : 'A',
        intro: String(q.intro || ''),
        passage: q.passage || null,
        code: q.code || null,
        visual: q.visual || null,
        svg: q.svg || null,
        pembahasan: q.pembahasan || '',
        keyNotes: q.keyNotes || null,
        parts,
      };
      if (q.minSeconds != null) {
        item.minSeconds = Number(q.minSeconds);
      }
      return item;
    });
  }

  const sampleItems = buildExam('preview', 'preview');
  const EXAM_SUMMARY = computeExamSummary(sampleItems);
  const TOTAL_POINTS = EXAM_SUMMARY.totalPoin;

  return {
    name: packName,
    format: 'json',
    meta,
    buildExam,
    publicItems,
    checkPart,
    checkPartStrict,
    normalize,
    TOTAL_POINTS,
    EXAM_SUMMARY,
  };
}

function extractJsMeta(mod, fallbackName) {
  const m = (mod && mod.META) || {};
  return {
    title: m.title || (mod && mod.title) || fallbackName,
    subject: m.subject || (mod && mod.subject) || '',
    description: m.description || (mod && mod.description) || '',
  };
}

function loadExamPack(packName, rootDir = DEFAULT_ROOT) {
  const safe = String(packName || 'demo-olympiad').replace(/[^a-zA-Z0-9_-]/g, '');
  const packDir = path.join(rootDir, 'exams', safe);
  const jsPath = path.join(packDir, 'questions.js');
  const jsonPath = path.join(packDir, 'exam.json');

  if (fs.existsSync(jsPath)) {
    const mod = require(jsPath);
    const sampleItems = mod.buildExam('preview', 'preview');
    const summary = computeExamSummary(sampleItems);
    return {
      ...mod,
      name: safe,
      format: 'js',
      meta: extractJsMeta(mod, safe),
      buildExam: mod.buildExam,
      publicItems: (items) => safePublicItems(items, mod.publicItems),
      checkPart: mod.checkPart || checkPart,
      checkPartStrict: mod.checkPartStrict || checkPartStrict,
      normalize: mod.normalize || normalize,
      TOTAL_POINTS: typeof mod.TOTAL_POINTS === 'number' ? mod.TOTAL_POINTS : summary.totalPoin,
      EXAM_SUMMARY: summary,
    };
  }

  if (fs.existsSync(jsonPath)) {
    const spec = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    return buildJsonExamPack(safe, spec);
  }

  throw new Error(`Paket soal "${safe}" tidak ditemukan (tidak ada questions.js atau exam.json di ${packDir})`);
}

function listExamPacks(rootDir = DEFAULT_ROOT) {
  const examsDir = path.join(rootDir, 'exams');
  if (!fs.existsSync(examsDir)) return [];
  const entries = fs.readdirSync(examsDir, { withFileTypes: true });
  const packs = [];
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const name = ent.name;
    const packDir = path.join(examsDir, name);
    const jsPath = path.join(packDir, 'questions.js');
    const jsonPath = path.join(packDir, 'exam.json');
    if (fs.existsSync(jsPath)) {
      let meta = { title: name, subject: '', description: '' };
      try {
        meta = extractJsMeta(require(jsPath), name);
      } catch (_) { /* abaikan metadata jika gagal load */ }
      packs.push({ name, format: 'js', ...meta });
    } else if (fs.existsSync(jsonPath)) {
      let title = name;
      let subject = '';
      let description = '';
      try {
        const spec = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
        title = spec.title || title;
        subject = spec.subject || '';
        description = spec.description || '';
      } catch (_) { /* abaikan metadata jika JSON rusak */ }
      packs.push({ name, format: 'json', title, subject, description });
    }
  }
  return packs.sort((a, b) => a.name.localeCompare(b.name));
}

module.exports = {
  loadExamPack,
  listExamPacks,
  publicItems,
  computeExamSummary,
};
