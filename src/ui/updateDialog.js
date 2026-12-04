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
    <footer><button class="update-later" type="button" autofocus>Позже</button>
      <button class="update-settings" type="button" hidden>Открыть настройки</button>
      <a class="update-browser" target="_blank" rel="noopener noreferrer" hidden>Скачать в браузере</a>
      <a class="fullscreen-enter update-action" target="_blank" rel="noopener noreferrer">Обновить</a></footer>
  </dialog>`);
  const dialog = root.querySelector('.update-dialog');
  const versions = dialog.querySelector('.update-versions');
  const progress = dialog.querySelector('progress');
  const status = dialog.querySelector('[role="status"]');
  const later = dialog.querySelector('.update-later');
  const update = dialog.querySelector('.update-action');
  const settings = dialog.querySelector('.update-settings');
  const browser = dialog.querySelector('.update-browser');
  let installer, busy = false;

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
    browser.href = update.href = asset ?? releaseLink(info.releasesUrl) ?? RELEASES_URL;
    installer = getApkInstaller(CLIENT_PLATFORM, asset);
  }

  function showStatus(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  later.onclick = () => dialog.close();
  dialog.oncancel = (event) => {
    if (busy) event.preventDefault();
  };
  settings.onclick = async () => {
    try {
      await installer?.openSettings?.();
    } catch {
      showStatus('Не удалось открыть настройки Android. Разрешите установку приложений для игры в настройках системы.');
    }
  };
  update.onclick = async (event) => {
    if (busy || installer) event.preventDefault();
    if (busy || !installer) return;
    busy = later.disabled = true;
    update.setAttribute('aria-disabled', 'true');
    status.hidden = browser.hidden = settings.hidden = true;
    progress.hidden = false;
    progress.removeAttribute('value');
    try {
      const result = await installer.install((value) => {
        if (busy && Number.isFinite(value)) progress.value = Math.max(0, Math.min(1, value));
      });
      if (result?.status === 'permissionRequired') {
        progress.hidden = true;
        settings.hidden = !installer.openSettings;
        showStatus('Разрешите установку приложений из этого источника в настройках Android. Затем нажмите «Обновить» ещё раз.');
      } else {
        progress.value = 1;
      }
    } catch {
      progress.hidden = true;
      browser.hidden = false;
      showStatus('Не удалось установить APK. Повторите попытку или скачайте файл в браузере.');
    } finally {
      busy = later.disabled = false;
      update.removeAttribute('aria-disabled');
    }
  };
  return {
    show(info) {
      setDetails(info);
      if (dialog.open) return;
      status.hidden = progress.hidden = settings.hidden = browser.hidden = true;
      dialog.showModal();
    },
    refresh(info) {
      if (dialog.open && !busy) setDetails(info);
    },
  };
}
