<!-- Panduan proyek -->
# MAN Keerom App Manager

Aplikasi Android untuk memasang dan memperbarui aplikasi dari **folder Google Drive**.
Package `id.dstech.mankeeromappmanager` · minSdk 26 · targetSdk 34 · UI HTML (Tailwind + Font Awesome, offline) · tema mengikuti HP.

## Cara build
1. Buat repo GitHub (branch `main`), unggah **semua isi folder ini**, termasuk folder `.github`.
2. Build jalan otomatis saat push ke `main`, atau lewat tab **Actions → Build APK → Run workflow**.
3. APK (sudah ditandatangani) ada di bagian **Artifacts** pada halaman run tersebut (tab **Actions**), tersimpan 30 hari. Tidak membuat Release.


Build lokal (butuh JDK 17, Android SDK, Gradle 8.9): `gradle :app:assembleRelease`

## Daftar aplikasi dari folder Google Drive
Isi `DRIVE_FOLDER` di `build.env` dengan link folder Drive (atau ID-nya), akses **siapa saja yang memiliki link**, lalu build ulang sekali.
Setelah itu aplikasi membaca isi folder: semua file berakhiran `.apk` di dalamnya muncul sebagai daftar, dan infonya (nama, package, versi, versionCode, minSdk, ukuran, ikon) dibaca otomatis dari APK. Tambah, ganti, atau hapus APK di folder tanpa build ulang, lalu tekan muat ulang.
Hanya file langsung di folder yang dibaca, subfolder diabaikan. Untuk update aplikasi pengelola ini sendiri, taruh APK-nya di folder yang sama.

Pembacaan pertama mengunduh APK seukuran filenya. Hasilnya disimpan di HP; saat muat ulang aplikasi hanya mengecek ukuran file, dan mengunduh ulang kalau ukurannya berubah. Perubahan terdeteksi dari ukuran file, jadi rilis dengan ukuran persis sama tidak terdeteksi.
`versionName`/`versionCode` dibaca dari APK, dan APK baru harus ditandatangani dengan keystore yang sama seperti versi sebelumnya.
Aplikasi yang sudah terpasang menampilkan ikon aslinya, dan minSdk dibaca dari APK. Sebelum itu muncul, tampil huruf awal nama.

Tanpa `DRIVE_API_KEY`, isi folder dibaca dari halaman tampilan folder Drive yang tidak resmi, jadi bisa berhenti bekerja kalau Google mengubahnya. Lebih stabil: buat API key Drive API v3 (hanya baca) lalu isi `DRIVE_API_KEY`.

### Cara mendapatkan DRIVE_API_KEY
1. Buka [console.cloud.google.com](https://console.cloud.google.com), lalu buat proyek baru atau pilih proyek yang ada.
2. Buka **APIs & Services → Library**, cari **Google Drive API**, klik **Enable**.
3. Buka **APIs & Services → Credentials → Create credentials → API key**. Kuncinya langsung ditampilkan.
4. Klik **Restrict key**, lalu pada **API restrictions** pilih **Restrict key** dan centang hanya **Google Drive API**. Jangan pasang batasan "Android apps": aplikasi ini tidak mengirim identitas package dan tanda tangan ke Google, jadi kuncinya akan ditolak.
5. Salin kunci ke `build.env` (`DRIVE_API_KEY=AIza...`), lalu build ulang.

API key hanya bisa mengakses file yang dibagikan "siapa saja yang memiliki link", sesuai folder di atas. Kunci ikut tertanam di APK dan terbaca di repo, jadi pembatasan ke Drive API di langkah 4 wajib. Nama menu Google Cloud bisa berubah sewaktu-waktu.

## Warna aksen
Atur `ACCENT_LIGHT` (default `teal`) dan `ACCENT_DARK` (default `blue`) di `build.env`, lalu build ulang.
Pilihan: `red` `orange` `amber` `yellow` `lime` `green` `emerald` `teal` `cyan` `sky` `blue` `indigo` `violet` `purple` `fuchsia` `pink` `rose` `slate`, atau hex `#RRGGBB`.

## Pengaturan (build.env)
| Kunci | Fungsi |
|---|---|
| APP_NAME, APPLICATION_ID, APK_NAME | Nama, package, nama file APK |
| VERSION_NAME, VERSION_CODE | Versi aplikasi, dipakai apa adanya. Naikkan `VERSION_CODE` setiap rilis agar terdeteksi sebagai update |
| MIN_SDK, TARGET_SDK, COMPILE_SDK | Versi SDK |
| LOGO_PATH | Logo (PNG persegi) |
| ICON_BG_COLOR | Latar ikon: `transparent` atau `#RRGGBB`. Di layar utama HP, sebagian launcher mengisi latar transparan dengan putih/hitam |
| ACCENT_LIGHT, ACCENT_DARK | Warna aksen mode terang dan gelap |
| STATUS_BAR_LIGHT, STATUS_BAR_DARK | Warna status bar dan latar |
| DRIVE_FOLDER, DRIVE_API_KEY | Folder Drive berisi APK dan API key Drive (opsional) |
| SCHOOL_NAME | Teks di header |
| MINIFY_ENABLED | R8 |
| KEYSTORE_B64_FILE, KEYSTORE_PASSWORD, KEY_ALIAS | Signing |

Environment variable bernama sama akan menimpa isi `build.env`.
Mengganti `APPLICATION_ID` membuat Android menganggapnya aplikasi baru.

## Penandatangan
Untuk membuat keystore baru: ubah password/alias bila perlu di `build.env`, jalankan **Actions → Buat Keystore → Run workflow**, unduh artifact `keystore_b64`, lalu ganti isi `keystore.b64` di repo.
Kunci baru berarti aplikasi yang sudah terpasang tidak bisa di-update, harus dihapus dulu lalu dipasang ulang.

## Keamanan
`keystore.b64` dan password di `build.env` berada di repo. Di **repo publik**, siapa pun bisa menandatangani APK palsu yang diterima HP sebagai update resmi.
Repo privat melindungi kunci, dan aman dipakai karena aplikasi tidak membaca apa pun dari GitHub. Kalau repo harus publik:
simpan kode **tanpa** kedua rahasia itu, taruh di GitHub Secrets, lalu di workflow tambahkan pada step build:

```yaml
        env:
          KEYSTORE_PASSWORD: ${{ secrets.KEYSTORE_PASSWORD }}
          KEY_ALIAS: ${{ secrets.KEY_ALIAS }}
```
dan sebelum build: `echo "${{ secrets.KEYSTORE_B64 }}" > keystore.b64`.
Password di sini mudah ditebak, jadi sebaiknya buat keystore baru dengan password kuat **sebelum** rilis pertama dibagikan.
Cadangkan keystore: jika hilang, aplikasi terpasang tidak bisa diupdate.

## Tailwind
CSS sudah dikompilasi ke `assets/www/vendor/tailwind.css`. Jika menambah class baru:

    npm i tailwindcss@4 @tailwindcss/cli@4
    npx @tailwindcss/cli -i web/input.css -o app/src/main/assets/www/vendor/tailwind.css --minify

Tailwind 4 membutuhkan Android System WebView versi 111 ke atas; perbarui lewat Play Store pada HP lama.
