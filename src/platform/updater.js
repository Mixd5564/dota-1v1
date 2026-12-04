// Native Android shells can provide installApk({ url, onProgress }), with progress in the range 0–1.
export function getApkInstaller(platform, url, runtime = globalThis.window) {
  const updater = runtime?.__DOTA_NATIVE_UPDATER__;
  if (platform !== 'android' || !url || typeof updater?.installApk !== 'function') return null;
  return (onProgress) => updater.installApk({ url, onProgress });
}
