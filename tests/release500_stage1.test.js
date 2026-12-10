import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { createRoomManager } from '../server/roomManager.js';
import { GAME_VERSION } from '../src/engine/config.js';
import { createEngine } from '../src/engine/engine.js';
import {
  DEFAULT_HERO_ID, HEROES, getHeroDef, getPlayableHeroes, isHeroPlayable, resolveMirrorHeroPick,
} from '../src/engine/heroes/index.js';
import { CHANGELOG } from '../src/ui/changelogData.js';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url));
const text = (file) => read(file).toString('utf8');
const files = (dir) => readdirSync(new URL('../' + dir, import.meta.url), { recursive: true });

test('all hero cards describe their innate and abilities using the supplied PNGs', () => {
  assert.equal(DEFAULT_HERO_ID, 'shadow_fiend');
  assert.deepEqual(Object.keys(HEROES), ['shadow_fiend', 'pudge', 'queen_of_pain']);
  assert.deepEqual(getPlayableHeroes().map(({ id }) => id), [DEFAULT_HERO_ID, 'pudge']);
  assert.equal(getHeroDef(DEFAULT_HERO_ID).innate.name, 'Necromastery');
  const expected = {
    pudge: ['Graft Flesh', 'Meat Hook', 'Rot', 'Flesh Heap', 'Dismember'],
    queen_of_pain: ['Bondage', 'Shadow Strike', 'Blink', 'Scream of Pain', 'Sonic Wave'],
  };
  const icons = [];
  for (const [id, names] of Object.entries(expected)) {
    const hero = getHeroDef(id);
    assert.equal(hero.playable, id === 'pudge');
    assert.equal(Boolean(hero.comingSoon), id === 'queen_of_pain');
    assert.equal(isHeroPlayable(id), id === 'pudge');
    const abilities = [hero.innate, ...Object.values(hero.abilities)];
    assert.deepEqual(abilities.map(({ name }) => name), names);
    icons.push(hero.portrait, ...abilities.map(({ icon }) => icon));
  }
  assert.deepEqual(icons.sort(), [
    'hero_pudge', 'pudge_graft_flesh', 'pudge_meat_hook', 'pudge_rot', 'pudge_flesh_heap', 'pudge_dismember',
    'hero_queenofpain', 'innate_icon', 'queenofpain_shadow_strike', 'queenofpain_blink',
    'queenofpain_scream_of_pain', 'queenofpain_sonic_wave',
  ].map((file) => '/assets/icons/' + file + '.png').sort());
  for (const icon of icons) assert.equal(read('public' + icon).subarray(1, 4).toString('ascii'), 'PNG');
});

test('equal mirror votes skip the draw and different votes are split at 0.5', () => {
  const a = 'shadow_fiend', b = 'pudge';
  assert.equal(resolveMirrorHeroPick(a, a, () => assert.fail('Unexpected draw')), a);
  assert.equal(resolveMirrorHeroPick(a, b, () => 0.499999), a);
  assert.equal(resolveMirrorHeroPick(a, b, () => 0.5), b);
  assert.equal(resolveMirrorHeroPick(a, b, () => 0.999999), b);
});

test('both engine sides default to Shadow Fiend and a rejected reset preserves the match', () => {
  const engine = createEngine();
  for (const side of ['radiant', 'dire']) {
    assert.equal(engine.state[side + 'HeroId'], DEFAULT_HERO_ID);
    assert.equal(engine.state.entities[side + 'Hero'].heroId, DEFAULT_HERO_ID);
  }
  const original = engine.state.hero;
  assert.throws(() => engine.startNewMatch({ radiantHeroId: 'queen_of_pain' }), /недоступен/);
  assert.throws(() => createEngine({ direHeroId: 'queen_of_pain' }), /недоступен/);
  assert.throws(() => createEngine({ radiantHeroId: 'constructor' }), /недоступен/);
  assert.equal(engine.state.hero, original);
});

function player(manager) {
  const messages = [];
  const socket = { readyState: 1, bufferedAmount: 0, send: (msg) => messages.push(JSON.parse(msg)) };
  return {
    send: (type, options) => manager.handle(socket, { type, ...options }),
    last: (type) => messages.findLast((msg) => msg.type === type),
    messages,
  };
}

test('only the two local menu flows offer a mirror option', () => {
  const menu = text('src/ui/mainMenu.js');
  for (const [page, option] of [['bot', 'botMirror'], ['pick', 'pickMirror']]) {
    assert.ok(menu.match(new RegExp(`<section data-page="${page}">([\\s\\S]*?)</section>`))?.[1]
      .includes(`mirrorOption('${option}')`));
  }
  for (const page of ['network', 'lobby']) {
    assert.doesNotMatch(menu.match(new RegExp(`<section data-page="${page}">([\\s\\S]*?)</section>`))[1],
      /mirrorOption|mirrorOnly|на одинаковых героях/u);
  }
  assert.doesNotMatch(menu, /room\.mirrorOnly/);
});

for (const legacyMirror of [undefined, true]) {
  test(`room keeps identical picks private and starts with legacy mirror preference ${legacyMirror}`, (t) => {
    const manager = createRoomManager();
    t.after(manager.close);
    const host = player(manager), guest = player(manager);
    host.send('create', { mirrorOnly: legacyMirror });
    const { code } = host.last('room');
    guest.send('join', { code });
    guest.send('mirrorOnly', { value: true });
    host.send('pick', { heroId: 'queen_of_pain' });
    assert.match(host.last('error').message, /недоступен/);
    guest.send('ready', { heroId: 'queen_of_pain' });
    assert.match(guest.last('error').message, /недоступен/);
    host.send('pick', { heroId: DEFAULT_HERO_ID });
    host.send('ready', { heroId: DEFAULT_HERO_ID, ready: true });
    host.send('mirrorOnly', { value: true });
    for (const seat of [host, guest]) {
      const lobby = seat.last('room');
      assert.equal(lobby.mirrorOnly, false);
      assert.equal(lobby.playing, false);
      assert.equal(lobby.players.find((p) => p.side === 'radiant').ready, true);
      assert.deepEqual(Object.keys(lobby.players[0]).sort(), ['name', 'ready', 'rematch', 'side']);
      assert.equal(lobby.heroId, DEFAULT_HERO_ID);
      assert.equal(seat.last('start'), undefined);
      assert.equal(seat.last('snapshot'), undefined);
    }
    guest.send('ready', { heroId: DEFAULT_HERO_ID, ready: true });
    const { matchId } = host.last('start');
    for (const [seat, side] of [[host, 'radiant'], [guest, 'dire']]) {
      assert.deepEqual(seat.last('start'), {
        type: 'start', side, matchId, loading: true, mirrorOnly: false, drawnHeroId: null,
        radiantHeroId: DEFAULT_HERO_ID, direHeroId: DEFAULT_HERO_ID,
      });
      const snapshot = seat.last('snapshot');
      assert.equal(snapshot.serverTick, 0);
      assert.equal(snapshot.state.radiantHeroId, DEFAULT_HERO_ID);
      assert.equal(snapshot.state.direHeroId, DEFAULT_HERO_ID);
      assert.equal(snapshot.state.entities.find(({ id }) => id === side + 'Hero').heroId, DEFAULT_HERO_ID);
    }
    host.send('loaded', { matchId });
    guest.send('loaded', { matchId: 'previous-match' });
    assert.equal(host.last('live'), undefined);
    guest.send('loaded', { matchId });
    assert.equal(host.last('live').matchId, matchId);
    assert.equal(guest.last('snapshot').serverTick, 1);
    host.send('leave');
    guest.send('leave');
    assert.equal(manager.rooms.size, 0);
  });
}

test('loading falls back to the server deadline even without loaded acknowledgments', async (t) => {
  const manager = createRoomManager({ loadTimeoutMs: 15 });
  t.after(manager.close);
  const host = player(manager), guest = player(manager);
  host.send('create');
  guest.send('join', { code: host.last('room').code });
  host.send('ready');
  guest.send('ready');
  assert.equal(guest.last('live'), undefined);
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(guest.last('live').matchId, guest.last('start').matchId);
});

test('5.1.0 metadata, engine isolation and all 75 pre-change SHA-256 digests', () => {
  const pkg = JSON.parse(text('package.json')), lock = JSON.parse(text('package-lock.json'));
  assert.deepEqual([GAME_VERSION, pkg.version, lock.version, lock.packages[''].version, CHANGELOG[0].version],
    Array(5).fill('5.1.0'));
  assert.equal(CHANGELOG[0].type, 'major');
  assert.equal(pkg.author, 'Mixd');
  assert.match(text('index.html'), /<meta name="author" content="Mixd">/);
  assert.doesNotMatch(text('index.html').split('<body>')[1], /Mixd/i);
  for (const file of files('src/ui/').filter((name) => name.endsWith('.js'))) {
    assert.doesNotMatch(text('src/ui/' + file), /Mixd/i, file);
  }
  const forbidden = /\b(?:window|document|localStorage|canvas|ctx|AudioContext|Audio|WebSocket|three|ws|https?)\b/;
  for (const file of files('src/engine/').filter((name) => name.endsWith('.js'))) {
    assert.doesNotMatch(text('src/engine/' + file), forbidden, file);
  }
  const hashes = new Map(text('tests/release500-protected.sha256').trim().split(/\r?\n/)
    .map((row) => row.split('  ').reverse()));
  const assets = files('public/assets/icons/').map((file) => 'public/assets/icons/' + file);
  assert.equal(hashes.size, 75);
  assert.deepEqual([...assets, 'src/ui/labels.js'].sort(), [...hashes.keys(), 'public/assets/icons/item_clarity.png'].sort());
  for (const [file, hash] of hashes) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash, file);
  }
});
