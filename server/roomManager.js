import { randomInt, randomUUID } from 'node:crypto';
import { MatchSession } from './matchSession.js';
import { normalizeWinCondition, WIN_CONDITIONS } from '../src/engine/config.js';
import { DEFAULT_HERO_ID, isHeroPlayable, resolveMirrorHeroPick } from '../src/engine/heroes/index.js';

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const other = (side) => (side === 'radiant' ? 'dire' : 'radiant');
export function createRoomManager({ graceMs = 45000, loadTimeoutMs = 15000, pickRandom = Math.random } = {}) {
  const rooms = new Map(),
    tokens = new Map(),
    peers = new Map();
  function sendRoom(p) {
    const { room } = p;
    p.send({
      type: 'room',
      code: room.code,
      link: '/?room=' + room.code,
      token: p.token,
      side: p.side,
      host: p === room.host,
      skipPrematch: room.skipPrematch,
      winCondition: room.winCondition,
      mirrorOnly: room.mirrorOnly,
      heroId: p.heroId,
      playing: Boolean(room.match),
      players: room.players.map(({ name, side, ready, rematch }) => ({ name, side, ready, rematch })),
    });
  }
  function broadcast(room) {
    for (const p of room.players) sendRoom(p);
  }
  function start(room, rematch = false) {
    const [radiant, dire] = ['radiant', 'dire'].map((side) => room.players.find((p) => p.side === side));
    const [pickA, pickB] = rematch
      ? [radiant.matchHeroId, dire.matchHeroId]
      : [radiant.heroId, dire.heroId];
    const shared = room.mirrorOnly ? resolveMirrorHeroPick(pickA, pickB, pickRandom) : null;
    radiant.matchHeroId = shared ?? pickA;
    dire.matchHeroId = shared ?? pickB;
    const matchup = {
      radiantHeroId: radiant.matchHeroId,
      direHeroId: dire.matchHeroId,
      mirrorOnly: room.mirrorOnly,
      drawnHeroId: shared && pickA !== pickB ? shared : null,
    };
    room.match?.stop();
    room.match = new MatchSession(room, matchup, randomUUID(), loadTimeoutMs);
    for (const p of room.players) {
      p.rematch = false;
      p.swap = false;
    }
    broadcast(room);
    for (const p of room.players) room.match.announce(p);
  }
  function startIfReady(room) {
    if (room.players.length === 2 && room.players.every((p) => p.ready && p.socket)) start(room);
  }
  function leave(p) {
    const room = p.room;
    clearTimeout(p.timer);
    tokens.delete(p.token);
    peers.delete(p.socket);
    room.match?.forfeit(p.side);
    room.match?.stop();
    room.match = null;
    room.players = room.players.filter((player) => player !== p);
    room.host = room.players[0];
    if (!room.host) {
      rooms.delete(room.code);
    } else {
      room.host.ready = false;
      room.host.rematch = false;
      broadcast(room);
    }
  }
  function disconnect(socket) {
    const p = peers.get(socket);
    if (!p) return;
    peers.delete(socket);
    p.socket = null;
    p.room.match?.loaded.delete(p);
    p.room.match?.syncConnection();
    p.timer = setTimeout(() => leave(p), graceMs);
  }
  function handle(socket, msg) {
    if (!msg || typeof msg !== 'object') return;
    const error = (message) => socket.send(JSON.stringify({ type: 'error', message }));
    if (msg.type === 'ping') {
      if (Number.isFinite(msg.time)) socket.send(JSON.stringify({ type: 'pong', time: msg.time }));
      return;
    }
    let p = peers.get(socket);
    if (!p) {
      if (msg.type === 'resume') {
        p = tokens.get(msg.token);
        if (!p) return error('Срок переподключения истёк.');
        if (p.socket) {
          peers.delete(p.socket);
          p.socket.close(4001, 'Session resumed');
        }
        clearTimeout(p.timer);
        p.socket = socket;
        p.room.match?.loaded.delete(p);
        peers.set(socket, p);
        p.room.match?.syncConnection();
        broadcast(p.room);
        if (p.room.match) {
          p.room.match.announce(p);
        } else startIfReady(p.room);
        return;
      }
      let room;
      if (msg.type === 'create') {
        let code;
        do {
          code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
        } while (rooms.has(code));
        room = {
          code, players: [], skipPrematch: false,
          mirrorOnly: msg.mirrorOnly !== false,
          winCondition: normalizeWinCondition(msg.winCondition),
        };
        rooms.set(code, room);
      } else if (msg.type === 'join') {
        room = typeof msg.code === 'string' && rooms.get(msg.code.trim().toUpperCase());
        if (!room) return error('Комната не найдена.');
        if (room.match || room.players.length >= 2) return error('Комната уже занята.');
      } else return;
      const name = typeof msg.name === 'string' && msg.name.trim().slice(0, 32);
      p = {
        room,
        socket,
        token: randomUUID(),
        side: room.host ? other(room.host.side) : 'radiant',
        name: name || 'Игрок ' + (room.players.length + 1),
        ready: false,
        heroId: DEFAULT_HERO_ID,
        rematch: false,
        send(message) {
          if (this.socket?.readyState === 1) this.socket.send(JSON.stringify(message));
        },
      };
      room.host ??= p;
      room.players.push(p);
      peers.set(socket, p);
      tokens.set(p.token, p);
      broadcast(room);
      return;
    }
    const room = p.room;
    if (msg.type === 'leave') {
      leave(p);
      return;
    }
    if (room.match) {
      if (msg.type === 'cmd') room.match.command(p, msg);
      if (msg.type === 'loaded' && msg.matchId === room.match.id) room.match.markLoaded(p);
      if (msg.type === 'rematch' && room.match.engine.state.matchResult) {
        p.rematch = true;
        p.swap = msg.swap === true;
        if (room.players.length === 2 && room.players.every((v) => v.rematch && v.socket)) {
          if (room.players.every((v) => v.swap)) for (const v of room.players) v.side = other(v.side);
          start(room, true);
        } else broadcast(room);
      }
      return;
    }
    if (msg.type === 'pick' || msg.type === 'ready') {
      const heroId = msg.heroId === undefined && msg.type === 'ready' ? p.heroId : msg.heroId;
      if (typeof heroId !== 'string' || !isHeroPlayable(heroId)) return error('Этот герой недоступен для выбора.');
      if (msg.type === 'pick') {
        if (p.ready || p.heroId === heroId) return;
        p.heroId = heroId;
        return sendRoom(p);
      }
      p.heroId = heroId;
      p.ready = typeof msg.ready === 'boolean' ? msg.ready : !p.ready;
    } else if (msg.type === 'mirrorOnly' && room.host === p && typeof msg.value === 'boolean') {
      if (room.mirrorOnly === msg.value) return;
      room.mirrorOnly = msg.value;
      for (const player of room.players) player.ready = false;
    } else if (msg.type === 'swap' && room.host === p) {
      for (const v of room.players) {
        v.side = other(v.side);
        v.ready = false;
      }
    } else if (msg.type === 'prematch' && room.host === p) {
      room.skipPrematch = msg.skip === true;
      room.players.forEach((v) => {
        v.ready = false;
      });
    } else if (msg.type === 'winCondition' && room.host === p && Object.hasOwn(WIN_CONDITIONS, msg.value)) {
      if (room.winCondition === msg.value) return;
      room.winCondition = msg.value;
      for (const player of room.players) player.ready = false;
    } else return;
    broadcast(room);
    startIfReady(room);
  }
  function close() {
    for (const r of rooms.values()) {
      r.match?.stop();
      for (const p of r.players) clearTimeout(p.timer);
    }
    rooms.clear();
    peers.clear();
    tokens.clear();
  }
  return { handle, disconnect, close, rooms };
}
