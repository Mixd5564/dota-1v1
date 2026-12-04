import { APP_VERSION, CLIENT_PLATFORM } from '../net/clientInfo.js';
import { compareVersions, releaseLink, RELEASES_URL } from '../net/onlineVersion.js';
import { getApkInstaller } from '../platform/updater.js';

export function createUpdateDialog(root) {
  root.insertAdjacentHTML('beforeend', `<dialog class="fullscreen-prompt update-dialog" aria-labelledby="update-title">
    <h2 id="update-title">Требуется обновление</h2>
    <p class="update-versions"></p>
    <p>Для игры по сети нужна актуальная версия. Игра с ботами и песочница доступны.</p>
    <progress max="1" aria-label="Загрузка APK" hidden></progress>
    <p role="status" hidden></p>
    <footer><button type="button" autofocus>Позже</button>
      <a class="fullscreen-enter" target="_blank" rel="noopener noreferrer">Обновить</a></footer>
  </dialog>`);
  const dialog = root.querySelector('.update-dialog');
  const versions = dialog.querySelector('.update-versions');
  const progress = dialog.querySelector('progress');
  const status = dialog.querySelector('[role="status"]');
  const later = dialog.querySelector('button');
  const update = dialog.querySelector('a');
  let install, busy = false, installFailed = false;

  function setDetails(info = {}) {
    const downloads = info.downloads ?? info;
    const tag = typeof downloads.latestTag === 'string' ? downloads.latestTag.replace(/^v/, '') : null;
    const serverVersion = info.latestVersion ?? info.version ?? info.minOnlineVersion;
    const version = compareVersions(tag, serverVersion) === 1 ? tag : serverVersion;
    const minimum = info.minOnlineVersion;
    versions.textContent = APP_VERSION + ' → ' + (compareVersions(minimum, version) === 1
      ? minimum + ' или новее'
      : version ?? 'актуальная версия');
    const asset = releaseLink(CLIENT_PLATFORM === 'desktop' ? downloads.exeUrl : downloads.apkUrl, 'download/');
    update.href = asset ?? releaseLink(info.releasesUrl) ?? RELEASES_URL;
    install = getApkInstaller(CLIENT_PLATFORM, asset);
  }

  later.onclick = () => dialog.close();
  dialog.oncancel = (event) => {
    if (busy) event.preventDefault();
  };
  update.onclick = async (event) => {
    if (busy || (install && !installFailed)) event.preventDefault();
    if (busy || !install || installFailed) return;
    busy = later.disabled = true;
    update.setAttribute('aria-disabled', 'true');
    status.hidden = true;
    progress.hidden = false;
    progress.removeAttribute('value');
    try {
      await install((value) => {
        if (busy && Number.isFinite(value)) progress.value = Math.max(0, Math.min(1, value));
      });
      progress.value = 1;
    } catch {
      progress.hidden = true;
      status.textContent = 'Не удалось установить APK. Нажмите «Обновить», чтобы открыть ссылку.';
      status.hidden = false;
      installFailed = true;
    } finally {
      busy = later.disabled = false;
      update.removeAttribute('aria-disabled');
    }
  };
  return {
    show(info) {
      setDetails(info);
      if (dialog.open) return;
      installFailed = false;
      status.hidden = progress.hidden = true;
      dialog.showModal();
    },
    refresh(info) {
      if (dialog.open && !busy) setDetails(info);
    },
  };
}
