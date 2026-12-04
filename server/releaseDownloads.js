import { releaseLink, RELEASES_URL } from '../src/net/onlineVersion.js';

const API_URL = 'https://api.github.com/repos/Mixd5564/dota-1v1/releases/latest';
const TTL = 10 * 60 * 1000;
const fallback = { latestTag: null, apkUrl: null, exeUrl: null, notesUrl: RELEASES_URL };

export function cacheReleaseDownloads(fetchRelease) {
  let cached, expiresAt = 0;

  async function load() {
    try {
      const response = await fetchRelease(API_URL, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'dota-1v1' },
        signal: AbortSignal.timeout(2000),
      });
      if (!response.ok) return fallback;
      const release = await response.json();
      const assets = Array.isArray(release.assets) ? release.assets : [];
      const assetUrl = (extension) => {
        let fallbackUrl = null;
        for (const asset of assets) {
          if (typeof asset?.name !== 'string' || !asset.name.toLowerCase().endsWith(extension)) continue;
          const link = releaseLink(asset.browser_download_url, 'download/');
          if (link && (extension !== '.apk' || /^dota-1v1-.+\.apk$/i.test(asset.name))) return link;
          fallbackUrl ??= link;
        }
        return fallbackUrl;
      };
      return {
        latestTag: typeof release.tag_name === 'string' ? release.tag_name : null,
        apkUrl: assetUrl('.apk'),
        exeUrl: assetUrl('.exe'),
        notesUrl: releaseLink(release.html_url, 'tag/') ?? RELEASES_URL,
      };
    } catch {
      return fallback;
    }
  }

  return () => {
    const now = Date.now();
    if (!cached || now >= expiresAt) {
      expiresAt = now + TTL;
      cached = load();
    }
    return cached;
  };
}
