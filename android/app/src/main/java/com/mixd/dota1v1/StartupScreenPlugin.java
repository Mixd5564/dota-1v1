package com.mixd.dota1v1;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "StartupScreen")
public class StartupScreenPlugin extends Plugin {
    @PluginMethod
    public void ready(PluginCall call) {
        MainActivity activity = (MainActivity) getActivity();
        activity.runOnUiThread(activity::onWebInterfaceReady);
        call.resolve();
    }
}
