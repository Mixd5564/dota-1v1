import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { createSoundManager } from '../src/audio/soundManager.js';
import { SAMPLE_PATHS } from '../src/audio/samples.js';
import { createLaneMatch } from './laneMatch.js';
import { laneToWorld } from '../src/engine/map.js';
import { createSettingsStore, SETTINGS_KEY } from '../src/settings/settingsStore.js';

function game() {
  return createLaneMatch({ botEnabled: false, random: () => 0.9 });
}

function impact(engine, attacker, target, isMiss = false) {
  engine.state.projectiles.push({
    attackerId: attacker.id, targetId: target.id, x: target.x, y: target.y,
    team: attacker.team, speed: 800, damage: 5000, isMiss,
  });
  engine.update(0.01);
}

const ids = (engine) => engine.consumeSoundEvents().map(({ id }) => id);

test('hero attacks emit launch, hit and miss along with last hit, deny and level-up sounds', () => {
  const engine = game();
  const { state } = engine;
  const { hero } = state;
  engine.update(1);
  Object.assign(hero, laneToWorld(0), { xp: 230 });
  engine.issueStopCommand();
  const enemy = state.entities['dire-1-0'];
  Object.assign(enemy, laneToWorld(85), { hp: 20 });
  engine.issueAttackCommand(enemy.id);
  engine.update(0.7);
  const lastHit = ids(engine);
  for (const id of ['attack_launch', 'attack_hit', 'gold', 'level_up']) assert.ok(lastHit.includes(id), id);
  assert.deepEqual(engine.consumeSoundEvents(), []);

  const ally = state.entities['radiant-1-0'];
  Object.assign(ally, laneToWorld(-65), { hp: 20 });
  impact(engine, hero, ally, true);
  assert.deepEqual(ids(engine), ['miss']);
  assert.equal(ally.alive, true);
  impact(engine, hero, ally);
  assert.deepEqual(ids(engine), ['attack_hit', 'deny']);
});

test('ability casts, releases and failed attempts each emit the right events', () => {
  const engine = game();
  const { hero } = engine.state;
  assert.equal(engine.castAbility(hero.id, 'Q'), false);
  assert.deepEqual(ids(engine), ['error']);
  assert.equal(engine.levelUpAbility(hero.id, 'raze'), true);
  assert.equal(engine.castAbility(hero.id, 'Q'), true);
  assert.deepEqual(ids(engine), ['ability_level', 'raze_cast']);
  engine.update(0.55);
  assert.deepEqual(ids(engine), ['raze_hit']);
  assert.equal(engine.castAbility(hero.id, 'Q'), false);
  assert.deepEqual(ids(engine), ['error']);
  Object.assign(hero, { level: 6, skillPoints: 1, mana: hero.maxMana });
  assert.equal(engine.levelUpAbility(hero.id, 'requiem'), true);
  assert.equal(engine.castAbility(hero.id, 'R'), true);
  assert.deepEqual(ids(engine), ['ability_level', 'requiem_cast']);
  engine.update(1.68);
  assert.deepEqual(ids(engine), ['requiem_release']);
});

test('the shop, consumables, rune storage and ward placement emit their own sound events', () => {
  const engine = createLaneMatch({ botEnabled: false, mode: 'sandbox' });
  const { state } = engine;
  const { hero } = state;
  assert.equal(engine.buyItem(hero.id, 'bottle'), false);
  assert.deepEqual(ids(engine), ['error']);
  hero.gold = 1000;
  assert.equal(engine.buyItem(hero.id, 'bottle'), true);
  assert.equal(engine.buyItem(hero.id, 'tango'), true);
  assert.equal(engine.buyItem(hero.id, 'observer_ward'), true);
  assert.equal(engine.useItem(hero.id, 0), true);
  assert.equal(engine.useItem(hero.id, 1), 'treeTarget');
  const tree = state.trees.find((candidate) => candidate.biome === 'radiant');
  Object.assign(hero, { x: tree.x + 45, y: tree.y });
  assert.equal(engine.issueTangoCommand(1, tree.id), true);
  assert.equal(engine.useItem(hero.id, 2), 'wardPlacement');
  assert.equal(engine.issueWardCommand(2, hero.x, hero.y), true);
  assert.equal(engine.sellItem(hero.id, 1), true);
  assert.deepEqual(ids(engine), ['buy', 'buy', 'buy', 'bottle', 'tree_cut', 'ward_place', 'sell']);

  const rune = { ...state.map.runeSpots[0], type: 'dd', id: 'stored-power' };
  state.runes[0] = rune;
  Object.assign(hero, { x: rune.x, y: rune.y });
  engine.issueRuneCommand(rune.id);
  assert.equal(hero.inventory[0].storedRune, 'dd');
  assert.equal(engine.useItem(hero.id, 0), true);
  assert.deepEqual(ids(engine), ['rune_pickup', 'rune_pickup']);
});

test('enemy events respect fog at emission and kill and match outcomes are global', () => {
  const engine = game();
  const { state } = engine;
  const { hero, entities: { direHero } } = state;
  Object.assign(hero, laneToWorld(0));
  Object.assign(direHero, laneToWorld(180));
  engine.issueStopCommand();
  engine.levelUpAbility(direHero.id, 'raze');
  engine.castAbility(direHero.id, 'Q');
  engine.issueStopCommand(direHero.id);
  Object.assign(direHero, laneToWorld(100));
  engine.castAbility(direHero.id, 'Q');
  engine.levelUpAbility(hero.id, 'raze');
  engine.castAbility(hero.id, 'Q');
  const audible = engine.consumeSoundEvents().filter(({ id }) => id === 'raze_cast');
  assert.deepEqual(audible.map(({ team, audibleForRadiant }) => [team, audibleForRadiant]),
    [['dire', false], ['dire', true], ['radiant', true]]);
  assert.equal(audible[0].unitId, direHero.id);

  state.score.radiant = 1;
  impact(engine, hero, direHero);
  const final = engine.consumeSoundEvents();
  assert.deepEqual(final.map(({ id }) => id), ['attack_hit', 'kill', 'victory']);
  assert.ok(final.slice(1).every(({ global, audibleForRadiant }) => global && audibleForRadiant));
  engine.update(1);
  assert.deepEqual(ids(engine), []);

  engine.resetMatch();
  state.entities.radiantT1.hp = 0;
  engine.update(0.01);
  assert.deepEqual(state.soundEvents.map(({ id }) => id), ['tower_destroyed', 'defeat']);
  assert.ok(state.soundEvents.every(({ audibleForRadiant }) => audibleForRadiant));
  engine.resetMatch();
  assert.deepEqual(ids(engine), []);
});

test('volume and mute settings are clamped, persisted and reset', () => {
  let raw = JSON.stringify({ masterVolume: 110, soundEnabled: false });
  const storage = {
    getItem(key) { assert.equal(key, SETTINGS_KEY); return raw; },
    setItem(key, value) { assert.equal(key, SETTINGS_KEY); raw = value; },
  };
  const store = createSettingsStore(storage);
  assert.equal(store.getSettings().masterVolume, 100);
  assert.equal(store.getSettings().soundEnabled, false);
  store.setOption('masterVolume', -12);
  assert.equal(createSettingsStore(storage).getSettings().masterVolume, 0);
  store.setOption('masterVolume', 63);
  assert.equal(createSettingsStore(storage).getSettings().masterVolume, 65);
  store.resetToDefaults();
  assert.equal(createSettingsStore(storage).getSettings().masterVolume, 70);
  assert.equal(createSettingsStore(storage).getSettings().soundEnabled, true);
});

function mockContext() {
  const gainValues = [];
  const starts = [];
  const stopped = [];
  const context = {
    state: 'suspended', currentTime: 0, destination: {},
    createGain: () => ({ connect() {}, gain: { setTargetAtTime(value) { gainValues.push(value); } } }),
    async resume() { this.state = 'running'; },
    async decodeAudioData(bytes) { return { bytes }; },
    createBufferSource() {
      return {
        playbackRate: {}, connect() {},
        start() { starts.push(this); },
        stop() { stopped.push(this); },
      };
    },
  };
  return { context, gainValues, starts, stopped };
}

test('the player is safe without Web Audio and lazily caches missing samples with throttling', async () => {
  const absent = createSoundManager({ createContext: () => null });
  assert.equal(await absent.unlock(), false);
  assert.equal(await absent.play('gold'), false);

  const { context, gainValues } = mockContext();
  let time = 0;
  let initialized = 0;
  const urls = [];
  const voices = [];
  const manager = createSoundManager({
    createContext: () => { initialized++; return context; },
    fetchSound: async (url) => { urls.push(url); return { ok: false }; },
    now: () => time, random: () => 1,
    synthesize: (_, __, id, rate) => voices.push([id, rate]),
  });
  assert.equal(await manager.play('gold'), false);
  assert.equal(initialized, 0);
  assert.equal(await manager.unlock(), true);
  assert.equal(initialized, 1);
  assert.equal(await manager.play('gold'), true);
  time = 49;
  assert.equal(await manager.play('gold'), false);
  time = 50;
  assert.equal(await manager.play('gold'), true);
  assert.deepEqual(voices, [['gold', 1.04], ['gold', 1.04]]);
  assert.deepEqual(urls, ['/assets/sounds/ui/coins.wav']);
  manager.setOptions({ soundEnabled: false, masterVolume: 70 });
  assert.equal(await manager.play('ruin'), false);
  manager.setOptions({ soundEnabled: true, masterVolume: 0 });
  assert.equal(await manager.play('rune_pickup'), false);
  assert.deepEqual(gainValues, [0.7, 0, 0]);
  assert.equal(urls.length, 1);
});

test('a late WAV is cached once without replaying the cue after mute', async () => {
  const { context, starts, stopped } = mockContext();
  let reply;
  let requests = 0;
  const sample = new ArrayBuffer(5);
  const fallback = [];
  const manager = createSoundManager({
    createContext: () => context,
    fetchSound: () => { requests++; return new Promise((resolve) => { reply = resolve; }); },
    synthesize: (_, __, id) => fallback.push(id),
  });
  await manager.unlock();
  manager.playEvents([{ id: 'gold', audibleForRadiant: false }]);
  assert.equal(requests, 0);
  assert.equal(await manager.play('buy'), true);
  assert.deepEqual(fallback, ['buy']);
  manager.setOptions({ soundEnabled: false, masterVolume: 70 });
  reply({ ok: true, arrayBuffer: async () => sample });
  await new Promise(setImmediate);
  assert.equal(starts.length, 0);
  manager.setOptions({ soundEnabled: true, masterVolume: 70 });
  assert.equal(await manager.play('buy'), true);
  assert.deepEqual(fallback, ['buy']);
  assert.equal(starts[0].buffer.bytes, sample);
  assert.equal(requests, 1);
  manager.reset();
  assert.deepEqual(stopped, starts);
});

test('channels stop on interruption, fog, death and reset without replaying pending samples', async () => {
  const { context, starts, stopped } = mockContext();
  const played = [];
  let reply;
  const manager = createSoundManager({
    createContext: () => context,
    fetchSound: (url) => url.endsWith('portal_loop.wav')
      ? new Promise((resolve) => { reply = resolve; }) : Promise.resolve({ ok: false }),
    synthesize: (_, output, id) => {
      played.push({ output, id });
      return () => {};
    },
  });
  await manager.unlock();
  const hero = { alive: true, casting: { slot: 'R' }, modifiers: {} };
  const entities = { radiantHero: hero };
  const cue = { id: 'requiem_cast', unitId: 'radiantHero', audibleForRadiant: true };
  manager.playEvents([cue], entities);
  manager.playEvents([cue], entities);
  assert.equal(played.length, 1);
  hero.casting = null;
  manager.playEvents([], entities);
  assert.equal(played[0].output.gain.value, 0);

  hero.tpChannel = { remaining: 2 };
  manager.playEvents([{ ...cue, id: 'tp_channel' }], entities);
  hero.tpChannel = null;
  manager.playEvents([], entities);
  reply({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) });
  await new Promise(setImmediate);
  assert.equal(starts.length, 0);

  hero.tpChannel = { remaining: 2 };
  manager.playEvents([], entities);
  assert.equal(starts.length, 1);
  assert.equal(starts[0].loop, true);
  manager.playEvents([], entities, () => false);
  assert.deepEqual(stopped, starts);
  manager.playEvents([], entities);
  hero.alive = false;
  manager.playEvents([], entities);
  assert.deepEqual(stopped, starts);
  hero.alive = true;
  manager.playEvents([], entities);
  manager.reset();
  assert.deepEqual(stopped, starts);
});

test('all 39 case-sensitive WAV paths are covered and decoded during a mixed VS preload', async () => {
  const root = new URL('../public/assets/sounds/', import.meta.url);
  const paths = (await readdir(root, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath.split(/[\\/]/).at(-1)}/${entry.name}`).sort();
  assert.equal(SAMPLE_PATHS.length, 39);
  assert.deepEqual(SAMPLE_PATHS, paths);
  for (const path of paths) {
    const bytes = await readFile(new URL(path, root));
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
    assert.equal(bytes.toString('ascii', 8, 12), 'WAVE');
  }
  const { context, starts, stopped } = mockContext();
  const requested = [];
  const manager = createSoundManager({ createContext: () => context, fetchSound: async (url) => {
    const path = url.replace('/assets/sounds/', '');
    requested.push(path);
    return { ok: true, arrayBuffer: async () => path };
  } });
  await manager.unlock();
  manager.preload(['shadow_fiend']);
  manager.preload(['shadow_fiend', 'pudge']);
  await new Promise(setImmediate);
  assert.deepEqual(requested.sort(), paths);
  for (let i = 0; i < 4; i++) {
    manager.playEvents([{ id: 'dismember_tick', unitId: 'radiantHero', audibleForRadiant: true }], {
      radiantHero: { alive: true, casting: { kind: 'dismember', targetId: 'direHero' } },
      direHero: { alive: true },
    });
  }
  assert.deepEqual(starts.map(({ buffer }) => buffer.bytes), [1, 2, 3, 1].flatMap((i) =>
    [`pudge/dismember_swing${i}.wav`, `pudge/dismember_blood${i}.wav`]));
  const entities = { radiantHero: { alive: true }, direHero: { alive: true } };
  manager.playEvents([{ id: 'dismember_tick', unitId: 'radiantHero', targetId: 'direHero',
    audibleForRadiant: true, finished: true }], entities);
  assert.equal(starts.length, 10);
  manager.playEvents([], entities, (unit) => unit !== entities.direHero);
  assert.deepEqual(stopped, starts);
});

test('Quickbuy signals a step once when it first becomes affordable and confirms the purchase', () => {
  const engine = game();
  const { hero } = engine.state;
  hero.gold = 0;
  assert.equal(engine.pinQuickbuy('boots'), true);
  engine.update(.01);
  assert.ok(!ids(engine).includes('quickbuy_available'));
  hero.gold = 500;
  for (const count of [1, 0, 0]) {
    engine.update(.01);
    assert.equal(ids(engine).filter((id) => id === 'quickbuy_available').length, count);
  }
  hero.gold = 0;
  engine.update(.01);
  hero.gold = 500;
  engine.update(.01);
  assert.ok(!ids(engine).includes('quickbuy_available'));
  assert.equal(engine.buyQuickbuy(), true);
  assert.deepEqual(ids(engine), ['quickbuy_confirm']);
});
