import { randomInt, randomUUID } from 'node:crypto';
import { MatchSession } from './matchSession.js';
import { normalizeWinCondition, WIN_CONDITIONS } from '../src/engine/config.js';

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const other = (side) => (side === 'radiant' ? 'dire' : 'radiant');
export function createRoomManager({ graceMs = 45000 } = {}) {
  const rooms = new Map(),
    tokens = new Map(),
    peers = new Map();
  function broadcast(room) {
    for (const p of room.players)
      p.send({
        type: 'room',
        code: room.code,
        link: '/?room=' + room.code,
        token: p.token,
        side: p.side,
        host: p === room.host,
        skipPrematch: room.skipPrematch,
        winCondition: room.winCondition,
        playing: Boolean(room.match),
        players: room.players.map(({ name, side, ready, rematch }) => ({ name, side, ready, rematch })),
      });
  }
  function start(room) {
    room.match?.stop();
    room.match = new MatchSession(room);
    for (const p of room.players) {
      p.rematch = false;
      p.swap = false;
      p.send({ type: 'start', side: p.side });
    }
    broadcast(room);
    room.match.tick();
  }
  function leave(p) {
    const room = p.room;
    clearTimeout(p.timer);
    tokens.delete(p.token);
    peers.delete(p.socket);
    room.match?.forfeit(p.side);
    room.players = room.players.filter((player) => player !== p);
    room.host = room.players[0];
    if (!room.host) {
      room.match?.stop();
      rooms.delete(room.code);
    } else {
      room.host.ready = false;
      broadcast(room);
    }
  }
  function disconnect(socket) {
    const p = peers.get(socket);
    if (!p) return;
    peers.delete(socket);
    p.socket = null;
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
        peers.set(socket, p);
        p.room.match?.syncConnection();
        broadcast(p.room);
        if (p.room.match) {
          p.send({ type: 'start', side: p.side });
          p.room.match.snapshot(p);
        }
        return;
      }
      let room;
      if (msg.type === 'create') {
        let code;
        do {
          code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
        } while (rooms.has(code));
        room = { code, players: [], skipPrematch: false, winCondition: normalizeWinCondition(msg.winCondition) };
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
      if (msg.type === 'rematch' && room.match.engine.state.matchResult) {
        p.rematch = true;
        p.swap = msg.swap === true;
        if (room.players.length === 2 && room.players.every((v) => v.rematch && v.socket)) {
          if (room.players.every((v) => v.swap)) for (const v of room.players) v.side = other(v.side);
          start(room);
        } else broadcast(room);
      }
      return;
    }
    if (msg.type === 'ready') p.ready = !p.ready;
    else if (msg.type === 'swap' && (room.host === p || room.players.length === 1)) {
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
    } else if (
      msg.type === 'start' &&
      room.host === p &&
      room.players.length === 2 &&
      room.players.every((v) => v.ready && v.socket)
    ) {
      start(room);
      return;
    } else return;
    broadcast(room);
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
