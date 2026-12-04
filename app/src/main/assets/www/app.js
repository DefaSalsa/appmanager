// Logika tampilan
(function () {
  'use strict';
  // Mock untuk browser
  const native = window.Android || {
    config: () => JSON.stringify({ appName: 'MAN Keerom App Manager', school: 'MAN Keerom', driveFolder: true, accentLight: '#0F766E', accentDark: '#2563EB', sdkInt: 30, iconBg: 'transparent', packageName: 'id.dstech.mankeeromappmanager', versionName: '1.0' }),
    isDark: () => matchMedia('(prefers-color-scheme: dark)').matches,
    installedVersion: () => '', installedVersionCode: () => 0, installedMinSdk: () => 0, appIcon: () => '', inspectApk: () => {}, listDriveFolder: () => {}, downloadAndInstall: () => {}, openApp: () => {}, openUrl: (u) => window.open(u)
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
      list = files.sort((a, b) => a.name.localeCompare(b.name)).map((f) => ({ url: 'https://drive.google.com/file/d/' + f.id + '/view', fileName: f.name }));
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
    return `<div class="relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl glass-soft text-xl font-bold"><span>${letter}</span>${src ? `<img src="${esc(src)}" alt="" class="absolute inset-0 size-full object-contain">` : ''}</div>`;
  }

  // Kartu aplikasi
  function card(app, i) {
    const s = status(app), r = app.release, p = progress[app.package];
    const badge = app.inspecting ? ['Membaca APK…', 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'] : { update: ['Update tersedia', 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'], installed: ['Terpasang', 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'], install: ['Belum terpasang', 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'], none: ['Tidak tersedia', 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'] }[s.kind];
    const btn = (action, icon, label, main) => `<button data-action="${action}" data-i="${i}" class="flex-1 rounded-xl py-2.5 text-sm font-semibold ${main ? 'brand text-white' : 'glass-btn'}"><i class="fa-solid ${icon} mr-2"></i>${label}</button>`;
    const min = minSdkOf(app), unsupported = min > cfg.sdkInt;
    let actions = '';
    if (app.inspecting) {
      actions = '';
    } else if (p !== undefined) {
      actions = `<div class="flex-1"><div class="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"><div class="brand h-full" style="width:${p}%"></div></div><p class="mt-1 text-center text-xs">Mengunduh ${p}%</p></div>`;
    } else if (unsupported) {
      if (s.have) actions += btn('open', 'fa-arrow-up-right-from-square', 'Buka');
    } else {
      if (s.kind === 'update') actions += btn('download', 'fa-download', 'Update', true);
      if (s.kind === 'install') actions += btn('download', 'fa-download', 'Pasang', true);
      if (s.have && app.package !== cfg.packageName) actions += btn('open', 'fa-arrow-up-right-from-square', 'Buka');
      if (s.kind === 'installed' && r) actions += btn('download', 'fa-rotate-right', 'Pasang ulang');
    }
    return `<article class="flex min-w-0 flex-col glass rounded-2xl p-4">
      <div class="flex gap-3">
        ${logo(app)}
        <div class="min-w-0 flex-1">
          <h2 class="truncate font-semibold">${esc(app.name || 'Aplikasi baru')}</h2>
          <p class="text-xs text-slate-500 dark:text-slate-400">${esc(app.description)}</p>
          <span class="mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${badge[1]}">${badge[0]}</span>
        </div>
      </div>
      <p class="mt-3 text-xs text-slate-500 dark:text-slate-400">Terpasang: ${esc(s.have || '-')} · Terbaru: ${esc(r ? r.tag : '-')}${r && r.size ? ' · ' + (r.size / 1048576).toFixed(1) + ' MB' : ''}</p>
      <p class="mt-1 text-xs ${unsupported ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'}"><i class="fa-brands fa-android mr-1"></i>Minimal: ${min ? esc(androidName(min)) : 'belum diisi'}${unsupported ? ' · Perangkat ini tidak didukung' : ''}</p>
      ${app.error ? `<p class="mt-1 text-xs text-rose-600 dark:text-rose-400">${esc(app.error)}</p>` : ''}
      ${r && r.notes ? `<details class="mt-2 text-xs"><summary class="font-medium">Catatan rilis</summary><p class="mt-1 whitespace-pre-wrap break-words text-slate-600 dark:text-slate-300">${esc(r.notes)}</p></details>` : ''}
      <div class="mt-auto flex gap-2 pt-3">${actions}</div>
    </article>`;
  }

  // Gambar ulang daftar
  function render() {
    const q = $('search').value.trim().toLowerCase();
    const html = apps.map((a, i) => ((a.name || '').toLowerCase().includes(q) ? card(a, i) : '')).join('');
    $('list').innerHTML = html || `<p class="col-span-full py-16 text-center text-sm text-slate-500"><i class="fa-solid ${busy ? 'fa-spinner fa-spin' : 'fa-box-open'} mb-3 block text-3xl"></i>${busy ? 'Memuat…' : 'Belum ada aplikasi'}</p>`;
  }

  // Tampilkan pesan
  function notice(text) {
    $('notice').textContent = text;
    $('notice').classList.toggle('hidden', !text);
  }

  // Muat ulang data
  async function refresh() {
    if (busy) return;
    busy = true; notice(''); render();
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
  // Logo gagal dimuat
  document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
  // Logo berhasil dimuat
  document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') e.target.previousElementSibling?.matches('span') && (e.target.previousElementSibling.hidden = true); }, true);
  $('search').addEventListener('input', render);
  $('refresh').addEventListener('click', refresh);

  // Dipanggil dari Android
  window.App = {
    applyTheme,
    onResume() {
      Object.keys(icons).forEach((k) => delete icons[k]);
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
  $('logo').style.backgroundColor = cfg.iconBg;
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  refresh();
})();
