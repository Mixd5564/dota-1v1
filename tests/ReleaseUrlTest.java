package com.mixd.dota1v1;

import java.io.IOException;
import java.net.URI;

public final class ReleaseUrlTest {
    private static final String APK = "https://github.com/Mixd5564/dota-1v1/releases/download/v5.0.1/dota-1v1-5.0.1.apk";

    public static void main(String[] args) throws IOException {
        URI release = ReleaseUrl.initial(APK);
        assert release.toString().equals(APK);
        assert ReleaseUrl.redirect(release, "dota-1v1-5.0.2.apk").getPath().endsWith("dota-1v1-5.0.2.apk");
        URI cdn = ReleaseUrl.redirect(release, "https://release-assets.githubusercontent.com/object?signature=value");
        assert cdn.getHost().equals("release-assets.githubusercontent.com");
        assert ReleaseUrl.redirect(cdn, "//objects.githubusercontent.com/object").getHost().equals("objects.githubusercontent.com");

        rejected(null, "https://objects.githubusercontent.com/object");
        rejected(null, APK.replace("https:", "http:"));
        rejected(null, APK.replace("github.com", "github.com.evil.example"));
        rejected(null, APK.replace("github.com", "name@github.com"));
        rejected(null, APK.replace("github.com", "github.com:444"));
        rejected(null, APK.replace("Mixd5564", "other-owner"));
        rejected(null, APK.replace("v5.0.1/", "v5.0.1%2F..%2F/"));
        rejected(null, APK + "#fragment");
        rejected(release, "http://objects.githubusercontent.com/object");
        rejected(release, "//release-assets.githubusercontent.com.evil.example/object");
        rejected(cdn, "https://github.com/other-owner/dota-1v1/releases/download/v5.0.1/file.apk");
        rejected(release, null);
    }

    private static void rejected(URI current, String value) {
        try {
            if (current == null) ReleaseUrl.initial(value);
            else ReleaseUrl.redirect(current, value);
            throw new AssertionError("Unexpectedly allowed " + value);
        } catch (IOException expected) {
            // The updater must reject this URL before opening a connection.
        }
    }
}
