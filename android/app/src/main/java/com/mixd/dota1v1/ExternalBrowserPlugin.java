package com.mixd.dota1v1;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "ExternalBrowser")
public class ExternalBrowserPlugin extends Plugin {
    private static final Pattern RELEASE_PAGE = Pattern.compile(
        "https://github\\.com/Mixd5564/dota-1v1/releases/(latest|tag/[a-zA-Z0-9][a-zA-Z0-9._+-]*)"
    );

    @PluginMethod
    public void openRelease(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !RELEASE_PAGE.matcher(url).matches()) {
            call.reject("Expected a GitHub release page", "INVALID_RELEASE_URL");
            return;
        }

        getActivity().runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                intent.setSelector(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_BROWSER));
                getActivity().startActivity(intent);
                call.resolve();
            } catch (ActivityNotFoundException | SecurityException e) {
                call.reject("Could not open the system browser", "BROWSER_UNAVAILABLE");
            }
        });
    }
}
