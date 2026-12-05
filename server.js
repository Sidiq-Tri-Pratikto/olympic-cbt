#!/usr/bin/env node
// ============================================================
// Olympic CBT — Zero-dependency Computer-Based Testing server
// Run: node server.js (requires Node.js 18+, no npm install)
// ============================================================
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { analyzeCohort } = require('./lib/forensics');
const { loadExamPack, listExamPacks, computeExamSummary } = require('./lib/exam-loader');
const { isAutoGradedKind } = require('./lib/grading');

const ROOT = __dirname;
const PUB = path.join(ROOT, 'public');
const DATA = process.env.OLYMPIC_DATA_DIR ? path.resolve(process.env.OLYMPIC_DATA_DIR) : path.join(ROOT, 'data');
const FOTO = path.join(DATA, 'foto');
fs.mkdirSync(DATA, { recursive: true });

// ---------- konfigurasi ----------
const CONFIG_FILE = process.env.OLYMPIC_CONFIG ? path.resolve(process.env.OLYMPIC_CONFIG) : path.join(ROOT, 'config.json');
const DEFAULT_CONFIG = {
  judul: 'Simulasi Ujian Olimpiade — Olympic CBT',
  examPack: 'demo-olympiad',
  durasiMenit: 60,
  port: 18080,
  passwordGuru: 'ganti-password-ini',
  pinPengawas: '2468',
  seedUjian: crypto.randomBytes(6).toString('hex'),
  kunciSetelahPelanggaran: 2,
  wajibSEB: false,
  // Opsional: isi 64-char hex SEB Config Key untuk verifikasi kriptografis X-SafeExamBrowser-ConfigKeyHash
  sebConfigKey: '',
  passwordKeluarSEB: 'pengawas123',
  toleransiPutusDetik: 25,
  kamera: true,
  intervalFotoDetik: 20,
  daftarMandiri: true,
  kodeAkses: crypto.randomBytes(3).toString('hex').toUpperCase(),
  maksPeserta: 150,
  tutupDaftarMenit: 0,
  batasAkhirMenit: 60,
  // Tautan khusus HP: siswa tanpa laptop membuka /hp/<kodeHP> sekali agar bisa masuk tanpa SEB. Kosongkan untuk mematikan.
  kodeHP: crypto.randomBytes(4).toString('hex'),
};

if (!fs.existsSync(CONFIG_FILE)) fs.writeFileSync(CONFIG_FILE, JSON.stringify(DEFAULT_CONFIG, null, 2));
const CFG_FILE_OBJ = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
const CFG = { ...DEFAULT_CONFIG, ...CFG_FILE_OBJ };
if (process.env.PORT) CFG.port = Number(process.env.PORT) || CFG.port;
if (Object.keys(DEFAULT_CONFIG).some((k) => !(k in CFG_FILE_OBJ))) {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(CFG, null, 2));
}

// ---------- muat paket soal modular ----------
const Q = loadExamPack(CFG.examPack, ROOT);
const checkStrict = Q.checkPartStrict || Q.checkPart;

// ---------- daftar siswa ----------
const SISWA_FILE = process.env.OLYMPIC_SISWA_FILE ? path.resolve(process.env.OLYMPIC_SISWA_FILE) : path.join(ROOT, 'siswa.csv');
function genToken() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += A[crypto.randomInt(A.length)];
  return s;
}
if (require.main === module && process.argv[2] === '--buat-token') {
  const n = parseInt(process.argv[3] || '50', 10);
  if (fs.existsSync(SISWA_FILE)) {
    console.error('siswa.csv sudah ada. Hapus/ganti nama dulu bila ingin membuat ulang.');
    process.exit(1);
  }
  const used = new Set();
  const lines = ['token,nama,asal_sekolah'];
  for (let i = 1; i <= n; i++) {
    let t;
    do { t = genToken(); } while (used.has(t));
    used.add(t);
    lines.push(`${t},Peserta ${String(i).padStart(2, '0')},`);
  }
  fs.writeFileSync(SISWA_FILE, lines.join('\n') + '\n');
  console.log(`Dibuat ${n} token di ${SISWA_FILE}. Isi kolom nama & asal_sekolah, lalu jalankan: node server.js`);
  process.exit(0);
}

function parseCSV(text) {
  const rows = [];
  let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',' || ch === ';') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

if (!fs.existsSync(SISWA_FILE) && CFG.daftarMandiri) fs.writeFileSync(SISWA_FILE, 'token,nama,asal_sekolah\n');
if (!fs.existsSync(SISWA_FILE)) {
  console.error('siswa.csv belum ada. Buat dulu dengan:  node server.js --buat-token 50');
  process.exit(1);
}
const SISWA = {};
parseCSV(fs.readFileSync(SISWA_FILE, 'utf8')).slice(1).forEach((r, i) => {
  const token = (r[0] || '').trim().toUpperCase();
  if (!token) return;
  SISWA[token] = { token, nama: (r[1] || '').trim() || `Peserta ${i + 1}`, kelas: (r[2] || '').trim(), urut: i + 1 };
});

// ---------- paket soal per siswa (cached di memori) ----------
const EXAMS = {};
function examOf(token) {
  if (!EXAMS[token]) EXAMS[token] = Q.buildExam(CFG.seedUjian, token);
  return EXAMS[token];
}
const EXAM_SUMMARY = Q.EXAM_SUMMARY || computeExamSummary(examOf('preview'));

// ---------- state ----------
const STATE_FILE = path.join(DATA, 'state.json');
let S = { ujian: { status: 'belum', dimulai: null, ditutup: null }, siswa: {} };
if (fs.existsSync(STATE_FILE)) {
  try {
    S = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch (e) {
    console.error('state.json rusak, memakai cadangan bila ada:', e.message);
    try { S = JSON.parse(fs.readFileSync(STATE_FILE + '.bak', 'utf8')); } catch (_) { /* mulai baru */ }
  }
}
function st(token) {
  if (!S.siswa[token]) {
    S.siswa[token] = { sesi: null, mulai: null, selesaiPada: null, tambahanMenit: 0, terkunci: false, pelanggaran: 0, jawaban: {}, nilaiManual: {}, lastSeen: 0, ip: '', ua: '', log: [] };
  }
  return S.siswa[token];
}
let dirty = false;
function save() { dirty = true; }
function flush() {
  if (!dirty) return;
  dirty = false;
  const tmp = STATE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(S));
  if (fs.existsSync(STATE_FILE)) fs.copyFileSync(STATE_FILE, STATE_FILE + '.bak');
  fs.renameSync(tmp, STATE_FILE);
}
const flushTimer = setInterval(flush, 2000);
flushTimer.unref();

const LOG_FILE = path.join(DATA, 'log.jsonl');
function logEvent(token, jenis, detail, serius) {
  const s = st(token);
  const ev = { t: Date.now(), jenis, detail: String(detail || '').slice(0, 300), serius: !!serius };
  s.log.push(ev);
  if (s.log.length > 500) s.log.shift();
  fs.appendFile(LOG_FILE, JSON.stringify({ token, ...ev }) + '\n', () => {});
  if (serius && s.mulai && !s.selesaiPada) {
    s.pelanggaran++;
    if (CFG.kunciSetelahPelanggaran > 0 && s.pelanggaran >= CFG.kunciSetelahPelanggaran && !s.terkunci) {
      s.terkunci = true;
      s.log.push({ t: Date.now(), jenis: 'TERKUNCI', detail: `otomatis setelah ${s.pelanggaran} pelanggaran`, serius: false });
    }
  }
  save();
}

function daftarTerbuka() {
  if (S.ujian.status === 'selesai') return false;
  if (S.ujian.status === 'berjalan' && CFG.tutupDaftarMenit > 0 && S.ujian.dimulai && Date.now() - S.ujian.dimulai > CFG.tutupDaftarMenit * 60000) return false;
  return true;
}

// ---------- waktu ----------
function batasWaktu(s) {
  if (!s.mulai) return null;
  let b = s.mulai + CFG.durasiMenit * 60000;
  if (CFG.batasAkhirMenit > 0 && S.ujian.dimulai) b = Math.min(b, S.ujian.dimulai + CFG.batasAkhirMenit * 60000);
  return b + (s.tambahanMenit || 0) * 60000;
}
function statusSiswa(token) {
  const s = S.siswa[token];
  if (!s || !s.sesi) return 'belum-login';
  if (s.selesaiPada) return 'selesai';
  if (!s.mulai) return 'menunggu';
  if (s.terkunci) return 'terkunci';
  return 'mengerjakan';
}
function autoSelesai() {
  const now = Date.now();
  for (const s of Object.values(S.siswa)) {
    if (s.mulai && !s.selesaiPada && now > batasWaktu(s) + 60000) {
      s.selesaiPada = batasWaktu(s);
      s.log.push({ t: now, jenis: 'WAKTU HABIS', detail: 'dikumpulkan otomatis oleh server', serius: false });
      save();
    }
  }
}
const autoSelesaiTimer = setInterval(autoSelesai, 10000);
autoSelesaiTimer.unref();

// ---------- penilaian ----------
function nilai(token) {
  const s = st(token);
  const items = examOf(token);
  let auto = 0, manual = 0, maxAuto = 0, maxManual = 0;
  const perSoal = {};
  for (const it of items) {
    let sk = 0;
    for (const p of it.parts) {
      const ans = (s.jawaban[p.pid] || {}).v || '';
      if (isAutoGradedKind(p.kind)) {
        const g = Q.checkPart(p, ans) || 0;
        auto += g; sk += g; maxAuto += p.points;
      } else {
        maxManual += p.points;
        const m = s.nilaiManual[p.pid];
        if (typeof m === 'number') { manual += m; sk += m; }
      }
    }
    perSoal[it.id] = sk;
  }
  const belumDinilai = items.some((it) => it.parts.some((p) => p.kind === 'long' && typeof s.nilaiManual[p.pid] !== 'number' && ((s.jawaban[p.pid] || {}).v || '').trim()));
  return { auto, manual, total: auto + manual, maxAuto, maxManual, perSoal, belumDinilai };
}

// ---------- util HTTP & verifikasi SEB ----------
function send(res, code, body, type = 'application/json; charset=utf-8', extra = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(code, { 'Content-Type': type, 'Content-Length': buf.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...extra });
  res.end(buf);
}
function readBody(req) {
  return new Promise((resolve) => {
    let b = '';
    req.on('data', (c) => { b += c; if (b.length > 2e6) req.destroy(); });
    req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch (_) { resolve({}); } });
  });
}
function cookies(req) {
  const o = {};
  (req.headers.cookie || '').split(';').forEach((c) => {
    const i = c.indexOf('=');
    if (i > 0) o[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim());
  });
  return o;
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
function serveFile(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Tidak ditemukan', 'text/plain');
    send(res, 200, data, MIME[path.extname(file)] || 'application/octet-stream');
  });
}
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function verifySebConfigKeyHash(req) {
  if (!CFG.sebConfigKey) return true;
  const received = String(req.headers['x-safeexambrowser-configkeyhash'] || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(received)) return false;
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim() === 'https' ? 'https' : 'http';
  const host = req.headers.host || `localhost:${CFG.port}`;
  const fullUrl = `${proto}://${host}${req.url}`;
  const expected = crypto.createHash('sha256').update(fullUrl + String(CFG.sebConfigKey).trim()).digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(received, 'hex'), Buffer.from(expected, 'hex'));
  } catch (_) {
    return false;
  }
}

function isSEB(req) {
  if (CFG.sebConfigKey) return verifySebConfigKeyHash(req);
  return /SEB/i.test(req.headers['user-agent'] || '') || !!req.headers['x-safeexambrowser-requesthash'] || !!req.headers['x-safeexambrowser-configkeyhash'];
}
const izinHP = (req) => !!CFG.kodeHP && cookies(req).hp === String(CFG.kodeHP);
const bolehMasuk = (req) => !CFG.wajibSEB || isSEB(req) || izinHP(req);
const labelPerangkat = (req) => (isSEB(req) ? ' · SEB' : izinHP(req) ? ' · HP (tautan khusus)' : ' · browser biasa');
const ipOf = (req) => String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim().replace('::ffff:', '');

// ---------- sesi ----------
const GURU_SESI = new Set();
function siswaDariReq(req) {
  const sid = req.headers['x-sesi'] || '';
  for (const [token, s] of Object.entries(S.siswa)) if (s.sesi && s.sesi === sid) return token;
  return null;
}
function guruOk(req) { return GURU_SESI.has(cookies(req).guru || ''); }

function statePayload(token) {
  const s = st(token);
  const now = Date.now();
  return {
    nama: SISWA[token].nama,
    kelas: SISWA[token].kelas,
    token,
    judul: CFG.judul,
    durasiMenit: CFG.durasiMenit,
    ringkasanSoal: EXAM_SUMMARY,
    ujian: S.ujian.status,
    status: statusSiswa(token),
    now,
    batas: batasWaktu(s),
    terkunci: s.terkunci,
    pelanggaran: s.pelanggaran,
    batasPelanggaran: CFG.kunciSetelahPelanggaran,
    kamera: !!CFG.kamera,
    intervalFotoDetik: CFG.intervalFotoDetik,
  };
}

// ---------- API siswa ----------
async function apiSiswa(req, res, url) {
  if (url.pathname === '/api/info') {
    return send(res, 200, { judul: CFG.judul, daftarMandiri: !!CFG.daftarMandiri && daftarTerbuka(), ringkasanSoal: EXAM_SUMMARY });
  }
  if (!bolehMasuk(req)) return send(res, 403, { error: 'Ujian ini wajib dibuka melalui Safe Exam Browser.' });

  if (url.pathname === '/api/daftar' && req.method === 'POST') {
    const b = await readBody(req);
    if (!CFG.daftarMandiri || !daftarTerbuka()) return send(res, 403, { error: 'Pendaftaran sudah ditutup. Hubungi pengawas.' });
    if (String(b.kode || '').trim().toUpperCase() !== String(CFG.kodeAkses).toUpperCase()) return send(res, 403, { error: 'Kode akses salah. Periksa kembali kode aksesnya.' });
    const bersih = (x) => String(x || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const nama = bersih(b.nama), sekolah = bersih(b.sekolah);
    if (nama.length < 3 || sekolah.length < 3) return send(res, 400, { error: 'Isi nama lengkap dan asal sekolah/instansi.' });
    if (Object.keys(SISWA).length >= CFG.maksPeserta) return send(res, 403, { error: 'Kuota peserta penuh. Hubungi pengawas.' });
    const kunciNama = (n, sk) => (n + '|' + sk).toLowerCase().replace(/[^a-z0-9|]/g, '');
    if (Object.values(SISWA).some((m) => kunciNama(m.nama, m.kelas) === kunciNama(nama, sekolah))) {
      return send(res, 409, { error: 'Nama ini sudah terdaftar dari sekolah yang sama. Masuk dengan token yang sudah kamu dapat.' });
    }
    let token;
    do { token = genToken(); } while (SISWA[token]);
    SISWA[token] = { token, nama, kelas: sekolah, urut: Object.keys(SISWA).length + 1 };
    const q = (v) => (/[",;\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
    fs.appendFileSync(SISWA_FILE, `${token},${q(nama)},${q(sekolah)}\n`);
    const s = st(token);
    s.sesi = crypto.randomBytes(16).toString('hex');
    s.lastSeen = Date.now();
    s.ip = ipOf(req);
    s.ua = String(req.headers['user-agent'] || '').slice(0, 200);
    s.hp = !isSEB(req) && izinHP(req);
    logEvent(token, 'DAFTAR', `IP ${s.ip}${labelPerangkat(req)}`, false);
    return send(res, 200, { sesi: s.sesi, baru: true, ...statePayload(token) });
  }

  if (url.pathname === '/api/login' && req.method === 'POST') {
    const b = await readBody(req);
    const token = String(b.token || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!SISWA[token]) return send(res, 401, { error: 'Token tidak dikenal. Periksa kembali tokenmu.' });
    const s = st(token);
    if (s.sesi && Date.now() - s.lastSeen < 45000 && !s.selesaiPada) {
      logEvent(token, 'LOGIN DITOLAK', `token sedang aktif di perangkat lain (IP ${ipOf(req)})`, false);
      return send(res, 409, { error: 'Token ini sedang aktif di perangkat lain. Hubungi pengawas untuk me-reset sesimu.' });
    }
    const relogin = !!s.sesi;
    s.sesi = crypto.randomBytes(16).toString('hex');
    s.lastSeen = Date.now();
    s.ip = ipOf(req);
    s.ua = String(req.headers['user-agent'] || '').slice(0, 200);
    s.hp = !isSEB(req) && izinHP(req);
    logEvent(token, relogin ? 'LOGIN ULANG' : 'LOGIN', `IP ${s.ip}${labelPerangkat(req)}`, false);
    return send(res, 200, { sesi: s.sesi, ...statePayload(token) });
  }

  const token = siswaDariReq(req);
  if (!token) return send(res, 401, { error: 'Sesi berakhir. Silakan login lagi dengan tokenmu.', relogin: true });
  const s = st(token);
  const now = Date.now();
  if (s.mulai && !s.selesaiPada && s.lastSeen && now - s.lastSeen > CFG.toleransiPutusDetik * 1000) {
    logEvent(token, 'PUTUS KONEKSI', `tidak terhubung ${Math.round((now - s.lastSeen) / 1000)} detik`, false);
  }
  s.lastSeen = now;

  if (url.pathname === '/api/mulai' && req.method === 'POST') {
    if (S.ujian.status !== 'berjalan') return send(res, 400, { error: 'Ujian belum dibuka.' });
    if (!s.mulai) { s.mulai = now; logEvent(token, 'MULAI', '', false); save(); }
    return send(res, 200, { ...statePayload(token), soal: Q.publicItems(examOf(token)), jawaban: Object.fromEntries(Object.entries(s.jawaban).map(([k, v]) => [k, v.v])) });
  }

  if (url.pathname === '/api/sync' && req.method === 'POST') {
    const b = await readBody(req);
    const bisaSimpan = s.mulai && !s.selesaiPada && S.ujian.status === 'berjalan' && now <= batasWaktu(s) + 60000;
    let tersimpan = 0;
    if (b.jawaban && typeof b.jawaban === 'object' && bisaSimpan) {
      const valid = new Set(examOf(token).flatMap((it) => it.parts.map((p) => p.pid)));
      for (const [pid, v] of Object.entries(b.jawaban)) {
        if (!valid.has(pid)) continue;
        const val = String(v == null ? '' : v).slice(0, 8000);
        if (!s.jawaban[pid] || s.jawaban[pid].v !== val) { s.jawaban[pid] = { v: val, t: now }; tersimpan++; }
      }
      if (tersimpan) save();
    }
    if (Array.isArray(b.kejadian)) {
      for (const e of b.kejadian.slice(0, 50)) {
        logEvent(token, String(e.jenis || '?').slice(0, 40), e.detail, !!e.serius && !!s.mulai && !s.selesaiPada);
      }
    }
    if (b.kumpul && s.mulai && !s.selesaiPada) {
      s.selesaiPada = now;
      logEvent(token, 'DIKUMPULKAN', b.kumpul === 'waktu' ? 'waktu habis' : 'oleh siswa', false);
    }
    return send(res, 200, { ...statePayload(token), tersimpan, bisaSimpan: !!bisaSimpan });
  }

  if (url.pathname === '/api/foto' && req.method === 'POST') {
    const b = await readBody(req);
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.img || ''));
    if (!m) return send(res, 400, { error: 'format foto' });
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length > 400000 || buf[0] !== 0xff || buf[1] !== 0xd8) return send(res, 400, { error: 'foto tidak valid' });
    const alasan = String(b.alasan || 'berkala').replace(/[^a-z0-9-]/gi, '').slice(0, 30) || 'berkala';
    const dir = path.join(FOTO, token);
    fs.mkdirSync(dir, { recursive: true });
    const nama = `${now}_${alasan}.jpg`;
    fs.writeFile(path.join(dir, nama), buf, () => {});
    s.fotoTerakhir = nama;
    s.jumlahFoto = (s.jumlahFoto || 0) + 1;
    s.fotoTerakhirT = now;
    save();
    return send(res, 200, { ok: true });
  }

  if (url.pathname === '/api/buka-pin' && req.method === 'POST') {
    const b = await readBody(req);
    if (String(b.pin || '') === String(CFG.pinPengawas)) {
      s.terkunci = false;
      logEvent(token, 'DIBUKA', 'dengan PIN pengawas di perangkat siswa', false);
      return send(res, 200, statePayload(token));
    }
    logEvent(token, 'PIN SALAH', '', false);
    return send(res, 403, { error: 'PIN salah.' });
  }
  return send(res, 404, { error: 'tidak ada' });
}

// ---------- API guru & forensik ----------
function computeForensics() {
  return analyzeCohort({
    siswaMap: SISWA,
    stateSiswa: S.siswa,
    examOf,
    checkPart: Q.checkPart,
    checkPartStrict: checkStrict,
    kameraWajib: !!CFG.kamera,
  });
}

function overview() {
  const now = Date.now();
  const forensikMap = computeForensics();
  const rows = Object.values(SISWA).sort((a, b) => a.urut - b.urut).map((m) => {
    const s = S.siswa[m.token] || {};
    const items = examOf(m.token);
    const totalBagian = items.reduce((a, it) => a + it.parts.length, 0);
    const terjawab = Object.values(s.jawaban || {}).filter((j) => String(j.v || '').trim()).length;
    const n = S.siswa[m.token] ? nilai(m.token) : { auto: 0, manual: 0, total: 0, belumDinilai: false };
    const f = forensikMap[m.token] || null;
    return {
      token: m.token,
      nama: m.nama,
      kelas: m.kelas,
      status: statusSiswa(m.token),
      terjawab,
      totalBagian,
      pelanggaran: s.pelanggaran || 0,
      terkunci: !!s.terkunci,
      lastSeenDetik: s.lastSeen ? Math.round((now - s.lastSeen) / 1000) : null,
      sisaDetik: s.mulai && !s.selesaiPada ? Math.max(0, Math.round((batasWaktu(s) - now) / 1000)) : null,
      ip: s.ip || '',
      seb: /SEB/i.test(s.ua || ''),
      hp: !!s.hp,
      nilaiAuto: n.auto,
      nilaiManual: n.manual,
      nilaiTotal: n.total,
      belumDinilai: n.belumDinilai,
      risiko: f ? f.risiko : null,
      skorRisiko: f ? f.skorRisiko : 0,
      alasanRisiko: f ? f.alasan : [],
      kejadianTerakhir: (s.log || []).filter((e) => e.serius).slice(-1)[0] || null,
      foto: s.fotoTerakhir ? `/guru/foto/${m.token}/${s.fotoTerakhir}` : null,
      fotoDetik: s.fotoTerakhirT ? Math.round((now - s.fotoTerakhirT) / 1000) : null,
      jumlahFoto: s.jumlahFoto || 0,
    };
  });
  return {
    ujian: S.ujian,
    now,
    judul: CFG.judul,
    examPack: CFG.examPack,
    examPacks: listExamPacks(ROOT),
    ringkasanSoal: EXAM_SUMMARY,
    kamera: !!CFG.kamera,
    daftarMandiri: !!CFG.daftarMandiri,
    daftarTerbuka: !!CFG.daftarMandiri && daftarTerbuka(),
    kodeAkses: CFG.kodeAkses,
    durasiMenit: CFG.durasiMenit,
    totalPoin: Q.TOTAL_POINTS,
    wajibSEB: CFG.wajibSEB,
    sebStrictHash: !!CFG.sebConfigKey,
    kodeHP: CFG.kodeHP || '',
    batasPelanggaran: CFG.kunciSetelahPelanggaran,
    rows,
  };
}

function detail(token) {
  const s = st(token);
  const items = examOf(token);
  const forensik = computeForensics()[token] || null;
  const dtByPid = {};
  if (forensik && forensik.timeline) {
    forensik.timeline.forEach((t) => { dtByPid[t.pid] = t; });
  }
  return {
    siswa: SISWA[token],
    status: statusSiswa(token),
    log: s.log,
    nilai: nilai(token),
    forensik,
    soal: items.map((it) => ({
      no: it.no,
      id: it.id,
      bab: it.bab,
      topik: it.topik,
      section: it.section,
      intro: it.intro,
      passage: it.passage || null,
      code: it.code || null,
      visual: it.visual || null,
      svg: it.svg || null,
      keyNotes: it.keyNotes || null,
      parts: it.parts.map((p) => {
        const tm = dtByPid[p.pid] || null;
        return {
          pid: p.pid,
          key: p.key,
          kind: p.kind,
          prompt: p.prompt || null,
          format: p.format || null,
          options: Array.isArray(p.options) ? p.options : null,
          points: p.points,
          kunci: p.answer || null,
          aliases: Array.isArray(p.aliases) ? p.aliases : null,
          rubrik: p.rubric || null,
          jawaban: (s.jawaban[p.pid] || {}).v || '',
          skorOtomatis: Q.checkPart(p, (s.jawaban[p.pid] || {}).v || ''),
          skorManual: s.nilaiManual[p.pid],
          dt: tm ? tm.dt : null,
          tMin: tm ? tm.tMin : null,
          fast: tm ? !!tm.fast : false,
          extreme: tm ? !!tm.extreme : false,
        };
      }),
    })),
  };
}

function csv(rows) {
  return '\uFEFF' + rows.map((r) => r.map((c) => {
    const v = String(c == null ? '' : c);
    return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }).join(',')).join('\r\n');
}
const fmtT = (t) => (t ? new Date(t).toLocaleString('id-ID', { hour12: false }) : '');

async function apiGuru(req, res, url) {
  if (url.pathname === '/api/guru/login' && req.method === 'POST') {
    const b = await readBody(req);
    if (String(b.password || '') !== String(CFG.passwordGuru)) return send(res, 403, { error: 'Password salah.' });
    const t = crypto.randomBytes(18).toString('hex');
    GURU_SESI.add(t);
    return send(res, 200, { ok: true }, 'application/json', { 'Set-Cookie': `guru=${t}; HttpOnly; SameSite=Strict; Path=/` });
  }
  if (!guruOk(req)) return send(res, 401, { error: 'Login diperlukan.' });
  if (url.pathname === '/api/guru/overview') return send(res, 200, overview());
  if (url.pathname === '/api/guru/forensik') {
    const fMap = computeForensics();
    const rows = Object.values(fMap).map((f) => {
      const m = SISWA[f.token];
      const n = nilai(f.token);
      return { ...f, nama: m.nama, kelas: m.kelas, nilaiTotal: n.total, nilaiAuto: n.auto, nilaiManual: n.manual };
    }).sort((a, b) => b.skorRisiko - a.skorRisiko || b.nilaiTotal - a.nilaiTotal);
    return send(res, 200, { rows });
  }
  if (url.pathname === '/api/guru/detail') {
    const t = url.searchParams.get('token');
    if (!SISWA[t]) return send(res, 404, { error: 'token?' });
    return send(res, 200, detail(t));
  }
  if (url.pathname === '/api/guru/ujian' && req.method === 'POST') {
    const b = await readBody(req);
    if (b.aksi === 'mulai') { S.ujian.status = 'berjalan'; S.ujian.dimulai = S.ujian.dimulai || Date.now(); }
    else if (b.aksi === 'tutup') {
      S.ujian.status = 'selesai';
      S.ujian.ditutup = Date.now();
      for (const s of Object.values(S.siswa)) {
        if (s.mulai && !s.selesaiPada) {
          s.selesaiPada = Date.now();
          s.log.push({ t: Date.now(), jenis: 'DITUTUP PENGAWAS', detail: '', serius: false });
        }
      }
    } else if (b.aksi === 'buka-lagi') { S.ujian.status = 'berjalan'; }
    save();
    return send(res, 200, overview());
  }
  if (url.pathname === '/api/guru/siswa' && req.method === 'POST') {
    const b = await readBody(req);
    const t = b.token;
    if (!SISWA[t]) return send(res, 404, { error: 'token?' });
    const s = st(t);
    if (b.aksi === 'buka-kunci') { s.terkunci = false; logEvent(t, 'DIBUKA', 'oleh guru dari dasbor', false); }
    else if (b.aksi === 'kunci') { s.terkunci = true; logEvent(t, 'DIKUNCI', 'oleh guru dari dasbor', false); }
    else if (b.aksi === 'reset-sesi') { s.sesi = null; s.lastSeen = 0; logEvent(t, 'RESET SESI', 'oleh guru (boleh login di perangkat lain)', false); }
    else if (b.aksi === 'tambah-waktu') {
      const m = Math.max(-60, Math.min(120, parseInt(b.menit, 10) || 0));
      s.tambahanMenit = (s.tambahanMenit || 0) + m;
      if (s.selesaiPada && m > 0 && S.ujian.status === 'berjalan') s.selesaiPada = null;
      logEvent(t, 'TAMBAH WAKTU', `${m} menit`, false);
    }
    else if (b.aksi === 'buka-kumpul') { s.selesaiPada = null; logEvent(t, 'PENGUMPULAN DIBATALKAN', 'oleh guru', false); }
    else if (b.aksi === 'nilai') {
      const v = b.skor === '' || b.skor == null ? undefined : Number(b.skor);
      if (v === undefined) delete s.nilaiManual[b.pid];
      else if (!Number.isNaN(v)) s.nilaiManual[b.pid] = v;
    }
    save();
    return send(res, 200, { ok: true });
  }
  if (url.pathname === '/api/guru/foto') {
    const t = url.searchParams.get('token');
    if (!SISWA[t]) return send(res, 404, { error: 'token?' });
    let files = [];
    try { files = fs.readdirSync(path.join(FOTO, t)).filter((f) => f.endsWith('.jpg')).sort(); } catch (_) { /* belum ada */ }
    return send(res, 200, files.map((f) => ({ url: `/guru/foto/${t}/${f}`, t: parseInt(f, 10), alasan: f.replace(/^\d+_|\.jpg$/g, '') })));
  }
  if (url.pathname === '/api/guru/logout' && req.method === 'POST') {
    GURU_SESI.delete(cookies(req).guru);
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: 'tidak ada' });
}

// ---------- ekspor, cetak, SEB ----------
function exportNilai() {
  const ids = examOf(Object.keys(SISWA)[0] || 'x').map((it) => it.id).sort();
  const rows = [['no', 'token', 'nama', 'asal_sekolah', 'status', 'mulai', 'selesai', 'pelanggaran', ...ids, 'otomatis', 'manual', 'total', 'catatan']];
  Object.values(SISWA).sort((a, b) => a.urut - b.urut).forEach((m) => {
    const s = S.siswa[m.token];
    const n = s ? nilai(m.token) : null;
    rows.push([
      m.urut, m.token, m.nama, m.kelas, statusSiswa(m.token), fmtT(s && s.mulai), fmtT(s && s.selesaiPada), s ? s.pelanggaran : 0,
      ...ids.map((id) => (n ? n.perSoal[id] : '')), n ? n.auto : '', n ? n.manual : '', n ? n.total : '',
      n && n.belumDinilai ? 'uraian belum dinilai' : '',
    ]);
  });
  return csv(rows);
}
function exportJawaban() {
  const rows = [['token', 'nama', 'asal_sekolah', 'no_soal', 'id_soal', 'bagian', 'jawaban', 'kunci', 'skor_otomatis', 'skor_manual', 'waktu_simpan']];
  Object.values(SISWA).sort((a, b) => a.urut - b.urut).forEach((m) => {
    const s = S.siswa[m.token];
    if (!s) return;
    examOf(m.token).forEach((it) => it.parts.forEach((p) => {
      const j = s.jawaban[p.pid] || {};
      rows.push([m.token, m.nama, m.kelas, it.no, it.id, p.key, j.v || '', p.answer || '(uraian)', Q.checkPart(p, j.v || '') ?? '', s.nilaiManual[p.pid] ?? '', fmtT(j.t)]);
    }));
  });
  return csv(rows);
}
function exportLog() {
  const rows = [['token', 'nama', 'asal_sekolah', 'waktu', 'kejadian', 'detail', 'dihitung_pelanggaran']];
  Object.values(SISWA).sort((a, b) => a.urut - b.urut).forEach((m) => {
    const s = S.siswa[m.token];
    if (!s) return;
    s.log.forEach((e) => rows.push([m.token, m.nama, m.kelas, fmtT(e.t), e.jenis, e.detail, e.serius ? 'ya' : '']));
  });
  return csv(rows);
}
function exportForensik() {
  const fMap = computeForensics();
  const rows = [['token', 'nama', 'asal_sekolah', 'nilai_total', 'risiko', 'skor_risiko', 'pelanggaran', 'putus_koneksi', 'tanpa_kamera', 'cepat_dibawah_floor', 'ekstrem_dibawah_50pct', 'burst', 'temuan_forensik']];
  Object.values(fMap)
    .sort((a, b) => b.skorRisiko - a.skorRisiko)
    .forEach((f) => {
      const m = SISWA[f.token];
      const n = nilai(f.token);
      rows.push([
        f.token, m.nama, m.kelas, n.total, f.risiko, f.skorRisiko, f.pelanggaran, f.putusKoneksi,
        f.tanpaKamera ? 'ya' : 'tidak', f.fastCount, f.extremeCount,
        f.burst ? `${f.burst.count} soal/${f.burst.spanMin}m (${f.burst.ids.join(', ')})` : '',
        f.alasan.join(' | '),
      ]);
    });
  return csv(rows);
}

function renderCetak(tokens, denganKunci) {
  const fmtPrint = (s) => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br>');
  const kindLabel = (it) => {
    if (it.parts.length === 1) {
      return { mcq: 'Pilihan ganda', mcma: 'Pilihan ganda kompleks', tf: 'Benar / Salah', short: 'Isian singkat', long: 'Uraian' }[it.parts[0].kind] || (it.section === 'A' ? 'Bagian A' : 'Uraian');
    }
    return it.section === 'A' ? 'Bagian A' : 'Uraian';
  };
  const blok = tokens.map((t) => {
    const m = SISWA[t];
    const items = examOf(t);
    const soal = items.map((it) => `
      <div class="q"><div class="qh">Soal ${it.no} <span>${kindLabel(it)} · ${it.parts.reduce((a, p) => a + p.points, 0)} poin</span>${denganKunci ? ` <em>[${esc(it.id)} · ${esc(it.bab)} · ${esc(it.topik)}]</em>` : ''}</div>
      ${it.passage ? `<div class="passage">${fmtPrint(it.passage)}</div>` : ''}
      <p>${fmtPrint(it.intro)}</p>
      ${it.code ? `<pre>${esc(it.code)}</pre>` : ''}
      ${it.svg ? `<div class="svgwrap">${it.svg}</div>` : ''}
      ${it.parts.map((p) => {
        const optsHtml = Array.isArray(p.options) && p.options.length
          ? `${p.kind === 'mcma' ? '<div class="hint">(Pilih semua yang benar)</div>' : ''}<ul class="opts">${p.options.map((o) => `<li><b>${esc(o.key)}.</b> ${fmtPrint(o.text)}</li>`).join('')}</ul>`
          : '';
        const boxHtml = p.kind === 'mcq' || p.kind === 'mcma' || p.kind === 'tf'
          ? `<div class="box obj">Jawaban${p.kind === 'mcma' ? ' (semua yang benar)' : p.kind === 'tf' ? ' (B / S)' : ''}:</div>`
          : `<div class="box ${esc(p.kind)}">Jawaban:</div>`;
        return `<div class="p">${p.prompt ? `<b>(${esc(p.key)})</b> ${fmtPrint(p.prompt)}` : ''}${optsHtml}
        ${denganKunci ? `<div class="k">Kunci: <b>${p.answer ? esc(p.answer) : '(uraian, lihat rubrik)'}</b>${Array.isArray(p.aliases) && p.aliases.length ? ` <span class="al">(juga diterima: ${esc(p.aliases.join(', '))})</span>` : ''}${p.rubric ? '<ul>' + p.rubric.map((x) => `<li>${fmtPrint(x)}</li>`).join('') + '</ul>' : ''}</div>` : boxHtml}</div>`;
      }).join('')}
      ${denganKunci && it.keyNotes ? `<div class="k">Catatan: ${fmtPrint(it.keyNotes)}</div>` : ''}
      </div>`).join('');
    return `<section><header><h1>${esc(CFG.judul)}${denganKunci ? ' — KUNCI' : ''}</h1><div>Nama: <b>${esc(m.nama)}</b> · Asal: ${esc(m.kelas)} · Kode varian: <b>${t}</b> · Waktu: ${CFG.durasiMenit} menit</div></header>${soal}</section>`;
  }).join('');
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${denganKunci ? 'Kunci' : 'Lembar soal'} ${esc(CFG.judul)}</title>
  <style>body{font:14px/1.45 system-ui,sans-serif;margin:24px;color:#111}section{page-break-after:always}header{border-bottom:2px solid #111;margin-bottom:12px}h1{font-size:18px;margin:0 0 4px}
  .q{margin:14px 0;page-break-inside:avoid}.qh{font-weight:700}.qh span{font-weight:400;color:#555}em{color:#a33;font-style:normal;font-size:12px}pre{background:#f4f4f4;padding:8px 10px;border-radius:4px;font:12.5px/1.4 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap}
  .passage{background:#f8fafc;border-left:3px solid #334155;padding:8px 10px;margin:6px 0;font-size:13.5px}.svgwrap{margin:8px 0;text-align:center}.svgwrap svg{max-width:100%;height:auto}
  .opts{list-style:none;padding:0;margin:6px 0}.opts li{margin:2px 0}.hint{font-size:12px;color:#555;font-style:italic;margin-top:4px}.al{font-size:12px;color:#555}
  .box{border:1px solid #999;min-height:28px;padding:4px 6px;color:#999;font-size:12px;margin-top:6px}.box.long{min-height:160px}.k{background:#fff6e0;border-left:3px solid #e0a000;padding:4px 8px;margin-top:6px}code{background:#f4f4f4;padding:0 3px}
  @media print{body{margin:0}}</style></head><body>${blok}</body></html>`;
}

function renderSEB(req) {
  const host = req.headers.host || `localhost:${CFG.port}`;
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim() === 'https' ? 'https' : 'http';
  const base = `${proto}://${host}`;
  const hostOnly = host.split(':')[0];
  const hashed = crypto.createHash('sha256').update(String(CFG.passwordKeluarSEB)).digest('hex');
  const t = (k, v) => `\t<key>${k}</key>\n\t<${v ? 'true' : 'false'}/>\n`;
  const s = (k, v) => `\t<key>${k}</key>\n\t<string>${esc(v)}</string>\n`;
  const i = (k, v) => `\t<key>${k}</key>\n\t<integer>${v}</integer>\n`;
  const body =
    s('originatorVersion', 'SEB_Win_3.0') +
    i('sebConfigPurpose', 0) +
    s('startURL', base + '/') +
    s('quitURL', base + '/keluar-seb') +
    t('quitURLConfirm', false) +
    t('allowQuit', true) +
    s('hashedQuitPassword', hashed) +
    t('sendBrowserExamKey', true) +
    i('browserViewMode', 1) +
    s('browserWindowTitleSuffix', 'Olympic CBT') +
    t('allowSwitchToApplications', false) +
    t('allowFlashFullscreen', false) +
    t('enableAppSwitcherCheck', true) +
    t('forceAppFolderInstall', true) +
    t('allowVirtualMachine', false) +
    t('allowScreenSharing', false) +
    t('allowDisplayMirroring', false) +
    i('allowedDisplaysMaxNumber', 1) +
    t('allowSiri', false) +
    t('allowDictation', false) +
    t('allowSpellCheck', false) +
    t('allowDictionaryLookup', false) +
    t('enablePrintScreen', false) +
    t('enablePrivateClipboard', true) +
    t('enableRightMouse', false) +
    t('allowDeveloperConsole', false) +
    t('enableBrowserWindowToolbar', false) +
    t('showReloadButton', true) +
    t('showTaskBar', true) +
    t('showTime', true) +
    t('showInputLanguage', false) +
    t('browserWindowAllowReload', true) +
    t('allowDownUploads', false) +
    t('allowPDFPlugIn', false) +
    t('enablePlugIns', false) +
    t('enableJava', false) +
    t('allowAudioCapture', false) +
    t('allowVideoCapture', !!CFG.kamera) +
    i('newBrowserWindowByLinkPolicy', 0) +
    i('newBrowserWindowByScriptPolicy', 0) +
    t('examSessionClearCookiesOnStart', true) +
    t('examSessionClearCookiesOnEnd', true) +
    t('URLFilterEnable', true) +
    t('URLFilterEnableContentFilter', false) +
    `\t<key>URLFilterRules</key>\n\t<array>\n\t\t<dict>\n\t\t\t<key>action</key>\n\t\t\t<integer>1</integer>\n\t\t\t<key>active</key>\n\t\t\t<true/>\n\t\t\t<key>expression</key>\n\t\t\t<string>${esc(hostOnly)}</string>\n\t\t\t<key>regex</key>\n\t\t\t<false/>\n\t\t</dict>\n\t</array>\n`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n${body}</dict>\n</plist>\n`;
}

// ---------- router ----------
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    if (p.startsWith('/api/guru/')) return apiGuru(req, res, url);
    if (p.startsWith('/api/')) return apiSiswa(req, res, url);
    if (p === '/' || p === '/index.html') {
      if (!bolehMasuk(req)) return serveFile(res, path.join(PUB, 'wajib-seb.html'));
      return serveFile(res, path.join(PUB, 'siswa.html'));
    }
    if (p.startsWith('/hp/')) {
      const kode = decodeURIComponent(p.slice(4)).replace(/\/+$/, '');
      if (!CFG.kodeHP || kode !== String(CFG.kodeHP)) return send(res, 404, 'Tautan tidak berlaku.', 'text/plain; charset=utf-8');
      const aman = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      return send(res, 302, '', 'text/plain', { Location: '/', 'Set-Cookie': `hp=${encodeURIComponent(CFG.kodeHP)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200${aman}` });
    }
    if (p === '/guru' || p === '/guru/') return serveFile(res, path.join(PUB, 'guru.html'));
    if (p === '/ujian.seb') return send(res, 200, renderSEB(req), 'application/seb', { 'Content-Disposition': 'attachment; filename="ujian.seb"' });
    if (p === '/keluar-seb') return send(res, 200, '<!doctype html><meta charset="utf-8"><p style="font:16px system-ui;margin:40px">Ujian selesai. Safe Exam Browser akan ditutup.</p>', 'text/html; charset=utf-8');
    if (p.startsWith('/static/')) {
      const f = path.normalize(path.join(PUB, p.slice(8)));
      if (!f.startsWith(PUB)) return send(res, 403, 'no', 'text/plain');
      return serveFile(res, f);
    }
    if (p.startsWith('/guru/')) {
      if (!guruOk(req)) { res.writeHead(302, { Location: '/guru' }); return res.end(); }
      const ts = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      if (p === '/guru/export/nilai.csv') return send(res, 200, exportNilai(), 'text/csv; charset=utf-8', { 'Content-Disposition': `attachment; filename="nilai-${ts}.csv"` });
      if (p === '/guru/export/jawaban.csv') return send(res, 200, exportJawaban(), 'text/csv; charset=utf-8', { 'Content-Disposition': `attachment; filename="jawaban-${ts}.csv"` });
      if (p === '/guru/export/log.csv') return send(res, 200, exportLog(), 'text/csv; charset=utf-8', { 'Content-Disposition': `attachment; filename="log-kejadian-${ts}.csv"` });
      if (p === '/guru/export/forensik.csv') return send(res, 200, exportForensik(), 'text/csv; charset=utf-8', { 'Content-Disposition': `attachment; filename="audit-forensik-${ts}.csv"` });
      if (p === '/guru/cetak') {
        const t = url.searchParams.get('token');
        const tokens = t ? [t].filter((x) => SISWA[x]) : Object.values(SISWA).sort((a, b) => a.urut - b.urut).map((m) => m.token);
        return send(res, 200, renderCetak(tokens, url.searchParams.get('kunci') === '1'), 'text/html; charset=utf-8');
      }
      if (p === '/guru/kartu-token') {
        const cards = Object.values(SISWA).sort((a, b) => a.urut - b.urut).map((m) => `<div class="c"><div>${esc(CFG.judul)}</div><b>${esc(m.nama)}</b><span>${esc(m.kelas)}</span><div class="t">${m.token}</div><small>Buka: ${String(req.headers['x-forwarded-proto'] || '').startsWith('https') ? 'https' : 'http'}://${esc(req.headers.host || '')}/</small></div>`).join('');
        return send(res, 200, `<!doctype html><meta charset="utf-8"><title>Kartu token</title><style>body{font:13px system-ui;margin:10px}.w{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.c{border:1px dashed #888;padding:8px;page-break-inside:avoid}.c b{display:block;font-size:15px}.t{font:700 22px ui-monospace,monospace;letter-spacing:3px;margin:4px 0}small{color:#555}</style><div class="w">${cards}</div>`, 'text/html; charset=utf-8');
      }
      const fm = /^\/guru\/foto\/([A-Z0-9]+)\/(\d+_[a-z0-9-]+\.jpg)$/i.exec(p);
      if (fm) {
        return fs.readFile(path.join(FOTO, fm[1], fm[2]), (err, data) => {
          if (err) return send(res, 404, 'Tidak ditemukan', 'text/plain');
          res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': data.length, 'Cache-Control': 'private, max-age=86400, immutable' });
          res.end(data);
        });
      }
      if (p === '/guru/seb') return send(res, 200, renderSEB(req), 'application/seb', { 'Content-Disposition': 'attachment; filename="ujian.seb"' });
    }
    return send(res, 404, 'Tidak ditemukan', 'text/plain; charset=utf-8');
  } catch (e) {
    console.error(e);
    return send(res, 500, { error: 'Kesalahan server' });
  }
});
server.keepAliveTimeout = 65000;

const shutdown = () => {
  try { dirty = true; flush(); } catch (_) { /* abaikan */ }
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

if (require.main === module) {
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') console.error(`\nPORT ${CFG.port} SUDAH DIPAKAI program lain. Tutup program itu atau ganti "port" di config.json.\n`);
    else console.error(e);
    process.exit(1);
  });
  server.listen(CFG.port, () => {
    const ips = [];
    for (const list of Object.values(os.networkInterfaces())) {
      for (const a of list || []) if (a.family === 'IPv4' && !a.internal) ips.push(a.address);
    }
    console.log('==============================================');
    console.log(` ${CFG.judul} — Olympic CBT berjalan`);
    console.log(` Paket soal        : ${CFG.examPack}`);
    console.log(` Peserta terdaftar : ${Object.keys(SISWA).length}`);
    console.log(` Total poin        : ${Q.TOTAL_POINTS}`);
    ips.forEach((ip) => {
      console.log(` Siswa buka        : http://${ip}:${CFG.port}/`);
      console.log(` Dasbor guru       : http://${ip}:${CFG.port}/guru`);
    });
    if (!ips.length) console.log(` Siswa buka        : http://localhost:${CFG.port}/`);
    console.log(` Wajib SEB         : ${CFG.wajibSEB ? (CFG.sebConfigKey ? 'YA (ConfigKeyHash)' : 'YA') : 'tidak'}`);
    if (CFG.wajibSEB && CFG.kodeHP) console.log(` Tautan khusus HP  : <alamat>/hp/${CFG.kodeHP}`);
    console.log(' Tekan Ctrl+C untuk berhenti (data tersimpan di folder data/).');
    console.log('==============================================');
    if (CFG.daftarMandiri) console.log(` Daftar mandiri    : AKTIF, kode akses ${CFG.kodeAkses}`);
    if (CFG.passwordGuru === 'ganti-password-ini') console.log(' PERINGATAN: ganti passwordGuru di config.json sebelum ujian!');
  });
}

module.exports = { server, CFG, Q, flush };
