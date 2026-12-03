import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import test from 'node:test';
import { WebSocket } from 'ws';
import { createGameServer } from '../server/index.js';
import { laneToWorld } from '../src/engine/map.js';

async function open(url, t) {
  const socket = new WebSocket(url);
  const messages = [];
  socket.on('message', (raw) => messages.push(JSON.parse(raw)));
  t.after(() => socket.terminate());
  await once(socket, 'open');
  return {
    messages,
    send(type, fields = {}) { socket.send(JSON.stringify({ type, ...fields })); },
    async wait(type, predicate = () => true) {
      for (let i = 0; i < 250; i++) {
        const found = messages.find((msg) => msg.type === type && predicate(msg));
        if (found) return found;
        await sleep(12);
      }
      assert.fail(`Missing ${type} packet`);
    },
  };
}

test('real sockets receive clipped spells and a fresh match, and leave frees the old session', async (t) => {
  const server = createGameServer({ graceMs: 120, loadTimeoutMs: 1000 });
  server.http.listen(0, '127.0.0.1');
  await once(server.http, 'listening');
  t.after(() => server.close());
  const url = `ws://127.0.0.1:${server.http.address().port}/ws`;
  const a = await open(url, t), b = await open(url, t);
  a.send('create', { name: 'Radiant', mirrorOnly: false });
  const { code } = await a.wait('room');
  b.send('join', { code, name: 'Dire' });
  await b.wait('room');
  a.send('prematch', { skip: true });
  await b.wait('room', (msg) => msg.skipPrematch);
  a.send('ready', { ready: true, heroId: 'shadow_fiend' });
  b.send('ready', { ready: true, heroId: 'pudge' });
  const [{ matchId, side }] = await Promise.all([a.wait('start'), b.wait('start')]);
  assert.equal(side, 'radiant');
  for (const client of [a, b]) client.send('loaded', { matchId });
  await a.wait('live');

  const room = server.manager.rooms.get(code), match = room.match, { state } = match.engine;
  const { radiantHero: radiant, direHero: dire } = state.entities;
  state.nextWaveAt = Infinity;
  state.trees = [];
  for (const unit of state.units) if (unit.team === 'radiant') unit.visionRadius = 0;
  Object.assign(radiant, laneToWorld(0), { visionRadius: 145 });
  Object.assign(dire, laneToWorld(0, 260), { mana: dire.maxMana });
  dire.abilities.meat_hook = 1;
  dire.inventory[0] = { id: 'bottle', cooldown: 0 };
  const fromTick = match.serverTick;
  b.send('cmd', { matchId, name: 'issueHookCommand', args: [radiant.x, radiant.y] });
  const visible = await a.wait('snapshot', (msg) => msg.matchId === matchId && msg.serverTick > fromTick
    && msg.state.hooks.some(({ tipVisible }) => tipVisible));
  assert.equal(visible.state.entities.some(({ id }) => id === dire.id), false);
  assert.equal(visible.state.hooks[0].casterId, null);
  assert.equal(visible.state.hooks[0].handVisible, false);
  assert.ok(visible.state.hooks[0].segments.length);
  assert.equal(JSON.stringify(visible.state).includes('"id":"bottle"'), false);
  const owner = await b.wait('snapshot', (msg) => msg.state.hooks.some(({ casterId }) => casterId === dire.id));
  assert.equal(owner.state.hooks[0].originX, dire.x);
  assert.ok(owner.state.entities.find(({ id }) => id === dire.id).inventory[0]);

  state.score.radiant = 2;
  await a.wait('snapshot', (msg) => msg.state.matchResult);
  assert.equal(match.timer, null);
  a.send('rematch');
  b.send('rematch');
  const next = await b.wait('start', (msg) => msg.matchId !== matchId);
  assert.equal(room.match.knownRunes.radiant.size, 0);
  for (const client of [a, b]) client.send('loaded', { matchId: next.matchId });
  await a.wait('live', (msg) => msg.matchId === next.matchId);
  const replacement = room.match;
  b.send('cmd', { matchId, name: 'levelUpAbility', args: ['meat_hook'] });
  b.send('ping', { time: 1 });
  await b.wait('pong', (msg) => msg.time === 1);
  assert.equal(replacement.engine.state.entities.direHero.abilities.meat_hook, 0);
  b.send('leave');
  await a.wait('snapshot', (msg) => msg.matchId === next.matchId && msg.state.matchResult?.reason === 'disconnect');
  assert.equal(replacement.timer, null);
  assert.equal(replacement.loadTimer, null);
  assert.equal(room.match, null);
  const c = await open(url, t);
  c.send('join', { code, name: 'Next guest' });
  await c.wait('room', (msg) => msg.players.length === 2);
  c.send('leave');
  a.send('leave');
  for (let i = 0; i < 30 && server.manager.rooms.has(code); i++) await sleep(10);
  assert.equal(server.manager.rooms.has(code), false);
});
