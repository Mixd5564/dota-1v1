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
      const latestTag = typeof release.tag_name === 'string' ? release.tag_name : null;
      const androidTag = latestTag?.match(/^android-v(.+)$/);
      const expectedApk = androidTag && `dota-1v1-${androidTag[1]}.apk`;
      const assetUrl = (extension) => {
        let projectApkUrl = null, fallbackUrl = null;
        for (const asset of assets) {
          if (typeof asset?.name !== 'string' || !asset.name.toLowerCase().endsWith(extension)) continue;
          const link = releaseLink(asset.browser_download_url, 'download/');
          if (!link) continue;
          if (extension !== '.apk' || asset.name === expectedApk) return link;
          if (/^dota-1v1-.+\.apk$/i.test(asset.name)) projectApkUrl ??= link;
          fallbackUrl ??= link;
        }
        return projectApkUrl ?? fallbackUrl;
      };
      return {
        latestTag,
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
