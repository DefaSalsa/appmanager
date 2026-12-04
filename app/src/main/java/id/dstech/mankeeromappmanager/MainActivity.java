// Layar utama dan bridge
package id.dstech.mankeeromappmanager;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.Html;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.core.content.FileProvider;
import androidx.webkit.WebViewAssetLoader;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.io.ByteArrayInputStream;
import java.security.MessageDigest;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private WebView web;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final ExecutorService inspector = Executors.newSingleThreadExecutor();
    private File pendingApk;

    // Siapkan WebView
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        setContentView(web);

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);

        // Batasi navigasi
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return loader.shouldInterceptRequest(r.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (HOST.equals(r.getUrl().getHost())) return false;
                openExternal(r.getUrl().toString());
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "Android");
        web.setBackgroundColor(getColor(isDark() ? R.color.bar_dark : R.color.bar_light));
        web.loadUrl("https://" + HOST + "/assets/www/index.html");
    }

    // Lanjutkan instalasi
    @Override
    protected void onResume() {
        super.onResume();
        if (pendingApk != null && getPackageManager().canRequestPackageInstalls()) {
            File f = pendingApk;
            pendingApk = null;
            install(f);
        }
        js("window.App && App.onResume()");
    }

    // Tema HP berubah
    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        applySystemBars();
        js("window.App && App.applyTheme()");
    }

    // Bersihkan resource
    @Override
    protected void onDestroy() {
        worker.shutdownNow();
        inspector.shutdownNow();
        web.destroy();
        super.onDestroy();
    }

    // Cek mode gelap
    private boolean isDark() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
    }

    // Warnai status bar
    @SuppressWarnings("deprecation")
    private void applySystemBars() {
        boolean dark = isDark();
        int color = getColor(dark ? R.color.bar_dark : R.color.bar_light);
        getWindow().setStatusBarColor(color);
        getWindow().setNavigationBarColor(color);
        web.setBackgroundColor(color);
        int flags = 0;
        if (!dark) {
            flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= 27) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        getWindow().getDecorView().setSystemUiVisibility(flags);
    }

    // Jalankan JavaScript
    private void js(final String code) {
        runOnUiThread(() -> {
            if (web != null && !isDestroyed()) web.evaluateJavascript(code, null);
        });
    }

    // Buka di browser
    private void openExternal(String url) {
        if (!url.startsWith("https://")) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Exception ignored) {
        }
    }

    // Kirim status unduhan
    private void emit(String id, String state, int percent, String message) {
        try {
            JSONObject o = new JSONObject();
            o.put("id", id).put("state", state).put("percent", percent).put("message", message);
            js("window.App && App.onDownload(" + o + ")");
        } catch (JSONException ignored) {
        }
    }

    // Unduh dan periksa APK
    private void download(String id, String url, String expectedPackage) {
        File dir = new File(getCacheDir(), "apk");
        File out = new File(dir, id.replaceAll("[^A-Za-z0-9._-]", "_") + ".apk");
        HttpURLConnection c = null;
        try {
            if (!url.startsWith("https://")) throw new IOException("Link unduhan harus https://");
            if (!dir.exists() && !dir.mkdirs()) throw new IOException("Gagal membuat folder unduhan");
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(20000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", "MANKeeromAppManager");
            int code = c.getResponseCode();
            if (!"https".equals(c.getURL().getProtocol())) throw new IOException("Link dialihkan ke alamat tidak aman");
            if (code != 200) throw new IOException("Server membalas HTTP " + code);
            long total = c.getContentLengthLong(), done = 0;
            int last = -1;
            boolean cached = total > 0 && out.exists() && out.length() == total;
            if (!cached) {
                try (InputStream in = c.getInputStream(); OutputStream os = new FileOutputStream(out)) {
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        os.write(buf, 0, n);
                        done += n;
                        int p = total > 0 ? (int) (done * 100 / total) : 0;
                        if (p != last) {
                            last = p;
                            emit(id, "progress", p, "");
                        }
                    }
                }
                if (total > 0 && done != total) throw new IOException("Unduhan tidak lengkap");
            }
            PackageInfo info = getPackageManager().getPackageArchiveInfo(out.getAbsolutePath(), 0);
            if (info == null) throw new IOException("File bukan APK yang valid, atau butuh Android lebih baru. Cek link unduhan");
            if (!expectedPackage.isEmpty() && !expectedPackage.equals(info.packageName)) {
                throw new IOException("Package APK tidak cocok: " + info.packageName);
            }
            if (info.applicationInfo != null && info.applicationInfo.minSdkVersion > Build.VERSION.SDK_INT) {
                throw new IOException("Aplikasi butuh Android API " + info.applicationInfo.minSdkVersion + " ke atas");
            }
            emit(id, "done", 100, info.packageName);
            runOnUiThread(() -> install(out));
        } catch (Exception e) {
            out.delete();
            emit(id, "error", 0, String.valueOf(e.getMessage()));
        } finally {
            if (c != null) c.disconnect();
        }
    }

    // Nama berkas aman
    private static String safeName(String s) {
        return s.replaceAll("[^A-Za-z0-9._-]", "_");
    }

    // Flag untuk membaca tanda tangan
    @SuppressWarnings("deprecation")
    private static int signFlags() {
        return Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
    }

    // Sidik jari sertifikat dan nama penandatangan: {sha256, nama}
    @SuppressWarnings("deprecation")
    private static String[] signerOf(PackageInfo p) {
        try {
            Signature[] sigs = null;
            if (Build.VERSION.SDK_INT >= 28) {
                if (p.signingInfo != null) sigs = p.signingInfo.getApkContentsSigners();
            } else {
                sigs = p.signatures;
            }
            if (sigs == null || sigs.length == 0) return null;
            byte[] der = sigs[0].toByteArray();
            StringBuilder b = new StringBuilder();
            for (byte x : MessageDigest.getInstance("SHA-256").digest(der)) b.append(String.format("%02x", x));
            String name = "";
            String dn = "";
            long from = 0, to = 0;
            try {
                X509Certificate c = (X509Certificate) CertificateFactory.getInstance("X.509")
                        .generateCertificate(new ByteArrayInputStream(der));
                dn = c.getSubjectX500Principal().getName();
                from = c.getNotBefore().getTime();
                to = c.getNotAfter().getTime();
                Matcher m = Pattern.compile("(?:^|,)CN=([^,]+)").matcher(dn);
                name = m.find() ? m.group(1) : dn;
            } catch (Exception ignored) {
            }
            return new String[]{b.toString(), name, dn, String.valueOf(from), String.valueOf(to)};
        } catch (Exception e) {
            return null;
        }
    }

    // Sidik jari SHA-256 berkas
    private static String sha256(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new java.io.FileInputStream(f)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) != -1) md.update(buf, 0, n);
        }
        StringBuilder b = new StringBuilder();
        for (byte x : md.digest()) b.append(String.format("%02x", x));
        return b.toString();
    }

    // Kunci cache dari link
    private static String hashOf(String s) throws Exception {
        byte[] d = MessageDigest.getInstance("SHA-1").digest(s.getBytes("UTF-8"));
        StringBuilder b = new StringBuilder();
        for (byte x : d) b.append(String.format("%02x", x));
        return b.toString();
    }

    // Kirim hasil baca APK
    private void emitInspect(String id, String state, JSONObject info, String message) {
        try {
            JSONObject o = new JSONObject();
            o.put("id", id).put("state", state).put("message", message);
            if (info != null) o.put("info", info);
            js("window.App && App.onInspect(" + o + ")");
        } catch (JSONException ignored) {
        }
    }

    // Baca info APK dari link
    private void inspect(String id, String url) {
        File dir = new File(getCacheDir(), "apk");
        HttpURLConnection c = null;
        try {
            if (!url.startsWith("https://")) throw new IOException("Link unduhan harus https://");
            if (!dir.exists() && !dir.mkdirs()) throw new IOException("Gagal membuat folder unduhan");
            String key = hashOf(url);
            SharedPreferences sp = getSharedPreferences("inspect", MODE_PRIVATE);
            String saved = sp.getString(key, null);
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(20000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", "MANKeeromAppManager");
            int code = c.getResponseCode();
            if (!"https".equals(c.getURL().getProtocol())) throw new IOException("Link dialihkan ke alamat tidak aman");
            if (code != 200) throw new IOException("Server membalas HTTP " + code + ". Pastikan akses link: siapa saja yang memiliki link");
            long total = c.getContentLengthLong();
            if (saved != null) {
                JSONObject o = new JSONObject(saved);
                File f = new File(dir, safeName(o.optString("package")) + ".apk");
                boolean same = total > 0 && o.optLong("size") == total && f.exists() && f.length() == total;
                if ((same && o.has("signerDn")) || total <= 0) {
                    emitInspect(id, "ok", o, "");
                    return;
                }
            }
            File tmp = new File(dir, key + ".part");
            long done = 0;
            try (InputStream in = c.getInputStream(); OutputStream os = new FileOutputStream(tmp)) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) != -1) {
                    os.write(buf, 0, n);
                    done += n;
                }
            }
            if (total > 0 && done != total) {
                tmp.delete();
                throw new IOException("Unduhan tidak lengkap");
            }
            PackageManager pm = getPackageManager();
            PackageInfo info = pm.getPackageArchiveInfo(tmp.getAbsolutePath(), PackageManager.GET_PERMISSIONS | signFlags());
            if (info == null || info.applicationInfo == null) {
                tmp.delete();
                throw new IOException("File bukan APK yang valid. Cek link, pastikan bisa diunduh langsung");
            }
            ApplicationInfo ai = info.applicationInfo;
            ai.sourceDir = tmp.getAbsolutePath();
            ai.publicSourceDir = tmp.getAbsolutePath();
            CharSequence label = pm.getApplicationLabel(ai);
            String icon = "";
            try {
                Drawable d = ai.loadIcon(pm);
                Bitmap b = Bitmap.createBitmap(144, 144, Bitmap.Config.ARGB_8888);
                d.setBounds(0, 0, 144, 144);
                d.draw(new Canvas(b));
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                b.compress(Bitmap.CompressFormat.PNG, 100, out);
                b.recycle();
                icon = "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
            } catch (Exception ignored) {
            }
            File dest = new File(dir, safeName(info.packageName) + ".apk");
            dest.delete();
            if (!tmp.renameTo(dest)) throw new IOException("Gagal menyimpan APK");
            String[] sg = signerOf(info);
            JSONArray perms = new JSONArray();
            if (info.requestedPermissions != null) {
                for (String perm : info.requestedPermissions) perms.put(perm);
            }
            JSONObject o = new JSONObject()
                    .put("label", label == null ? info.packageName : label.toString())
                    .put("package", info.packageName)
                    .put("versionName", info.versionName == null ? "" : info.versionName)
                    .put("versionCode", Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode)
                    .put("minSdk", ai.minSdkVersion)
                    .put("targetSdk", ai.targetSdkVersion)
                    .put("permissions", perms)
                    .put("sha256", sha256(dest))
                    .put("signer", sg == null ? "" : sg[0])
                    .put("signerName", sg == null ? "" : sg[1])
                    .put("signerDn", sg == null ? "" : sg[2])
                    .put("signerFrom", sg == null ? 0 : Long.parseLong(sg[3]))
                    .put("signerTo", sg == null ? 0 : Long.parseLong(sg[4]))
                    .put("size", dest.length())
                    .put("icon", icon);
            sp.edit().putString(key, o.toString()).apply();
            emitInspect(id, "ok", o, "");
        } catch (Exception e) {
            emitInspect(id, "error", null, String.valueOf(e.getMessage()));
        } finally {
            if (c != null) c.disconnect();
        }
    }

    // Ambil teks dari link
    private String httpText(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(20000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) MANKeeromAppManager");
            int code = c.getResponseCode();
            if (code != 200) {
                throw new IOException("Server membalas HTTP " + code
                        + (code == 403 || code == 404 ? ". Pastikan folder dibagikan: siapa saja yang memiliki link" : ""));
            }
            try (InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
                return out.toString("UTF-8");
            }
        } finally {
            c.disconnect();
        }
    }

    // Kirim hasil baca folder
    private void emitFolder(String state, JSONArray files, String message) {
        try {
            JSONObject o = new JSONObject();
            o.put("state", state).put("message", message).put("files", files == null ? new JSONArray() : files);
            js("window.App && App.onFolder(" + o + ")");
        } catch (JSONException ignored) {
        }
    }

    // Daftar APK di folder Drive
    private void listFolder() {
        try {
            String id = BuildConfig.DRIVE_FOLDER;
            if (id.isEmpty()) throw new IOException("DRIVE_FOLDER di build.env masih kosong");
            JSONArray files = new JSONArray();
            if (!BuildConfig.DRIVE_API_KEY.isEmpty()) {
                String token = "";
                do {
                    String q = "'" + id + "' in parents and trashed=false";
                    String u = "https://www.googleapis.com/drive/v3/files?q=" + URLEncoder.encode(q, "UTF-8")
                            + "&fields=" + URLEncoder.encode("nextPageToken,files(id,name,size,modifiedTime)", "UTF-8")
                            + "&pageSize=1000&key=" + URLEncoder.encode(BuildConfig.DRIVE_API_KEY, "UTF-8")
                            + (token.isEmpty() ? "" : "&pageToken=" + URLEncoder.encode(token, "UTF-8"));
                    JSONObject r = new JSONObject(httpText(u));
                    JSONArray a = r.optJSONArray("files");
                    for (int i = 0; a != null && i < a.length(); i++) {
                        JSONObject f = a.getJSONObject(i);
                        if (f.optString("name").toLowerCase().endsWith(".apk")) {
                            files.put(new JSONObject().put("id", f.getString("id")).put("name", f.getString("name"))
                                    .put("modified", f.optString("modifiedTime")));
                        }
                    }
                    token = r.optString("nextPageToken", "");
                } while (!token.isEmpty());
            } else {
                String html = httpText("https://drive.google.com/embeddedfolderview?id=" + URLEncoder.encode(id, "UTF-8"));
                if (!html.contains("flip-entry")) {
                    throw new IOException("Isi folder tidak terbaca. Pastikan folder dibagikan ke siapa saja yang memiliki link, atau isi DRIVE_API_KEY");
                }
                Matcher m = Pattern.compile("id=\"entry-([\\w-]{10,})\"[\\s\\S]*?flip-entry-title\">([^<]*)<").matcher(html);
                while (m.find()) {
                    String name = Html.fromHtml(m.group(2), Html.FROM_HTML_MODE_LEGACY).toString().trim();
                    if (name.toLowerCase().endsWith(".apk")) {
                        files.put(new JSONObject().put("id", m.group(1)).put("name", name));
                    }
                }
            }
            emitFolder("ok", files, "");
        } catch (Exception e) {
            emitFolder("error", null, String.valueOf(e.getMessage()));
        }
    }

    // Buka installer
    private void install(File apk) {
        try {
            if (!getPackageManager().canRequestPackageInstalls()) {
                pendingApk = apk;
                startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName())));
                return;
            }
            Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".files", apk);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (Exception e) {
            emit("", "error", 0, "Gagal membuka installer: " + e.getMessage());
        }
    }

    // Fungsi untuk JavaScript
    private class Bridge {
        // Data dari build.env
        @JavascriptInterface
        public String config() {
            try {
                return new JSONObject()
                        .put("appName", getString(R.string.app_name))
                        .put("school", BuildConfig.SCHOOL_NAME)
                        .put("driveFolder", !BuildConfig.DRIVE_FOLDER.isEmpty())
                        .put("accentLight", BuildConfig.ACCENT_LIGHT)
                        .put("accentDark", BuildConfig.ACCENT_DARK)
                        .put("iconBg", BuildConfig.ICON_BG)
                        .put("sdkInt", Build.VERSION.SDK_INT)
                        .put("packageName", getPackageName())
                        .put("versionName", BuildConfig.VERSION_NAME)
                        .toString();
            } catch (JSONException e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public boolean isDark() {
            return MainActivity.this.isDark();
        }

        // Nama versi terpasang
        @JavascriptInterface
        public String installedVersion(String pkg) {
            try {
                String v = getPackageManager().getPackageInfo(pkg, 0).versionName;
                return v == null ? "" : v;
            } catch (PackageManager.NameNotFoundException e) {
                return "";
            }
        }

        // Waktu pasang pertama dan pembaruan terakhir (ms)
        @JavascriptInterface
        public String installedTimes(String pkg) {
            try {
                PackageInfo p = getPackageManager().getPackageInfo(pkg, 0);
                return new JSONObject().put("first", p.firstInstallTime).put("last", p.lastUpdateTime).toString();
            } catch (Exception e) {
                return "";
            }
        }

        // Sidik jari tanda tangan aplikasi terpasang
        @JavascriptInterface
        public String installedSigner(String pkg) {
            try {
                String[] sg = signerOf(getPackageManager().getPackageInfo(pkg, signFlags()));
                return sg == null ? "" : sg[0];
            } catch (Exception e) {
                return "";
            }
        }

        // Ukuran APK terpasang (byte)
        @JavascriptInterface
        public long installedSize(String pkg) {
            try {
                ApplicationInfo ai = getPackageManager().getApplicationInfo(pkg, 0);
                long t = new File(ai.sourceDir).length();
                if (ai.splitSourceDirs != null) {
                    for (String d : ai.splitSourceDirs) t += new File(d).length();
                }
                return t;
            } catch (Exception e) {
                return 0;
            }
        }

        // Salin teks ke clipboard
        @JavascriptInterface
        public void copyText(String text) {
            runOnUiThread(() -> {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("MAN Keerom App Manager", text));
            });
        }

        // Kode versi terpasang
        @JavascriptInterface
        public long installedVersionCode(String pkg) {
            try {
                PackageInfo p = getPackageManager().getPackageInfo(pkg, 0);
                return Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode;
            } catch (PackageManager.NameNotFoundException e) {
                return 0;
            }
        }

        // Min SDK terpasang
        @JavascriptInterface
        public int installedMinSdk(String pkg) {
            try {
                return getPackageManager().getApplicationInfo(pkg, 0).minSdkVersion;
            } catch (PackageManager.NameNotFoundException e) {
                return 0;
            }
        }

        // Logo asli aplikasi
        @JavascriptInterface
        public String appIcon(String pkg) {
            try {
                Drawable d = getPackageManager().getApplicationIcon(pkg);
                Bitmap b = Bitmap.createBitmap(144, 144, Bitmap.Config.ARGB_8888);
                d.setBounds(0, 0, 144, 144);
                d.draw(new Canvas(b));
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                b.compress(Bitmap.CompressFormat.PNG, 100, out);
                b.recycle();
                return "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
            } catch (PackageManager.NameNotFoundException e) {
                return "";
            }
        }

        // Daftar APK di folder Drive
        @JavascriptInterface
        public void listDriveFolder() {
            inspector.execute(() -> listFolder());
        }

        // Baca info APK dari link
        @JavascriptInterface
        public void inspectApk(String id, String url) {
            inspector.execute(() -> inspect(id, url));
        }

        // Mulai unduhan
        @JavascriptInterface
        public void downloadAndInstall(String id, String url, String pkg) {
            worker.execute(() -> download(id, url, pkg));
        }

        // Buka aplikasi
        @JavascriptInterface
        public void openApp(String pkg) {
            runOnUiThread(() -> {
                Intent i = getPackageManager().getLaunchIntentForPackage(pkg);
                if (i != null) startActivity(i);
            });
        }

        @JavascriptInterface
        public void openUrl(String url) {
            runOnUiThread(() -> openExternal(url));
        }
    }
}
