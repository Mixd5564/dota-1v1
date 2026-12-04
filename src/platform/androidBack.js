import { CLIENT_PLATFORM } from '../net/clientInfo.js';

export function bindAndroidBack(root) {
  if (CLIENT_PLATFORM !== 'android') return;
  window.addEventListener('dota:android-back', () => {
    const dialog = [...root.querySelectorAll('dialog:modal')].at(-1);
    if (dialog) {
      if (dialog.requestClose) dialog.requestClose();
      else if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
      return;
    }

    const settings = root.querySelector('.settings-backdrop:not([hidden]) .settings-close');
    const menuBack = root.querySelector('.start-menu:not([hidden]) form:not([inert]) [data-action="back"]:not([hidden])');
    (settings ?? menuBack)?.click();
  });
}
