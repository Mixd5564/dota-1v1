import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import config from '../capacitor.config.json' with { type: 'json' };
import packageInfo from '../package.json' with { type: 'json' };
import { androidVersionCode, getAndroidBuildVersion } from '../scripts/android-version.mjs';
import { detectClientPlatform } from '../src/net/clientInfo.js';
import { onlineVersionInfo, RELEASES_PATH, RELEASES_URL } from '../src/net/onlineVersion.js';
import { RENDER_URL, resolveServerConfig } from '../src/net/serverConfig.js';
import { getAndroidReleaseOpener, releasePageUrl } from '../src/platform/updater.js';
import { createUpdateDialog } from '../src/ui/updateDialog.js';

test('Android versionCode uses androidVersion independently of the game version', () => {
  assert.equal(packageInfo.version, '5.1.0');
  assert.equal(packageInfo.androidVersion, '1.0.7');
  assert.equal(packageInfo.minAndroidVersion, '1.0.7');
  assert.deepEqual(getAndroidBuildVersion(packageInfo.androidVersion), { versionName: '1.0.7', versionCode: 10007 });
  assert.equal(androidVersionCode('1.0.1'), 10001);
  assert.equal(androidVersionCode('12.10.3-rc.2+sha'), 121003);
  for (const version of ['v5.0.0', '5.0.01', '5.100.0', '5.0.100', '999999.0.0', '0.0.0']) {
    assert.throws(() => androidVersionCode(version));
  }
  const script = fileURLToPath(new URL('../scripts/android-version.mjs', import.meta.url));
  const result = execFileSync(process.execPath, [script], {
    env: { ...process.env, ANDROID_APP_VERSION: '1.0.3' },
    encoding: 'utf8',
  });
  assert.deepEqual(JSON.parse(result), { versionName: '1.0.3', versionCode: 10003 });
});

test('Android update button targets a GitHub release page in the external browser', async () => {
  const tag = RELEASES_PATH + 'tag/android-v1.0.0';
  const apk = RELEASES_PATH + 'download/android-v1.0.0/dota-1v1-1.0.0.apk';
  assert.equal(releasePageUrl(tag), tag);
  assert.equal(releasePageUrl(RELEASES_URL), RELEASES_URL);
  assert.equal(releasePageUrl(apk), RELEASES_URL);
  assert.equal(releasePageUrl('https://example.com/'), RELEASES_URL);

  const calls = [];
  const runtime = {
    Capacitor: { Plugins: { ExternalBrowser: { async openRelease(options) { calls.push(options); } } } },
  };
  assert.equal(getAndroidReleaseOpener('web', runtime), null);
  assert.equal(getAndroidReleaseOpener('android', {}), null);
  await getAndroidReleaseOpener('android', runtime)(apk);
  assert.deepEqual(calls, [{ url: RELEASES_URL }]);

  const fields = Object.fromEntries(['.update-versions', '[role="status"]', '.update-action', '.update-later'].map(
    (selector) => [selector, {}],
  ));
  let html;
  const dialog = { querySelector: (selector) => fields[selector], showModal() { this.open = true; } };
  const root = { insertAdjacentHTML(_position, markup) { html = markup; }, querySelector: () => dialog };
  createUpdateDialog(root).show({ releasesUrl: RELEASES_URL, apkUrl: apk });
  assert.equal(fields['.update-action'].href, RELEASES_URL);
  assert.match(html, /target="_blank" rel="noopener noreferrer">Скачать<\/a>/);
  assert.doesNotMatch(html, /<progress|Открыть настройки/);
});

test('Capacitor on HTTPS localhost resolves the Android backend and version policy', () => {
  const location = new URL(config.server.androidScheme + '://localhost');
  const platform = detectClientPlatform({ location, Capacitor: { isNativePlatform: () => true } });
  assert.equal(platform, 'android');
  assert.equal(resolveServerConfig({ location, platform }).httpUrl, RENDER_URL);
  assert.equal(config.android.allowMixedContent, false);
  const health = { version: '5.0.0', minOnlineVersion: '4.9.9', androidVersion: '1.0.0', minAndroidVersion: '0.9.0' };
  assert.deepEqual(onlineVersionInfo(platform, health), { latestVersion: '1.0.0', minOnlineVersion: '0.9.0' });
  assert.deepEqual(onlineVersionInfo('desktop', health), { latestVersion: '5.0.0', minOnlineVersion: '4.9.9' });
});

test('Android has no package installation permission, updater plugin or update FileProvider', () => {
  const main = new URL('../android/app/src/main/', import.meta.url);
  const manifest = readFileSync(new URL('AndroidManifest.xml', main), 'utf8');
  assert.match(manifest, /android\.permission\.INTERNET/);
  assert.match(manifest, /android:largeHeap="true"/);
  assert.match(manifest, /android:hardwareAccelerated="true"/);
  assert.doesNotMatch(manifest, /REQUEST_INSTALL_PACKAGES|FileProvider/);
  assert.equal(existsSync(new URL('res/xml/file_paths.xml', main)), false);
  const sources = new URL('java/com/mixd/dota1v1/', main);
  assert.equal(existsSync(new URL('AppUpdaterPlugin.java', sources)), false);
  const activity = readFileSync(new URL('MainActivity.java', sources), 'utf8');
  assert.match(activity, /registerPlugin\(ExternalBrowserPlugin\.class\)/);
  assert.match(activity, /setRendererPriorityPolicy\(WebView\.RENDERER_PRIORITY_IMPORTANT, false\)/);
  assert.match(activity, /setKeepOnScreenCondition/);
  const workflow = readFileSync(new URL('../.github/workflows/build-android.yml', import.meta.url), 'utf8');
  assert.match(workflow, /cache: gradle/);
  assert.match(workflow, /Setup preinstalled Android SDK/);
  assert.doesNotMatch(workflow, /android-actions\/setup-android/);
  const gradle = readFileSync(new URL('../android/build.gradle', import.meta.url), 'utf8');
  assert.equal([...gradle.matchAll(/maven \{ url 'https:\/\/maven-central\.storage-download\.googleapis\.com\/maven2' \}\s+mavenCentral\(\)/g)].length, 2);
});
