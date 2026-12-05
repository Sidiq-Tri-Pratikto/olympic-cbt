#!/usr/bin/env node
'use strict';
/**
 * Compile any Olympic CBT exam pack into a clean, print-ready PDF
 * containing both the exam booklet and the Answer Key / Rubric section.
 *
 * Usage:
 *   node scripts/export-pdf.js [--pack demo-olympiad] [--seed demo-2026] [--token MASTER] [--out output/naskah-dan-kunci.pdf]
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
function getArg(flag, fallback) {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

const cfgPath = fs.existsSync(path.join(ROOT, 'config.json'))
  ? path.join(ROOT, 'config.json')
  : path.join(ROOT, 'config.example.json');
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));

const PACK = getArg('--pack', cfg.examPack || 'demo-olympiad').replace(/[^a-zA-Z0-9_-]/g, '');
const SEED = getArg('--seed', cfg.seedUjian || 'demo-2026');
const TOKEN = getArg('--token', 'MASTER');
const TITLE = getArg('--title', cfg.judul || 'Olympic CBT');
const DURATION = Number(getArg('--durasi', cfg.durasiMenit || 60));
const OUT_PDF = path.resolve(ROOT, getArg('--out', `output/${PACK}-soal-dan-kunci.pdf`));

const Q = require(path.join(ROOT, 'exams', PACK, 'questions.js'));
const rawItems = Q.buildExam(SEED, TOKEN);
const items = rawItems.slice().sort((a, b) => {
  if (a.section !== b.section) return a.section === 'A' ? -1 : 1;
  return a.id.localeCompare(b.id, 'en', { numeric: true });
});
items.forEach((it, i) => { it.displayNo = i + 1; });

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');

const CPP_KW = new Set(['if', 'else', 'for', 'while', 'do', 'return', 'break', 'continue', 'switch', 'case', 'default', 'true', 'false', 'const', 'static', 'struct', 'class', 'using', 'namespace']);
const CPP_TYPE = new Set(['int', 'long', 'void', 'char', 'bool', 'double', 'float', 'string', 'short', 'unsigned', 'signed', 'auto', 'size_t', 'vector']);
const CPP_STD = new Set(['cout', 'cin', 'endl', 'swap', 'min', 'max', 'abs', 'sort', 'push_back', 'size']);

function highlightCppLine(line) {
  const re = /(\/\/.*$)|("(?:\\.|[^"\\])*")|('(?:\\.|[^'\\])*')|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_]\w*\b)|(<<|>>|<=|>=|==|!=|\+=|-=|\*=|\/=|%=|\+\+|--|&&|\|\|)/g;
  let out = '', last = 0, m;
  while ((m = re.exec(line)) !== null) {
    if (m.index > last) out += esc(line.slice(last, m.index));
    const tok = m[0];
    let cls = '';
    if (m[1]) cls = 'tok-com';
    else if (m[2] || m[3]) cls = 'tok-str';
    else if (m[4]) cls = 'tok-num';
    else if (m[5]) {
      if (CPP_KW.has(tok)) cls = 'tok-kw';
      else if (CPP_TYPE.has(tok)) cls = 'tok-type';
      else if (CPP_STD.has(tok)) cls = 'tok-std';
      else if (/^\s*\(/.test(line.slice(re.lastIndex))) cls = 'tok-fn';
    } else if (m[6]) cls = 'tok-op';
    out += cls ? `<span class="${cls}">${esc(tok)}</span>` : esc(tok);
    last = re.lastIndex;
  }
  if (last < line.length) out += esc(line.slice(last));
  return out || ' ';
}
function highlightLogic(expr) {
  const re = /(->)|(\b(?:and|or|xor|not)\b)|(\b[A-Z]\b)/g;
  let out = '', last = 0, m;
  while ((m = re.exec(expr)) !== null) {
    if (m.index > last) out += esc(expr.slice(last, m.index));
    const cls = m[1] || m[2] ? 'tok-op' : 'tok-var';
    out += `<span class="${cls}">${esc(m[0])}</span>`;
    last = re.lastIndex;
  }
  if (last < expr.length) out += esc(expr.slice(last));
  return out;
}
function renderCode(code) {
  if (!code) return '';
  if (!code.includes('\n') && !code.includes(';') && /\b(and|or|xor|not)\b/.test(code)) {
    return `<div class="exprbox">${highlightLogic(code)}</div>`;
  }
  const lines = code.split('\n');
  const rows = lines.map((ln, i) => `<tr><td class="ln">${i + 1}</td><td class="cl">${highlightCppLine(ln)}</td></tr>`).join('');
  return `<div class="codebox"><div class="codebox-head"><span>Kode C++</span><span>${lines.length} baris</span></div><div class="codebox-scroll"><table><tbody>${rows}</tbody></table></div></div>`;
}

function renderRobotSvg(intro) {
  const dim = /berukuran\s+(\d+)\s+baris\s*×\s*(\d+)\s+kolom/.exec(intro);
  const cmdM = /rangkaian perintah\s*\(([^)]+)\)\s*sebanyak\s*(\d+)\s*kali/.exec(intro);
  if (!dim || !cmdM) return '';
  const R = parseInt(dim[1], 10), C = parseInt(dim[2], 10), rep = parseInt(cmdM[2], 10);
  const cmds = cmdM[1].split(',').map((s) => s.trim()).filter(Boolean);
  const cs = 22, gx = 44, gy = 36, gw = C * cs, gh = R * cs;
  const cx = gx + gw + 98, cy = gy + Math.max(gh / 2, 72);
  const vw = gx + gw + 190, vh = Math.max(gy + gh + 32, 212);
  const r0 = Math.floor(R / 2), c0 = Math.floor(C / 2);
  const rx = gx + c0 * cs + cs / 2, ry = gy + r0 * cs + cs / 2;
  let lines = '', labels = '';
  for (let c = 1; c < C; c++) lines += `<line x1="${gx + c * cs}" y1="${gy}" x2="${gx + c * cs}" y2="${gy + gh}" stroke="#cbd5e1" stroke-width="1"/>`;
  for (let r = 1; r < R; r++) lines += `<line x1="${gx}" y1="${gy + r * cs}" x2="${gx + gw}" y2="${gy + r * cs}" stroke="#cbd5e1" stroke-width="1"/>`;
  for (let c = 0; c < C; c++) labels += `<text x="${gx + c * cs + cs / 2}" y="${gy - 6}" text-anchor="middle" font-size="10.5" fill="#64748b">${c + 1}</text>`;
  for (let r = 0; r < R; r++) labels += `<text x="${gx - 7}" y="${gy + r * cs + cs / 2 + 4}" text-anchor="end" font-size="10.5" fill="#64748b">${r + 1}</text>`;
  const svg = `<svg viewBox="0 0 ${vw} ${vh}" width="${Math.round(vw * 0.92)}" height="${Math.round(vh * 0.92)}">
    <text x="${gx + gw / 2}" y="15" text-anchor="middle" font-size="11.5" font-weight="700" fill="#334155">${C} kolom</text>
    <text x="14" y="${gy + gh / 2}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#334155" transform="rotate(-90 14 ${gy + gh / 2})">${R} baris</text>
    ${labels}<rect x="${gx}" y="${gy}" width="${gw}" height="${gh}" rx="4" fill="#fff" stroke="#334155" stroke-width="2"/>${lines}
    <rect x="${gx + c0 * cs + 1}" y="${gy + r0 * cs + 1}" width="${cs - 2}" height="${cs - 2}" fill="#dbeafe"/>
    <circle cx="${rx}" cy="${ry}" r="7.5" fill="#1d4ed8"/>
    <path d="M${rx},${ry - 4} L${rx},${ry + 4} M${rx - 3},${ry - 1} L${rx},${ry - 4} L${rx + 3},${ry - 1}" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${cx}" cy="${cy}" r="36" fill="#fff" stroke="#cbd5e1" stroke-width="1.5"/>
    <path d="M${cx},${cy + 12} L${cx},${cy - 13} M${cx - 5},${cy - 7} L${cx},${cy - 14} L${cx + 5},${cy - 7}" fill="none" stroke="#1d4ed8" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="${cx}" y="${cy - 42}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#1d4ed8">Utara (U)</text>
    <text x="${cx + 44}" y="${cy + 4}" font-size="11" font-weight="700" fill="#475569">T</text>
    <text x="${cx}" y="${cy + 50}" text-anchor="middle" font-size="11" font-weight="700" fill="#475569">S</text>
    <text x="${cx - 44}" y="${cy + 4}" text-anchor="end" font-size="11" font-weight="700" fill="#475569">B</text>
  </svg>`;
  const chips = cmds.map((c, i) => `<span class="cmd-chip">${i + 1}. ${esc(c)}</span>`).join(' → ');
  return `<div class="ilust"><div class="ilust-head"><span>Ilustrasi Papan &amp; Arah Robot</span><span>Ulangi ${rep}× berturut-turut</span></div><div class="ilust-body"><div class="ilust-svgwrap">${svg}</div><div class="cmd-row">${chips}</div></div></div>`;
}

const secA = items.filter((it) => it.section === 'A');
const secB = items.filter((it) => it.section === 'B');
const poinA = secA.reduce((s, it) => s + it.parts.reduce((a, p) => a + p.points, 0), 0);
const poinB = secB.reduce((s, it) => s + it.parts.reduce((a, p) => a + p.points, 0), 0);

const cardsA = secA.map((it) => {
  const pts = it.parts.reduce((s, p) => s + p.points, 0);
  return `<article class="qcard"><div class="qhead"><div class="qtitle"><b>Soal ${it.displayNo}</b> <span class="qid">${it.id}</span> <span class="qbab">${esc(it.bab)}</span></div><div class="qpts">${pts} poin</div></div>
    <div class="qbody"><p class="intro">${fmt(it.intro)}</p>${renderCode(it.code)}${it.visual === 'robot-grid' ? renderRobotSvg(it.intro) : ''}<div class="ans-line"><span>Jawaban:</span><span class="blank"></span></div></div></article>`;
}).join('\n');

const cardsB = secB.map((it) => {
  const pts = it.parts.reduce((s, p) => s + p.points, 0);
  const partsHtml = it.parts.map((p) => `<div class="bpart"><div class="bpart-head"><b>(${p.key})</b> ${fmt(p.prompt)} <span class="subpts">${p.points} poin</span></div>${p.kind === 'long' ? '<div class="essay-box"></div>' : `<div class="ans-line"><span>Jawaban (${p.key}):</span><span class="blank"></span></div>`}</div>`).join('');
  return `<article class="qcard"><div class="qhead"><div class="qtitle"><b>Soal ${it.displayNo}</b> <span class="qid">${it.id}</span> <span class="qbab">${esc(it.bab)}</span></div><div class="qpts">${pts} poin</div></div>
    <div class="qbody"><p class="intro">${fmt(it.intro)}</p>${renderCode(it.code)}<div class="bparts">${partsHtml}</div></div></article>`;
}).join('\n');

const keyRows = [];
items.forEach((it) => {
  if (it.section === 'A') {
    keyRows.push(`<tr><td class="c">${it.displayNo}</td><td class="c"><b>${it.id}</b></td><td>${esc(it.topik)}</td><td class="keycell"><code>${esc(it.parts[0].answer)}</code></td><td class="c">${it.parts[0].points}</td></tr>`);
  } else {
    it.parts.forEach((p) => {
      keyRows.push(`<tr><td class="c">${it.displayNo}${p.key}</td><td class="c"><b>${p.pid}</b></td><td>${esc(p.prompt)}</td><td class="keycell">${p.kind === 'long' ? '<em>Dinilai guru</em>' : `<code>${esc(p.answer)}</code>`}</td><td class="c">${p.points}</td></tr>`);
    });
  }
});

const solHtml = items.map((it) => {
  const shortKeys = it.parts.filter((p) => p.kind === 'short').map((p) => `<code>${esc(p.pid)}: ${esc(p.answer)}</code>`).join(' · ');
  const longP = it.parts.find((p) => p.kind === 'long');
  return `<div class="sol-item"><div class="sol-head"><span><b>Soal ${it.displayNo} (${it.id} · ${esc(it.bab)})</b> — ${esc(it.topik)}</span><span class="sol-ans">${shortKeys}</span></div>
    ${it.pembahasan ? `<p>${esc(it.pembahasan)}</p>` : ''}
    ${it.keyNotes ? `<p><b>Rincian Kunci:</b> <code>${esc(it.keyNotes)}</code></p>` : ''}
    ${longP && longP.rubric ? `<p><b>Rubrik (${longP.points} poin):</b></p><ul>${longP.rubric.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
  </div>`;
}).join('\n');

const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${esc(TITLE)}</title><style>
@page { size: A4; margin: 13mm 14mm 15mm 14mm; @bottom-left { content: "${esc(TITLE)}"; font: 8.5pt system-ui; color: #64748b; } @bottom-right { content: "Halaman " counter(page) " / " counter(pages); font: 600 8.5pt system-ui; color: #475569; } }
* { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
body { margin: 0; font: 10pt/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; }
.banner { background: linear-gradient(135deg, #0f172a, #1e3a8a); color: #fff; border-radius: 10px; padding: 15px 20px; margin-bottom: 12px; }
.banner h1 { margin: 0 0 3px; font-size: 16pt; } .banner p { margin: 0; font-size: 9.5pt; color: #dbeafe; }
.key-banner { background: linear-gradient(135deg, #064e3b, #0f766e); }
.meta-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 12px; }
.meta-box { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 7px 10px; }
.meta-box small { display: block; font-size: 7.5pt; text-transform: uppercase; color: #64748b; font-weight: 700; }
.sec-title { display: flex; justify-content: space-between; gap: 12px; border-bottom: 2px solid #1e3a8a; padding-bottom: 4px; margin: 14px 0 10px; }
.sec-title h2 { margin: 0; font-size: 12pt; color: #1e3a8a; text-transform: uppercase; } .sec-title span { font-size: 8.5pt; color: #475569; font-weight: 600; white-space: nowrap; }
.qcard { border: 1px solid #cbd5e1; border-radius: 9px; margin-bottom: 11px; overflow: hidden; break-inside: avoid; }
.qhead { display: flex; justify-content: space-between; align-items: center; background: #f1f5f9; border-bottom: 1px solid #dbe2ea; padding: 6px 12px; }
.qtitle { display: flex; align-items: center; gap: 6px; }
.qid { font: 700 8.5pt ui-monospace, monospace; background: #1e3a8a; color: #fff; padding: 1px 6px; border-radius: 4px; }
.qbab { font: 700 8pt system-ui; background: #dbeafe; color: #1d4ed8; padding: 1px 6px; border-radius: 4px; }
.qpts { font: 700 8.5pt system-ui; color: #0f766e; background: #ccfbf1; padding: 1px 8px; border-radius: 99px; }
.qbody { padding: 10px 13px; } .intro { margin: 0 0 8px; font-size: 9.6pt; }
code { font: 8.8pt ui-monospace, Menlo, monospace; background: #eef2f7; padding: 1px 4px; border-radius: 4px; border: 1px solid #e2e8f0; }
.codebox { border: 1px solid #cbd5e1; border-radius: 7px; overflow: hidden; margin: 7px 0 9px; background: #f8fafc; }
.codebox-head { display: flex; justify-content: space-between; padding: 3px 10px; background: #eef2f6; border-bottom: 1px solid #dbe2ea; font: 600 7.8pt system-ui; color: #475569; }
.codebox table { width: 100%; border-collapse: collapse; font: 8.6pt/1.42 ui-monospace, Menlo, monospace; }
.codebox td.ln { width: 1%; min-width: 28px; padding: 0 8px 0 6px; text-align: right; color: #94a3b8; border-right: 1px solid #e2e8f0; background: #f1f5f9; }
.codebox td.cl { padding-left: 10px; white-space: pre-wrap; }
.tok-kw{color:#1d4ed8;font-weight:600}.tok-type{color:#0f766e;font-weight:600}.tok-std{color:#0369a1;font-weight:600}.tok-fn{color:#7c3aed;font-weight:600}.tok-num{color:#c2410c}.tok-str{color:#15803d}.tok-op{color:#b45309;font-weight:600}.tok-var{font-weight:700}
.exprbox { background: #f8fafc; border: 1px solid #cbd5e1; border-left: 4px solid #1d4ed8; border-radius: 7px; padding: 9px 12px; margin: 7px 0; font: 9.4pt ui-monospace, monospace; }
.ilust { border: 1px solid #cbd5e1; border-radius: 8px; background: #f8fafc; margin: 7px 0 9px; overflow: hidden; }
.ilust-head { display: flex; justify-content: space-between; padding: 4px 10px; background: #eef2f6; border-bottom: 1px solid #dbe2ea; font: 600 8pt system-ui; color: #475569; }
.ilust-body { padding: 8px 10px; text-align: center; } .cmd-row { margin-top: 6px; font-size: 8.2pt; } .cmd-chip { background: #eff6ff; border: 1px solid #bfdbfe; padding: 2px 6px; border-radius: 5px; }
.ans-line { display: flex; align-items: center; gap: 8px; margin-top: 6px; font: 600 8.8pt system-ui; color: #475569; }
.ans-line .blank { display: inline-block; width: 170px; border-bottom: 1.3px dashed #64748b; height: 14px; }
.bparts { display: flex; flex-direction: column; gap: 7px; } .bpart { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 7px; padding: 7px 10px; }
.subpts { font: 700 7.6pt system-ui; color: #0f766e; background: #ccfbf1; padding: 0 6px; border-radius: 99px; margin-left: 4px; }
.essay-box { height: 70px; border: 1px dashed #94a3b8; border-radius: 6px; background: #fff; margin-top: 6px; }
.page-break { page-break-before: always; break-before: page; }
table.key-tbl { width: 100%; border-collapse: collapse; font-size: 8.4pt; margin: 6px 0 12px; }
table.key-tbl th, table.key-tbl td { border: 1px solid #cbd5e1; padding: 4px 6px; } table.key-tbl th { background: #f1f5f9; font-size: 8pt; text-transform: uppercase; }
table.key-tbl td.c { text-align: center; } table.key-tbl td.keycell { background: #f0fdf4; font-weight: 700; color: #065f46; }
.sol-item { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 11px; margin-bottom: 8px; break-inside: avoid; }
.sol-head { display: flex; justify-content: space-between; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 4px; font-size: 9pt; }
.sol-item p, .sol-item ul { margin: 4px 0; font-size: 8.8pt; color: #334155; }
</style></head><body>
  <header class="banner"><h1>${esc(TITLE)}</h1><p>Naskah Soal Lengkap Bagian A (Isian Singkat) &amp; Bagian B (Uraian)</p></header>
  <section class="meta-grid">
    <div class="meta-box"><small>Durasi Ujian</small><b>${DURATION} Menit</b></div>
    <div class="meta-box"><small>Jumlah Soal</small><b>${items.length} Soal (${secA.length} + ${secB.length})</b></div>
    <div class="meta-box"><small>Total Skor</small><b>${poinA + poinB} Poin (${poinA} + ${poinB})</b></div>
  </section>
  ${secA.length ? `<div class="sec-title"><h2>Bagian A — Isian Singkat</h2><span>${secA.length} Soal · ${poinA} Poin</span></div>${cardsA}` : ''}
  ${secB.length ? `<div class="sec-title page-break"><h2>Bagian B — Uraian</h2><span>${secB.length} Soal · ${poinB} Poin</span></div>${cardsB}` : ''}
  <div class="page-break">
    <header class="banner key-banner"><h1>Kunci Jawaban, Pembahasan &amp; Rubrik Penilaian</h1><p>${esc(TITLE)}</p></header>
    <div class="sec-title"><h2>1. Ringkasan Kunci Jawaban</h2><span>Total ${poinA + poinB} Poin</span></div>
    <table class="key-tbl"><thead><tr><th style="width:42px">No</th><th style="width:52px">ID</th><th>Topik / Sub-bagian</th><th style="width:150px">Kunci Jawaban</th><th style="width:42px">Poin</th></tr></thead><tbody>${keyRows.join('')}</tbody></table>
    <div class="sec-title"><h2>2. Pembahasan &amp; Rubrik</h2><span>Paket ${esc(PACK)}</span></div>
    ${solHtml}
  </div>
</body></html>`;

fs.mkdirSync(path.dirname(OUT_PDF), { recursive: true });
const tmpHtml = OUT_PDF.replace(/\.pdf$/i, '.html');
fs.writeFileSync(tmpHtml, html, 'utf8');

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p));
}

const chrome = findChrome();
if (!chrome) {
  console.log(`HTML berhasil dibuat di ${tmpHtml}. Buka di browser lalu Print -> Save as PDF (Chrome/Chromium tidak ditemukan untuk kompilasi otomatis).`);
  process.exit(0);
}

execFileSync(chrome, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--print-to-pdf=${OUT_PDF}`, `file://${tmpHtml}`], { stdio: 'ignore' });
fs.unlinkSync(tmpHtml);
console.log(`PDF berhasil dibuat: ${OUT_PDF}`);
