// Logika tampilan
(function () {
  'use strict';
  // Mock untuk browser
  const native = window.Android || {
    config: () => JSON.stringify({ appName: 'MAN Keerom App Manager', school: 'MAN Keerom', driveFolder: true, accentLight: '#0F766E', accentDark: '#2563EB', sdkInt: 30, iconBg: 'transparent', packageName: 'id.dstech.mankeeromappmanager', versionName: '1.0' }),
    isDark: () => matchMedia('(prefers-color-scheme: dark)').matches,
    installedVersion: () => '', installedTimes: () => '', installedSigner: () => '', installedSize: () => 0, copyText: (t) => navigator.clipboard && navigator.clipboard.writeText(t), installedVersionCode: () => 0, installedMinSdk: () => 0, appIcon: () => '', inspectApk: () => {}, listDriveFolder: () => {}, downloadAndInstall: () => {}, openApp: () => {}, openUrl: (u) => window.open(u)
  };
  const cfg = JSON.parse(native.config());
  const $ = (id) => document.getElementById(id);
  let apps = [], busy = false;
  const progress = {};

  // Cache lokal
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  // Amankan teks HTML
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Ikuti tema HP
  function applyTheme() {
    const dark = native.isDark();
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.style.setProperty('--brand', dark ? cfg.accentDark : cfg.accentLight);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  }

  // Bandingkan versi
  const numbers = (v) => (String(v).match(/\d+/g) || []).map(Number);
  function compare(a, b) {
    const x = numbers(a), y = numbers(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const d = (x[i] || 0) - (y[i] || 0);
      if (d) return Math.sign(d);
    }
    return 0;
  }

  // Baca folder Drive
  let folderWait = null;
  function listFolder() {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { folderWait = null; reject(new Error('Waktu habis')); }, 60000);
      folderWait = { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } };
      native.listDriveFolder();
    });
  }

  // Daftar dari folder Drive
  async function loadFolderCatalog() {
    let list;
    try {
      const files = await listFolder();
      list = files.sort((a, b) => a.name.localeCompare(b.name)).map((f) => ({ url: 'https://drive.google.com/file/d/' + f.id + '/view', fileName: f.name, modified: f.modified || '' }));
      store.set('folder', list);
    } catch (e) {
      list = store.get('folder') || [];
      notice('Folder Drive gagal dibaca: ' + e.message);
    }
    return list;
  }

  // Muat daftar aplikasi
  async function loadCatalog() {
    if (!cfg.driveFolder) {
      notice('Isi DRIVE_FOLDER di build.env lalu build ulang');
      return [];
    }
    return loadFolderCatalog();
  }

  // Link Drive jadi unduhan
  function directUrl(url) {
    const m = String(url).match(/^https:\/\/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:[^#]*&)?id=)([\w-]+)/);
    return m ? 'https://drive.usercontent.google.com/download?id=' + m[1] + '&export=download&confirm=t' : url;
  }

  // Rilis dari link APK
  function urlRelease(app) {
    app.release = { tag: String(app.version || app.versionCode || ''), code: Number(app.versionCode) || 0, notes: app.notes || '', url: directUrl(app.url), size: Number(app.size) || 0 };
    app.error = '';
  }

  // Isi data dari hasil baca APK
  function applyInfo(app, i) {
    const m = app.manual || (app.manual = { name: app.name, package: app.package, version: app.version, versionCode: app.versionCode, minSdk: app.minSdk, size: app.size });
    app.name = m.name || i.label;
    app.package = m.package || i.package;
    app.version = m.version || i.versionName;
    app.versionCode = m.versionCode || i.versionCode;
    app.minSdk = m.minSdk || i.minSdk;
    app.size = m.size || i.size;
    app.iconData = i.icon;
    app.targetSdk = i.targetSdk || 0;
    app.permissions = i.permissions || [];
    app.sha256 = i.sha256 || '';
    app.signer = i.signer || '';
    app.signerName = i.signerName || '';
    app.signerDn = i.signerDn || '';
    app.signerFrom = i.signerFrom || 0;
    app.signerTo = i.signerTo || 0;
  }

  // Muat info rilis
  async function loadRelease(app) {
    const saved = store.get('insp:' + app.url);
    if (saved) applyInfo(app, saved);
    app.inspecting = !saved;
    native.inspectApk(app.url, directUrl(app.url));
    urlRelease(app);
  }

  // Status pemasangan
  function status(app) {
    const have = native.installedVersion(app.package);
    if (!app.release) return { have, kind: have ? 'installed' : 'none' };
    if (!have) return { have, kind: 'install' };
    const newer = app.release.code ? app.release.code > Number(native.installedVersionCode(app.package)) : compare(app.release.tag, have) > 0;
    return { have, kind: newer ? 'update' : 'installed' };
  }

  // Nama versi Android
  const ANDROID = { 21: '5.0', 22: '5.1', 23: '6.0', 24: '7.0', 25: '7.1', 26: '8.0', 27: '8.1', 28: '9', 29: '10', 30: '11', 31: '12', 32: '12L', 33: '13', 34: '14', 35: '15', 36: '16' };
  const androidName = (api) => (ANDROID[api] ? 'Android ' + ANDROID[api] : 'Android') + ' (API ' + api + ')';
  const minSdkOf = (app) => Number(app.minSdk) || Number(native.installedMinSdk(app.package)) || 0;

  // Cache logo
  const icons = {};
  // Alamat logo
  function logoUrl(value) {
    if (!value) return '';
    const m = String(value).match(/^https:\/\/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:[^#]*&)?id=)([\w-]+)/);
    if (m) return 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w256';
    try { return new URL(value, location.href).href; } catch (e) { return ''; }
  }
  // Tampilkan logo
  function logo(app) {
    if (!(app.package in icons)) icons[app.package] = native.appIcon(app.package);
    const src = icons[app.package] || app.iconData || logoUrl(app.logo);
    const letter = esc(Array.from(app.name || '?')[0].toUpperCase());
    return `<div class="icon-tile glass-soft"><span>${letter}</span>${src ? `<img src="${esc(src)}" alt="" class="absolute inset-0 size-full object-contain">` : ''}</div>`;
  }
  // Format tanggal
  const fmtDate = (v) => {
    const d = new Date(v);
    return isNaN(d) ? '' : d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  };
  // Info aplikasi terpasang (cache, dihapus saat kembali ke app)
  const inst = {};
  function instInfo(pkg) {
    if (!(pkg in inst)) {
      let t = {};
      try { t = JSON.parse(native.installedTimes(pkg) || '{}'); } catch (e) {}
      inst[pkg] = { times: t, signer: native.installedSigner(pkg) || '', size: Number(native.installedSize(pkg)) || 0 };
    }
    return inst[pkg];
  }
  // Pecah identitas sertifikat (CN, OU, O, L, ST, C)
  function parseDn(dn) {
    const o = {};
    String(dn || '').split(/,(?=\s*[A-Za-z]+=)/).forEach((p) => {
      const k = p.indexOf('=');
      if (k > 0) o[p.slice(0, k).trim().toUpperCase()] = p.slice(k + 1).trim().replace(/\\(.)/g, '$1');
    });
    return o;
  }
  const copyBtn = (v) => `<button class="copy" data-copy="${esc(v)}" aria-label="Salin"><i class="fa-regular fa-copy"></i></button>`;
  // Nama izin yang mudah dibaca
  const PERM = [[/INTERNET/, 'Internet'], [/CAMERA/, 'Kamera'], [/RECORD_AUDIO/, 'Mikrofon'], [/LOCATION/, 'Lokasi'], [/CONTACTS/, 'Kontak'], [/CALENDAR/, 'Kalender'], [/EXTERNAL_STORAGE|READ_MEDIA/, 'Penyimpanan'], [/PHONE_STATE|CALL_PHONE|PHONE_NUMBERS/, 'Telepon'], [/SMS/, 'SMS'], [/POST_NOTIFICATIONS/, 'Notifikasi'], [/REQUEST_INSTALL_PACKAGES/, 'Pasang aplikasi'], [/BLUETOOTH/, 'Bluetooth'], [/NFC/, 'NFC'], [/BODY_SENSORS|ACTIVITY_RECOGNITION/, 'Sensor tubuh']];
  function permLabels(list) {
    const set = new Set();
    list.forEach((p) => { const hit = PERM.find((x) => x[0].test(p)); if (hit) set.add(hit[1]); });
    return [...set];
  }
  // Kartu aplikasi
  function card(app, i) {
    const s = status(app), r = app.release, p = progress[app.package];
    const badge = app.inspecting ? ['Membaca APK…', 't-no'] : { update: ['Update tersedia', 't-up'], installed: ['Terpasang', 't-ok'], install: ['Belum terpasang', 't-no'], none: ['Tidak tersedia', 't-no'] }[s.kind];
    const btn = (action, icon, label, main) => `<button data-action="${action}" data-i="${i}" class="btn ${main ? 'brand btn-main' : 'glass-btn'}"><i class="fa-solid ${icon} mr-2"></i>${label}</button>`;
    const min = minSdkOf(app), unsupported = min > cfg.sdkInt;
    let actions = '';
    if (app.inspecting) {
      actions = '';
    } else if (p !== undefined) {
      actions = `<div class="flex-1"><div class="bar"><div class="brand" style="width:${p}%"></div></div><p class="mt-2 text-center text-xs">Mengunduh ${p}%</p></div>`;
    } else if (unsupported) {
      if (s.have) actions += btn('open', 'fa-arrow-up-right-from-square', 'Buka');
    } else {
      if (s.kind === 'update') actions += btn('download', 'fa-download', 'Update', true);
      if (s.kind === 'install') actions += btn('download', 'fa-download', 'Pasang', true);
      if (s.have && app.package !== cfg.packageName) actions += btn('open', 'fa-arrow-up-right-from-square', 'Buka');
      if (s.kind === 'installed' && r) actions += btn('download', 'fa-rotate-right', 'Pasang ulang');
    }
    const ii = s.have ? instInfo(app.package) : null;
    const t = ii ? ii.times : {};
    const sig = ii && ii.signer && app.signer ? (ii.signer === app.signer ? 'ok' : 'bad') : '';
    const ver = s.have && r && s.kind === 'update' ? `${esc(s.have)} → ${esc(r.tag)}` : esc((s.have || (r && r.tag) || '-'));
    const labels = permLabels(app.permissions || []);
    const dt = (k, v) => v ? `<dt>${k}</dt><dd>${v}</dd>` : '';
    const detail = app.inspecting ? '' : `<details class="detail"><summary>Detail lengkap</summary>
        <dl>
          ${dt('Package', esc(app.package) + copyBtn(app.package))}
          ${dt('Ukuran terpasang (APK)', ii && ii.size ? (ii.size / 1048576).toFixed(1) + ' MB' : '')}
          ${dt('Diunggah', app.modified ? fmtDate(app.modified) : '')}
          ${dt('Diperbarui di HP', t.last ? fmtDate(t.last) : '')}
          ${dt('Kode versi', s.have && s.kind === 'update' ? esc(native.installedVersionCode(app.package)) + ' → ' + esc(r.code) : esc(r && r.code ? r.code : ''))}
          ${dt('Nama file', esc(app.fileName))}
          ${dt('Android minimum', min ? esc(androidName(min)) : '')}
          ${dt('Android target', app.targetSdk ? esc(androidName(app.targetSdk)) : '')}
          ${dt('Pertama dipasang', t.first ? fmtDate(t.first) : '')}
          ${dt('SHA-256 APK', app.sha256 ? `<span class="mono">${esc(app.sha256)}</span>${copyBtn(app.sha256)}` : '')}
        </dl>
        ${(app.permissions || []).length ? `<p class="detail-h">Izin (${app.permissions.length})</p><div class="chips">${labels.map((l) => `<span class="chip">${esc(l)}</span>`).join('')}${app.permissions.length > labels.length ? `<span class="chip chip-dim">+ lainnya</span>` : ''}</div>` : ''}
        ${r && r.notes ? `<p class="detail-h">Catatan rilis</p><p class="notes">${esc(r.notes)}</p>` : ''}
      </details>`;
    return `<article class="card">
      <div class="flex items-center gap-3">
        ${logo(app)}
        <div class="min-w-0 flex-1">
          <h2 class="truncate font-semibold">${esc(app.name || 'Aplikasi baru')}</h2>
          ${app.description ? `<p class="desc">${esc(app.description)}</p>` : ''}
          <span class="pill ${badge[1]}">${badge[0]}</span>
        </div>
      </div>
      <div class="info">
        <span><i class="fa-solid fa-code-branch"></i>${ver}</span>
        ${r && r.size ? `<span><i class="fa-solid fa-weight-hanging"></i>${(r.size / 1048576).toFixed(1)} MB</span>` : ''}
        <span class="${unsupported ? 'bad' : ''}"><i class="fa-brands fa-android"></i>${min ? (ANDROID[min] || 'API ' + min) + '+' : '?'}</span>
      </div>
      ${sig === 'bad' ? `<p class="warn"><i class="fa-solid fa-triangle-exclamation"></i>Tanda tangan berbeda, tidak bisa update</p>` : ''}
      ${unsupported ? `<p class="warn"><i class="fa-solid fa-triangle-exclamation"></i>Perangkat ini tidak didukung</p>` : ''}
      ${app.error ? `<p class="warn">${esc(app.error)}</p>` : ''}
      ${detail}
      ${actions ? `<div class="mt-auto flex gap-2 pt-4">${actions}</div>` : ''}
    </article>`;
  }
  // Urutan daftar
  let sortBy = store.get('sort') || 'name';
  function order() {
    const idx = apps.map((_, i) => i);
    const byName = (a, b) => (apps[a].name || '').localeCompare(apps[b].name || '');
    if (sortBy === 'new') idx.sort((a, b) => (Date.parse(apps[b].modified) || 0) - (Date.parse(apps[a].modified) || 0) || byName(a, b));
    else if (sortBy === 'update') idx.sort((a, b) => (status(apps[b]).kind === 'update') - (status(apps[a]).kind === 'update') || byName(a, b));
    else idx.sort(byName);
    return idx;
  }
  // Pesan singkat
  let toastTimer;
  function toast(text) {
    const el = $('toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
  }
  // Kartu yang sudah pernah muncul (animasi masuk hanya sekali)
  const seen = new Set();
  // Gambar ulang daftar
  function render() {
    const q = $('search').value.trim().toLowerCase();
    const html = order().map((i) => ((apps[i].name || '').toLowerCase().includes(q) ? card(apps[i], i) : '')).join('');
    $('list').innerHTML = html || `<div class="empty glass"><div class="empty-ico"><i class="fa-solid ${busy ? 'fa-spinner fa-spin' : (q ? 'fa-magnifying-glass' : 'fa-box-open')}"></i></div><p class="empty-t">${busy ? 'Memuat daftar aplikasi…' : (q ? 'Tidak ditemukan' : 'Belum ada aplikasi')}</p><p class="empty-s">${busy ? 'Mohon tunggu sebentar' : (q ? 'Coba kata kunci lain' : 'Tambahkan APK ke folder Drive, lalu tekan tombol muat ulang')}</p></div>`;
    let k = 0;
    $('list').querySelectorAll('.card').forEach((c) => {
      const key = (c.querySelector('h2') || {}).textContent || String(k);
      if (seen.has(key)) return;
      seen.add(key);
      c.style.animationDelay = Math.min(k++ * 60, 420) + 'ms';
      c.classList.add('enter');
    });
  }
  // Tampilkan pesan
  function notice(text) {
    $('notice').textContent = text;
    $('notice').classList.toggle('hidden', !text);
  }

  // Muat ulang data
  async function refresh() {
    if (busy) return;
    busy = true; notice(''); seen.clear(); render();
    $('refresh').firstElementChild.classList.add('fa-spin');
    try {
      apps = await loadCatalog();
      render();
      await Promise.all(apps.map(loadRelease));
    } finally {
      busy = false;
      $('refresh').firstElementChild.classList.remove('fa-spin');
      render();
    }
  }

  // Klik tombol
  $('list').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-action]');
    if (!b) return;
    const app = apps[Number(b.dataset.i)];
    if (b.dataset.action === 'open') return native.openApp(app.package);
    progress[app.package] = 0;
    render();
    native.downloadAndInstall(app.package, app.release.url, app.package);
  });
  // Buka/tutup detail dengan animasi tinggi
  document.addEventListener('click', (e) => {
    const sm = e.target.closest('.detail > summary');
    if (!sm) return;
    e.preventDefault();
    const d = sm.parentElement;
    if (d._anim) { d._anim.cancel(); d._anim = null; }
    const closing = d.open;
    const from = d.offsetHeight;
    d.style.overflow = 'hidden';
    if (closing) d.classList.add('closing'); else d.open = true;
    const to = closing ? sm.offsetHeight : d.offsetHeight;
    const done = () => {
      d._anim = null; d.style.overflow = '';
      if (closing) { d.open = false; d.classList.remove('closing'); }
    };
    if (!d.animate) return done();
    d._anim = d.animate([{ height: from + 'px' }, { height: to + 'px' }], { duration: closing ? 260 : 380, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    d._anim.onfinish = done;
    d._anim.oncancel = () => { d.style.overflow = ''; };
  });
  // Logo gagal dimuat
  document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
  // Logo berhasil dimuat
  document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') e.target.previousElementSibling?.matches('span') && (e.target.previousElementSibling.hidden = true); }, true);
  $('search').addEventListener('input', render);
  // Tombol urutan
  function markSort() {
    document.querySelectorAll('#sort button').forEach((b) => b.classList.toggle('on', b.dataset.sort === sortBy));
  }
  $('sort').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-sort]');
    if (!b) return;
    sortBy = b.dataset.sort;
    store.set('sort', sortBy);
    markSort();
    render();
  });
  // Tombol salin
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-copy]');
    if (!b) return;
    e.preventDefault();
    try { native.copyText(b.dataset.copy); } catch (err) {}
    toast('Disalin');
  });
  $('refresh').addEventListener('click', refresh);

  // Dipanggil dari Android
  window.App = {
    applyTheme,
    onResume() {
      Object.keys(icons).forEach((k) => delete icons[k]);
      Object.keys(inst).forEach((k) => delete inst[k]);
      render();
    },
    onFolder(d) {
      const w = folderWait;
      folderWait = null;
      if (!w) return;
      if (d.state === 'ok') w.resolve(d.files);
      else w.reject(new Error(d.message));
    },
    onInspect(d) {
      apps.filter((a) => a.url === d.id).forEach((a) => {
        a.inspecting = false;
        if (d.state === 'ok') {
          store.set('insp:' + d.id, d.info);
          applyInfo(a, d.info);
          urlRelease(a);
          a.error = '';
        } else {
          a.release = null;
          a.error = 'Gagal membaca APK: ' + d.message;
        }
      });
      render();
    },
    onDownload(d) {
      if (d.state === 'progress') progress[d.id] = d.percent;
      else delete progress[d.id];
      if (d.state === 'error') notice(d.message);
      render();
    }
  };

  // Mulai aplikasi
  $('title').textContent = cfg.appName;
  $('subtitle').textContent = cfg.school + ' · v' + cfg.versionName;
  applyTheme();
  markSort();
  $('logo').style.backgroundColor = cfg.iconBg;
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  refresh();
})();
