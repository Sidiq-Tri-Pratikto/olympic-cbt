'use strict';

/**
 * Normalization and grading helpers for universal question types:
 *   - 'mcq'   : single-choice multiple choice (letter key e.g. 'B')
 *   - 'mcma'  : multi-select multiple choice (order-independent sorted letter set e.g. 'A C')
 *   - 'tf'    : Benar/Salah ('B' or 'S', also accepts Benar/Salah/True/False)
 *   - 'short' : short answer with optional aliases[] and format-tolerant matching
 *   - 'long'  : rubric-graded essay (returns null for auto-grading)
 */
const AUTO_GRADED_KINDS = new Set(['mcq', 'mcma', 'tf', 'short']);

function isAutoGradedKind(kind) {
  return AUTO_GRADED_KINDS.has(kind);
}

function normalize(s, format) {
  let t = String(s == null ? '' : s).trim().toUpperCase().replace(/[.;]+$/, '');
  if (format === 'deret') t = t.replace(/[,;]/g, ' ');
  t = t.replace(/\s+/g, ' ');
  return t;
}

function normalizeTf(s) {
  if (typeof s === 'boolean') return s ? 'B' : 'S';
  const t = normalize(s);
  if (t === 'B' || t === 'BENAR' || t === 'T' || t === 'TRUE') return 'B';
  if (t === 'S' || t === 'SALAH' || t === 'F' || t === 'FALSE') return 'S';
  return t;
}

function normalizeMcma(s) {
  if (Array.isArray(s)) s = s.join(' ');
  const raw = String(s == null ? '' : s).trim().toUpperCase().replace(/[.;]+$/, '');
  if (!raw) return '';
  let parts = raw.split(/[\s,;]+/).filter(Boolean);
  if (parts.length === 1 && /^[A-Z]{2,}$/.test(parts[0])) {
    parts = parts[0].split('');
  }
  return Array.from(new Set(parts)).sort().join(' ');
}

function normalizeMcq(s) {
  return String(s == null ? '' : s)
    .trim()
    .toUpperCase()
    .replace(/^[(\[]\s*/, '')
    .replace(/\s*[)\].;:]+$/, '')
    .trim();
}

function acceptedShortKeys(part) {
  const keys = [];
  if (part.answer != null && String(part.answer).trim() !== '') {
    keys.push(String(part.answer));
  }
  if (Array.isArray(part.aliases)) {
    for (const al of part.aliases) {
      if (al != null && String(al).trim() !== '') keys.push(String(al));
    }
  }
  return keys;
}

function checkPartStrict(part, answer) {
  if (!part || !isAutoGradedKind(part.kind)) return null;
  const raw = String(answer == null ? '' : answer).trim();
  if (!raw) return 0;

  if (part.kind === 'mcq') {
    const a = normalize(raw);
    const k = normalize(part.answer);
    if (!a || !k) return 0;
    return a === k ? part.points : 0;
  }

  if (part.kind === 'tf') {
    const a = normalizeTf(raw);
    const k = normalizeTf(part.answer);
    if (!a || !k) return 0;
    return a === k ? part.points : 0;
  }

  if (part.kind === 'mcma') {
    const a = normalizeMcma(raw);
    const k = normalizeMcma(part.answer);
    if (!a || !k) return 0;
    return a === k ? part.points : 0;
  }

  // kind === 'short'
  const a = normalize(raw, part.format);
  if (!a) return 0;
  for (const key of acceptedShortKeys(part)) {
    const k = normalize(key, part.format);
    if (!k) continue;
    if (a === k) return part.points;
    if (/^-?\d+$/.test(a) && /^-?\d+$/.test(k) && Number(a) === Number(k)) return part.points;
  }
  return 0;
}

function matchShortTolerant(raw, key, format, points) {
  const k = normalize(key, format);
  if (!k) return 0;

  // 1. Single integer answer (allow digit spacing, wrapper words/units, or final equation)
  if (/^-?\d+$/.test(k)) {
    const kn = Number(k);
    const compact = raw.replace(/\s+/g, '');
    if (/^-?\d+$/.test(compact) && Number(compact) === kn) return points;

    const stripped = raw
      .replace(/[.!;,]+$/, '')
      .replace(/^(?:(?:jawaban(?:nya)?|hasil(?:\s+akhir)?(?:\s*nya)?|output(?:nya)?|nilai|ada|jadi|total|percobaan\s+ke|b|c|\(?[a-z]\)|[a-z]\s*\(\d+\))\s*(?:adalah|sama\s+dengan|=|:)?\s*)+/gi, '')
      .replace(/\s*(?:kali|mantra|bilangan|petak(?:\s+awal(?:\s+yang\s+valid)?)?|kombinasi|tripel(?:\s+terurut.*)?|pasangan|buah|orang|cara|langkah|putaran|percobaan|posisi|liter|nilai\s+n.*)$/gi, '')
      .replace(/[.!;,]+$/, '')
      .replace(/^=\s*/, '')
      .trim();
    if (/^-?\d+$/.test(stripped) && Number(stripped) === kn) return points;

    const eqs = [...raw.matchAll(/=\s*(-?\d+)(?!\s*[+\-*/×x^])/g)];
    if (eqs.length && Number(eqs[eqs.length - 1][1]) === kn) return points;

    const sent = /(?:adalah|mencetak|pada|ada|outputnya\s*:)\s*(-?\d+)\b(?:\s*(?:nilai|petak|tripel|kombinasi|pasangan|kali|bilangan))?(?![^,;]*=\s*-?\d+)/i.exec(raw);
    if (sent && Number(sent[1]) === kn) return points;
    return 0;
  }

  // 2. 9-letter permutation (single string)
  if (/^[A-I]{9}$/.test(k)) {
    const letters = raw.replace(/^.*?:/, '').toUpperCase().replace(/[^A-Z]/g, '');
    return letters === k ? points : 0;
  }

  // 3. Pair of 9-letter permutations
  if (/^[A-I]{9} [A-I]{9}$/.test(k)) {
    const cleaned = raw
      .replace(/\d*\s*kali\b/gi, ' ')
      .replace(/\b(?:setelah|mantra|ke|kali|dan|lalu|satu|dua)\b/gi, ' ')
      .replace(/[0-9=:.,()\-]+/g, ' ')
      .toUpperCase()
      .replace(/[^A-Z]/g, '');
    return cleaned === k.replace(/\s+/g, '') ? points : 0;
  }

  // 4. Integer sequence (format: 'deret')
  if (/^-?\d+(?: -?\d+)+$/.test(k)) {
    const kNoSp = k.replace(/\s+/g, '');
    if (raw.replace(/\s+/g, '') === kNoSp) return points;
    const parEnd = /\(([^()]+)\)\s*$/.exec(raw);
    if (parEnd) {
      const t = parEnd[1].trim();
      if (normalize(t, 'deret') === k || t.replace(/\s+/g, '') === kNoSp) return points;
    }
    const eqEnd = /[=:]\s*([^=:]+)$/.exec(raw);
    if (eqEnd) {
      const t = eqEnd[1].trim();
      if (normalize(t, 'deret') === k || t.replace(/\s+/g, '') === kNoSp) return points;
    }
    const nums = raw.replace(/\(\d+\)/g, ' ').match(/-?\d+/g);
    if (nums && nums.join(' ') === k) return points;
    return 0;
  }

  return 0;
}

function checkPart(part, answer) {
  if (!part || !isAutoGradedKind(part.kind)) return null;
  const strict = checkPartStrict(part, answer);
  if (strict > 0) return strict;

  const raw = String(answer == null ? '' : answer).trim();
  if (!raw) return 0;

  if (part.kind === 'mcq') {
    const a = normalizeMcq(raw);
    const k = normalizeMcq(part.answer);
    return a && k && a === k ? part.points : 0;
  }

  if (part.kind === 'tf' || part.kind === 'mcma') {
    return 0;
  }

  // kind === 'short'
  for (const key of acceptedShortKeys(part)) {
    const pts = matchShortTolerant(raw, key, part.format, part.points);
    if (pts > 0) return pts;
  }

  return 0;
}

module.exports = {
  AUTO_GRADED_KINDS,
  isAutoGradedKind,
  normalize,
  normalizeTf,
  normalizeMcma,
  normalizeMcq,
  checkPart,
  checkPartStrict,
};
