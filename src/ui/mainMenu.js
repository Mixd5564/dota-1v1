import { GAME_VERSION, WIN_CONDITIONS } from '../engine/config.js';
import { createChangelog } from './changelog.js';
import { createMenuBackdrop } from './menuBackdrop.js';
import { createRules } from './rules.js';
import { bindFullscreenButton, FULLSCREEN_BUTTON } from './fullscreen.js';
import { bindBotDifficulty, botDifficultyMarkup } from './botDifficultyMeta.js';
import { createHeroPick, mirrorOption } from './heroPick.js';
import './mainMenu.css';

const button = (id, label, primary = false) =>
  `<button type="button" data-action="${id}" class="${primary ? 'start-match' : ''}">${label}</button>`;
const winSelect = (name) => `<label class="win-choice">Условие победы<select name="${name}">
  ${Object.entries(WIN_CONDITIONS).map(([id, { label }]) => `<option value="${id}">${label}</option>`).join('')}
  </select></label>`;
export function createMainMenu(root, { onStart, onSettings, net, onSound = () => {}, beforeReady = (confirm) => confirm() }) {
  const invite = new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '';
  const changelog = createChangelog(root);
  const rules = createRules(root);
  root.insertAdjacentHTML(
    'beforeend',
    `<div class="start-menu" hidden><canvas class="menu-landscape" aria-hidden="true"></canvas><form role="dialog" aria-modal="true" aria-labelledby="menu-title">
    <header><h1 id="menu-title">1v1 Mid</h1><div class="menu-utilities"><small>v${GAME_VERSION}</small>${FULLSCREEN_BUTTON}</div></header>
    <section data-page="home">${button('modes', 'Играть 1v1', true)}${button('rules', 'Правила')}${button('updates', 'Обновления')}${button('settings', 'Настройки')}</section>
    <section data-page="modes">${button('bot', 'Против бота')}${button('network', 'Против игрока', true)}${button('sandbox', 'Песочница')}</section>
    <section data-page="bot">${botDifficultyMarkup('difficulty')}
    ${winSelect('botWin')}<label><input name="skip" type="checkbox"> Пропустить прематч</label>
    ${mirrorOption('botMirror')}${button('duel', 'Выбрать героя', true)}</section>
    <section data-page="pick">${mirrorOption('pickMirror')}<div class="hero-pick" data-local-pick></div></section>
    <section data-page="network"><label>Никнейм<input name="nick" maxlength="32" autocomplete="nickname" placeholder="Имя игрока"></label>
    ${winSelect('roomWin')}${mirrorOption('roomMirror')}${button('create', 'Создать комнату', true)}<label>Войти в комнату<input name="code" maxlength="6" placeholder="Код комнаты" autocapitalize="characters"></label>${button('join', 'Войти')}</section>
    <section data-page="lobby">
      <div class="pick-room-bar">
        <div class="room-slots"><div>Свет<strong data-side="radiant"></strong></div><div>Тьма<strong data-side="dire"></strong></div></div>
        <details class="pick-room-options"><summary>Комната <b data-code></b></summary>
          <div class="pick-room-controls">
            <div class="room-actions">${button('copyCode', 'Копировать код')}${button('copyLink', 'Копировать ссылку')}</div>
            ${winSelect('lobbyWin')}${button('swap', 'Сменить стороны')}<label><input name="prematch" type="checkbox"> Пропустить прематч</label>
          </div>
        </details>
        ${mirrorOption('lobbyMirror')}
      </div>
      <div class="hero-pick" data-network-pick></div>
    </section>
    <p role="status" hidden></p>${button('back', '← Назад')}</form></div>`,
  );
  const overlay = root.querySelector('.start-menu'),
    form = overlay.querySelector('form'),
    inputs = form.elements;
  bindBotDifficulty(form, 'difficulty');
  const action = (id) => form.querySelector('[data-action="' + id + '"]');
  bindFullscreenButton(form.querySelector('.fullscreen-toggle'));
  const soundButton = (target) => target.closest?.(':is(.start-menu, .rules-dialog) button:enabled');
  root.addEventListener('pointerover', (event) => {
    const button = soundButton(event.target);
    if (event.pointerType === 'mouse' && button && !button.contains(event.relatedTarget)) onSound('menu_hover');
  });
  root.addEventListener('click', (event) => {
    if (soundButton(event.target)) onSound('menu_click');
  }, true);
  const backdrop = createMenuBackdrop(overlay.querySelector('.menu-landscape'));
  const statusEl = form.querySelector('[role=status]');
  let page, room, localOptions;
  let sandboxMirror = true;
  const localPick = createHeroPick(form.querySelector('[data-local-pick]'), {
    onConfirm: (picks) => onStart({ ...localOptions, ...picks }),
  });
  const networkPick = createHeroPick(form.querySelector('[data-network-pick]'), {
    network: true,
    onPick: (heroId) => net.send({ type: 'pick', heroId }),
    onConfirm(pick) {
      const confirm = () => net.send({ type: 'ready', ...pick });
      if (pick.ready) beforeReady(confirm);
      else confirm();
    },
  });
  function status(message) {
    statusEl.textContent = message;
    statusEl.hidden = !message;
  }
  function show(id) {
    page = id;
    form.dataset.screen = id;
    for (const el of form.querySelectorAll('[data-page]')) el.hidden = el.dataset.page !== id;
    const back = action('back');
    const footer = form.querySelector(`[data-page="${id}"] .pick-footer`);
    (footer ?? form).append(back);
    back.hidden = id === 'home';
    status('');
    form.querySelector('h1').textContent = {
      home: '1v1 Mid',
      modes: 'Играть 1v1',
      bot: 'Против бота',
      pick: 'Выбор героя',
      network: 'Против игрока',
      lobby: 'Выбор героя',
    }[id];
  }
  inputs.nick.value = localStorage.getItem('mid-nickname') ?? '';
  inputs.code.value = invite;
  inputs.nick.oninput = () => localStorage.setItem('mid-nickname', inputs.nick.value);
  inputs.prematch.onchange = () => net.send({ type: 'prematch', skip: inputs.prematch.checked });
  inputs.lobbyWin.onchange = () => net.send({ type: 'winCondition', value: inputs.lobbyWin.value });
  inputs.lobbyMirror.onchange = () => net.send({ type: 'mirrorOnly', value: inputs.lobbyMirror.checked });
  inputs.pickMirror.onchange = () => {
    if (localOptions.mode === 'sandbox') sandboxMirror = inputs.pickMirror.checked;
    else inputs.botMirror.checked = inputs.pickMirror.checked;
    localPick.setMirror(inputs.pickMirror.checked);
  };
  function pickLocal(options, mirrorOnly) {
    localOptions = options;
    inputs.pickMirror.checked = mirrorOnly;
    localPick.reset({ mirrorOnly });
    show('pick');
  }
  function network() {
    show('network');
    net.connect({ type: 'ping', time: performance.now() });
  }
  const actions = {
    modes: () => show('modes'),
    bot: () => show('bot'),
    network,
    updates: changelog.show,
    rules: rules.show,
    settings: onSettings,
    sandbox: () => pickLocal({ mode: 'sandbox' }, sandboxMirror),
    duel: () =>
      pickLocal({ mode: 'duel', botDifficulty: inputs.difficulty.value, skipPrematch: inputs.skip.checked, winCondition: inputs.botWin.value }, inputs.botMirror.checked),
    create: () => net.connect({
      type: 'create', name: inputs.nick.value, winCondition: inputs.roomWin.value, mirrorOnly: inputs.roomMirror.checked,
    }),
    join: () =>
      net.connect({ type: 'join', code: inputs.code.value.trim().toUpperCase(), name: inputs.nick.value }),
    swap: () => net.send({ type: 'swap' }),
    copyCode: () => copy(room.code),
    copyLink: () => copy(new URL(room.link, location.origin).href),
    back: () => {
      if (page === 'network' || page === 'lobby') net.leave();
      show(page === 'lobby' ? 'network' : page === 'modes' ? 'home'
        : page === 'pick' && localOptions.mode === 'duel' ? 'bot' : 'modes');
    },
  };
  async function copy(value) {
    try {
      await navigator.clipboard.writeText(value);
      status('Скопировано');
    } catch {
      status(value);
    }
  }
  form.onclick = (e) => {
    const el = e.target.closest('button[data-action]');
    if (el) actions[el.dataset.action]();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    if (page === 'network') actions.join();
  };
  function lobby(message) {
    room = message;
    sessionStorage.setItem('mid-room-code', room.code);
    if (room.playing) return;
    const own = room.players.find((p) => p.side === room.side);
    if (page !== 'lobby') {
      show('lobby');
      form.querySelector('.pick-room-options').open = false;
      networkPick.reset({ mirrorOnly: room.mirrorOnly, heroId: room.heroId, ready: own.ready });
    } else networkPick.sync({ mirrorOnly: room.mirrorOnly, heroId: room.heroId, ready: own.ready });
    form.querySelector('[data-code]').textContent = room.code;
    for (const el of form.querySelectorAll('[data-side]')) {
      const player = room.players.find((p) => p.side === el.dataset.side);
      el.textContent = player ? player.name + ' · ' + (player.ready ? 'Готов' : 'Выбирает…') : 'Свободно';
    }
    inputs.prematch.checked = room.skipPrematch;
    inputs.prematch.disabled = !room.host;
    inputs.lobbyWin.value = room.winCondition ?? 'classic';
    inputs.lobbyWin.disabled = !room.host;
    inputs.lobbyMirror.checked = room.mirrorOnly;
    inputs.lobbyMirror.disabled = !room.host;
    action('swap').disabled = !room.host;
  }
  show(invite ? 'network' : 'home');
  if (invite && !sessionStorage.getItem('mid-duel-session')) network();
  return {
    lobby,
    status,
    show,
    get open() {
      return !overlay.hidden;
    },
    setBackdropEconomy(economy) {
      backdrop.setEconomy(economy);
    },
    setLoading(active) {
      form.inert = active;
      backdrop.setVisible(!active && !overlay.hidden);
    },
    setOpen(open) {
      overlay.hidden = !open;
      backdrop.setVisible(open);
      if (!open) {
        if (changelog.open) changelog.close();
        rules.close();
      }
    },
    setSettingsOpen(active) {
      overlay.inert = active;
    },
  };
}
