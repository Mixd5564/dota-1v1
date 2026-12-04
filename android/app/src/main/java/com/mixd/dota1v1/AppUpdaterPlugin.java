package com.mixd.dota1v1;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.HttpsURLConnection;

@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {
    private static final int MAX_REDIRECTS = 5;
    private static final long MAX_APK_BYTES = 512L * 1024 * 1024;
    private final AtomicBoolean installing = new AtomicBoolean();

    @PluginMethod
    public void installApk(PluginCall call) {
        URI url;
        try {
            url = ReleaseUrl.initial(call.getString("url"));
        } catch (IOException e) {
            call.reject(e.getMessage(), "INVALID_URL");
            return;
        }
        if (!canInstall()) {
            resolveStatus(call, "permissionRequired");
            return;
        }
        if (!installing.compareAndSet(false, true)) {
            call.reject("An APK update is already running", "UPDATE_BUSY");
            return;
        }

        new Thread(() -> {
            try {
                File apk = downloadApk(url);
                getActivity().runOnUiThread(() -> launchInstaller(call, apk));
            } catch (IOException | RuntimeException e) {
                installing.set(false);
                call.reject("Could not download the update APK", "DOWNLOAD_FAILED");
            }
        }, "dota-apk-download").start();
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                Intent intent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getContext().getPackageName())
                );
                getActivity().startActivity(intent);
                call.resolve();
            } catch (RuntimeException e) {
                call.reject("Could not open Android installation settings", "SETTINGS_FAILED");
            }
        });
    }

    private boolean canInstall() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getContext().getPackageManager().canRequestPackageInstalls();
    }

    private File downloadApk(URI url) throws IOException {
        File directory = new File(getContext().getCacheDir(), "updates");
        if (!directory.mkdirs() && !directory.isDirectory()) throw new IOException("Could not create update directory");
        File staging = File.createTempFile("download-", ".apk", directory);
        try {
            HttpsURLConnection connection = connect(url);
            try {
                copyApk(connection, staging);
            } finally {
                connection.disconnect();
            }
            PackageInfo info = getContext().getPackageManager().getPackageArchiveInfo(staging.getAbsolutePath(), 0);
            if (info == null || !getContext().getPackageName().equals(info.packageName)) {
                throw new IOException("Downloaded APK is not an update for this app");
            }
            File apk = new File(directory, "dota-1v1-update.apk");
            if (!staging.renameTo(apk)) throw new IOException("Could not save update APK");
            return apk;
        } finally {
            staging.delete();
        }
    }

    private HttpsURLConnection connect(URI url) throws IOException {
        for (int attempt = 0; attempt <= MAX_REDIRECTS; attempt++) {
            HttpsURLConnection connection = (HttpsURLConnection) url.toURL().openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            connection.setRequestProperty("Accept-Encoding", "identity");
            boolean success = false;
            try {
                int status = connection.getResponseCode();
                if (status == 200) {
                    success = true;
                    return connection;
                }
                if (status != 301 && status != 302 && status != 307 && status != 308) {
                    throw new IOException("APK request failed with HTTP " + status);
                }
                url = ReleaseUrl.redirect(url, connection.getHeaderField("Location"));
            } finally {
                if (!success) connection.disconnect();
            }
        }
        throw new IOException("Too many APK redirects");
    }

    private void copyApk(HttpsURLConnection connection, File staging) throws IOException {
        long total = connection.getContentLengthLong();
        if (total > MAX_APK_BYTES) throw new IOException("APK is too large");
        long downloaded = 0;
        long lastUpdate = 0;
        byte[] buffer = new byte[64 * 1024];
        try (InputStream input = connection.getInputStream(); FileOutputStream output = new FileOutputStream(staging)) {
            for (int read; (read = input.read(buffer)) != -1;) {
                downloaded += read;
                if (downloaded > MAX_APK_BYTES) throw new IOException("APK is too large");
                output.write(buffer, 0, read);
                long now = SystemClock.elapsedRealtime();
                if (now - lastUpdate >= 100) {
                    sendProgress(total > 0 ? Math.min(99, downloaded * 100 / total) : -1, downloaded, total);
                    lastUpdate = now;
                }
            }
        }
        if (downloaded == 0 || (total >= 0 && downloaded != total)) throw new IOException("Incomplete APK download");
        sendProgress(100, downloaded, total);
    }

    private void sendProgress(long percent, long downloaded, long total) {
        JSObject progress = new JSObject();
        progress.put("percent", percent);
        progress.put("downloadedBytes", downloaded);
        progress.put("totalBytes", total);
        notifyListeners("downloadProgress", progress);
    }

    private void launchInstaller(PluginCall call, File apk) {
        try {
            if (!canInstall()) {
                resolveStatus(call, "permissionRequired");
                return;
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(intent);
            resolveStatus(call, "installerOpened");
        } catch (RuntimeException e) {
            call.reject("Could not open the Android package installer", "INSTALLER_FAILED");
        } finally {
            installing.set(false);
        }
    }

    private void resolveStatus(PluginCall call, String status) {
        JSObject result = new JSObject();
        result.put("status", status);
        call.resolve(result);
    }
}
