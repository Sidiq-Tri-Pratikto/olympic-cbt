'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  let data = null, sortK = 'urut', sortDir = 1, buka = null, mode = 'tabel', dtServer = 0;

  async function api(path, body) {
    const r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { $('g-app').classList.add('hidden'); $('g-login').classList.remove('hidden'); throw new Error('login'); }
    if (!r.ok) throw new Error(j.error || r.status);
    return j;
  }
  $('f-glogin').onsubmit = async (e) => {
    e.preventDefault(); $('g-err').textContent = '';
    try { await api('/api/guru/login', { password: $('in-pw').value }); mulaiApp(); } catch (err) { $('g-err').textContent = err.message === 'login' ? '' : err.message; }
  };
  function mulaiApp() { $('g-login').classList.add('hidden'); $('g-app').classList.remove('hidden'); muat(); }

  let toastT = null;
  function toast(m) { const t = $('g-toast'); t.textContent = m; t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), 1800); }
  async function salin(teks) {
    try { await navigator.clipboard.writeText(teks); } catch (_) {
      const ta = document.createElement('textarea'); ta.value = teks; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (__) { /* abaikan */ } ta.remove();
    }
    toast('Disalin: ' + teks);
  }

  const durasi = (d) => (d == null ? '—' : d < 60 ? `${d} dtk` : d < 3600 ? `${Math.floor(d / 60)} mnt` : `${Math.floor(d / 3600)} j`);
  const mmss = (d) => (d == null ? '—' : `${Math.floor(d / 60)}:${String(d % 60).padStart(2, '0')}`);
  const jam = (t) => new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  const LABEL = { 'belum-login': 'belum masuk', menunggu: 'menunggu', mengerjakan: 'mengerjakan', selesai: 'selesai', terkunci: 'terkunci' };
  const putus = (r) => r.status === 'mengerjakan' && r.lastSeenDetik > 30;
  const kunci = (r) => r.terkunci && r.status !== 'selesai';

  const FILTER = {
    'risiko-kuat': (r) => r.risiko === 'KUAT',
    'risiko-sedang': (r) => r.risiko === 'SEDANG',
    melanggar: (r) => r.pelanggaran > 0,
    terkunci: kunci,
    putus,
    'belum-mulai': (r) => r.status === 'belum-login' || r.status === 'menunggu',
    mengerjakan: (r) => r.status === 'mengerjakan',
    selesai: (r) => r.status === 'selesai',
    nilai: (r) => r.belumDinilai,
    hp: (r) => r.hp,
  };

  function jamUjian() {
    if (!data) return;
    const u = data.ujian, el = $('g-jam');
    if (u.status === 'berjalan' && u.dimulai) {
      const akhir = u.dimulai + data.durasiMenit * 60000;
      const sisa = Math.max(0, Math.round((akhir - (Date.now() + dtServer)) / 1000));
      el.innerHTML = `dibuka ${jam(u.dimulai)} · sisa <b>${Math.floor(sisa / 3600) ? Math.floor(sisa / 3600) + ':' : ''}${String(Math.floor(sisa / 60) % 60).padStart(Math.floor(sisa / 3600) ? 2 : 1, '0')}:${String(sisa % 60).padStart(2, '0')}</b>`;
    } else if (u.status === 'selesai' && u.ditutup) el.textContent = `ditutup ${jam(u.ditutup)}`;
    else el.textContent = '';
  }
  setInterval(jamUjian, 1000);

  async function muat() {
    try { data = await api('/api/guru/overview'); } catch (_) { return; }
    if (data.now) dtServer = data.now - Date.now();
    $('g-judul').textContent = data.judul;
    document.title = 'Dasbor · ' + data.judul;
    const st = data.ujian.status, s = $('g-status');
    s.textContent = { belum: 'Belum dibuka', berjalan: 'Berjalan', selesai: 'Ditutup' }[st];
    s.className = 'st ' + (st === 'berjalan' ? 'berjalan' : st === 'selesai' ? 'selesai' : 'menunggu');
    $('b-mulai').textContent = st === 'selesai' ? 'Buka lagi' : 'Buka ujian';
    $('b-mulai').classList.toggle('hidden', st === 'berjalan');
    $('b-tutup').classList.toggle('hidden', st !== 'berjalan');
    jamUjian();

    const info = [];
    if (data.examPack) {
      const packs = Array.isArray(data.examPacks) ? data.examPacks : [];
      const activeObj = packs.find((p) => p && typeof p === 'object' && (p.name === data.examPack || p.id === data.examPack));
      const subBits = [];
      if (activeObj && activeObj.subject) subBits.push(esc(activeObj.subject));
      if (activeObj && activeObj.format) subBits.push(esc(String(activeObj.format).toUpperCase()));
      if (packs.length > 1) subBits.push(`${packs.length} paket tersedia`);
      info.push(`<div class="ic"><span class="lbl">Paket soal aktif</span><div class="val"><span class="pack-name">${esc(data.examPack)}</span></div><span class="sub">${subBits.join(' · ') || 'Paket ujian aktif'}</span></div>`);
    }
    if (data.daftarMandiri) info.push(`<div class="ic"><span class="lbl">Kode akses pendaftaran</span><div class="val"><span class="besar">${esc(data.kodeAkses)}</span><button class="salin" data-c="${esc(data.kodeAkses)}">Salin</button></div><span class="sub">${data.daftarTerbuka ? 'Pendaftaran dibuka' : 'Pendaftaran ditutup'}</span></div>`);
    info.push(`<div class="ic"><span class="lbl">Tautan ujian</span><div class="val"><code>${esc(location.origin)}</code><button class="salin" data-c="${esc(location.origin)}">Salin</button></div><span class="sub">${data.wajibSEB ? (data.sebStrictHash ? 'Wajib SEB (ConfigKeyHash aktif)' : 'Wajib Safe Exam Browser') : 'SEB tidak diwajibkan'}</span></div>`);
    if (data.wajibSEB && data.kodeHP) {
      const u = `${location.origin}/hp/${data.kodeHP}`;
      info.push(`<div class="ic"><span class="lbl">Tautan khusus HP</span><div class="val"><code>${esc(u)}</code><button class="salin" data-c="${esc(u)}">Salin</button></div><span class="sub">Kirim khusus ke peserta tanpa laptop</span></div>`);
    }
    $('g-info').innerHTML = info.join('');
    $('g-info').querySelectorAll('.salin').forEach((b) => (b.onclick = () => salin(b.dataset.c)));

    const c = (f) => data.rows.filter(f).length;
    const f = $('g-filter').value;
    const kartu = [
      ['', 'Peserta', data.rows.length, ''],
      ['mengerjakan', 'Mengerjakan', c(FILTER.mengerjakan), 'pri'],
      ['selesai', 'Selesai', c(FILTER.selesai), 'ok'],
      ['terkunci', 'Terkunci', c(kunci), 'bad'],
      ['melanggar', 'Pelanggaran', c(FILTER.melanggar), 'bad'],
      ['risiko-kuat', 'Risiko Kuat', c(FILTER['risiko-kuat']), 'bad'],
      ['risiko-sedang', 'Risiko Sedang', c(FILTER['risiko-sedang']), 'warn'],
      ['nilai', 'Belum dinilai', c(FILTER.nilai), 'warn'],
    ];
    $('g-stats').innerHTML = kartu.map(([k, l, n, cls]) => `<button class="sc ${cls} ${n && cls === 'bad' ? 'ada' : ''} ${f === k ? 'on' : ''}" data-f="${k}"><span class="n">${n}</span><span class="k">${l}</span></button>`).join('');
    $('g-stats').querySelectorAll('.sc').forEach((b) => (b.onclick = () => { $('g-filter').value = b.dataset.f; muat(); }));

    const perlu = data.rows.filter((r) => kunci(r) || (putus(r) && r.lastSeenDetik > 60));
    const ak = $('g-aksi');
    ak.classList.toggle('hidden', !perlu.length);
    ak.innerHTML = perlu.length ? `<h2>Perlu tindakan (${perlu.length})</h2><ul>${perlu.map((r) => `<li><b>${esc(r.nama)}</b> <code>${r.token}</code>
      <span class="why">${kunci(r) ? `terkunci · ${r.pelanggaran} pelanggaran${r.kejadianTerakhir ? ' · terakhir: ' + esc(r.kejadianTerakhir.jenis) + ' ' + jam(r.kejadianTerakhir.t) : ''}` : `tidak terhubung ${durasi(r.lastSeenDetik)}`}</span>
      <span class="btns"><button class="btn sm" data-a="detail" data-t="${r.token}">Lihat detail</button>${kunci(r) ? `<button class="btn sm primary" data-a="buka-kunci" data-t="${r.token}">Buka kunci</button>` : ''}</span></li>`).join('')}</ul>` : '';
    ak.querySelectorAll('button').forEach((b) => (b.onclick = () => aksi(b.dataset.a, b.dataset.t)));
    renderRows();
    if (mode === 'forensik') muatForensik();
  }

  function renderRows() {
    if (!data) return;
    const q = $('g-cari').value.trim().toLowerCase();
    const f = $('g-filter').value;
    let rows = data.rows.map((r, i) => ({ ...r, urut: i + 1 }));
    rows = rows.filter((r) => (!q || (r.nama + ' ' + r.token + ' ' + r.kelas).toLowerCase().includes(q)) && (!f || (FILTER[f] && FILTER[f](r))));
    const v = (x) => (x == null ? -1e9 : x);
    rows.sort((a, b) => (v(a[sortK]) > v(b[sortK]) ? sortDir : v(a[sortK]) < v(b[sortK]) ? -sortDir : 0));
    document.querySelectorAll('th[data-k]').forEach((th) => { th.classList.toggle('sort', th.dataset.k === sortK && sortK !== 'urut'); th.classList.toggle('up', sortDir < 0); });
    $('g-kosong').classList.toggle('hidden', rows.length > 0);
    $('g-rows').innerHTML = rows.map((r) => {
      const stat = kunci(r) ? 'terkunci' : r.status;
      const ev = r.kejadianTerakhir ? `<div class="meta">${esc(r.kejadianTerakhir.jenis)} ${jam(r.kejadianTerakhir.t)}</div>` : '';
      const pct = r.totalBagian ? Math.round((100 * r.terjawab) / r.totalBagian) : 0;
      const dev = r.seb ? '<span class="badge seb">SEB</span>' : r.hp ? '<span class="badge hp">HP</span>' : r.ip ? '<span class="badge">browser</span>' : '';
      const riskBadge = r.risiko ? `<span class="risk ${r.risiko}" title="${esc((r.alasanRisiko || []).join('; '))}">${r.risiko}</span>` : '<span class="meta">—</span>';
      return `<tr class="${kunci(r) ? 'kunci' : putus(r) ? 'lost' : ''}">
        <td class="meta">${r.urut}</td>
        <td>${r.foto ? `<img class="thumb" loading="lazy" src="${r.foto}" title="${r.fotoDetik} dtk lalu · ${r.jumlahFoto} foto">` : '<div class="nofoto">–</div>'}</td>
        <td><span class="nm">${esc(r.nama)}</span>${dev}<div class="meta">${esc(r.kelas)}</div></td>
        <td><code>${r.token}</code></td>
        <td><span class="st ${stat}">${LABEL[stat] || stat}</span></td>
        <td><div class="prog"><div class="pb"><i style="width:${pct}%"></i></div><span>${r.terjawab}/${r.totalBagian}</span></div></td>
        <td>${mmss(r.sisaDetik)}</td>
        <td><span class="pel ${r.pelanggaran ? 'ada' : ''}">${r.pelanggaran}</span>${ev}</td>
        <td>${riskBadge}</td>
        <td>${durasi(r.lastSeenDetik)}${putus(r) ? ' ⚠' : ''}</td>
        <td class="nilai" title="otomatis + uraian${r.belumDinilai ? ' (uraian belum dinilai)' : ''}"><b>${r.nilaiTotal}</b><div class="meta">${r.nilaiAuto} + ${r.nilaiManual}${r.belumDinilai ? ' · ✎' : ''}</div></td>
        <td><div class="acts">
          ${kunci(r) ? `<button class="btn primary" data-a="buka-kunci" data-t="${r.token}">Buka kunci</button>` : r.status === 'mengerjakan' ? `<button class="btn ghost" data-a="kunci" data-t="${r.token}">Kunci</button>` : ''}
          <button class="btn ghost" data-a="tambah-waktu" data-t="${r.token}" title="Tambah 5 menit">+5 mnt</button>
          <button class="btn ghost" data-a="reset-sesi" data-t="${r.token}" title="Izinkan masuk dari perangkat lain">Reset</button>
          <button class="btn" data-a="detail" data-t="${r.token}">Detail</button>
        </div></td></tr>`;
    }).join('');
    $('g-rows').querySelectorAll('button').forEach((b) => (b.onclick = () => aksi(b.dataset.a, b.dataset.t)));
    $('g-grid').innerHTML = rows.map((r) => `<div class="cell ${kunci(r) ? 'kunci' : putus(r) ? 'lost' : ''}" data-t="${r.token}">
      ${r.foto ? `<img src="${r.foto}" loading="lazy">` : '<div class="noimg">tidak ada foto</div>'}
      <div style="margin-top:6px"><b>${esc(r.nama)}</b></div>
      <div class="muted">${LABEL[kunci(r) ? 'terkunci' : r.status] || r.status} · pelanggaran ${r.pelanggaran} · foto ${r.fotoDetik == null ? '—' : durasi(r.fotoDetik) + ' lalu'}</div></div>`).join('') || '<p class="kosong">Belum ada peserta yang cocok.</p>';
    $('g-grid').querySelectorAll('.cell').forEach((c) => (c.onclick = () => bukaDetail(c.dataset.t)));
  }

  async function muatForensik() {
    try {
      const res = await api('/api/guru/forensik');
      const q = $('g-cari').value.trim().toLowerCase();
      const rows = (res.rows || []).filter((r) => !q || (r.nama + ' ' + r.token + ' ' + r.kelas).toLowerCase().includes(q));
      $('g-fkosong').classList.toggle('hidden', rows.length > 0);
      $('g-frows').innerHTML = rows.map((r) => {
        const speed = `${r.fastCount} cepat / ${r.extremeCount} ekstrem${r.burst ? `<div class="meta">Burst ${r.burst.count} soal dlm ${r.burst.spanMin} mnt</div>` : ''}`;
        const temuan = r.alasan.length ? r.alasan.map((a) => `<div>• ${esc(a)}</div>`).join('') : '<span class="meta">Tidak ada indikasi mencurigakan</span>';
        return `<tr>
          <td><span class="risk ${r.risiko}">${r.risiko} (${r.skorRisiko})</span></td>
          <td><span class="nm">${esc(r.nama)}</span><div class="meta">${esc(r.kelas)}</div></td>
          <td><code>${r.token}</code></td>
          <td><b>${r.nilaiTotal}</b><div class="meta">${r.nilaiAuto} + ${r.nilaiManual}</div></td>
          <td>${speed}</td>
          <td style="font-size:13px">${temuan}</td>
          <td><button class="btn" data-t="${r.token}">Audit Detail</button></td>
        </tr>`;
      }).join('');
      $('g-frows').querySelectorAll('button').forEach((b) => (b.onclick = () => bukaDetail(b.dataset.t)));
    } catch (_) { /* abaikan */ }
  }

  async function aksi(a, t) {
    if (a === 'detail') return bukaDetail(t);
    if (a === 'reset-sesi' && !window.confirm('Reset sesi siswa ini? Siswa bisa masuk lagi dari perangkat lain. Jawaban tetap aman.')) return;
    if (a === 'kunci' && !window.confirm('Kunci ujian siswa ini?')) return;
    await api('/api/guru/siswa', { token: t, aksi: a, menit: 5 });
    toast({ 'buka-kunci': 'Kunci dibuka', kunci: 'Siswa dikunci', 'tambah-waktu': 'Waktu ditambah 5 menit', 'reset-sesi': 'Sesi direset' }[a] || 'Tersimpan');
    muat();
    if (buka === t) bukaDetail(t);
  }
  document.querySelectorAll('th[data-k]').forEach((th) => (th.onclick = () => { const k = th.dataset.k; if (sortK === k) sortDir = -sortDir; else { sortK = k; sortDir = 1; } renderRows(); }));

  function setMode(m) {
    mode = m;
    $('g-tblwrap').classList.toggle('hidden', m !== 'tabel');
    $('g-grid').classList.toggle('hidden', m !== 'kamera');
    $('g-fwrap').classList.toggle('hidden', m !== 'forensik');
    $('v-tabel').classList.toggle('on', m === 'tabel');
    $('v-kamera').classList.toggle('on', m === 'kamera');
    $('v-forensik').classList.toggle('on', m === 'forensik');
    if (m === 'forensik') muatForensik();
  }
  $('v-tabel').onclick = () => setMode('tabel');
  $('v-kamera').onclick = () => setMode('kamera');
  $('v-forensik').onclick = () => setMode('forensik');
  $('g-cari').oninput = () => { renderRows(); if (mode === 'forensik') muatForensik(); };
  $('g-filter').onchange = () => muat();
  document.addEventListener('click', (e) => { document.querySelectorAll('details.menu[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; }); });
  $('b-mulai').onclick = async () => { if (window.confirm('Buka ujian sekarang? Peserta yang sudah masuk bisa langsung mulai.')) { await api('/api/guru/ujian', { aksi: data.ujian.status === 'selesai' ? 'buka-lagi' : 'mulai' }); muat(); } };
  $('b-tutup').onclick = async () => { if (window.confirm('Tutup ujian? Jawaban semua peserta yang masih mengerjakan akan dikumpulkan sekarang.')) { await api('/api/guru/ujian', { aksi: 'tutup' }); muat(); } };

  const parseKeySet = (v) => new Set(String(v || '').toUpperCase().split(/[\s,;]+/).filter(Boolean));
  const KIND_LBL = { mcq: 'Pilihan Ganda', mcma: 'PG Kompleks', tf: 'Benar/Salah', short: 'Isian Singkat', long: 'Uraian' };

  async function bukaDetail(t) {
    buka = t;
    const d = await api('/api/guru/detail?token=' + encodeURIComponent(t));
    const n = d.nilai;
    const f = d.forensik;
    const packName = d.examPack || (data && data.examPack) || '';
    let h = `<div class="dh"><h2>${esc(d.siswa.nama)}</h2><code>${t}</code><span class="st ${d.status}">${LABEL[d.status] || d.status}</span>${f ? `<span class="risk ${f.risiko}">${f.risiko}</span>` : ''}${packName ? `<span class="pack-pill">${esc(packName)}</span>` : ''}<button class="btn sm" id="tutup-d" style="margin-left:auto">Tutup ✕</button></div><div class="db">
      <div class="ring"><div><b>${n.total}</b><span>Nilai total</span></div><div><b>${n.auto}/${n.maxAuto}</b><span>Otomatis</span></div><div><b>${n.manual}/${n.maxManual}</b><span>Uraian</span></div><div><b>${d.log.filter((e) => e.serius).length}</b><span>Kejadian serius</span></div></div>`;
    if (f) {
      h += `<div class="fbox ${f.risiko}"><b>Audit Forensik: Risiko ${f.risiko} (skor ${f.skorRisiko})</b>${f.alasan.length ? `<ul>${f.alasan.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : '<div class="meta">Tidak ditemukan anomali kecepatan, kolusi, atau artefak AI.</div>'}</div>`;
    }
    h += `<p class="muted" style="font-size:14px;margin:0 0 6px"><a href="/guru/cetak?token=${t}" target="_blank">Soal varian ini</a> · <a href="/guru/cetak?token=${t}&kunci=1" target="_blank">Kunci varian ini</a>${packName ? ` · Paket: <code>${esc(packName)}</code>` : ''}</p>`;
    h += `<details id="d-foto"><summary><b>Foto kamera</b> <span class="muted">(klik untuk memuat)</span></summary><div class="gal" id="gal"></div></details>`;
    h += `<details><summary><b>Log kejadian (${d.log.length})</b></summary><div class="log">${d.log.map((e) => `<div class="${e.serius ? 's' : ''}">${new Date(e.t).toLocaleTimeString('id-ID')} — ${esc(e.jenis)} ${esc(e.detail)}</div>`).join('') || '<i>kosong</i>'}</div></details>`;
    d.soal.forEach((it) => {
      const meta = [it.id, it.bab, it.topik].filter(Boolean).map(esc).join(' · ');
      h += `<div class="q"><b>Soal ${it.no}</b> <span class="muted">[${meta}]</span>`;
      if (it.passage) {
        const paras = String(it.passage).split(/\n\s*\n/).map((pr) => `<p>${fmt(pr).replace(/\n/g, '<br>')}</p>`).join('');
        h += `<div class="d-passage"><div class="d-passage-lbl">Bacaan / Studi Kasus</div>${paras}</div>`;
      }
      h += `<p>${fmt(it.intro).replace(/\n/g, '<br>')}</p>`;
      if (it.code) h += `<pre class="code" style="font-size:12.5px">${esc(it.code)}</pre>`;
      if (it.svg) h += `<div class="d-svg">${it.svg}</div>`;
      it.parts.forEach((p) => {
        const dtPill = p.dt != null ? `<span class="dt-tag ${p.extreme ? 'ext' : p.fast ? 'fast' : ''}">+${p.tMin}m · Δ${p.dt} dtk${p.extreme ? ' ⚡' : ''}</span>` : '';
        const kTag = KIND_LBL[p.kind] ? `<span class="d-kind ${esc(p.kind)}">${KIND_LBL[p.kind]}</span>` : '';
        const isObj = p.kind === 'mcq' || p.kind === 'mcma' || p.kind === 'tf';
        h += `<div style="margin:8px 0">`;
        if (p.prompt) {
          h += `<div class="d-phead"><b>(${esc(p.key)})</b> ${fmt(p.prompt)} <span class="muted">[${p.points}]</span> ${kTag}${dtPill}</div>`;
        } else {
          h += `<div class="d-phead">${kTag}<span class="muted">[${p.points} poin]</span>${dtPill}</div>`;
        }
        if (isObj) {
          const opts = Array.isArray(p.options) && p.options.length
            ? p.options
            : (p.kind === 'tf' ? [{ key: 'B', text: 'Benar' }, { key: 'S', text: 'Salah' }] : []);
          const selSet = parseKeySet(p.jawaban);
          const keySet = parseKeySet(p.kunci);
          if (opts.length) {
            h += `<div class="d-opts">`;
            opts.forEach((opt) => {
              const k = String(opt.key || '').trim().toUpperCase();
              const isSel = selSet.has(k);
              const isKey = keySet.has(k);
              const cls = isSel && isKey ? 'both' : isSel ? 'wrong-sel' : isKey ? 'missed-key' : '';
              const tag = isSel && isKey
                ? '<span class="d-otag good">✓ Dipilih · Benar</span>'
                : isSel
                  ? '<span class="d-otag bad">✕ Dipilih · Salah</span>'
                  : isKey
                    ? '<span class="d-otag key">★ Kunci</span>'
                    : '';
              h += `<div class="d-opt ${cls}"><span class="d-okey">${esc(k)}</span><span class="d-otxt">${fmt(opt.text)}</span>${tag}</div>`;
            });
            h += `</div>`;
          } else {
            h += `<div class="ans">${esc(p.jawaban) || '<span class="muted">(kosong)</span>'}</div>`;
          }
          h += `<div class="key">Jawaban: <b>${esc(p.jawaban) || '(kosong)'}</b> · Kunci: <b>${esc(p.kunci)}</b> → <span class="${p.skorOtomatis ? 'good' : 'wrong'}">${p.skorOtomatis}/${p.points}</span></div>`;
        } else if (p.kind === 'short') {
          h += `<div class="ans">${esc(p.jawaban) || '<span class="muted">(kosong)</span>'}</div>`;
          h += `<div class="key">Kunci: <b>${esc(p.kunci)}</b> → <span class="${p.skorOtomatis ? 'good' : 'wrong'}">${p.skorOtomatis}/${p.points}</span></div>`;
        } else {
          h += `<div class="ans">${esc(p.jawaban) || '<span class="muted">(kosong)</span>'}</div>`;
          h += `<div class="key">${(p.rubrik || []).map((x) => '• ' + esc(x)).join('<br>')}${it.keyNotes ? '<br><i>' + esc(it.keyNotes) + '</i>' : ''}<br>Skor uraian (0–${p.points}): <input class="skor" type="number" min="0" max="${p.points}" step="0.5" data-pid="${p.pid}" value="${p.skorManual ?? ''}"> <span class="muted" data-ok="${p.pid}"></span></div>`;
        }
        h += `</div>`;
      });
      h += `</div>`;
    });
    h += '</div>';
    const dr = $('drawer');
    dr.innerHTML = h;
    dr.classList.remove('hidden');
    $('tutup-d').onclick = () => { dr.classList.add('hidden'); buka = null; };
    $('d-foto').addEventListener('toggle', async () => {
      if (!$('d-foto').open || $('gal').dataset.ok) return;
      const list = await api('/api/guru/foto?token=' + encodeURIComponent(t));
      $('gal').dataset.ok = '1';
      $('gal').innerHTML = list.length ? list.map((img) => `<figure class="${img.alasan === 'berkala' ? '' : 'v'}"><a href="${img.url}" target="_blank"><img loading="lazy" src="${img.url}"></a><figcaption>${new Date(img.t).toLocaleTimeString('id-ID')} · ${esc(img.alasan)}</figcaption></figure>`).join('') : '<i>Belum ada foto.</i>';
    });
    dr.querySelectorAll('input.skor').forEach((inp) => (inp.onchange = async () => {
      const v = inp.value === '' ? '' : Math.max(0, Math.min(+inp.max, +inp.value));
      await api('/api/guru/siswa', { token: t, aksi: 'nilai', pid: inp.dataset.pid, skor: v });
      dr.querySelector(`[data-ok="${inp.dataset.pid}"]`).textContent = 'tersimpan ✓';
      muat();
    }));
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && buka) { $('drawer').classList.add('hidden'); buka = null; } });

  setInterval(() => { if (!$('g-app').classList.contains('hidden')) muat(); }, 4000);
  api('/api/guru/overview').then(() => mulaiApp()).catch(() => {});
})();
