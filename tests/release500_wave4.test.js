import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import WebSocket from 'ws';
import { createGameServer } from '../server/index.js';
import { createLaneMatch } from './laneMatch.js';

async function connect(url, t) {
  const socket = new WebSocket(url);
  t.after(() => socket.terminate());
  const packets = [];
  socket.on('message', (raw) => packets.push(JSON.parse(raw)));
  await once(socket, 'open');
  return {
    socket, packets,
    send(type, data) { socket.send(JSON.stringify({ type, ...data })); },
    async receive(type) {
      for (let i = 0; i < 100; i++) {
        const index = packets.findIndex((msg) => msg.type === type);
        if (index >= 0) return packets.splice(index, 1)[0];
        await wait(10);
      }
      assert.fail(`Missing ${type}`);
    },
  };
}

test('real WebSocket rejects malformed payloads, unavailable heroes and command floods', async (t) => {
  const server = createGameServer();
  server.http.listen(0, '127.0.0.1');
  await once(server.http, 'listening');
  t.after(() => server.close());
  const url = `ws://127.0.0.1:${server.http.address().port}/ws`;
  const a = await connect(url, t);
  a.socket.send('{ invalid JSON');
  a.socket.send('null');
  a.socket.send('[]');
  a.socket.send(Buffer.from('{"type":"create"}'));
  a.send('create', { winCondition: { toString: 1, valueOf: 2 }, mirrorOnly: false });
  const room = await a.receive('room');
  assert.equal(room.winCondition, 'classic');
  for (const heroId of ['queen_of_pain', 'invalid', { toString: 1 }]) {
    a.send('ready', { heroId, ready: true });
    assert.match((await a.receive('error')).message, /герой недоступен/);
  }
  const b = await connect(url, t);
  b.send('join', { code: room.code });
  await b.receive('room');
  a.send('ready', { heroId: 'shadow_fiend', ready: true });
  b.send('ready', { heroId: 'pudge', ready: true });
  const { matchId } = await a.receive('start');
  for (const c of [a, b]) c.send('loaded', { matchId });
  await a.receive('live');
  const hero = server.manager.rooms.get(room.code).match.engine.state.hero;
  const target = [hero.targetX, hero.targetY];
  for (const args of [['1000', '1000', false], [NaN, 1000, false], [null, 1000, false], []]) {
    a.send('cmd', { matchId, name: 'issueMoveCommand', args });
  }
  a.socket.send(`{"type":"cmd","matchId":"${matchId}","name":"issueMoveCommand","args":[1e999,1000,false]}`);
  a.send('cmd', { matchId, name: { toString: 1 }, args: [] });
  a.send('ping', { time: 1 });
  assert.equal((await a.receive('pong')).time, 1);
  assert.deepEqual([hero.targetX, hero.targetY], target);
  for (let i = 0; i < 140; i++) a.send('ping', { time: i + 2 });
  await wait(120);
  const pongCount = a.packets.filter(({ type }) => type === 'pong').length;
  assert.ok(pongCount > 0 && pongCount <= 90, pongCount);
  b.send('ping', { time: 123 });
  assert.equal((await b.receive('pong')).time, 123);
  const oversized = await connect(url, t);
  const closed = once(oversized.socket, 'close');
  oversized.socket.send('a'.repeat(2049));
  assert.equal((await closed)[0], 1009);
  const health = await fetch(url.replace('ws:', 'http:').replace('/ws', '/health'));
  assert.equal(health.status, 200);
});

function lethal(state, attacker, target) {
  state.projectiles.push({ attackerId: attacker.id, targetId: target.id, x: target.x, y: target.y,
    team: attacker.team, speed: 750, damage: 10000 });
}

test('mutual death in one step is counted and the next kill ends classic 1v1', () => {
  const engine = createLaneMatch({ botEnabled: false });
  const { state } = engine;
  const { radiantHero, direHero } = state.entities;
  lethal(state, radiantHero, direHero);
  lethal(state, direHero, radiantHero);
  engine.update(.01);
  assert.deepEqual(state.score, { radiant: 1, dire: 1 });
  assert.equal(radiantHero.alive, false);
  assert.equal(direHero.alive, false);
  assert.equal(state.matchResult, null);
  engine.update(5);
  lethal(state, radiantHero, direHero);
  engine.update(.01);
  assert.equal(state.matchResult.winner, 'radiant');
  assert.equal(state.matchResult.reason, 'kills');
});

test('the Ancient objective ends the match for either side', () => {
  for (const [loser, winner] of [['radiant', 'dire'], ['dire', 'radiant']]) {
    const engine = createLaneMatch({ botEnabled: false, winCondition: 'ancient' });
    engine.state.entities[loser + 'Ancient'].hp = 0;
    engine.update(.01);
    assert.equal(engine.state.matchResult.winner, winner);
    assert.equal(engine.state.matchResult.reason, 'ancient');
  }
});

test('zero aim, invalid timing and a deleted projectile target keep the simulation finite', () => {
  const engine = createLaneMatch({ radiantHeroId: 'pudge', botEnabled: false, mode: 'sandbox' });
  const { hero, entities } = engine.state;
  hero.abilities.meat_hook = 1;
  const angle = hero.angle;
  assert.equal(engine.issueHookCommand(hero.id, NaN, hero.y), false);
  assert.equal(engine.issueHookCommand(hero.id, hero.x, hero.y), true);
  assert.equal(engine.state.hooks[0].angle, angle);
  const time = engine.state.matchTime;
  engine.update(Infinity);
  engine.update(NaN);
  assert.equal(engine.state.matchTime, time);
  const ward = { id: 'temporary-ward', type: 'ward', alive: true, x: hero.x, y: hero.y, radius: 17 };
  entities[ward.id] = ward;
  lethal(engine.state, hero, ward);
  delete entities[ward.id];
  engine.update(.01);
  assert.equal(engine.state.projectiles.some(({ targetId }) => targetId === ward.id), false);
  assert.ok([hero.x, hero.y, hero.hp, hero.mana, engine.state.hooks[0].distance].every(Number.isFinite));
});

test('a stale targeted-item command cannot consume the replacement item', () => {
  const engine = createLaneMatch({ botEnabled: false });
  const { hero } = engine.state;
  const mango = { id: 'mango', charges: 1, cooldown: 0 };
  hero.inventory[0] = mango;
  hero.mana = 1;
  assert.equal(engine.issueCycloneCommand(0, hero.id), false);
  assert.equal(engine.issueGrenadeCommand(0, hero.x, hero.y), false);
  assert.equal(hero.inventory[0], mango);
  assert.equal(mango.charges, 1);
  assert.equal(hero.mana, 1);
  assert.deepEqual(engine.consumeSoundEvents(), []);
});
