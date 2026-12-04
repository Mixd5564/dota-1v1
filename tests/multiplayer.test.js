import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { WebSocket } from 'ws';
import { createEngine } from '../src/engine/engine.js';
import { laneToWorld } from '../src/engine/map.js';
import { AGHANIM, GAME_VERSION } from '../src/engine/config.js';
import { CHANGELOG } from '../src/ui/changelogData.js';
import { getSoulLimit, TALENT_VALUES } from '../src/engine/talents.js';
import { getMoveSpeed } from '../src/engine/modifiers.js';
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
    const hiddenDetectors = e.state.trueSightIds[side].map((id) => e.state.entities[id]);
    for (const detector of hiddenDetectors) detector.trueSight = 0;
    const shown = fogFilter(e.state, side);
    for (const u of [foe, courier, creep]) assert.ok(shown.entities.some((v) => v.id === u.id));
    assert.equal(shown.wards.length, 0);
    const sentry = { ...ward, team: side, sentry: true, visionUntil: 12 };
    e.state.wards.push(sentry);
    assert.deepEqual(fogFilter(e.state, side).wards, [ward, sentry]);
    for (const detector of hiddenDetectors) detector.trueSight = detector.type === 'fountain' ? 1200 : 700;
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
  async function until(type, predicate = () => true, timeout = 4000) {
    const deadline = Date.now() + timeout;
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

async function openMatch(...players) {
  return Promise.all(players.map(async (player) => {
    const start = await player.until('start');
    player.send('loaded', { matchId: start.matchId });
    await player.until('live', (msg) => msg.matchId === start.matchId);
    return start;
  }));
}

test('both WebSocket clients receive authoritative Aghanim upgrades, return waves, healing and slows', async (t) => {
  const server = createGameServer();
  server.http.listen(0, '127.0.0.1');
  await once(server.http, 'listening');
  t.after(() => server.close());
  const url = 'ws://127.0.0.1:' + server.http.address().port + '/ws';
  const [host, guest] = await Promise.all([client(url), client(url)]);
  const { scepter, shard } = AGHANIM;
  const find = (snapshot, team) => snapshot.state.entities.find(({ id }) => id === team + 'Hero');
  const both = (predicate, timeout) => Promise.all([host, guest].map((player) =>
    player.until('snapshot', predicate, timeout)));
  host.send('create');
  const { code } = await host.until('room');
  guest.send('join', { code });
  await guest.until('room');
  host.send('prematch', { skip: true });
  await guest.until('room', (msg) => msg.skipPrematch);
  host.send('ready');
  guest.send('ready');
  await host.until('room', (msg) => msg.players.every(({ ready }) => ready));
  await openMatch(host, guest);
  await both();
  const game = server.manager.rooms.get(code).match.engine;
  const { entities } = game.state;
  const sides = [[host, 'radiant', 'dire', -1], [guest, 'dire', 'radiant', 1]];
  for (const [player, team] of sides) {
    entities[team + 'Hero'].gold = 6000;
    player.cmd('buyItem', scepter.id);
    player.cmd('buyItem', shard.id);
  }
  await Promise.all(sides.map(([player, team]) => player.until('snapshot', (msg) => find(msg, team).hasAghsShard)));
  for (const [player, team, enemyTeam, sign] of sides) {
    const hero = entities[team + 'Hero'], enemy = entities[enemyTeam + 'Hero'];
    const setup = (separation) => {
      for (const [unit, across] of [[hero, 0], [enemy, -sign * separation]]) {
        unit.modifiers = {};
        Object.assign(unit, laneToWorld(0, across), { hp: 300, hpRegen: 0, mana: unit.maxMana, souls: 1 });
        game.issueStopCommand(unit.id);
      }
      hero.angle = team === 'radiant' ? Math.PI / 4 : -3 * Math.PI / 4;
      hero.abilities.raze = hero.abilities.requiem = 1;
    };
    setup(105);
    player.cmd('castAbility', 'Q');
    const snapshots = await both((msg) => find(msg, enemyTeam)?.modifiers.razeStack?.stacks === 1);
    for (const msg of snapshots) {
      const caster = find(msg, team), target = find(msg, enemyTeam);
      assert.equal(caster.hasAghsShard, true);
      assert.equal(getSoulLimit(caster), 25);
      assert.ok(caster.abilityCooldowns.Q > 7.8 && caster.abilityCooldowns.Q <= 8);
      assert.equal(target.modifiers.razeStack.slow, .12);
      assert.equal(getMoveSpeed(target), target.moveSpeed * .88);
    }

    setup(220);
    player.cmd('castAbility', 'R');
    await both((msg) => msg.state.soulWaves.some(({ returning }) => returning), 8000);
    const [wave] = game.state.soulWaves.filter(({ returning }) => returning);
    assert.ok(wave);
    const origin = { x: wave.originX, y: wave.originY };
    Object.assign(hero, laneToWorld(0, sign * 26));
    game.issueStopCommand(hero.id);
    enemy.modifiers = {};
    Object.assign(enemy, { x: wave.x + Math.cos(wave.angle) * 112, y: wave.y + Math.sin(wave.angle) * 112 });
    game.issueStopCommand(enemy.id);
    const returns = await both((msg) => msg.state.itemEffects.some(({ id, team: effectTeam }) =>
      id === 'requiem_heal' && effectTeam === team));
    for (const msg of returns) {
      assert.ok(find(msg, team).hp > 300);
      assert.ok(find(msg, team).abilityCooldowns.R < 60 && find(msg, team).abilityCooldowns.R > 56);
      assert.ok(find(msg, enemyTeam).hp < 230);
      assert.ok(find(msg, enemyTeam).fearRemaining > 0);
      assert.equal(find(msg, enemyTeam).fearTotal, .7);
    }
    const collapses = await both((msg) => msg.state.itemEffects.some(({ id, team: effectTeam }) =>
      id === 'requiem_collapse' && effectTeam === team));
    for (const msg of collapses) {
      const effect = msg.state.itemEffects.find(({ id, team: side }) => id === 'requiem_collapse' && side === team);
      assert.deepEqual({ x: effect.x, y: effect.y }, origin);
    }
  }
});

test('both clients get the host’s win condition, synchronized objectives and the same result after rematch', async (t) => {
  const server = createGameServer();
  server.http.listen(0, '127.0.0.1');
  await once(server.http, 'listening');
  t.after(() => server.close());
  const url = 'ws://127.0.0.1:' + server.http.address().port + '/ws';
  const find = (snapshot, id) => snapshot.state.entities.find((unit) => unit.id === id);
  for (const [winCondition, kills, wrongTarget, target, reason] of [
    ['classic', 1, 'Ancient', 'T1', 'tower'],
    ['ancient', 7, 'T1', 'Ancient', 'ancient'],
    ['tower', 7, 'Ancient', 'T1', 'tower'],
    ['blitz', 0, 'Ancient', null, 'kills'],
  ]) {
    const [host, guest] = await Promise.all([client(url), client(url)]);
    try {
      host.send('create', { winCondition: winCondition === 'classic' ? 'blitz' : 'classic' });
      const { code } = await host.until('room');
      guest.send('join', { code });
      await guest.until('room');
      host.send('prematch', { skip: true });
      host.send('winCondition', { value: winCondition });
      for (const player of [host, guest]) await player.until('room', (msg) => msg.winCondition === winCondition);
      guest.send('winCondition', { value: 'blitz' });
      for (const player of [host, guest]) player.send('ready');
      const lobby = await host.until('room', (msg) => msg.players.every((player) => player.ready));
      assert.equal(lobby.winCondition, winCondition);
      await openMatch(host, guest);
      for (const player of [host, guest]) {
        const opening = await player.until('snapshot');
        assert.equal(opening.state.winCondition, winCondition);
        const { localSide } = opening.state;
        const structures = opening.state.entities.filter(({ structure }) => structure);
        assert.equal(structures.length, 9);
        assert.ok(structures.every(({ team }) => team === localSide));
        const tower = find(opening, localSide + 'T2');
        assert.ok(tower.invulnerable && tower.backdoorActive);
      }

      const { state, issueStopCommand } = server.manager.rooms.get(code).match.engine;
      state.score.radiant = kills;
      state.entities['dire' + wrongTarget].hp = 0;
      for (const player of [host, guest]) {
        const rejected = await player.until('snapshot', (msg) => !find(msg, 'dire' + wrongTarget)?.alive);
        assert.equal(rejected.state.matchResult, null);
      }
      if (winCondition === 'ancient') {
        const creep = state.creeps.find((unit) => unit.team === 'radiant');
        Object.assign(creep, laneToWorld(1200), { moveSpeed: 0 });
        for (const [along, side] of [[2880, 'radiant'], [-2880, 'dire']]) {
          const hero = state.entities[side + 'Hero'];
          Object.assign(hero, laneToWorld(along), { hp: 3000, maxHp: 3000 });
          issueStopCommand(hero.id);
        }
        for (const [player, hostileSource] of [[host, 'direFountain'], [guest, 'radiantFountain']]) {
          const breach = await player.until('snapshot', (msg) => msg.state.projectiles.some((shot) =>
            shot.kind === 'fountain' && shot.attackerId === hostileSource));
          assert.equal(find(breach, 'direT2').invulnerable, false);
          assert.equal(find(breach, 'direT2').backdoorActive, false);
        }
      }
      if (target) state.entities['dire' + target].hp = 0;
      else state.score.radiant++;
      for (const player of [host, guest]) {
        const result = await player.until('snapshot', (msg) => msg.state.matchResult);
        assert.equal(result.state.matchResult.winner, 'radiant');
        assert.equal(result.state.matchResult.reason, reason);
        assert.equal(result.state.winCondition, winCondition);
      }
      for (const player of [host, guest]) player.send('rematch', { swap: true });
      await openMatch(host, guest);
      await Promise.all([host, guest].map((player) => player.until('snapshot', (msg) => !msg.state.matchResult)));
      const rematch = server.manager.rooms.get(code).match.engine.state;
      assert.equal(rematch.winCondition, winCondition);
      assert.ok(rematch.map.structures.every(({ id }) => rematch.entities[id].alive));
    } finally {
      host.socket.terminate();
      guest.socket.terminate();
    }
  }
});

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
  await openMatch(a, b);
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
    assert.ok(snapshot.state.entities.filter(({ structure }) => structure === 'T1')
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
  await openMatch(a, b);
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
  const { ok, version } = await (await fetch('http://' + host + '/health')).json();
  assert.deepEqual({ ok, version }, { ok: true, version: GAME_VERSION });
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
  await openMatch(a, b);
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
  const [, next] = await openMatch(a, back);
  assert.equal(next.side, 'dire');
  await back.until('snapshot', (m) => !m.state.matchResult && m.state.score.dire === 0);
  back.socket.terminate();
  await a.until(
    'snapshot',
    (m) => m.state.matchResult?.reason === 'disconnect' && m.state.matchResult.winner === 'radiant',
  );
});
