import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { WebSocket } from 'ws';
import { createEngine } from '../src/engine/engine.js';
import { laneToWorld } from '../src/engine/map.js';
import { GAME_VERSION } from '../src/engine/config.js';
import { CHANGELOG } from '../src/ui/changelogData.js';
import { TALENT_VALUES } from '../src/engine/talents.js';
import { createGameServer } from '../server/index.js';
import { fogFilter } from '../server/fogFilter.js';
import { applyCommand } from '../server/commands.js';
import { createInterpolator } from '../src/net/interpolator.js';

for (const side of ['radiant', 'dire'])
  test(side + ' controls and private vision', () => {
    const e = createEngine({ mode: 'multiplayer', skipPrematch: true });
    const other = side === 'dire' ? 'radiant' : 'dire';
    const self = e.state.entities[side + 'Hero'],
      foe = e.state.entities[other + 'Hero'];
    const courier = e.state.couriers[other],
      creep = e.state.creeps.find((c) => c.team === other);
    const ward = { type: 'ward', x: foe.x, y: foe.y, team: other, expiresAt: 300 };
    e.state.wards.push(ward);
    const hidden = fogFilter(e.state, side);
    for (const u of [foe, courier, creep]) assert.ok(!hidden.entities.some((v) => v.id === u.id));
    assert.equal(hidden.wards.length, 0);
    for (const u of [foe, courier, creep, ward]) Object.assign(u, { x: self.x + 12, y: self.y });
    const tower = e.state.entities[side + 'T1'];
    const towerX = tower.x;
    tower.x += 1200;
    const shown = fogFilter(e.state, side);
    for (const u of [foe, courier, creep]) assert.ok(shown.entities.some((v) => v.id === u.id));
    assert.equal(shown.wards.length, 0);
    const sentry = { ...ward, team: side, sentry: true, visionUntil: 12 };
    e.state.wards.push(sentry);
    assert.deepEqual(fogFilter(e.state, side).wards, [ward, sentry]);
    tower.x = towerX;
    applyCommand(e, side, 'issueHoldCommand', []);
    assert.ok(self.holdPosition);
    assert.ok(!foe.holdPosition);
    applyCommand(e, side, 'pinQuickbuy', ['iron_branch']);
    assert.equal(self.quickbuyTarget, 'iron_branch');
    applyCommand(e, side, 'buyQuickbuy', [null]);
    assert.equal(self.inventory[0].id, 'iron_branch');
    applyCommand(e, side, 'buyItem', [foe.id, 'iron_branch']);
    assert.equal(foe.inventory[0], null);
    applyCommand(e, side, 'levelUpAbility', ['raze']);
    assert.ok(applyCommand(e, side, 'castAbility', ['Q']));
  });

test('pose interpolation follows the shortest rotation and snaps teleports', () => {
  const poses = createInterpolator(),
    unit = { x: 0, y: 0, angle: 3.1 };
  poses.receive([[unit]], 100, 100);
  Object.assign(unit, { x: 10, angle: -3.1 });
  poses.receive([[unit]], 130, 130);
  poses.draw(145);
  assert.equal(unit.x, 5);
  assert.ok(Math.abs(unit.angle - Math.PI) < 0.001);
  unit.x = 500;
  poses.receive([[unit]], 160, 160);
  poses.draw(160);
  assert.equal(unit.x, 500);
});

async function client(url) {
  const socket = new WebSocket(url);
  const queue = [];
  socket.on('message', (raw) => {
    queue.push(JSON.parse(raw));
    if (queue.length > 200) queue.shift();
  });
  await once(socket, 'open');
  async function until(type, predicate = () => true) {
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      const i = queue.findIndex((m) => m.type === type && predicate(m));
      if (i >= 0) return queue.splice(0, i + 1).at(-1);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail('Timed out waiting for ' + type);
  }
  const send = (type, fields = {}) => socket.send(JSON.stringify({ type, ...fields }));
  return { socket, until, send, cmd: (name, ...args) => send('cmd', { name, args }) };
}

test('both clients learn all eight talents and receive Feast, visible VFX and building armor', async (t) => {
  const server = createGameServer();
  server.http.listen(0, '127.0.0.1');
  await once(server.http, 'listening');
  t.after(() => server.close());
  const url = 'ws://127.0.0.1:' + server.http.address().port + '/ws';
  const [a, b] = await Promise.all([client(url), client(url)]);
  a.send('create');
  const { code } = await a.until('room');
  b.send('join', { code });
  await b.until('room');
  a.send('prematch', { skip: true });
  a.send('ready');
  b.send('ready');
  await a.until('room', (msg) => msg.skipPrematch && msg.players.every((player) => player.ready));
  a.send('start');
  const sides = await Promise.all([a, b].map(async (socket) => [socket, (await socket.until('snapshot')).state.localSide]));
  const { engine } = server.manager.rooms.get(code).match;
  for (const [socket, side] of sides) {
    const hero = engine.state.entities[side + 'Hero'];
    const rival = side === 'radiant' ? 'dire' : 'radiant';
    const tower = engine.state.entities[rival + 'T1'];
    Object.assign(hero, laneToWorld(0, side === 'radiant' ? -40 : 40), { level: 30, skillPoints: 20, souls: 20 });
    Object.assign(tower, laneToWorld(0, side === 'radiant' ? -450 : 450), { attackRange: 0 });
    engine.issueStopCommand(hero.id);
    for (const branch of ['left', 'right']) for (let i = 0; i < 4; i++) socket.cmd('learnNextTalent', branch);
    socket.cmd('levelUpAbility', 'feast');
    socket.cmd('levelUpAbility', 'presence');
    socket.cmd('castAbility', 'D');
  }
  for (const [socket, side] of sides) {
    const own = (msg) => msg.state.entities.find(({ id }) => id === side + 'Hero');
    const snapshot = await socket.until('snapshot', (msg) => own(msg)?.modifiers.feast
      && msg.state.itemEffects.filter((effect) => effect.id === 'feast').length === 2);
    assert.deepEqual(Object.keys(own(snapshot).talents).sort(), Object.keys(TALENT_VALUES).sort());
    assert.equal(own(snapshot).abilities.feast, 1);
    assert.equal(own(snapshot).souls, 15);
    assert.ok(own(snapshot).modifiers.feast.remaining > 7.5);
    assert.ok(snapshot.state.entities.filter(({ type }) => type === 'tower')
      .every(({ visibleArmorReduction }) => visibleArmorReduction === 4));
  }
});

test('both clients receive the full-price countdown and its immediate reset after a real attack', async (t) => {
  const server = createGameServer();
  server.http.listen(0, '127.0.0.1');
  await once(server.http, 'listening');
  t.after(() => server.close());
  const url = 'ws://127.0.0.1:' + server.http.address().port + '/ws';
  const [a, b] = await Promise.all([client(url), client(url)]);
  a.send('create');
  const { code } = await a.until('room');
  b.send('join', { code });
  await b.until('room');
  a.send('prematch', { skip: true });
  a.send('ready');
  b.send('ready');
  await a.until('room', (msg) => msg.skipPrematch && msg.players.every((player) => player.ready));
  a.send('start');
  const sides = await Promise.all([a, b].map(async (socket) => [socket, (await socket.until('snapshot')).state.localSide]));
  const { engine } = server.manager.rooms.get(code).match;
  const { state } = engine;
  const player = (snapshot, side) => snapshot.state.entities.find(({ id }) => id === side + 'Hero');
  for (const [socket, side] of sides) {
    const hero = state.entities[side + 'Hero'];
    Object.assign(hero, state.couriers[side].base);
    engine.issueStopCommand(hero.id);
    socket.cmd('buyItem', 'iron_branch');
  }
  for (const [socket, side] of sides) {
    await socket.until('snapshot', (msg) => {
      const timer = player(msg, side)?.inventory[0]?.fullSellTimer;
      return timer > 9 && timer < 10;
    });
  }
  state.nextWaveAt = Infinity;
  state.creeps = [];
  state.units = state.units.filter((unit) => unit.type !== 'creep');
  for (const [, side] of sides) {
    const hero = state.entities[side + 'Hero'];
    const across = side === 'radiant' ? -50 : 50;
    Object.assign(hero, laneToWorld(0, across));
    Object.assign(state.entities[side + 'T1'], laneToWorld(side === 'radiant' ? -1100 : 1100, 0));
    engine.issueStopCommand(hero.id);
  }
  for (const [socket, side] of sides) socket.cmd('issueAttackCommand', (side === 'radiant' ? 'dire' : 'radiant') + 'Hero', false);
  for (const [socket, side] of sides) {
    const hit = await socket.until('snapshot', (msg) => player(msg, side)?.inventory[0]?.fullSellTimer === 0);
    assert.ok(player(hit, side).hp < player(hit, side).maxHp);
  }
});

test('two sockets play, reconnect, rematch with swapped sides, and time out', async (t) => {
  const server = createGameServer({ graceMs: 500 });
  server.http.listen(0, '127.0.0.1');
  await once(server.http, 'listening');
  t.after(() => server.close());
  const host = '127.0.0.1:' + server.http.address().port,
    url = 'ws://' + host + '/ws';
  assert.deepEqual(await (await fetch('http://' + host + '/health')).json(), {
    ok: true,
    version: '3.3.0',
  });
  assert.equal(CHANGELOG[0].version, GAME_VERSION);
  const a = await client(url),
    b = await client(url);
  a.send('create');
  const room = await a.until('room');
  assert.match(room.code, /^[A-HJ-NP-Z2-9]{6}$/);
  b.send('join', { code: room.code });
  const guest = await b.until('room');
  a.send('swap');
  await a.until('room', (m) => m.side === 'dire');
  a.send('prematch', { skip: true });
  a.send('start');
  a.send('ready');
  assert.equal(
    (await a.until('room', (m) => m.skipPrematch && m.players.some((p) => p.ready))).playing,
    false,
  );
  b.send('ready');
  await a.until('room', (m) => m.players.every((p) => p.ready));
  a.send('start');
  for (const [c, side] of [
    [a, 'dire'],
    [b, 'radiant'],
  ]) {
    const own = (m) => m.state.entities.find((u) => u.id === side + 'Hero');
    const spawn = own(await c.until('snapshot'));
    c.cmd('buyItem', 'iron_branch');
    c.cmd('issueMoveCommand', 1200, 1200, false);
    await c.until(
      'snapshot',
      (m) => own(m).inventory[0]?.id === 'iron_branch' && Math.abs(own(m).x - spawn.x) > 1,
    );
    c.cmd('levelUpAbility', 'raze');
    c.cmd('castAbility', 'Q');
    await c.until('snapshot', (m) => Boolean(own(m).casting));
  }
  a.cmd('pause');
  await b.until('snapshot', (m) => m.pauseBy === 'Игрок 1');
  b.cmd('pause');
  await a.until('snapshot', (m) => !m.pauseBy);
  b.socket.terminate();
  await a.until('snapshot', (m) => m.pauseBy.includes('Переподключение'));
  const back = await client(url);
  back.send('resume', { token: guest.token });
  await back.until('snapshot', (m) => !m.pauseBy);
  const internal = server.manager.rooms.get(room.code);
  internal.match.engine.state.score.dire = 2;
  await back.until('snapshot', (m) => m.state.matchResult?.winner === 'dire');
  a.send('rematch', { swap: true });
  await back.until('room', (m) => m.players.some((p) => p.rematch));
  back.send('rematch', { swap: true });
  await back.until('start', (m) => m.side === 'dire');
  await back.until('snapshot', (m) => !m.state.matchResult && m.state.score.dire === 0);
  back.socket.terminate();
  await a.until(
    'snapshot',
    (m) => m.state.matchResult?.reason === 'disconnect' && m.state.matchResult.winner === 'radiant',
  );
});
