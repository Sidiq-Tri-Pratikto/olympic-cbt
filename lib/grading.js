'use strict';

/**
 * Normalization and grading helpers for short-answer questions.
 * Includes format-tolerant matching (spacing, trailing units/punctuation,
 * short concluding phrases) while keeping a strict matcher for audit diffs.
 */
function normalize(s, format) {
  let t = String(s == null ? '' : s).trim().toUpperCase().replace(/[.;]+$/, '');
  if (format === 'deret') t = t.replace(/[,;]/g, ' ');
  t = t.replace(/\s+/g, ' ');
  return t;
}

function checkPartStrict(part, answer) {
  if (part.kind !== 'short') return null;
  const raw = String(answer == null ? '' : answer).trim();
  const a = normalize(raw, part.format);
  const k = normalize(part.answer, part.format);
  if (!a) return 0;
  if (a === k) return part.points;
  if (/^-?\d+$/.test(a) && /^-?\d+$/.test(k) && Number(a) === Number(k)) return part.points;
  return 0;
}

function checkPart(part, answer) {
  if (part.kind !== 'short') return null;
  const strict = checkPartStrict(part, answer);
  if (strict > 0) return strict;

  const raw = String(answer == null ? '' : answer).trim();
  const k = normalize(part.answer, part.format);
  if (!raw) return 0;

  // 1. Single integer answer (allow digit spacing, wrapper words/units, or final equation)
  if (/^-?\d+$/.test(k)) {
    const kn = Number(k);
    const compact = raw.replace(/\s+/g, '');
    if (/^-?\d+$/.test(compact) && Number(compact) === kn) return part.points;

    const stripped = raw
      .replace(/[.!;,]+$/, '')
      .replace(/^(?:(?:jawaban(?:nya)?|hasil(?:\s+akhir)?(?:\s*nya)?|output(?:nya)?|nilai|ada|jadi|total|percobaan\s+ke|b|c|\(?[a-z]\)|[a-z]\s*\(\d+\))\s*(?:adalah|sama\s+dengan|=|:)?\s*)+/gi, '')
      .replace(/\s*(?:kali|mantra|bilangan|petak(?:\s+awal(?:\s+yang\s+valid)?)?|kombinasi|tripel(?:\s+terurut.*)?|pasangan|buah|orang|cara|langkah|putaran|percobaan|posisi|liter|nilai\s+n.*)$/gi, '')
      .replace(/[.!;,]+$/, '')
      .replace(/^=\s*/, '')
      .trim();
    if (/^-?\d+$/.test(stripped) && Number(stripped) === kn) return part.points;

    const eqs = [...raw.matchAll(/=\s*(-?\d+)(?!\s*[+\-*/×x^])/g)];
    if (eqs.length && Number(eqs[eqs.length - 1][1]) === kn) return part.points;

    const sent = /(?:adalah|mencetak|pada|ada|outputnya\s*:)\s*(-?\d+)\b(?:\s*(?:nilai|petak|tripel|kombinasi|pasangan|kali|bilangan))?(?![^,;]*=\s*-?\d+)/i.exec(raw);
    if (sent && Number(sent[1]) === kn) return part.points;
    return 0;
  }

  // 2. 9-letter permutation (single string)
  if (/^[A-I]{9}$/.test(k)) {
    const letters = raw.replace(/^.*?:/, '').toUpperCase().replace(/[^A-Z]/g, '');
    return letters === k ? part.points : 0;
  }

  // 3. Pair of 9-letter permutations
  if (/^[A-I]{9} [A-I]{9}$/.test(k)) {
    const cleaned = raw
      .replace(/\d*\s*kali\b/gi, ' ')
      .replace(/\b(?:setelah|mantra|ke|kali|dan|lalu|satu|dua)\b/gi, ' ')
      .replace(/[0-9=:.,()\-]+/g, ' ')
      .toUpperCase()
      .replace(/[^A-Z]/g, '');
    return cleaned === k.replace(/\s+/g, '') ? part.points : 0;
  }

  // 4. Integer sequence (format: 'deret')
  if (/^-?\d+(?: -?\d+)+$/.test(k)) {
    const kNoSp = k.replace(/\s+/g, '');
    if (raw.replace(/\s+/g, '') === kNoSp) return part.points;
    const parEnd = /\(([^()]+)\)\s*$/.exec(raw);
    if (parEnd) {
      const t = parEnd[1].trim();
      if (normalize(t, 'deret') === k || t.replace(/\s+/g, '') === kNoSp) return part.points;
    }
    const eqEnd = /[=:]\s*([^=:]+)$/.exec(raw);
    if (eqEnd) {
      const t = eqEnd[1].trim();
      if (normalize(t, 'deret') === k || t.replace(/\s+/g, '') === kNoSp) return part.points;
    }
    const nums = raw.replace(/\(\d+\)/g, ' ').match(/-?\d+/g);
    if (nums && nums.join(' ') === k) return part.points;
    return 0;
  }

  return 0;
}

module.exports = { normalize, checkPart, checkPartStrict };
