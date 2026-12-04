package com.mixd.dota1v1;

import java.io.IOException;
import java.net.URI;
import java.net.URISyntaxException;
import java.util.regex.Pattern;

final class ReleaseUrl {
    private static final Pattern APK_PATH = Pattern.compile(
        "/Mixd5564/dota-1v1/releases/download/[A-Za-z0-9][A-Za-z0-9._+%-]*/[A-Za-z0-9][A-Za-z0-9._+-]*\\.apk"
    );

    private ReleaseUrl() {}

    static URI initial(String value) throws IOException {
        return validate(null, value);
    }

    static URI redirect(URI current, String location) throws IOException {
        return validate(current, location);
    }

    private static URI validate(URI current, String value) throws IOException {
        if (value == null || value.isEmpty()) throw new IOException("Missing APK URL");
        URI uri;
        try {
            URI target = new URI(value);
            uri = current == null ? target : current.resolve(target);
        } catch (URISyntaxException e) {
            throw new IOException("Invalid APK URL", e);
        }
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getRawUserInfo() != null
            || uri.getRawFragment() != null || (uri.getPort() != -1 && uri.getPort() != 443)) {
            throw new IOException("Untrusted APK URL");
        }
        String host = uri.getHost();
        if ("github.com".equalsIgnoreCase(host) && APK_PATH.matcher(uri.getRawPath()).matches()
            && APK_PATH.matcher(uri.getPath()).matches()) {
            return uri;
        }
        if (current != null && ("objects.githubusercontent.com".equalsIgnoreCase(host)
            || "release-assets.githubusercontent.com".equalsIgnoreCase(host))) {
            return uri;
        }
        throw new IOException("Untrusted APK host or path");
    }
}
