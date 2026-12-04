import { pathToFileURL } from 'node:url';
import packageInfo from '../package.json' with { type: 'json' };
import { compareVersions } from '../src/net/onlineVersion.js';

export function androidVersionCode(version) {
  if (compareVersions(version, version) === null) throw new Error('Expected a SemVer version');
  const [major, minor, patch] = version.split(/[+-]/, 1)[0].split('.').map(Number);
  const code = major * 10000 + minor * 100 + patch;
  if (minor > 99 || patch > 99 || code < 1 || code > 2_100_000_000) {
    throw new Error('Version cannot be represented as an Android versionCode');
  }
  return code;
}

export function getAndroidBuildVersion(versionName = process.env.ANDROID_APP_VERSION ?? packageInfo.androidVersion) {
  return { versionName, versionCode: androidVersionCode(versionName) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(getAndroidBuildVersion()));
}
