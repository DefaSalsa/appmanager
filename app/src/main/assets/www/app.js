// Logika tampilan
(function () {
  'use strict';
  // Mock untuk browser
  const native = window.Android || {
    config: () => JSON.stringify({ appName: 'MAN Keerom App Manager', school: 'MAN Keerom', driveFolder: true, accentLight: '#0F766E', accentDark: '#2563EB', sdkInt: 30, packageName: 'id.dstech.mankeeromappmanager', versionName: '1.0' }),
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
  // Nama izin dalam bahasa Indonesia: satu izin satu chip (tanpa digabung)
  const PERM_ID = {
    INTERNET: 'Internet', ACCESS_NETWORK_STATE: 'Lihat status jaringan', ACCESS_WIFI_STATE: 'Lihat status Wi-Fi',
    CHANGE_WIFI_STATE: 'Ubah status Wi-Fi', CHANGE_NETWORK_STATE: 'Ubah status jaringan', CHANGE_WIFI_MULTICAST_STATE: 'Wi-Fi multicast',
    NEARBY_WIFI_DEVICES: 'Perangkat Wi-Fi terdekat', CAMERA: 'Kamera', FLASHLIGHT: 'Senter', RECORD_AUDIO: 'Rekam suara',
    MODIFY_AUDIO_SETTINGS: 'Ubah pengaturan audio',
    READ_EXTERNAL_STORAGE: 'Baca penyimpanan', WRITE_EXTERNAL_STORAGE: 'Tulis penyimpanan', MANAGE_EXTERNAL_STORAGE: 'Kelola semua file',
    READ_MEDIA_IMAGES: 'Baca foto', READ_MEDIA_VIDEO: 'Baca video', READ_MEDIA_AUDIO: 'Baca audio',
    READ_MEDIA_VISUAL_USER_SELECTED: 'Baca foto/video pilihan', ACCESS_MEDIA_LOCATION: 'Lokasi di media',
    ACCESS_FINE_LOCATION: 'Lokasi tepat', ACCESS_COARSE_LOCATION: 'Lokasi perkiraan', ACCESS_BACKGROUND_LOCATION: 'Lokasi di latar belakang',
    READ_CONTACTS: 'Baca kontak', WRITE_CONTACTS: 'Ubah kontak', GET_ACCOUNTS: 'Baca akun',
    READ_CALENDAR: 'Baca kalender', WRITE_CALENDAR: 'Ubah kalender',
    READ_PHONE_STATE: 'Baca status telepon', READ_PHONE_NUMBERS: 'Baca nomor telepon', CALL_PHONE: 'Melakukan panggilan',
    READ_CALL_LOG: 'Baca riwayat panggilan', WRITE_CALL_LOG: 'Ubah riwayat panggilan', ANSWER_PHONE_CALLS: 'Jawab panggilan',
    READ_SMS: 'Baca SMS', SEND_SMS: 'Kirim SMS', RECEIVE_SMS: 'Terima SMS', RECEIVE_MMS: 'Terima MMS', RECEIVE_WAP_PUSH: 'Terima WAP push',
    POST_NOTIFICATIONS: 'Kirim notifikasi', USE_FULL_SCREEN_INTENT: 'Notifikasi layar penuh',
    REQUEST_INSTALL_PACKAGES: 'Pasang aplikasi', REQUEST_DELETE_PACKAGES: 'Hapus aplikasi', QUERY_ALL_PACKAGES: 'Lihat semua aplikasi',
    BLUETOOTH: 'Bluetooth', BLUETOOTH_ADMIN: 'Kelola Bluetooth', BLUETOOTH_CONNECT: 'Sambung ke Bluetooth',
    BLUETOOTH_SCAN: 'Cari perangkat Bluetooth', BLUETOOTH_ADVERTISE: 'Siarkan Bluetooth', NFC: 'NFC',
    VIBRATE: 'Getar', WAKE_LOCK: 'Cegah HP tidur', RECEIVE_BOOT_COMPLETED: 'Jalan saat HP menyala',
    FOREGROUND_SERVICE: 'Layanan latar depan', SCHEDULE_EXACT_ALARM: 'Alarm tepat waktu', USE_EXACT_ALARM: 'Alarm tepat waktu (otomatis)',
    SYSTEM_ALERT_WINDOW: 'Tampil di atas aplikasi lain', WRITE_SETTINGS: 'Ubah pengaturan sistem',
    BODY_SENSORS: 'Sensor tubuh', ACTIVITY_RECOGNITION: 'Aktivitas fisik', USE_BIOMETRIC: 'Biometrik', USE_FINGERPRINT: 'Sidik jari',
    REQUEST_IGNORE_BATTERY_OPTIMIZATIONS: 'Abaikan penghemat baterai', DISABLE_KEYGUARD: 'Nonaktifkan kunci layar',
    EXPAND_STATUS_BAR: 'Buka bilah status', INSTALL_SHORTCUT: 'Pasang pintasan', SET_WALLPAPER: 'Ubah wallpaper',
    BROADCAST_STICKY: 'Siaran sticky', CHANGE_CONFIGURATION: 'Ubah konfigurasi', READ_SYNC_SETTINGS: 'Baca pengaturan sinkron',
    WRITE_SYNC_SETTINGS: 'Ubah pengaturan sinkron', BILLING: 'Pembelian dalam aplikasi', AD_ID: 'ID iklan',
    FOREGROUND_SERVICE_DATA_SYNC: 'Layanan latar depan: sinkron data', FOREGROUND_SERVICE_LOCATION: 'Layanan latar depan: lokasi',
    FOREGROUND_SERVICE_MEDIA_PLAYBACK: 'Layanan latar depan: pemutar media', FOREGROUND_SERVICE_CAMERA: 'Layanan latar depan: kamera',
    FOREGROUND_SERVICE_MICROPHONE: 'Layanan latar depan: mikrofon', FOREGROUND_SERVICE_PHONE_CALL: 'Layanan latar depan: panggilan',
    FOREGROUND_SERVICE_CONNECTED_DEVICE: 'Layanan latar depan: perangkat terhubung', FOREGROUND_SERVICE_SPECIAL_USE: 'Layanan latar depan: khusus',
    FOREGROUND_SERVICE_REMOTE_MESSAGING: 'Layanan latar depan: pesan jarak jauh', FOREGROUND_SERVICE_HEALTH: 'Layanan latar depan: kesehatan',
    FOREGROUND_SERVICE_MEDIA_PROJECTION: 'Layanan latar depan: rekam layar', FOREGROUND_SERVICE_MEDIA_PROCESSING: 'Layanan latar depan: olah media',
    FOREGROUND_SERVICE_SYSTEM_EXEMPTED: 'Layanan latar depan: sistem'
  };
  function permLabels(list) {
    const seenP = new Set(), out = [];
    list.forEach((p) => {
      const full = String(p);
      if (seenP.has(full)) return;
      seenP.add(full);
      const last = full.split('.').pop();
      let name = PERM_ID[last];
      if (full === 'com.google.android.c2dm.permission.RECEIVE') name = 'Terima notifikasi push';
      if (!name) {
        const raw = last.replace(/_/g, ' ').toLowerCase();
        name = raw.charAt(0).toUpperCase() + raw.slice(1);
      }
      out.push(name);
    });
    return out;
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
        ${(app.permissions || []).length ? `<p class="detail-h">Izin (${labels.length})</p><div class="chips">${labels.map((l) => `<span class="chip">${esc(l)}</span>`).join('')}</div>` : ''}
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
  const cardCache = new Map();
  // Gambar ulang daftar: hanya kartu yang berubah yang diganti
  function render() {
    const q = $('search').value.trim().toLowerCase();
    const list = $('list');
    const entries = order().filter((i) => (apps[i].name || '').toLowerCase().includes(q)).map((i) => ({ key: apps[i].url || apps[i].package || String(i), html: card(apps[i], i).trim() }));
    if (!entries.length) {
      cardCache.clear();
      list.innerHTML = `<div class="empty glass"><div class="empty-ico"><i class="fa-solid ${busy ? 'fa-spinner fa-spin' : (q ? 'fa-magnifying-glass' : 'fa-box-open')}"></i></div><p class="empty-t">${busy ? 'Memuat daftar aplikasi…' : (q ? 'Tidak ditemukan' : 'Belum ada aplikasi')}</p><p class="empty-s">${busy ? 'Mohon tunggu sebentar' : (q ? 'Coba kata kunci lain' : 'Tambahkan APK ke folder Drive, lalu tekan tombol muat ulang')}</p></div>`;
      return;
    }
    const tpl = document.createElement('template');
    const used = new Set();
    const live = new Set();
    let prev = null, k = 0;
    entries.forEach(({ key, html }) => {
      live.add(key);
      const rec = cardCache.get(key);
      let el;
      if (rec && rec.html === html && rec.el.parentNode === list) {
        el = rec.el;
      } else {
        tpl.innerHTML = html;
        el = tpl.content.firstElementChild;
        if (rec) {
          const od = rec.el.querySelector('.detail'), nd = el.querySelector('.detail');
          if (od && nd && od.open) { nd.open = true; nd.classList.add('static'); }
          if (rec.el.parentNode === list) list.removeChild(rec.el);
        }
        if (!seen.has(key)) {
          seen.add(key);
          el.style.animationDelay = Math.min(k++ * 60, 300) + 'ms';
          el.classList.add('enter');
        }
        cardCache.set(key, { html, el });
      }
      used.add(el);
      const ref = prev ? prev.nextElementSibling : list.firstElementChild;
      if (ref !== el) list.insertBefore(el, ref);
      prev = el;
    });
    [...list.children].forEach((c) => { if (!used.has(c)) c.remove(); });
    [...cardCache.keys()].forEach((key) => { if (!live.has(key)) cardCache.delete(key); });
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
    d.classList.remove('static');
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
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  refresh();
})();
