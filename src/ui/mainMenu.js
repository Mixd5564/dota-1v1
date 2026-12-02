import { GAME_VERSION, WIN_CONDITIONS } from '../engine/config.js';
import { createChangelog } from './changelog.js';
import { createMenuBackdrop } from './menuBackdrop.js';
import { createRules } from './rules.js';
import { bindFullscreenButton, FULLSCREEN_BUTTON } from './fullscreen.js';
import './mainMenu.css';

const button = (id, label, primary = false) =>
  `<button type="button" data-action="${id}" class="${primary ? 'start-match' : ''}">${label}</button>`;
const winSelect = (name) => `<label class="win-choice">Условие победы<select name="${name}">
  ${Object.entries(WIN_CONDITIONS).map(([id, { label }]) => `<option value="${id}">${label}</option>`).join('')}
  </select></label>`;
export function createMainMenu(root, { onStart, onSettings, net, onSound = () => {} }) {
  const invite = new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '';
  const changelog = createChangelog(root);
  const rules = createRules(root);
  root.insertAdjacentHTML(
    'beforeend',
    `<div class="start-menu" hidden><canvas class="menu-landscape" aria-hidden="true"></canvas><form role="dialog" aria-modal="true" aria-labelledby="menu-title">
    <header><h1 id="menu-title">1v1 Mid</h1><div class="menu-utilities"><small>v${GAME_VERSION}</small>${FULLSCREEN_BUTTON}</div></header>
    <section data-page="home">${button('modes', 'Играть 1v1', true)}${button('rules', 'Правила')}${button('updates', 'Обновления')}${button('settings', 'Настройки')}</section>
    <section data-page="modes">${button('bot', 'Против бота')}${button('network', 'Против игрока', true)}${button('sandbox', 'Песочница')}</section>
    <section data-page="bot"><fieldset><legend>Сложность бота</legend><div class="start-options">${[
      ['easy', 'Лёгкий'],
      ['medium', 'Средний'],
      ['hard', 'Сложный'],
      ['unfair', 'Нечестный'],
    ]
      .map(
        ([value, label]) =>
          `<label><input type="radio" name="difficulty" value="${value}" ${value === 'medium' ? 'checked' : ''}><span>${label}</span></label>`,
      )
      .join('')}</div></fieldset>
    ${winSelect('botWin')}<label><input name="skip" type="checkbox"> Пропустить прематч</label>${button('duel', 'Начать дуэль', true)}</section>
    <section data-page="network"><label>Никнейм<input name="nick" maxlength="32" autocomplete="nickname" placeholder="Имя игрока"></label>
    ${winSelect('roomWin')}${button('create', 'Создать комнату', true)}<label>Войти в комнату<input name="code" maxlength="6" placeholder="Код комнаты" autocapitalize="characters"></label>${button('join', 'Войти')}</section>
    <section data-page="lobby"><h2>Комната <b data-code></b></h2><div class="room-slots"><div>Свет<strong data-side="radiant"></strong></div><div>Тьма<strong data-side="dire"></strong></div></div>
    <div class="room-actions">${button('copyCode', 'Копировать код')}${button('copyLink', 'Копировать ссылку')}</div>
    ${winSelect('lobbyWin')}${button('swap', 'Сменить стороны')}<label><input name="prematch" type="checkbox"> Пропустить прематч</label>
    ${button('ready', 'Готов')}${button('start', 'Начать матч', true)}</section>
    <p role="status" hidden></p>${button('back', '← Назад')}</form></div>`,
  );
  const overlay = root.querySelector('.start-menu'),
    form = overlay.querySelector('form'),
    inputs = form.elements;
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
  let page, room;
  function status(message) {
    statusEl.textContent = message;
    statusEl.hidden = !message;
  }
  function show(id) {
    page = id;
    for (const el of form.querySelectorAll('[data-page]')) el.hidden = el.dataset.page !== id;
    action('back').hidden = id === 'home';
    status('');
    form.querySelector('h1').textContent = {
      home: '1v1 Mid',
      modes: 'Играть 1v1',
      bot: 'Против бота',
      network: 'Против игрока',
      lobby: 'Лобби',
    }[id];
  }
  inputs.nick.value = localStorage.getItem('mid-nickname') ?? '';
  inputs.code.value = invite;
  inputs.nick.oninput = () => localStorage.setItem('mid-nickname', inputs.nick.value);
  inputs.prematch.onchange = () => net.send({ type: 'prematch', skip: inputs.prematch.checked });
  inputs.lobbyWin.onchange = () => net.send({ type: 'winCondition', value: inputs.lobbyWin.value });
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
    sandbox: () => onStart({ mode: 'sandbox' }),
    duel: () =>
      onStart({ mode: 'duel', botDifficulty: inputs.difficulty.value, skipPrematch: inputs.skip.checked, winCondition: inputs.botWin.value }),
    create: () => net.connect({ type: 'create', name: inputs.nick.value, winCondition: inputs.roomWin.value }),
    join: () =>
      net.connect({ type: 'join', code: inputs.code.value.trim().toUpperCase(), name: inputs.nick.value }),
    ready: () => net.send({ type: 'ready' }),
    swap: () => net.send({ type: 'swap' }),
    start: () => net.send({ type: 'start' }),
    copyCode: () => copy(room.code),
    copyLink: () => copy(new URL(room.link, location.origin).href),
    back: () => {
      if (page === 'network' || page === 'lobby') net.leave();
      show(page === 'lobby' ? 'network' : page === 'modes' ? 'home' : 'modes');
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
    show('lobby');
    form.querySelector('[data-code]').textContent = room.code;
    for (const el of form.querySelectorAll('[data-side]')) {
      const player = room.players.find((p) => p.side === el.dataset.side);
      el.textContent = player ? player.name + (player.ready ? ' ✓' : '') : 'Свободно';
    }
    inputs.prematch.checked = room.skipPrematch;
    inputs.prematch.disabled = !room.host;
    inputs.lobbyWin.value = room.winCondition ?? 'classic';
    inputs.lobbyWin.disabled = !room.host;
    action('swap').disabled = !room.host && room.players.length === 2;
    action('ready').textContent = room.players.find((p) => p.side === room.side)?.ready
      ? 'Снять готовность'
      : 'Готов';
    action('start').disabled =
      !room.host || room.players.length !== 2 || !room.players.every((p) => p.ready);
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
    setLoading(active) {
      form.inert = active;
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
