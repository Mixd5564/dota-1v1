import { releaseLink, RELEASES_PATH, RELEASES_URL } from '../net/onlineVersion.js';

export function releasePageUrl(value) {
  const link = releaseLink(value);
  if (link === RELEASES_URL) return link;
  if (link && /^tag\/[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(link.slice(RELEASES_PATH.length))) return link;
  return RELEASES_URL;
}

export function getAndroidReleaseOpener(platform, runtime = globalThis.window) {
  const plugin = runtime?.Capacitor?.Plugins?.ExternalBrowser;
  if (platform !== 'android' || typeof plugin?.openRelease !== 'function') return null;
  return (url) => plugin.openRelease({ url: releasePageUrl(url) });
}
