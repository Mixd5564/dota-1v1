export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';
export const ANDROID_VERSION = typeof __ANDROID_VERSION__ === 'string' ? __ANDROID_VERSION__ : '';

export function detectClientPlatform(runtime = globalThis.window) {
  const { location, Capacitor } = runtime ?? {};
  const { protocol, hostname } = location ?? {};
  if (Capacitor?.getPlatform?.() === 'android' || protocol === 'capacitor:') return 'android';
  if (Capacitor?.isNativePlatform?.()) return 'android';
  if (protocol === 'tauri:' || protocol === 'file:' || hostname === 'tauri.localhost'
    || runtime?.__TAURI_INTERNALS__ || runtime?.__TAURI__ || /\bElectron\//.test(runtime?.navigator?.userAgent)) {
    return 'desktop';
  }
  return 'web';
}

export const CLIENT_PLATFORM = detectClientPlatform();
export const CLIENT_VERSION = CLIENT_PLATFORM === 'android' ? ANDROID_VERSION : APP_VERSION;
