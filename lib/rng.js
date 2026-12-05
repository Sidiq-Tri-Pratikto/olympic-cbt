'use strict';

/**
 * Deterministic PRNG & math utilities for parameterized exam questions.
 * Given the same seed string (e.g. `${examSeed}|${token}|${questionId}`),
 * every generated number, array, and answer key is 100% reproducible.
 */
function hashStr(s) {
  let h = 1779033703 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

function makeRng(seedStr) {
  let a = hashStr(String(seedStr))();
  const next = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    shuffle: (arr) => {
      const out = arr.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}

const cdiv = (a, b) => Math.trunc(a / b);
const cmod = (a, b) => a % b;
const popcount = (x) => {
  let c = 0;
  while (x > 0) { c += x & 1; x = Math.floor(x / 2); }
  return c;
};
const bitlen = (x) => {
  let c = 0;
  do { c++; x = Math.floor(x / 2); } while (x > 0);
  return c;
};
const comb = (n, k) => {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
};
const gcd = (a, b) => (b === 0 ? Math.abs(a) : gcd(b, a % b));
const lcm = (a, b) => (a === 0 || b === 0 ? 0 : Math.abs((a / gcd(a, b)) * b));

module.exports = { hashStr, makeRng, cdiv, cmod, popcount, bitlen, comb, gcd, lcm };
