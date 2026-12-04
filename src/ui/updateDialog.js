import { CLIENT_PLATFORM, CLIENT_VERSION } from '../net/clientInfo.js';
import { compareVersions } from '../net/onlineVersion.js';
import { getAndroidReleaseOpener, releasePageUrl } from '../platform/updater.js';

export function createUpdateDialog(root) {
  root.insertAdjacentHTML('beforeend', `<dialog class="fullscreen-prompt update-dialog" aria-labelledby="update-title">
    <h2 id="update-title">Требуется обновление</h2>
    <p class="update-versions"></p>
    <p>Для игры по сети нужна актуальная версия. «Против бота» и «Песочница» доступны без обновления.</p>
    <p role="status" hidden></p>
    <footer><button class="update-later" type="button" autofocus>Позже</button>
      <a class="fullscreen-enter update-action" target="_blank" rel="noopener noreferrer">Скачать</a></footer>
  </dialog>`);
  const dialog = root.querySelector('.update-dialog');
  const versions = dialog.querySelector('.update-versions');
  const status = dialog.querySelector('[role="status"]');
  const download = dialog.querySelector('.update-action');
  const openInBrowser = getAndroidReleaseOpener(CLIENT_PLATFORM);

  function setDetails({ latestVersion, minOnlineVersion, releasesUrl } = {}) {
    const version = latestVersion ?? minOnlineVersion;
    versions.textContent = CLIENT_VERSION + ' → ' + (compareVersions(minOnlineVersion, version) === 1
      ? minOnlineVersion + ' или новее'
      : version ?? 'актуальная версия');
    download.href = releasePageUrl(releasesUrl);
  }

  dialog.querySelector('.update-later').onclick = () => dialog.close();
  if (openInBrowser) {
    download.onclick = async (event) => {
      event.preventDefault();
      status.hidden = true;
      try {
        await openInBrowser(download.href);
      } catch {
        status.textContent = 'Не удалось открыть системный браузер.';
        status.hidden = false;
      }
    };
  }

  return {
    show(info) {
      setDetails(info);
      if (dialog.open) return;
      status.hidden = true;
      dialog.showModal();
    },
    refresh(info) {
      if (dialog.open) setDetails(info);
    },
  };
}
