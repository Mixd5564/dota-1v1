export function getApkInstaller(platform, url, runtime = globalThis.window) {
  if (platform !== 'android' || !url) return null;
  const plugin = runtime?.Capacitor?.Plugins?.AppUpdater;
  if (typeof plugin?.installApk === 'function') {
    return {
      async install(onProgress) {
        const listener = await plugin.addListener('downloadProgress', ({ percent }) => {
          if (Number.isFinite(percent) && percent >= 0) onProgress(percent / 100);
        });
        try {
          return await plugin.installApk({ url });
        } finally {
          await listener.remove();
        }
      },
      openSettings: () => plugin.openInstallSettings(),
    };
  }

  // Keep the extension point for shells providing their own installer.
  const updater = runtime?.__DOTA_NATIVE_UPDATER__;
  if (typeof updater?.installApk !== 'function') return null;
  return { install: (onProgress) => updater.installApk({ url, onProgress }) };
}
