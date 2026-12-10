import { getManaCost } from '../engine/modifiers.js';
import { createEngine } from '../engine/engine.js';
import { isItemEnabled } from '../engine/config.js';
import { isRestrained } from '../engine/heroes/pudgeCombat.js';
import { ITEMS } from '../engine/items.js';
import { createInterpolator } from './interpolator.js';
import { CLIENT_PLATFORM, CLIENT_VERSION } from './clientInfo.js';
import { UPDATE_REQUIRED, UPDATE_REQUIRED_CLOSE } from './onlineVersion.js';
import { serverConfig } from './serverConfig.js';

const sessionKey = 'mid-duel-session';
function replica(send) {
  const local = createEngine({ mode: 'multiplayer' });
  const { state } = local,
    forest = state.trees,
    interpolation = createInterpolator();
  state.serverVisibility = true;
  let index = new Map(),
    sounds = [],
    treeSignature = '',
    lastTick = -1;
  function objects(group, rows) {
    return rows.map((row, i) => {
      if (!row) return null;
      const key = group + ':' + (row.id ?? [row.team, row.x, row.y, row.expiresAt ?? i].join('/'));
      const prev = index.get(key) ?? {};
      if (row.inventory && prev.inventory)
        row.inventory = row.inventory.map((item, slot) => {
          const old = prev.inventory[slot];
          if (!item || !old || old.id !== item.id || old.instance !== item.instance) return item;
          if (!Object.hasOwn(item, 'backpackCooldown')) delete old.backpackCooldown;
          return Object.assign(old, item);
        });
      Object.assign(prev, row);
      next.set(key, prev);
      return prev;
    });
  }
  let next;
  const api = {
    state,
    paused: false,
    ping: null,
    pauseBy: '',
    room: null,
    getTargetAt: local.getTargetAt,
    getRuneAt: local.getRuneAt,
    setPaused() {},
    togglePause() {
      cmd('pause', []);
    },
    rematch(swap) {
      send({ type: 'rematch', swap });
    },
    update() {
      interpolation.draw(performance.now());
    },
    consumeSoundEvents() {
      const out = sounds;
      sounds = [];
      return out;
    },
    accept({ state: data, serverTime, serverTick, pauseBy }) {
      if (serverTick <= lastTick) return;
      lastTick = serverTick;
      next = new Map();
      const { entities, trees, wards, runes, projectiles, hooks, soulWaves, soundEvents, ...rest } = data;
      Object.assign(state, rest);
      state.units = objects('unit', entities);
      state.entities = Object.fromEntries(state.units.map((u) => [u.id, u]));
      state.hero = state.entities[data.localSide + 'Hero'];
      state.creeps = state.units.filter((u) => u.type === 'creep');
      state.neutrals = state.units.filter((u) => u.type === 'neutral');
      state.couriers = Object.fromEntries(
        state.units.filter((u) => u.type === 'courier').map((u) => [u.team, u]),
      );
      const carried = [...state.hero.inventory, ...state.hero.backpack];
      for (const order of [...state.hero.stash, ...state.couriers[data.localSide].cargo]) {
        if (order?.componentSlots)
          order.components = order.componentSlots.map((slot) => carried[slot]).filter(Boolean);
      }
      state.wards = objects('ward', wards);
      for (const ward of state.wards) state.entities[ward.id] = ward;
      state.runes = objects('rune', runes);
      state.projectiles = objects('shot', projectiles);
      state.hooks = objects('hook', hooks ?? []);
      state.soulWaves = objects('wave', soulWaves ?? []);
      index = next;
      const signature = trees.map((t) => t.id).join(',');
      if (signature !== treeSignature) {
        const changes = new Map(trees.map((t) => [t.id, t]));
        state.trees = forest.map((t) => changes.get(t.id) ?? t).concat(trees.filter((t) => t.isPlanted));
        state.treeRevision++;
        treeSignature = signature;
      }
      if (!globalThis.document?.hidden) {
        sounds.push(...soundEvents);
        if (sounds.length > 64) sounds.splice(0, sounds.length - 64);
      }
      api.paused = Boolean(pauseBy);
      api.pauseBy = pauseBy;
      interpolation.receive([state.units, state.projectiles, state.hooks, state.soulWaves], serverTime, performance.now());
    },
  };
  function cmd(name, args) {
    send({ type: 'cmd', name, args, matchId: api.matchup.matchId });
    return true;
  }
  for (const name of [
    'buyItem',
    'buyShopItem',
    'castAbility',
    'issueHookCommand',
    'levelUpAbility',
    'learnTalent',
    'learnNextTalent',
    'moveItem',
    'sellItem',
    'issueFaceCommand',
    'issueMobileAttack',
    'issueJoystick',
  ])
    api[name] = (_hero, ...args) => cmd(name, args);
  for (const name of [
    'issueStopCommand',
    'issueHoldCommand',
    'issueTpToFountain',
    'collectStash',
    'commandCourierDeliver',
    'commandCourierReturn',
    'commandCourierBoost',
    'triggerGlyph',
    'clearQuickbuy',
  ])
    api[name] = () => cmd(name, []);
  // The server supplies the authenticated hero. Local aimed commands may pass it as their final argument.
  for (const [name, arity] of Object.entries({
    issueWardCommand: 3, issueGrenadeCommand: 3, issueCycloneCommand: 2, issueBlinkCommand: 3,
    issuePlantCommand: 3, issueTangoCommand: 2, issueQuellingCommand: 2, issueQuickPlantCommand: 1,
    issueAttackMoveCommand: 2, issueTpCommand: 2, pinQuickbuy: 1, issueDismemberCommand: 1,
  })) api[name] = (...args) => cmd(name, args.slice(0, arity));
  api.buyQuickbuy = (item = null) => cmd('buyQuickbuy', [item]);
  api.issueRuneCommand = (id) => cmd('issueRuneCommand', [id]);
  api.issueAttackCommand = (id, ally = false) => cmd('issueAttackCommand', [id, ally]);
  api.issueMoveCommand = (x, y, _hero, options) =>
    cmd('issueMoveCommand', [x, y, Boolean(options?.directional)]);
  api.useItem = (_id, slot) => {
    const hero = state.hero;
    const item = hero.inventory[slot];
    if (!hero.alive || hero.modifiers.cyclone || isRestrained(hero) || !isItemEnabled(item) || item.cooldown > 0) return false;
    if (item.id === 'cyclone') return hero.mana >= getManaCost(hero, ITEMS.cyclone.manaCost) ? 'cycloneTarget' : false;
    if (hero.modifiers.fear || (hero.tpChannel && item.id !== 'power_treads')) return false;
    const aim = {
      observer_ward: 'wardPlacement',
      ward_sentry: 'wardPlacement',
      blink_dagger: 'blinkPlacement',
      tango: 'treeTarget',
      quelling_blade: 'treeTarget',
      iron_branch: 'treePlacement',
      blood_grenade: 'grenadePlacement',
    };
    return aim[item?.id] ?? cmd('useItem', [slot]);
  };
  return api;
}

export function createNetClient(events) {
  let socket,
    pending,
    room,
    game,
    first,
    retry,
    pingTimer,
    token = sessionStorage.getItem(sessionKey);
  function send(message) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }
  function connect(action) {
    pending = action;
    if (socket?.readyState === WebSocket.OPEN) {
      send(action);
      pending = null;
      return;
    }
    if (socket?.readyState === WebSocket.CONNECTING) return;
    clearTimeout(retry);
    const url = new URL(serverConfig.wsUrl + '/ws');
    url.searchParams.set('clientVersion', CLIENT_VERSION);
    url.searchParams.set('platform', CLIENT_PLATFORM);
    const ws = new WebSocket(url);
    socket = ws;
    ws.onopen = () => {
      if (ws !== socket) return;
      if (pending) send(pending);
      pending = null;
      const ping = () => send({ type: 'ping', time: performance.now() });
      ping();
      pingTimer = setInterval(ping, 2000);
    };
    ws.onmessage = ({ data }) => {
      if (ws !== socket) return;
      const msg = JSON.parse(data);
      if (msg.type === 'room') {
        room = msg;
        token = msg.token;
        sessionStorage.setItem(sessionKey, token);
        if (game) game.room = msg;
        events.room(msg);
      } else if (msg.type === 'start') {
        game?.markLive(false);
        game = replica(send);
        game.room = room;
        game.matchup = msg;
        const { promise, resolve } = Promise.withResolvers();
        game.whenLive = promise;
        game.markLive = resolve;
        game.markLoaded = () => send({ type: 'loaded', matchId: msg.matchId });
        if (!msg.loading) resolve(true);
        first = true;
        send({ type: 'ping', time: performance.now() });
      } else if (msg.type === 'live' && game?.matchup.matchId === msg.matchId) {
        game.markLive(true);
      } else if (msg.type === 'snapshot' && game?.matchup.matchId === msg.matchId) {
        game.accept(msg);
        if (first) {
          first = false;
          events.start(game);
        }
      } else if (msg.type === 'pong' && game) game.ping = Math.round(performance.now() - msg.time);
      else if (msg.type === 'error') {
        if (msg.code === UPDATE_REQUIRED) {
          leave();
          events.updateRequired(msg);
          return;
        }
        if (token && msg.message.includes('истёк')) {
          leave();
          events.expired();
        }
        events.status(msg.message);
      }
    };
    ws.onclose = (event) => {
      if (ws !== socket) return;
      clearInterval(pingTimer);
      socket = null;
      if (event.code === UPDATE_REQUIRED_CLOSE) {
        leave();
        events.updateRequired();
        return;
      }
      if (event.code === 4001) {
        leave();
        events.expired();
        events.status('Матч открыт в другой вкладке.');
        return;
      }
      if (game) {
        game.markLive(false);
        game.paused = true;
        game.pauseBy = 'Переподключение…';
      }
      events.status(
        token ? 'Восстанавливаем соединение…' : 'Сервер недоступен. Одиночные режимы доступны.',
      );
      if (token) retry = setTimeout(() => connect({ type: 'resume', token }), 1000);
    };
  }
  function leave() {
    clearTimeout(retry);
    clearInterval(pingTimer);
    send({ type: 'leave' });
    const ws = socket;
    socket = null;
    ws?.close();
    game?.markLive(false);
    game = room = token = pending = null;
    sessionStorage.removeItem(sessionKey);
  }
  return {
    connect,
    send,
    leave,
    resume(code) {
      if (token && (!code || code === sessionStorage.getItem('mid-room-code')))
        connect({ type: 'resume', token });
    },
  };
}
