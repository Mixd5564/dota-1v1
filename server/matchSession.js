import { randomInt } from 'node:crypto';
import { createEngine } from '../src/engine/engine.js';
import { fogFilter } from './fogFilter.js';
import { applyCommand } from './commands.js';

export class MatchSession {
  constructor(room, matchup, id, loadTimeoutMs) {
    this.room = room;
    this.matchup = matchup;
    this.id = id;
    this.engine = createEngine({
      mode: 'multiplayer', skipPrematch: room.skipPrematch, winCondition: room.winCondition, ...matchup,
      seed: randomInt(0x100000000),
    });
    this.serverTick = 0;
    this.knownTrees = { radiant: new Map(), dire: new Map() };
    this.knownCamps = { radiant: new Set(), dire: new Set() };
    this.knownRunes = { radiant: new Map(), dire: new Map() };
    this.pauseBy = '';
    this.loading = true;
    this.loaded = new Set();
    this.loadTimer = setTimeout(() => this.begin(), loadTimeoutMs);
  }
  announce(p) {
    p.send({
      type: 'start', side: p.side, matchId: this.id, loading: this.loading, ...this.matchup,
    });
    this.snapshot(p);
  }
  markLoaded(p) {
    if (!this.loading) return;
    this.loaded.add(p);
    if (this.room.players.every((player) => this.loaded.has(player) && player.socket)) this.begin();
  }
  begin() {
    if (!this.loading) return;
    this.loading = false;
    clearTimeout(this.loadTimer);
    for (const p of this.room.players) p.send({ type: 'live', matchId: this.id });
    this.syncConnection();
    this.tick();
    if (!this.engine.state.matchResult) this.timer = setInterval(() => this.tick(), 1000 / 30);
  }
  tick() {
    this.engine.update(1 / 30);
    this.serverTick++;
    for (const p of this.room.players) {
      if (p.socket && (this.engine.state.matchResult || p.socket.bufferedAmount < 128000)) this.snapshot(p);
    }
    this.engine.consumeSoundEvents();
    if (this.engine.state.matchResult) this.stop();
  }
  snapshot(p) {
    p.send({
      type: 'snapshot',
      matchId: this.id,
      serverTick: this.serverTick,
      serverTime: Date.now(),
      pauseBy: this.pauseBy,
      state: fogFilter(this.engine.state, p.side, this.knownTrees[p.side], this.knownCamps[p.side], this.knownRunes[p.side]),
    });
  }
  command(p, msg) {
    if (this.loading || this.engine.state.matchResult || this.room.players.some((player) => !player.socket)) return;
    if (msg.matchId != null && msg.matchId !== this.id) return;
    if ((msg.side && msg.side !== p.side) || (msg.playerId && msg.playerId !== p.side + 'Hero')) return;
    if (msg.name === 'pause') {
      this.pauseBy = this.pauseBy ? '' : p.name;
      this.manualPause = this.pauseBy;
      this.engine.setPaused(Boolean(this.pauseBy));
    } else if (!this.engine.paused && typeof msg.name === 'string')
      applyCommand(this.engine, p.side, msg.name, msg.args);
  }
  syncConnection() {
    const missing = this.room.players.find((p) => !p.socket);
    this.pauseBy = missing ? 'Переподключение · ' + missing.name : this.manualPause || '';
    this.engine.setPaused(Boolean(this.pauseBy));
  }
  forfeit(side) {
    if (!this.engine.state.matchResult) {
      this.engine.state.matchResult = {
        winner: side === 'dire' ? 'radiant' : 'dire',
        reason: 'disconnect',
        matchTime: this.engine.state.matchTime,
      };
      this.pauseBy = '';
      if (this.loading) this.begin();
      else this.tick();
    }
  }
  stop() {
    clearInterval(this.timer);
    clearTimeout(this.loadTimer);
    this.timer = this.loadTimer = null;
  }
}
