import assert from 'node:assert/strict';
import test from 'node:test';
import { createSoundManager } from '../src/audio/soundManager.js';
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
  assert.deepEqual(ids(engine), ['raze_cast']);
  engine.update(0.55);
  assert.deepEqual(ids(engine), ['raze_hit']);
  assert.equal(engine.castAbility(hero.id, 'Q'), false);
  assert.deepEqual(ids(engine), ['error']);
  Object.assign(hero, { level: 6, skillPoints: 1, mana: hero.maxMana });
  assert.equal(engine.levelUpAbility(hero.id, 'requiem'), true);
  assert.equal(engine.castAbility(hero.id, 'R'), true);
  assert.deepEqual(ids(engine), ['requiem_cast']);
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
  const audible = engine.consumeSoundEvents();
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
  assert.deepEqual(state.soundEvents.map(({ id }) => id), ['defeat']);
  assert.equal(state.soundEvents[0].audibleForRadiant, true);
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
  assert.deepEqual(urls, ['/assets/sounds/gold.mp3']);
  manager.setOptions({ soundEnabled: false, masterVolume: 70 });
  assert.equal(await manager.play('ruin'), false);
  manager.setOptions({ soundEnabled: true, masterVolume: 0 });
  assert.equal(await manager.play('rune_pickup'), false);
  assert.deepEqual(gainValues, [0.7, 0, 0]);
  assert.equal(urls.length, 1);
});

test('a loaded MP3 wins over synthesis, shares one fetch, and cannot play after mute', async () => {
  const { context, starts, stopped } = mockContext();
  let reply;
  let requests = 0;
  const sample = new ArrayBuffer(5);
  const manager = createSoundManager({
    createContext: () => context,
    fetchSound: () => { requests++; return new Promise((resolve) => { reply = resolve; }); },
    synthesize: () => assert.fail('Decoded MP3 should be used'),
  });
  await manager.unlock();
  manager.playEvents([{ id: 'gold', audibleForRadiant: false }]);
  assert.equal(requests, 0);
  const pending = manager.play('victory');
  assert.equal(await manager.play('victory'), false);
  manager.setOptions({ soundEnabled: false, masterVolume: 70 });
  reply({ ok: true, arrayBuffer: async () => sample });
  assert.equal(await pending, false);
  assert.equal(starts.length, 0);
  manager.setOptions({ soundEnabled: true, masterVolume: 70 });
  assert.equal(await manager.play('victory'), true);
  assert.equal(starts[0].buffer.bytes, sample);
  assert.equal(requests, 1);
  manager.reset();
  assert.deepEqual(stopped, starts);
});

test('channel cues play once and mute on interruption, including during sample loading', async () => {
  const { context, starts } = mockContext();
  const played = [];
  let reply;
  const manager = createSoundManager({
    createContext: () => context,
    fetchSound: () => new Promise((resolve) => { reply = resolve; }),
    synthesize: (_, output, id) => played.push({ output, id }),
  });
  await manager.unlock();
  const hero = { alive: true, casting: { kind: 'dismember' } };
  const entities = { radiantHero: hero };
  const cue = { id: 'dismember', unitId: 'radiantHero', audibleForRadiant: true };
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
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(starts.length, 0);
});
