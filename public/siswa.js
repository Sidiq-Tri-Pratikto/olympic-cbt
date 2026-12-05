'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const isSEB = /SEB/i.test(navigator.userAgent);
  // iPhone (Safari) tidak mendukung layar penuh untuk halaman web: jangan paksa, cukup deteksi pindah aplikasi
  const tanpaFS = isSEB || !(document.fullscreenEnabled && document.documentElement.requestFullscreen);
  let sesi = sessionStorage.getItem('sesi') || '';
  let info = null;          // payload status terakhir dari server
  let soal = null;          // daftar soal
  let jawaban = {};         // pid -> string
  let kotor = {};           // pid -> true (belum terkirim)
  let antre = [];           // kejadian yang belum terkirim
  let offset = 0;           // selisih jam server - lokal
  let idx = 0;              // soal yang tampil
  let fase = 'login';       // login | tunggu | ujian | selesai
  let lastSerius = 0;
  let syncJalan = false;
  let kumpulTerkirim = false;
  let stream = null;        // kamera
  let tanpaKamera = false;
  let camGagal = 0;

  // ---------- util ----------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  function tampil(v) { ['v-login', 'v-tunggu', 'v-ujian', 'v-selesai'].forEach((x) => $(x).classList.toggle('hidden', x !== v)); }
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), 3500); }
  async function api(path, body) {
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sesi': sesi }, body: JSON.stringify(body || {}), cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || ('HTTP ' + r.status)); e.status = r.status; e.relogin = j.relogin; throw e; }
    if (j.now) offset = j.now - Date.now();
    return j;
  }
  const backupKey = () => 'jwb:' + (info ? info.token : '');
  function simpanLokal() { try { localStorage.setItem(backupKey(), JSON.stringify(jawaban)); } catch (_) { /* abaikan */ } }

  // ---------- watermark nama ----------
  function watermark(teks) {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='360' height='180'><text x='10' y='100' transform='rotate(-20 180 90)' font-family='sans-serif' font-size='16' fill='rgba(120,120,120,0.10)'>${esc(teks)}</text></svg>`;
    $('watermark').style.backgroundImage = `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
  }

  // ---------- kejadian / pelanggaran ----------
  function catat(jenis, detail, serius) {
    if (fase !== 'ujian') return;
    const now = Date.now();
    // blur + visibility + keluar layar penuh sering terjadi bersamaan: hitung sekali
    if (serius && now - lastSerius < 3000) serius = false;
    if (serius) lastSerius = now;
    antre.push({ jenis, detail: detail || '', serius: !!serius });
    if (serius) { setTimeout(sync, 50); setTimeout(() => foto('pelanggaran'), 700); }
  }
  window.addEventListener('blur', () => catat('PINDAH JENDELA', 'halaman ujian kehilangan fokus', true));
  window.addEventListener('focus', () => { if (fase === 'ujian' && Date.now() - lastSerius < 120000) setTimeout(() => foto('kembali'), 600); });

  // ---------- kamera ----------
  function pasangStream(st) {
    stream = st;
    const vMain = $('cam'), vMini = $('cam-mini');
    if (vMain) { vMain.srcObject = st; vMain.play().catch(() => {}); }
    if (vMini) { vMini.srcObject = st; vMini.play().catch(() => {}); }
    $('cam-wrap').classList.remove('hidden');
    st.getVideoTracks().forEach((tr) => (tr.onended = () => {
      stream = null; $('cam-wrap').classList.add('hidden');
      catat('KAMERA MATI', 'kamera terputus atau dimatikan', false);
      toast('Kamera terputus. Coba nyalakan lagi bila bisa.');
      if (fase === 'ujian') setTimeout(() => nyalakanKamera(true), 2000);
    }));
  }
  async function nyalakanKamera(diam) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Browser ini tidak mendukung kamera.');
    const st = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' }, audio: false });
    pasangStream(st);
    if (fase === 'ujian' && diam) catat('KAMERA NYALA LAGI', '', false);
    return st;
  }
  async function foto(alasan) {
    if (!stream || !sesi || (fase !== 'ujian' && alasan !== 'mulai')) return;
    // Pilih elemen video yang sedang terlihat (#cam-mini saat ujian) agar frame tidak membeku/hitam
    const vMini = $('cam-mini'), vMain = $('cam');
    const v = (fase === 'ujian' && vMini && vMini.videoWidth > 0) ? vMini : (vMain && vMain.videoWidth > 0 ? vMain : vMini);
    const c = document.createElement('canvas');
    let drew = false;
    try {
      const track = stream.getVideoTracks()[0];
      if (typeof ImageCapture === 'function' && track && track.readyState === 'live') {
        const ic = new ImageCapture(track);
        const bmp = await ic.grabFrame();
        c.width = 320;
        c.height = Math.round((320 * bmp.height) / bmp.width) || 240;
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        if (bmp.close) bmp.close();
        drew = true;
      }
    } catch (_) { /* fallback ke elemen video aktif */ }
    if (!drew) {
      if (!v || !v.videoWidth) return;
      if (v.paused) { try { await v.play(); } catch (_) { /* abaikan */ } }
      c.width = 320;
      c.height = Math.round((320 * v.videoHeight) / v.videoWidth) || 240;
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    }
    const img = c.toDataURL('image/jpeg', 0.65);
    fetch('/api/foto', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sesi': sesi }, body: JSON.stringify({ img, alasan }) }).catch(() => {});
  }
  function jadwalFoto() {
    const dasar = ((info && info.intervalFotoDetik) || 20) * 1000;
    setTimeout(() => { if (fase === 'ujian') foto('berkala'); if (fase !== 'selesai') jadwalFoto(); }, dasar * (0.6 + Math.random() * 0.8));
  }
  $('btn-cam').onclick = async () => {
    $('cam-msg').textContent = 'Meminta izin kamera…';
    try { await nyalakanKamera(); $('cam-msg').textContent = 'Kamera aktif. Pastikan wajahmu terlihat jelas.'; $('btn-cam').classList.add('hidden'); if (info) terima(info); }
    catch (err) {
      camGagal++;
      const tidakAda = /NotFound|DevicesNotFound|Overconstrained|NotReadable/.test(err.name || '') || /tidak mendukung/.test(err.message || '');
      $('cam-msg').textContent = tidakAda ? 'Kamera tidak ditemukan di perangkat ini. Tidak apa-apa, tekan "Lanjut tanpa kamera".'
        : 'Kamera tidak bisa dinyalakan (' + (err.name || err.message) + '). Izinkan akses kamera di browser lalu coba lagi, atau lanjut tanpa kamera.';
      $('btn-tanpa-cam').classList.remove('hidden');
    }
  };
  $('btn-tanpa-cam').onclick = () => { tanpaKamera = true; $('btn-tanpa-cam').classList.add('hidden'); $('cam-msg').textContent = 'Lanjut tanpa kamera. Ini tercatat.'; if (info) terima(info); };

  document.addEventListener('visibilitychange', () => { if (document.hidden) catat('TAB DISEMBUNYIKAN', 'pindah tab/aplikasi atau layar diminimalkan', true); });
  document.addEventListener('fullscreenchange', () => {
    if (fase !== 'ujian' || tanpaFS) return;
    if (!document.fullscreenElement) { catat('KELUAR LAYAR PENUH', '', true); cekLayarPenuh(); } else $('ov-fs').classList.add('hidden');
  });
  ['copy', 'cut', 'paste', 'drop', 'dragstart', 'contextmenu', 'selectstart'].forEach((ev) => document.addEventListener(ev, (e) => {
    if (fase !== 'ujian') return;
    if (ev === 'selectstart' && e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    e.preventDefault();
    if (ev === 'paste' || ev === 'drop') { catat('TEMPEL DIBLOKIR', 'mencoba menempelkan teks', false); toast('Tempel (paste) tidak diizinkan.'); }
    if (ev === 'copy' || ev === 'cut') catat('SALIN DIBLOKIR', '', false);
  }, true));
  document.addEventListener('beforeinput', (e) => {
    if (fase === 'ujian' && /insertFromPaste|insertFromDrop|insertReplacementText/.test(e.inputType || '')) { e.preventDefault(); catat('TEMPEL DIBLOKIR', e.inputType, false); }
  }, true);
  document.addEventListener('keydown', (e) => {
    if (fase !== 'ujian') return;
    const k = (e.key || '').toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    const blok = (mod && ['c', 'v', 'x', 'a', 'p', 's', 'u', 'f', 'g', 'o', 'n', 't', 'w', 'j', 'h', 'd', 'e', 'l', 'k'].includes(k)) ||
      (mod && e.shiftKey && ['i', 'j', 'c'].includes(k)) || k === 'f12' || k === 'printscreen' || (e.altKey && k === 'tab');
    if (blok) {
      if (k === 'a' && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return; // pilih semua di kotak jawaban boleh
      e.preventDefault(); e.stopPropagation();
      catat('PINTASAN DIBLOKIR', (mod ? (e.metaKey ? 'Cmd+' : 'Ctrl+') : '') + (e.shiftKey ? 'Shift+' : '') + e.key, false);
    }
  }, true);
  window.addEventListener('beforeunload', (e) => { if (fase === 'ujian') { e.preventDefault(); e.returnValue = ''; } });

  function cekLayarPenuh() {
    if (tanpaFS || fase !== 'ujian') { $('ov-fs').classList.add('hidden'); return; }
    $('ov-fs').classList.toggle('hidden', !!document.fullscreenElement);
  }
  async function masukLayarPenuh() {
    if (tanpaFS) return true;
    try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); return true; } catch (_) { return false; }
  }
  $('btn-fs').onclick = async () => { await masukLayarPenuh(); cekLayarPenuh(); };

  // ---------- login ----------
  $('f-login').onsubmit = async (e) => {
    e.preventDefault(); $('login-err').textContent = '';
    try {
      const j = await api('/api/login', { token: $('in-token').value });
      sesi = j.sesi; sessionStorage.setItem('sesi', sesi);
      terima(j);
    } catch (err) { $('login-err').textContent = err.message; }
  };

  $('f-daftar').onsubmit = async (e) => {
    e.preventDefault(); $('daftar-err').textContent = '';
    try {
      const j = await api('/api/daftar', { nama: $('in-nama').value, sekolah: $('in-sekolah').value, kode: $('in-kode').value });
      sesi = j.sesi; sessionStorage.setItem('sesi', sesi);
      $('t-token').textContent = j.token; $('t-token-baru').classList.remove('hidden');
      terima(j);
    } catch (err) { $('daftar-err').textContent = err.message; }
  };
  if (isSEB) $('btn-keluar-login').classList.remove('hidden');
  fetch('/api/info', { cache: 'no-store' }).then((r) => r.json()).then((j) => {
    if (j.judul) { $('judul').textContent = j.judul; document.title = j.judul; }
    if (j.daftarMandiri) $('daftar-box').classList.remove('hidden');
  }).catch(() => {});

  function terima(j) {
    info = j;
    if (j.status === 'selesai' || (fase === 'ujian' && j.ujian === 'selesai')) return keSelesai();
    if (fase === 'login' || fase === 'tunggu') {
      fase = 'tunggu'; tampil('v-tunggu');
      $('t-nama').textContent = j.nama; $('t-info').textContent = `${j.kelas ? j.kelas + ' · ' : ''}Token / kode varian ${j.token}`;
      $('t-durasi').textContent = j.durasiMenit; $('t-batas').textContent = j.batasPelanggaran || '—';
      if (j.ringkasanSoal && $('t-skor-list')) {
        const rs = j.ringkasanSoal;
        const bk = rs.byKind || null;
        $('t-skor-total').textContent = `Struktur soal & penilaian (total ${rs.totalPoin} poin)`;
        const li = [];
        const hasObj = bk ? ((bk.mcq || 0) + (bk.mcma || 0) + (bk.tf || 0) > 0) : false;
        const hasShort = bk ? ((bk.short || 0) > 0) : true;
        const labelA = bk
          ? (hasObj && hasShort ? 'Soal Objektif & Isian' : hasObj ? 'Soal Objektif' : 'Isian Singkat')
          : 'Isian Singkat';
        if (rs.jumlahA) li.push(`<li><b>Bagian A · ${labelA} (${rs.jumlahA} soal):</b> total <b>${rs.poinA} poin</b> (dinilai otomatis).</li>`);
        if (rs.jumlahB) {
          if (rs.poinBOtomatis > 0 && rs.poinBManual > 0) {
            li.push(`<li><b>Bagian B · Uraian (${rs.jumlahB} soal):</b> total <b>${rs.poinB} poin</b> — bagian pasti dinilai otomatis (${rs.poinBOtomatis} poin), penjelasan langkah dinilai guru (${rs.poinBManual} poin).</li>`);
          } else if (rs.poinBManual > 0) {
            li.push(`<li><b>Bagian B · Uraian (${rs.jumlahB} soal):</b> total <b>${rs.poinB} poin</b> (dinilai guru berdasarkan rubrik).</li>`);
          } else {
            li.push(`<li><b>Bagian B (${rs.jumlahB} soal):</b> total <b>${rs.poinB} poin</b>.</li>`);
          }
        }
        if (bk) {
          const jenis = [];
          if (bk.mcq) jenis.push(`Pilihan Ganda (${bk.mcq})`);
          if (bk.mcma) jenis.push(`Pilihan Ganda Kompleks (${bk.mcma})`);
          if (bk.tf) jenis.push(`Benar/Salah (${bk.tf})`);
          if (bk.short) jenis.push(`Isian Singkat (${bk.short})`);
          if (bk.long) jenis.push(`Uraian (${bk.long})`);
          if (jenis.length) li.push(`<li><b>Jenis soal:</b> ${jenis.join(' · ')}.</li>`);
        }
        li.push('<li><b>Tidak ada pengurangan nilai</b> untuk jawaban salah atau kosong (skor 0).</li>');
        if (!bk || bk.short > 0) li.push('<li>Untuk <b>isian singkat</b>, tulis angka/jawabannya saja tanpa satuan atau kalimat tambahan; bila diminta beberapa nilai, pisahkan dengan <b>spasi</b>.</li>');
        if (bk && bk.mcma > 0) li.push('<li>Untuk <b>pilihan ganda kompleks</b>, pilih <b>semua</b> pernyataan atau opsi yang benar.</li>');
        $('t-skor-list').innerHTML = li.join('');
      }
      $('judul').textContent = j.judul; document.title = j.judul;
      watermark(`${j.nama} · ${j.token}`);
      const b = $('btn-mulai');
      if (j.status === 'mengerjakan' || j.status === 'terkunci') { b.disabled = false; b.textContent = 'Lanjutkan ujian (layar penuh)'; }
      else if (j.ujian === 'berjalan') { b.disabled = false; b.textContent = 'Mulai ujian (layar penuh)'; }
      else { b.disabled = true; b.textContent = j.ujian === 'selesai' ? 'Ujian sudah ditutup.' : 'Menunggu ujian dibuka…'; }
      if (j.kamera) {
        $('cam-box').classList.remove('hidden');
        if (!window.isSecureContext && !tanpaKamera) { tanpaKamera = true; $('btn-cam').classList.add('hidden'); $('cam-msg').textContent = 'Kamera hanya bisa dipakai lewat alamat https. Ujian dilanjutkan tanpa kamera.'; }
        if (!stream && !tanpaKamera && !b.disabled) { b.disabled = true; b.textContent = 'Nyalakan kamera terlebih dahulu'; }
      }
      const bolehKeluar = isSEB && j.status !== 'mengerjakan' && j.status !== 'terkunci';
      $('btn-keluar-tunggu').classList.toggle('hidden', !bolehKeluar);
      $('t-keluar-note').classList.toggle('hidden', !bolehKeluar);
    }
    if (fase === 'ujian') {
      $('ov-kunci').classList.toggle('hidden', !j.terkunci);
      const l = $('u-langgar');
      l.classList.toggle('hidden', !j.pelanggaran);
      l.textContent = `pelanggaran: ${j.pelanggaran}${j.batasPelanggaran ? '/' + j.batasPelanggaran : ''}`;
    }
  }

  $('btn-mulai').onclick = async () => {
    $('tunggu-err').textContent = '';
    const ok = await masukLayarPenuh();
    if (!ok && !isSEB) { $('tunggu-err').textContent = 'Browser menolak layar penuh. Coba lagi, atau gunakan Chrome/Edge/Firefox terbaru.'; return; }
    try {
      const j = await api('/api/mulai');
      soal = j.soal;
      let lokal = {};
      try { lokal = JSON.parse(localStorage.getItem('jwb:' + j.token) || '{}'); } catch (_) { /* abaikan */ }
      jawaban = { ...lokal, ...j.jawaban };
      // jawaban lokal yang belum sampai ke server dikirim ulang
      for (const [k, v] of Object.entries(lokal)) if ((j.jawaban || {})[k] !== v) kotor[k] = true;
      fase = 'ujian'; info = j;
      $('u-nama').textContent = j.nama; $('u-kode').textContent = j.token;
      tampil('v-ujian'); terapkanUkuranTeks(); render(); terima(j); cekLayarPenuh();
      if (stream && $('cam-mini')) { $('cam-mini').srcObject = stream; $('cam-mini').play().catch(() => {}); }
      if (window.screen && window.screen.isExtended) catat('LAYAR GANDA', 'perangkat memakai lebih dari satu monitor', false);
      if (info.kamera) {
        if (tanpaKamera || !stream) catat('TANPA KAMERA', window.isSecureContext ? 'siswa memilih lanjut tanpa kamera' : 'koneksi bukan https', false);
        setTimeout(() => foto('mulai'), 1500); jadwalFoto();
      }
    } catch (err) { $('tunggu-err').textContent = err.message; }
  };

  // ---------- pengatur ukuran teks ----------
  const FS_STEPS = [15, 17, 19, 21];
  let fsIdx = 1;
  try {
    const savedFs = parseInt(localStorage.getItem('qfs'), 10);
    if (savedFs >= 0 && savedFs < FS_STEPS.length) fsIdx = savedFs;
  } catch (_) { /* abaikan */ }
  function terapkanUkuranTeks() {
    $('u-soal').style.setProperty('--qfs', FS_STEPS[fsIdx] + 'px');
    $('btn-fs-dec').disabled = fsIdx === 0;
    $('btn-fs-inc').disabled = fsIdx === FS_STEPS.length - 1;
    $('btn-fs-rst').classList.toggle('on', fsIdx === 1);
    try { localStorage.setItem('qfs', String(fsIdx)); } catch (_) { /* abaikan */ }
  }
  $('btn-fs-dec').onclick = () => { if (fsIdx > 0) { fsIdx--; terapkanUkuranTeks(); } };
  $('btn-fs-rst').onclick = () => { fsIdx = 1; terapkanUkuranTeks(); };
  $('btn-fs-inc').onclick = () => { if (fsIdx < FS_STEPS.length - 1) { fsIdx++; terapkanUkuranTeks(); } };

  // ---------- syntax highlighter C++ & logika ----------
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
    if (!code.includes('\n') && !code.includes(';') && /\b(and|or|xor|not)\b/.test(code)) {
      return `<div class="exprbox">${highlightLogic(code)}</div>`;
    }
    const lines = code.split('\n');
    const rows = lines.map((ln, i) => `<tr><td class="ln">${i + 1}</td><td class="cl">${highlightCppLine(ln)}</td></tr>`).join('');
    return `<div class="codebox"><div class="codebox-head"><span>Kode C++</span><span>${lines.length} baris</span></div><div class="codebox-scroll"><table><tbody>${rows}</tbody></table></div></div>`;
  }

  // ---------- ilustrasi visual soal (adaptif per varian, tanpa membocorkan jawaban) ----------
  function renderIlustrasiA16(intro) {
    const dim = /berukuran\s+(\d+)\s+baris\s*×\s*(\d+)\s+kolom/.exec(intro);
    const cmdM = /rangkaian perintah\s*\(([^)]+)\)\s*sebanyak\s*(\d+)\s*kali/.exec(intro);
    if (!dim || !cmdM) return '';
    const R = Math.min(12, Math.max(2, parseInt(dim[1], 10)));
    const C = Math.min(12, Math.max(2, parseInt(dim[2], 10)));
    const rep = parseInt(cmdM[2], 10);
    const cmds = cmdM[1].split(',').map((s) => s.trim()).filter(Boolean);

    const cs = 24, gx = 48, gy = 40, gw = C * cs, gh = R * cs;
    const cx = gx + gw + 102, cy = gy + Math.max(gh / 2, 76);
    const vw = gx + gw + 196, vh = Math.max(gy + gh + 36, 224);
    const r0 = Math.floor(R / 2), c0 = Math.floor(C / 2);
    const rx = gx + c0 * cs + cs / 2, ry = gy + r0 * cs + cs / 2;

    let lines = '';
    for (let c = 1; c < C; c++) lines += `<line x1="${gx + c * cs}" y1="${gy}" x2="${gx + c * cs}" y2="${gy + gh}" stroke="#cbd5e1" stroke-width="1"/>`;
    for (let r = 1; r < R; r++) lines += `<line x1="${gx}" y1="${gy + r * cs}" x2="${gx + gw}" y2="${gy + r * cs}" stroke="#cbd5e1" stroke-width="1"/>`;
    let labels = '';
    for (let c = 0; c < C; c++) labels += `<text x="${gx + c * cs + cs / 2}" y="${gy - 7}" text-anchor="middle" font-size="11" fill="#64748b">${c + 1}</text>`;
    for (let r = 0; r < R; r++) labels += `<text x="${gx - 8}" y="${gy + r * cs + cs / 2 + 4}" text-anchor="end" font-size="11" fill="#64748b">${r + 1}</text>`;

    const svg = `<svg viewBox="0 0 ${vw} ${vh}" width="${vw}" height="${vh}" role="img" aria-label="Ilustrasi papan ${R} baris kali ${C} kolom dan kompas arah robot">
      <defs>
        <marker id="arr-o" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,1 L8,5 L0,9 Z" fill="#c2410c"/></marker>
        <marker id="arr-p" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,1 L8,5 L0,9 Z" fill="#6d28d9"/></marker>
      </defs>
      <text x="${gx + gw / 2}" y="16" text-anchor="middle" font-size="12" font-weight="700" fill="#334155">${C} kolom</text>
      <text x="14" y="${gy + gh / 2}" text-anchor="middle" font-size="12" font-weight="700" fill="#334155" transform="rotate(-90 14 ${gy + gh / 2})">${R} baris</text>
      ${labels}
      <rect x="${gx}" y="${gy}" width="${gw}" height="${gh}" rx="4" fill="#ffffff" stroke="#334155" stroke-width="2"/>
      ${lines}
      <rect x="${gx + c0 * cs + 1}" y="${gy + r0 * cs + 1}" width="${cs - 2}" height="${cs - 2}" fill="#dbeafe"/>
      <circle cx="${rx}" cy="${ry}" r="8.5" fill="#1d4ed8"/>
      <path d="M${rx},${ry - 4.5} L${rx},${ry + 4.5} M${rx - 3.5},${ry - 1} L${rx},${ry - 4.5} L${rx + 3.5},${ry - 1}" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="${gx + gw / 2}" y="${gy + gh + 20}" text-anchor="middle" font-size="11.5" fill="#475569">Contoh posisi awal · hadap Utara (↑)</text>

      <circle cx="${cx}" cy="${cy}" r="42" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5"/>
      <line x1="${cx}" y1="${cy - 28}" x2="${cx}" y2="${cy + 28}" stroke="#e2e8f0" stroke-width="1"/>
      <line x1="${cx - 28}" y1="${cy}" x2="${cx + 28}" y2="${cy}" stroke="#e2e8f0" stroke-width="1"/>
      <path d="M${cx},${cy + 14} L${cx},${cy - 15} M${cx - 6},${cy - 8} L${cx},${cy - 16} L${cx + 6},${cy - 8}" fill="none" stroke="#1d4ed8" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="${cx}" y="${cy - 48}" text-anchor="middle" font-size="12.5" font-weight="700" fill="#1d4ed8">Utara (U)</text>
      <text x="${cx + 50}" y="${cy + 4}" text-anchor="start" font-size="12" font-weight="700" fill="#475569">T</text>
      <text x="${cx}" y="${cy + 58}" text-anchor="middle" font-size="12" font-weight="700" fill="#475569">S</text>
      <text x="${cx - 50}" y="${cy + 4}" text-anchor="end" font-size="12" font-weight="700" fill="#475569">B</text>
      <path d="M${cx - 12},${cy - 34} A36,36 0 0,0 ${cx - 34},${cy - 10}" fill="none" stroke="#c2410c" stroke-width="2" marker-end="url(#arr-o)"/>
      <path d="M${cx + 12},${cy - 34} A36,36 0 0,1 ${cx + 34},${cy - 10}" fill="none" stroke="#6d28d9" stroke-width="2" marker-end="url(#arr-p)"/>
      <text x="${cx - 34}" y="${cy - 32}" text-anchor="end" font-size="11" font-weight="600" fill="#c2410c">↺ kiri</text>
      <text x="${cx + 34}" y="${cy - 32}" text-anchor="start" font-size="11" font-weight="600" fill="#6d28d9">kanan ↻</text>
      <text x="${cx}" y="${cy + 76}" text-anchor="middle" font-size="11" fill="#64748b">Putar 90° tanpa berpindah</text>
    </svg>`;

    const chips = cmds.map((c, i) => {
      const lc = c.toLowerCase();
      const cls = lc.includes('kiri') ? 'l' : lc.includes('kanan') ? 'k' : 'm';
      const ico = lc.includes('kiri') ? '↺' : lc.includes('kanan') ? '↻' : '↑';
      const lbl = lc.includes('kiri') ? 'Putar kiri' : lc.includes('kanan') ? 'Putar kanan' : 'Maju 1 petak';
      return `<span class="cmd-chip ${cls}">${i + 1}. ${ico} ${lbl}</span>`;
    }).join('<span class="cmd-arr">→</span>');

    return `<div class="ilust">
      <div class="ilust-head"><span>Ilustrasi Papan &amp; Arah Robot</span><span>Batas papan tidak boleh dilewati</span></div>
      <div class="ilust-body">
        <div class="ilust-svgwrap">${svg}</div>
        <div class="cmd-wrap">
          <div class="cmd-top"><b>Rangkaian perintah dalam 1 siklus:</b><span class="cmd-rep">Ulangi ${rep}× berturut-turut</span></div>
          <div class="cmd-row">${chips}</div>
        </div>
      </div>
    </div>`;
  }

  function renderIlustrasiB2(intro) {
    const pairs = [...intro.matchAll(/(\d+)\s*→\s*(\d+)/g)].map((m) => [parseInt(m[1], 10), parseInt(m[2], 10)]);
    if (pairs.length !== 9) return '';
    const map = {};
    pairs.forEach(([a, b]) => { map[a] = b; });
    const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
    let ex = 1;
    for (let i = 1; i <= 9; i++) { if (map[i] !== i) { ex = i; break; } }
    const dst = map[ex];
    const exLetter = letters[ex - 1];

    const cw = 48, ch = 50, gap = 10, sx = 24, cy = 40;
    const xOf = (pos) => sx + (pos - 1) * (cw + gap);
    const cxOf = (pos) => xOf(pos) + cw / 2;
    const x1 = cxOf(ex), x2 = cxOf(dst), midX = (x1 + x2) / 2;
    const span = Math.abs(x2 - x1);
    const bendY = cy + ch + Math.min(62, Math.max(36, 26 + span * 0.14));

    let cards = '';
    for (let i = 1; i <= 9; i++) {
      const x = xOf(i), cx = cxOf(i);
      const isSrc = i === ex, isDst = i === dst;
      const fill = isSrc ? '#eff6ff' : '#ffffff';
      const stroke = isSrc ? '#1d4ed8' : isDst ? '#2563eb' : '#cbd5e1';
      const sw = isSrc || isDst ? '2' : '1.5';
      const dash = isDst ? ' stroke-dasharray="4 3"' : '';
      cards += `<text x="${cx}" y="24" text-anchor="middle" font-size="12" font-weight="700" fill="${isSrc || isDst ? '#1d4ed8' : '#64748b'}">${i}</text>`;
      cards += `<rect x="${x}" y="${cy}" width="${cw}" height="${ch}" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${dash}/>`;
      cards += `<text x="${cx}" y="${cy + 32}" text-anchor="middle" font-size="20" font-weight="700" fill="${isSrc ? '#1d4ed8' : '#0f172a'}">${letters[i - 1]}</text>`;
    }

    const lblTxt = `contoh ${ex} → ${dst} (${exLetter} ke posisi ${dst})`;
    const lblW = Math.max(176, lblTxt.length * 6.8 + 16);
    const lblX = Math.max(12, Math.min(560 - lblW - 12, midX - lblW / 2));
    const lblY = bendY + 8;
    const vh = lblY + 28;

    const svg = `<svg viewBox="0 0 560 ${vh}" width="560" height="${vh}" role="img" aria-label="Ilustrasi 9 kartu awal ABCDEFGHI dan contoh pemindahan mantra">
      <defs>
        <marker id="arr-b2" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto"><path d="M0,1 L8,5 L0,9 Z" fill="#1d4ed8"/></marker>
      </defs>
      <text x="24" y="11" font-size="11" font-weight="600" fill="#64748b">Posisi:</text>
      ${cards}
      <path d="M${x1},${cy + ch + 2} Q${midX},${bendY + 14} ${x2},${cy + ch + 6}" fill="none" stroke="#1d4ed8" stroke-width="2.2" marker-end="url(#arr-b2)"/>
      <rect x="${lblX}" y="${lblY}" width="${lblW}" height="22" rx="11" fill="#dbeafe" stroke="#93c5fd" stroke-width="1"/>
      <text x="${lblX + lblW / 2}" y="${lblY + 15}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#1e40af">${esc(lblTxt)}</text>
    </svg>`;

    const posRow = pairs.map(([a]) => `<td class="pos${a === ex ? ' hi' : ''}">${a}</td>`).join('');
    const arrRow = pairs.map(() => `<td class="arr">↓</td>`).join('');
    const dstRow = pairs.map(([a, b]) => `<td class="dst${a === ex ? ' hi' : ''}">${b}</td>`).join('');

    return `<div class="ilust">
      <div class="ilust-head"><span>Ilustrasi Susunan Awal &amp; Aturan Mantra</span><span>9 kartu berpindah bersamaan</span></div>
      <div class="ilust-body">
        <div class="ilust-svgwrap">${svg}</div>
        <p class="ilust-cap">Contoh membaca aturan <b>${ex} → ${dst}</b>: kartu yang sedang berada di posisi <b>${ex}</b> (mula-mula <b>${exLetter}</b>) berpindah ke posisi <b>${dst}</b>. Seluruh 9 kartu berpindah <b>secara bersamaan</b> setiap kali mantra diucapkan.</p>
        <div class="map-tbl-wrap">
          <table class="map-tbl" aria-label="Tabel aturan perpindahan mantra">
            <tbody>
              <tr><th>Posisi asal (i)</th>${posRow}</tr>
              <tr><th>Pindah ke</th>${arrRow}</tr>
              <tr><th>Posisi tujuan p(i)</th>${dstRow}</tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>`;
  }

  function renderIlustrasiA12(intro) {
    const tM = /berisi\s+(\d+)\s+bola/.exec(intro);
    const xM = /adalah\s+(\d+)\./.exec(intro);
    if (!tM || !xM) return '';
    const T = parseInt(tM[1], 10), X = parseInt(xM[1], 10);
    const beda = /BERBEDA/.test(intro);

    const targetBalls = beda
      ? `<circle cx="432" cy="64" r="15" fill="#ef4444" stroke="#b91c1c" stroke-width="1.5"/>
         <circle cx="468" cy="64" r="15" fill="#3b82f6" stroke="#1d4ed8" stroke-width="1.5"/>
         <text x="450" y="99" text-anchor="middle" font-size="12.5" font-weight="700" fill="#166534">PASTI 2 warna berbeda</text>
         <text x="450" y="117" text-anchor="middle" font-size="11" fill="#64748b">mis. merah &amp; biru / hijau</text>`
      : `<circle cx="418" cy="64" r="14" fill="#ef4444" stroke="#b91c1c" stroke-width="1.5"/>
         <circle cx="450" cy="64" r="14" fill="#3b82f6" stroke="#1d4ed8" stroke-width="1.5"/>
         <circle cx="482" cy="64" r="14" fill="#22c55e" stroke="#15803d" stroke-width="1.5"/>
         <text x="450" y="99" text-anchor="middle" font-size="12.5" font-weight="700" fill="#166534">PASTI ketiga warna</text>
         <text x="450" y="117" text-anchor="middle" font-size="11" fill="#64748b">merah, biru, dan hijau</text>`;

    const svg = `<svg viewBox="0 0 560 150" width="560" height="150" role="img" aria-label="Ilustrasi kantong berisi ${T} bola dan pengambilan ${X} bola">
      <defs>
        <marker id="arr-a12" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,1 L8,5 L0,9 Z" fill="#1d4ed8"/></marker>
      </defs>
      <rect x="12" y="12" width="198" height="126" rx="12" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5"/>
      <text x="111" y="34" text-anchor="middle" font-size="12.5" font-weight="700" fill="#0f172a">Kantong Tertutup (${T} bola)</text>
      <circle cx="54" cy="68" r="15" fill="#ef4444" stroke="#b91c1c" stroke-width="1.5"/>
      <text x="54" y="73" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">A</text>
      <circle cx="111" cy="68" r="15" fill="#3b82f6" stroke="#1d4ed8" stroke-width="1.5"/>
      <text x="111" y="73" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">B</text>
      <circle cx="168" cy="68" r="15" fill="#22c55e" stroke="#15803d" stroke-width="1.5"/>
      <text x="168" y="73" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">C</text>
      <text x="54" y="98" text-anchor="middle" font-size="11" fill="#64748b">Merah</text>
      <text x="111" y="98" text-anchor="middle" font-size="11" fill="#64748b">Biru</text>
      <text x="168" y="98" text-anchor="middle" font-size="11" fill="#64748b">Hijau</text>
      <rect x="34" y="109" width="154" height="20" rx="10" fill="#f1f5f9"/>
      <text x="111" y="123" text-anchor="middle" font-size="11.5" font-weight="600" fill="#334155">A + B + C = ${T} (A,B,C ≥ 1)</text>

      <rect x="226" y="38" width="108" height="24" rx="12" fill="#dbeafe" stroke="#93c5fd" stroke-width="1"/>
      <text x="280" y="54" text-anchor="middle" font-size="12" font-weight="700" fill="#1d4ed8">Ambil ${X} bola</text>
      <line x1="222" y1="76" x2="334" y2="76" stroke="#1d4ed8" stroke-width="2.6" marker-end="url(#arr-a12)"/>
      <text x="280" y="96" text-anchor="middle" font-size="11" fill="#475569">paling sedikit,</text>
      <text x="280" y="110" text-anchor="middle" font-size="11" fill="#475569">tanpa melihat</text>

      <rect x="350" y="12" width="198" height="126" rx="12" fill="#f0fdf4" stroke="#86efac" stroke-width="1.5"/>
      <text x="450" y="34" text-anchor="middle" font-size="12" font-weight="700" fill="#15803d">Syarat Dijamin Terpenuhi</text>
      ${targetBalls}
    </svg>`;

    return `<div class="ilust">
      <div class="ilust-head"><span>Ilustrasi Pengambilan Bola</span><span>Dicari: banyak tripel terurut (A, B, C)</span></div>
      <div class="ilust-body"><div class="ilust-svgwrap">${svg}</div></div>
    </div>`;
  }

  function renderIlustrasiA13(intro) {
    const sM = /dari\s*\{([^}]+)\}/.exec(intro);
    const nM = /1\s*≤\s*n\s*≤\s*(\d+)/.exec(intro);
    if (!sM || !nM) return '';
    const S = sM[1].split(',').map((x) => parseInt(x.trim(), 10)).filter((x) => !Number.isNaN(x));
    const N = parseInt(nM[1], 10);

    const chipW = 38, chipGap = 8;
    const totalW = S.length * chipW + (S.length - 1) * chipGap;
    const startX = 288 - totalW / 2;
    const moveChips = S.map((v, i) => {
      const x = startX + i * (chipW + chipGap);
      return `<rect x="${x}" y="64" width="${chipW}" height="32" rx="8" fill="#dbeafe" stroke="#93c5fd" stroke-width="1.5"/>
        <text x="${x + chipW / 2}" y="85" text-anchor="middle" font-size="14" font-weight="700" fill="#1d4ed8">−${v}</text>`;
    }).join('');

    const svg = `<svg viewBox="0 0 560 150" width="560" height="150" role="img" aria-label="Ilustrasi permainan ambil batu dengan langkah ${S.join(', ')}">
      <rect x="12" y="12" width="154" height="126" rx="12" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5"/>
      <text x="89" y="33" text-anchor="middle" font-size="12" font-weight="700" fill="#0f172a">Tumpukan Batu</text>
      <ellipse cx="64" cy="90" rx="18" ry="9" fill="#94a3b8" stroke="#64748b" stroke-width="1.2"/>
      <ellipse cx="89" cy="93" rx="19" ry="9" fill="#cbd5e1" stroke="#64748b" stroke-width="1.2"/>
      <ellipse cx="114" cy="90" rx="18" ry="9" fill="#94a3b8" stroke="#64748b" stroke-width="1.2"/>
      <ellipse cx="76" cy="77" rx="17" ry="8.5" fill="#cbd5e1" stroke="#64748b" stroke-width="1.2"/>
      <ellipse cx="102" cy="77" rx="17" ry="8.5" fill="#94a3b8" stroke="#64748b" stroke-width="1.2"/>
      <ellipse cx="89" cy="64" rx="16" ry="8" fill="#e2e8f0" stroke="#64748b" stroke-width="1.2"/>
      <rect x="40" y="109" width="98" height="20" rx="10" fill="#eff6ff"/>
      <text x="89" y="123" text-anchor="middle" font-size="11.5" font-weight="700" fill="#1d4ed8">n batu (1 ≤ n ≤ ${N})</text>

      <rect x="180" y="12" width="216" height="126" rx="12" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5"/>
      <text x="288" y="33" text-anchor="middle" font-size="12" font-weight="700" fill="#0f172a">Giliran Bergantian (P1 ⇄ P2)</text>
      <text x="288" y="51" text-anchor="middle" font-size="11" fill="#64748b">Ambil tepat salah satu jumlah batu:</text>
      ${moveChips}
      <text x="288" y="116" text-anchor="middle" font-size="11" fill="#475569">Tidak boleh melebihi sisa batu</text>
      <text x="288" y="130" text-anchor="middle" font-size="11" fill="#475569">Kedua pemain bermain sempurna</text>

      <rect x="410" y="12" width="138" height="126" rx="12" fill="#fef2f2" stroke="#fca5a5" stroke-width="1.5"/>
      <text x="479" y="33" text-anchor="middle" font-size="12" font-weight="700" fill="#b91c1c">Akhir Permainan</text>
      <circle cx="479" cy="69" r="22" fill="#ffffff" stroke="#f87171" stroke-width="1.8" stroke-dasharray="4 3"/>
      <text x="479" y="75" text-anchor="middle" font-size="16" font-weight="700" fill="#b91c1c">0</text>
      <text x="479" y="110" text-anchor="middle" font-size="11.5" font-weight="700" fill="#991b1b">Tak bisa melangkah</text>
      <text x="479" y="126" text-anchor="middle" font-size="12" font-weight="700" fill="#b91c1c">= KALAH</text>
    </svg>`;

    return `<div class="ilust">
      <div class="ilust-head"><span>Ilustrasi Permainan Ambil Batu</span><span>Rentang uji: 1 ≤ n ≤ ${N}</span></div>
      <div class="ilust-body"><div class="ilust-svgwrap">${svg}</div></div>
    </div>`;
  }

  function renderIlustrasiA14(intro) {
    const seqM = /diakses berurutan:\s*([A-F,\s]+)\./.exec(intro);
    const qM = /paling banyak\s+(\d+)\./.exec(intro);
    if (!seqM || !qM) return '';
    const seq = seqM[1].split(',').map((s) => s.trim()).filter(Boolean);
    const Q = parseInt(qM[1], 10);

    const svg = `<svg viewBox="0 0 560 110" width="560" height="110" role="img" aria-label="Ilustrasi cara kerja Cache LRU">
      <defs>
        <marker id="arr-lru-in" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto"><path d="M0,1 L8,5 L0,9 Z" fill="#1d4ed8"/></marker>
        <marker id="arr-lru-out" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto"><path d="M0,1 L8,5 L0,9 Z" fill="#b91c1c"/></marker>
      </defs>
      <text x="58" y="42" text-anchor="middle" font-size="11.5" font-weight="700" fill="#1d4ed8">Akses data</text>
      <line x1="16" y1="54" x2="106" y2="54" stroke="#1d4ed8" stroke-width="2.4" marker-end="url(#arr-lru-in)"/>
      <text x="58" y="72" text-anchor="middle" font-size="10.5" fill="#64748b">masuk ke depan</text>

      <rect x="116" y="12" width="322" height="86" rx="12" fill="#ffffff" stroke="#94a3b8" stroke-width="1.5"/>
      <text x="277" y="29" text-anchor="middle" font-size="11.5" font-weight="700" fill="#334155">Cache LRU (urutan dari paling baru → paling lama)</text>
      <rect x="130" y="38" width="96" height="44" rx="8" fill="#dbeafe" stroke="#60a5fa" stroke-width="1.5"/>
      <text x="178" y="57" text-anchor="middle" font-size="11.5" font-weight="700" fill="#1d4ed8">Paling baru</text>
      <text x="178" y="72" text-anchor="middle" font-size="10.5" fill="#1e40af">dipakai</text>
      <rect x="236" y="38" width="76" height="44" rx="8" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="1.5"/>
      <text x="274" y="64" text-anchor="middle" font-size="16" font-weight="700" fill="#64748b">···</text>
      <rect x="322" y="38" width="102" height="44" rx="8" fill="#fef3c7" stroke="#f59e0b" stroke-width="1.5"/>
      <text x="373" y="57" text-anchor="middle" font-size="11.5" font-weight="700" fill="#92400e">Paling lama</text>
      <text x="373" y="72" text-anchor="middle" font-size="10.5" fill="#92400e">tak dipakai</text>

      <line x1="444" y1="54" x2="534" y2="54" stroke="#b91c1c" stroke-width="2.2" stroke-dasharray="5 3" marker-end="url(#arr-lru-out)"/>
      <text x="492" y="41" text-anchor="middle" font-size="11" font-weight="700" fill="#b91c1c">Dikeluarkan</text>
      <text x="492" y="72" text-anchor="middle" font-size="10.5" fill="#64748b">bila penuh</text>
    </svg>`;

    const seqHtml = seq.map((ch, i) => `<div class="seq-item c${esc(ch)}"><small>#${i + 1}</small><b>${esc(ch)}</b></div>`).join('');

    return `<div class="ilust">
      <div class="ilust-head"><span>Ilustrasi Mekanisme Cache LRU &amp; Urutan Akses</span><span>${seq.length} kali akses data</span></div>
      <div class="ilust-body">
        <div class="ilust-svgwrap">${svg}</div>
        <div class="cmd-wrap">
          <div class="cmd-top"><b>Urutan akses data (langkah #1 s.d. #${seq.length}):</b><span class="cmd-rep">Awal: cache kosong</span></div>
          <div class="seq-grid">${seqHtml}</div>
        </div>
        <div class="ilust-pills">
          <span class="ilust-pill">(1) Hitung miss saat <b>kapasitas = 3</b></span>
          <span class="ilust-pill">(2) Cari kapasitas terkecil agar <b>miss ≤ ${Q}</b></span>
        </div>
      </div>
    </div>`;
  }

  function renderIlustrasiA15(intro) {
    const wM = /berisi\s+(\d+,\s*\d+,\s*\d+,\s*\d+)\s+liter/.exec(intro);
    const kM = /dilakukan\s+(\d+)\s+kali/.exec(intro);
    if (!wM || !kM) return '';
    const w = wM[1].split(',').map((x) => parseInt(x.trim(), 10));
    const K = parseInt(kM[1], 10);
    const sum = w.reduce((a, b) => a + b, 0);
    let maxIdx = 0;
    for (let i = 1; i < 4; i++) if (w[i] > w[maxIdx]) maxIdx = i;
    const scaleMax = Math.max(14, ...w);

    const xs = [84, 214, 344, 474];
    const topY = 66, botY = 144, bH = botY - topY;
    let defs = `<marker id="arr-w" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,1 L8,5 L0,9 Z" fill="#0284c7"/></marker>`;
    let buckets = '';
    for (let i = 0; i < 4; i++) {
      const cx = xs[i], isMax = i === maxIdx;
      const fillH = Math.max(10, Math.round((w[i] / scaleMax) * (bH - 10)));
      const wy = botY - fillH;
      const clipId = `bclip-${i}`;
      defs += `<clipPath id="${clipId}"><polygon points="${cx - 32},${topY} ${cx + 32},${topY} ${cx + 24},${botY} ${cx - 24},${botY}"/></clipPath>`;
      buckets += `
        <polygon points="${cx - 32},${topY} ${cx + 32},${topY} ${cx + 24},${botY} ${cx - 24},${botY}" fill="#ffffff" stroke="${isMax ? '#0284c7' : '#64748b'}" stroke-width="${isMax ? '2.4' : '1.6'}"/>
        <g clip-path="url(#${clipId})">
          <rect x="${cx - 34}" y="${wy}" width="68" height="${fillH + 4}" fill="${isMax ? '#38bdf8' : '#93c5fd'}"/>
          <line x1="${cx - 34}" y1="${wy}" x2="${cx + 34}" y2="${wy}" stroke="#0284c7" stroke-width="1.5"/>
        </g>
        <polygon points="${cx - 32},${topY} ${cx + 32},${topY} ${cx + 24},${botY} ${cx - 24},${botY}" fill="none" stroke="${isMax ? '#0284c7' : '#64748b'}" stroke-width="${isMax ? '2.4' : '1.6'}"/>
        <rect x="${cx - 22}" y="${topY + 26}" width="44" height="22" rx="6" fill="rgba(255,255,255,0.92)" stroke="#e2e8f0" stroke-width="1"/>
        <text x="${cx}" y="${topY + 41}" text-anchor="middle" font-size="13" font-weight="700" fill="#0f172a">${w[i]} L</text>
        <text x="${cx}" y="164" text-anchor="middle" font-size="12" font-weight="700" fill="${isMax ? '#0369a1' : '#334155'}">Ember ${i + 1}</text>`;
    }

    const sx = xs[maxIdx];
    let pours = `<rect x="${sx - 34}" y="44" width="68" height="17" rx="8.5" fill="#fef3c7" stroke="#f59e0b" stroke-width="1"/>
      <text x="${sx}" y="56" text-anchor="middle" font-size="10.5" font-weight="700" fill="#92400e">Terbanyak (−3)</text>`;
    for (let i = 0; i < 4; i++) {
      if (i === maxIdx) continue;
      const dx = xs[i], mid = (sx + dx) / 2;
      const arcY = Math.abs(i - maxIdx) === 1 ? 16 : Math.abs(i - maxIdx) === 2 ? 8 : 2;
      pours += `<path d="M${sx},43 Q${mid},${arcY} ${dx},58" fill="none" stroke="#0284c7" stroke-width="1.8" stroke-dasharray="4 2" marker-end="url(#arr-w)"/>
        <rect x="${dx - 16}" y="45" width="32" height="15" rx="7.5" fill="#e0f2fe" stroke="#7dd3fc" stroke-width="1"/>
        <text x="${dx}" y="56" text-anchor="middle" font-size="10.5" font-weight="700" fill="#0369a1">+1 L</text>`;
    }

    const svg = `<svg viewBox="0 0 560 174" width="560" height="174" role="img" aria-label="Ilustrasi empat ember berisi ${w.join(', ')} liter dan aturan operasi BAGI">
      <defs>${defs}</defs>
      ${pours}
      ${buckets}
    </svg>`;

    return `<div class="ilust">
      <div class="ilust-head"><span>Ilustrasi Kondisi Awal &amp; 1 Kali Operasi BAGI</span><span>Seri → pilih nomor ember terkecil</span></div>
      <div class="ilust-body">
        <div class="ilust-svgwrap">${svg}</div>
        <div class="ilust-pills">
          <span class="ilust-pill">Total air tetap: <b>${sum} liter</b></span>
          <span class="ilust-pill">Operasi BAGI diulang <b>${K} kali</b></span>
        </div>
      </div>
    </div>`;
  }

  function renderIlustrasi(it) {
    let out = '';
    const v = it.visual || '';
    if (v === 'pigeonhole' || it.id === 'A12') out += renderIlustrasiA12(it.intro || '');
    else if (v === 'stone-game' || it.id === 'A13') out += renderIlustrasiA13(it.intro || '');
    else if (v === 'lru-cache' || it.id === 'A14') out += renderIlustrasiA14(it.intro || '');
    else if (v === 'buckets' || it.id === 'A15') out += renderIlustrasiA15(it.intro || '');
    else if (v === 'robot-grid' || it.id === 'A16') out += renderIlustrasiA16(it.intro || '');
    else if (v === 'card-cycle' || it.id === 'B2') out += renderIlustrasiB2(it.intro || '');
    if (it.svg) {
      out += `<div class="ilust"><div class="ilust-head"><span>Diagram / Ilustrasi</span></div><div class="ilust-body"><div class="ilust-svgwrap">${it.svg}</div></div></div>`;
    }
    return out;
  }

  function renderPassage(passage) {
    if (!passage) return '';
    const paras = String(passage).split(/\n\s*\n/).map((p) => `<p>${fmt(p).replace(/\n/g, '<br>')}</p>`).join('');
    return `<div class="passage-box"><div class="passage-lbl">Bacaan / Studi Kasus</div><div class="passage-body">${paras}</div></div>`;
  }

  function opsiPart(p) {
    if (Array.isArray(p.options) && p.options.length) return p.options;
    if (p.kind === 'tf') return [{ key: 'B', text: 'Benar' }, { key: 'S', text: 'Salah' }];
    return [];
  }
  function parseMulti(val) {
    return new Set(String(val || '').toUpperCase().split(/[\s,;]+/).filter(Boolean));
  }
  function labelBagianA(entries) {
    const kinds = new Set();
    entries.forEach(({ it }) => (it.parts || []).forEach((p) => kinds.add(p.kind)));
    const hasObj = kinds.has('mcq') || kinds.has('mcma') || kinds.has('tf');
    const hasShort = kinds.has('short');
    if (hasObj && hasShort) return 'Bagian A · Soal Objektif & Isian';
    if (hasObj) return 'Bagian A · Soal Objektif';
    if (hasShort) return 'Bagian A · Isian Singkat';
    return 'Bagian A';
  }
  function labelKartuSoal(it) {
    if (it.section === 'B') return 'Bagian B · Uraian';
    const kinds = [...new Set((it.parts || []).map((p) => p.kind))];
    if (kinds.length === 1) {
      if (kinds[0] === 'mcq') return 'Bagian A · Pilihan Ganda';
      if (kinds[0] === 'mcma') return 'Bagian A · Pilihan Ganda Kompleks';
      if (kinds[0] === 'tf') return 'Bagian A · Benar / Salah';
      if (kinds[0] === 'short') return 'Bagian A · Isian Singkat';
    }
    return 'Bagian A · Soal Objektif & Isian';
  }

  // ---------- tampilan soal ----------
  function terisi(it) { return it.parts.every((p) => String(jawaban[p.pid] || '').trim()); }
  function sebagian(it) { return it.parts.some((p) => String(jawaban[p.pid] || '').trim()); }
  function hitungKata(s) { const t = String(s || '').trim(); return t ? t.split(/\s+/).length : 0; }
  function updateStatusSoal() {
    const it = soal[idx];
    const el = $('q-stat');
    if (!el || !it) return;
    if (terisi(it)) { el.textContent = 'Sudah diisi ✓'; el.className = 'qstat ok'; }
    else if (sebagian(it)) { el.textContent = 'Sebagian terisi'; el.className = 'qstat half'; }
    else { el.textContent = 'Belum diisi'; el.className = 'qstat'; }
  }
  function renderNav() {
    const done = soal.filter(terisi).length;
    const total = soal.length;
    const pct = total ? Math.round((100 * done) / total) : 0;
    $('u-prog-txt').textContent = `${done}/${total}`;
    $('u-prog-bar').style.width = pct + '%';
    $('s-prog-txt').textContent = `${done} / ${total} lengkap`;
    $('s-prog-bar').style.width = pct + '%';

    const secA = [], secB = [];
    soal.forEach((it, i) => (it.section === 'B' ? secB : secA).push({ it, i }));
    const btn = ({ it, i }, labelUraian) => {
      const cls = `${i === idx ? 'cur ' : ''}${terisi(it) ? 'ok' : sebagian(it) ? 'half' : ''}`;
      return `<button type="button" data-i="${i}" class="${cls}" title="Soal ${it.no}">${it.no}${labelUraian ? ' <small>Uraian</small>' : ''}</button>`;
    };
    let navHtml = '';
    if (secA.length) navHtml += `<div class="qnav-sec"><div class="qnav-lbl">${labelBagianA(secA)}</div><div class="qnav-grid">${secA.map((x) => btn(x, false)).join('')}</div></div>`;
    if (secB.length) navHtml += `<div class="qnav-sec"><div class="qnav-lbl">Bagian B · Uraian</div><div class="qnav-grid b">${secB.map((x) => btn(x, true)).join('')}</div></div>`;
    $('u-nav').innerHTML = navHtml;
    $('u-nav').querySelectorAll('button').forEach((b) => (b.onclick = () => { idx = +b.dataset.i; render(); }));
    updateStatusSoal();
  }
  function render() {
    const it = soal[idx];
    const tot = it.parts.reduce((a, p) => a + p.points, 0);
    const isB = it.section === 'B';
    let h = `<div class="qhead"><div class="qhead-l"><span class="no">Soal ${it.no}</span><span class="sec-badge ${isB ? 'b' : ''}">${labelKartuSoal(it)}</span>${it.bab ? `<span class="bab-badge">${esc(it.bab)}</span>` : ''}</div><div class="qhead-r"><span class="pts-badge">${tot} poin</span><span id="q-stat" class="qstat"></span></div></div>`;
    h += `<div class="qbody">`;
    if (it.passage) h += renderPassage(it.passage);
    h += `<p class="intro">${fmt(it.intro).replace(/\n/g, '<br>')}</p>`;
    if (it.code) h += renderCode(it.code);
    h += renderIlustrasi(it);
    h += `</div><div class="qans">`;
    it.parts.forEach((p) => {
      const raw = jawaban[p.pid] || '';
      const v = esc(raw);
      const isMcq = p.kind === 'mcq' || p.kind === 'tf';
      const isMcma = p.kind === 'mcma';
      const hints = [];
      if (p.format === 'deret') hints.push('<span class="hint-tag">Pisahkan dengan spasi</span>');
      if (isMcma) hints.push('<span class="hint-tag multi">Pilih semua yang benar</span>');
      h += `<div class="part">`;
      if (p.prompt) {
        h += `<div class="part-head"><p class="prompt"><b>(${esc(p.key)})</b> ${fmt(p.prompt)}</p><div class="part-meta">${hints.join('')}<span class="pts-badge">${p.points} poin</span></div></div>`;
      } else {
        const defPrompt = isMcma ? 'Pilih jawaban kamu' : p.kind === 'tf' ? 'Pilih Benar atau Salah' : p.kind === 'mcq' ? 'Pilih satu jawaban yang tepat' : 'Jawaban kamu';
        h += `<div class="part-head"><p class="prompt"><b>${defPrompt}</b></p><div class="part-meta">${hints.join('')}</div></div>`;
      }
      if (isMcq || isMcma) {
        const opts = opsiPart(p);
        const selSet = isMcma ? parseMulti(raw) : new Set([String(raw).trim().toUpperCase()].filter(Boolean));
        const listCls = `opt-list${p.kind === 'tf' ? ' tf' : ''}`;
        const roleList = isMcma ? 'group' : 'radiogroup';
        h += `<div class="${listCls}" role="${roleList}" data-opt-group="${esc(p.pid)}">`;
        opts.forEach((opt) => {
          const k = String(opt.key || '').trim().toUpperCase();
          const isSel = selSet.has(k);
          h += `<button type="button" class="opt-card${isMcma ? ' multi' : ''}${isSel ? ' sel' : ''}" role="${isMcma ? 'checkbox' : 'radio'}" aria-checked="${isSel ? 'true' : 'false'}" data-opt-pid="${esc(p.pid)}" data-opt-key="${esc(k)}" data-opt-kind="${esc(p.kind)}">`;
          if (isMcma) h += `<span class="opt-chk" aria-hidden="true">✓</span>`;
          h += `<span class="opt-key">${esc(k)}</span><span class="opt-txt">${fmt(opt.text)}</span></button>`;
        });
        h += `</div>`;
      } else if (p.kind === 'long') {
        h += `<textarea data-pid="${p.pid}" rows="10" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" placeholder="Tuliskan penjelasan dan langkahmu di sini…">${v}</textarea>`;
        h += `<div class="ta-meta"><span>Tulis langkah &amp; alasanmu dengan jelas dan runtut.</span><span data-cnt="${p.pid}">${hitungKata(raw)} kata · ${raw.length} karakter</span></div>`;
      } else {
        h += `<input data-pid="${p.pid}" value="${v}" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" placeholder="${p.format === 'deret' ? 'Contoh: 3 1 4 1 (pisahkan dengan spasi)' : 'Ketik jawaban di sini…'}">`;
      }
      h += `</div>`;
    });
    h += `</div>`;
    $('u-soal').innerHTML = h;
    $('u-soal').querySelectorAll('input[data-pid], textarea[data-pid]').forEach((el) => {
      let prevLen = el.value.length;
      el.addEventListener('input', () => {
        const pid = el.dataset.pid;
        if (el.value.length - prevLen > 60) catat('INPUT BESAR', `${el.value.length - prevLen} karakter sekaligus pada ${pid}`, false);
        prevLen = el.value.length;
        jawaban[pid] = el.value; kotor[pid] = true; simpanLokal();
        const cntEl = $('u-soal').querySelector(`[data-cnt="${pid}"]`);
        if (cntEl) cntEl.textContent = `${hitungKata(el.value)} kata · ${el.value.length} karakter`;
        $('u-simpan').textContent = 'menyimpan…'; $('u-simpan').className = 'pill';
        clearTimeout(render.t); render.t = setTimeout(sync, 1200);
        renderNav();
      });
    });
    $('u-soal').querySelectorAll('.opt-card[data-opt-pid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.dataset.optPid;
        const key = btn.dataset.optKey;
        const kind = btn.dataset.optKind;
        if (kind === 'mcma') {
          const set = parseMulti(jawaban[pid]);
          if (set.has(key)) set.delete(key); else set.add(key);
          jawaban[pid] = [...set].sort().join(' ');
          const isSel = set.has(key);
          btn.classList.toggle('sel', isSel);
          btn.setAttribute('aria-checked', isSel ? 'true' : 'false');
        } else {
          jawaban[pid] = key;
          const grp = btn.closest('[data-opt-group]');
          if (grp) {
            grp.querySelectorAll('.opt-card').forEach((o) => {
              const on = o.dataset.optKey === key;
              o.classList.toggle('sel', on);
              o.setAttribute('aria-checked', on ? 'true' : 'false');
            });
          }
        }
        kotor[pid] = true;
        simpanLokal();
        $('u-simpan').textContent = 'menyimpan…'; $('u-simpan').className = 'pill';
        clearTimeout(render.t); render.t = setTimeout(sync, 600);
        renderNav();
      });
    });
    $('u-pos').textContent = `Soal ${idx + 1} dari ${soal.length}`;
    $('u-pos-m').textContent = `${idx + 1} / ${soal.length}`;
    $('btn-prev').disabled = $('btn-prev-m').disabled = idx === 0;
    $('btn-next').disabled = $('btn-next-m').disabled = idx === soal.length - 1;
    renderNav();
    window.scrollTo(0, 0);
  }
  const kePrev = () => { if (idx > 0) { idx--; render(); } };
  const keNext = () => { if (idx < soal.length - 1) { idx++; render(); } };
  const bukaKonfirmKumpul = () => {
    const kosong = soal.filter((it) => !terisi(it)).map((it) => it.no);
    $('k-info').textContent = kosong.length ? `Masih ada soal yang belum lengkap: ${kosong.join(', ')}.` : 'Semua soal sudah terisi.';
    $('ov-konfirm').classList.remove('hidden');
  };
  $('btn-prev').onclick = $('btn-prev-m').onclick = kePrev;
  $('btn-next').onclick = $('btn-next-m').onclick = keNext;
  $('btn-kumpul').onclick = $('btn-kumpul-side').onclick = bukaKonfirmKumpul;
  $('btn-batal').onclick = () => $('ov-konfirm').classList.add('hidden');
  $('btn-yakin').onclick = async () => { $('ov-konfirm').classList.add('hidden'); await kumpul('siswa'); };

  $('f-pin').onsubmit = async (e) => {
    e.preventDefault(); $('pin-err').textContent = '';
    try { const j = await api('/api/buka-pin', { pin: $('in-pin').value }); $('in-pin').value = ''; terima(j); await masukLayarPenuh(); cekLayarPenuh(); }
    catch (err) { $('pin-err').textContent = err.message; }
  };

  // ---------- sinkronisasi ----------
  async function sync(extra) {
    if (!sesi || syncJalan) return;
    syncJalan = true;
    const kirimJ = {}; const keys = Object.keys(kotor);
    keys.forEach((k) => (kirimJ[k] = jawaban[k] || ''));
    const kirimE = antre.slice(0, 50);
    try {
      const j = await api('/api/sync', { jawaban: kirimJ, kejadian: kirimE, ...(extra || {}) });
      keys.forEach((k) => { if (kirimJ[k] === (jawaban[k] || '')) delete kotor[k]; });
      antre = antre.slice(kirimE.length);
      if (fase === 'ujian') {
        const s = $('u-simpan');
        if (!j.bisaSimpan && Object.keys(kotor).length) { s.textContent = 'tidak dapat menyimpan'; s.className = 'pill bad'; }
        else if (!Object.keys(kotor).length) { s.textContent = 'tersimpan ✓'; s.className = 'pill ok'; }
      }
      terima(j);
    } catch (err) {
      if (err.relogin) { sesi = ''; sessionStorage.removeItem('sesi'); if (fase !== 'selesai') { alertLogin(err.message); } }
      else if (fase === 'ujian') { const s = $('u-simpan'); s.textContent = 'offline — tersimpan di perangkat'; s.className = 'pill bad'; }
    } finally { syncJalan = false; }
  }
  function alertLogin(msg) { fase = 'login'; tampil('v-login'); $('login-err').textContent = msg; }

  async function kumpul(oleh) {
    if (kumpulTerkirim) return;
    kumpulTerkirim = true;
    for (let i = 0; i < 5; i++) {
      try { await new Promise((r) => setTimeout(r, i * 800)); syncJalan = false; await sync({ kumpul: oleh }); if (info && info.status === 'selesai') break; } catch (_) { /* coba lagi */ }
    }
    keSelesai();
  }
  function keSelesai() {
    fase = 'selesai'; tampil('v-selesai');
    ['ov-fs', 'ov-kunci', 'ov-konfirm'].forEach((x) => $(x).classList.add('hidden'));
    $('s-info').textContent = info ? `${info.nama} · ${info.token}` : '';
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (isSEB) {
      $('btn-keluar-selesai').classList.remove('hidden');
      setTimeout(() => { location.href = '/keluar-seb'; }, 8000);
    }
  }

  // ---------- timer ----------
  setInterval(() => {
    if (fase !== 'ujian' || !info || !info.batas) return;
    const sisa = Math.max(0, Math.round((info.batas - (Date.now() + offset)) / 1000));
    const m = Math.floor(sisa / 60), s = sisa % 60;
    const el = $('u-timer');
    el.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    el.classList.toggle('low', sisa <= 300);
    if (sisa === 0) kumpul('waktu');
  }, 500);
  setInterval(() => { if (fase === 'tunggu' || fase === 'ujian') sync(); }, 5000);

  // pulihkan sesi bila halaman dimuat ulang
  if (sesi) sync();
})();
