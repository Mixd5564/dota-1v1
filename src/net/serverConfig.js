import { CLIENT_PLATFORM } from './clientInfo.js';
import { compareVersions, onlineVersionInfo } from './onlineVersion.js';

export const PAGES_URL = 'https://dota-1v1.pages.dev';
export const RENDER_URL = 'https://dota-1v1.onrender.com';

export function resolveServerConfig({ serverUrl, location, platform }) {
  const override = URL.parse(serverUrl?.trim() ?? '');
  const useOverride = override && ['https:', 'http:'].includes(override.protocol)
    && !override.username && !override.password && !override.search && !override.hash;
  const useRender = ['android', 'desktop'].includes(platform)
    || ['capacitor:', 'tauri:', 'file:'].includes(location?.protocol)
    || location?.hostname?.endsWith('.pages.dev');
  const httpUrl = (useOverride ? override.href : useRender ? RENDER_URL : location?.origin ?? RENDER_URL)
    .replace(/\/+$/, '');
  return { httpUrl, wsUrl: httpUrl.replace(/^http/, 'ws') };
}

export const serverConfig = resolveServerConfig({
  serverUrl: import.meta.env?.VITE_SERVER_URL,
  location: globalThis.location,
  platform: CLIENT_PLATFORM,
});

export async function fetchOnlineHealth(signal) {
  const timeout = AbortSignal.timeout(4500);
  const response = await fetch(serverConfig.httpUrl + '/health', {
    cache: 'no-store',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new Error('Online health check failed');
  const health = await response.json();
  if (!health?.ok) throw new Error('Invalid online health response');
  const versions = onlineVersionInfo(CLIENT_PLATFORM, health);
  if (compareVersions(versions.latestVersion, versions.minOnlineVersion) === null) {
    throw new Error('Invalid online version');
  }
  return { ...versions, releasesUrl: health.releasesUrl };
}
