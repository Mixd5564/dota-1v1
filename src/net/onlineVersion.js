export const RELEASES_PATH = 'https://github.com/Mixd5564/dota-1v1/releases/';
export const RELEASES_URL = RELEASES_PATH + 'latest';
export const UPDATE_REQUIRED = 'UPDATE_REQUIRED';
export const UPDATE_REQUIRED_CLOSE = 4002;

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const numeric = /^\d+$/;

function parseVersion(value) {
  const match = typeof value === 'string' && value.match(SEMVER);
  if (!match || match[0] !== value) return null;
  const prerelease = match[4]?.split('.') ?? [];
  if (prerelease.some((id) => /^0\d+$/.test(id))) return null;
  return { core: match.slice(1, 4), prerelease };
}

function compareNumbers(a, b) {
  return a.length === b.length ? (a > b ? 1 : a < b ? -1 : 0) : Math.sign(a.length - b.length);
}

// Returns null for invalid versions, including an absent version.
export function compareVersions(a, b) {
  const left = parseVersion(a), right = parseVersion(b);
  if (!left || !right) return null;
  for (let i = 0; i < left.core.length; i++) {
    const difference = compareNumbers(left.core[i], right.core[i]);
    if (difference) return difference;
  }
  const leftIds = left.prerelease, rightIds = right.prerelease;
  if (!leftIds.length || !rightIds.length) return Number(!leftIds.length) - Number(!rightIds.length);
  for (let i = 0; i < Math.min(leftIds.length, rightIds.length); i++) {
    const aId = leftIds[i], bId = rightIds[i];
    if (aId === bId) continue;
    const leftNumeric = numeric.test(aId), rightNumeric = numeric.test(bId);
    if (leftNumeric && rightNumeric) return compareNumbers(aId, bId);
    if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
    return aId < bId ? -1 : 1;
  }
  return Math.sign(leftIds.length - rightIds.length);
}

export function onlineVersionInfo(platform, health) {
  const { version, minOnlineVersion, androidVersion, minAndroidVersion } = health;
  if (platform === 'android') {
    return { latestVersion: androidVersion, minOnlineVersion: minAndroidVersion ?? androidVersion };
  }
  return { latestVersion: version, minOnlineVersion: minOnlineVersion ?? version };
}

export function needsOnlineUpdate(platform, version, minimum) {
  if (platform !== 'android' && platform !== 'desktop') return false;
  const order = compareVersions(version, minimum);
  return order === null || order < 0;
}

export function releaseLink(value, path = '') {
  if (typeof value !== 'string') return null;
  const url = URL.parse(value);
  return url?.href.startsWith(RELEASES_PATH + path) ? url.href : null;
}
