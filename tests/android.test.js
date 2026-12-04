import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import config from '../capacitor.config.json' with { type: 'json' };
import { androidVersionCode } from '../scripts/android-version.mjs';
import { detectClientPlatform } from '../src/net/clientInfo.js';
import { RENDER_URL, resolveServerConfig } from '../src/net/serverConfig.js';
import { getApkInstaller } from '../src/platform/updater.js';

const apk = 'https://github.com/Mixd5564/dota-1v1/releases/download/v5.0.1/dota-1v1-5.0.1.apk';

test('Android versionCode derives from SemVer and rejects overflow or ambiguous fields', () => {
  assert.equal(androidVersionCode('5.0.0'), 50000);
  assert.equal(androidVersionCode('5.0.1'), 50001);
  assert.equal(androidVersionCode('12.10.3-rc.2+sha'), 121003);
  for (const version of ['v5.0.0', '5.0.01', '5.100.0', '5.0.100', '999999.0.0', '0.0.0']) {
    assert.throws(() => androidVersionCode(version));
  }
});

test('native updater subscribes to progress, exposes permission settings and releases listeners', async () => {
  let onEvent, removed = 0, settings = 0, result = { status: 'installerOpened' };
  const plugin = {
    async addListener(event, callback) {
      assert.equal(event, 'downloadProgress');
      onEvent = callback;
      return { async remove() { removed++; } };
    },
    async installApk(options) {
      assert.deepEqual(options, { url: apk });
      if (result instanceof Error) throw result;
      if (result.status === 'installerOpened') {
        onEvent({ percent: -1, downloadedBytes: 2, totalBytes: -1 });
        onEvent({ percent: 40, downloadedBytes: 4, totalBytes: 10 });
        onEvent({ percent: 100, downloadedBytes: 10, totalBytes: 10 });
      }
      return result;
    },
    async openInstallSettings() { settings++; },
  };
  const runtime = { Capacitor: { Plugins: { AppUpdater: plugin } } };
  const installer = getApkInstaller('android', apk, runtime);
  const progress = [];
  assert.deepEqual(await installer.install((ratio) => progress.push(ratio)), { status: 'installerOpened' });
  assert.deepEqual(progress, [0.4, 1]);
  result = { status: 'permissionRequired' };
  assert.deepEqual(await installer.install(() => assert.fail('Unexpected progress')), result);
  await installer.openSettings();
  assert.equal(settings, 1);
  result = new Error('Connection interrupted');
  await assert.rejects(() => installer.install(() => {}), result);
  assert.equal(removed, 3);
});

test('updater keeps the shell fallback and leaves the download link to the browser without a plugin', async () => {
  assert.equal(getApkInstaller('web', apk, {}), null);
  assert.equal(getApkInstaller('android', apk, {}), null);
  assert.equal(getApkInstaller('android', null, {}), null);
  const runtime = {
    __DOTA_NATIVE_UPDATER__: {
      async installApk({ url, onProgress }) {
        assert.equal(url, apk);
        onProgress(0.5);
      },
    },
  };
  await getApkInstaller('android', apk, runtime).install((progress) => assert.equal(progress, 0.5));
});

test('Capacitor on HTTPS localhost resolves the Android backend', () => {
  const location = new URL(config.server.androidScheme + '://localhost');
  const platform = detectClientPlatform({ location, Capacitor: { isNativePlatform: () => true } });
  assert.equal(platform, 'android');
  assert.equal(resolveServerConfig({ location, platform }).httpUrl, RENDER_URL);
  assert.equal(config.android.allowMixedContent, false);
});

test('Java updater allowlist accepts only trusted release URLs and redirects', (t) => {
  const probe = spawnSync('javac', ['-version']);
  if (probe.error?.code === 'ENOENT') return t.skip('JDK not installed');
  assert.equal(probe.status, 0);
  const directory = mkdtempSync(join(tmpdir(), 'dota-release-url-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const javaSource = fileURLToPath(new URL('../android/app/src/main/java/com/mixd/dota1v1/ReleaseUrl.java', import.meta.url));
  const testSource = fileURLToPath(new URL('ReleaseUrlTest.java', import.meta.url));
  execFileSync('javac', ['-d', directory, javaSource, testSource]);
  execFileSync('java', ['-ea', '-cp', directory, 'com.mixd.dota1v1.ReleaseUrlTest']);
});
