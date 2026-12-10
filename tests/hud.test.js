import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { soulDamagePerSoul } from '../src/engine/abilities.js';
import { GAME_VERSION, NECROMASTERY } from '../src/engine/config.js';
import { createEngine } from '../src/engine/engine.js';
import { createLaneMatch } from './laneMatch.js';
import { ITEMS } from '../src/engine/items.js';
import { TALENT_VALUES } from '../src/engine/talents.js';
import { grantXp } from '../src/engine/progression.js';
import { createInputHandler } from '../src/input/inputHandler.js';
import { Camera } from './inputCamera.js';
import { createRangeIndicators } from '../src/render3d/rangeIndicators.js';
import { effects } from '../src/render3d/effects3d.js';
import { Scene } from 'three';
import { createHUD } from '../src/ui/hud.js';
import { attachIconFallbacks, FALLBACK_ICON, getItemIcon, ICONS, setIcon } from '../src/ui/icons.js';
import { escapeLabel, UI_LABELS } from '../src/ui/labels.js';
import { SETTINGS_MARKUP } from '../src/ui/settingsModal.js';

class MockElement extends EventTarget {
  children = new Map();
  classList = { toggle: (name, value) => { this.classes.set(name, value); } };
  classes = new Map();
  style = { setProperty(name, value) { this[name] = value; } };
  dataset = {};

  querySelector(selector) {
    if (!this.children.has(selector)) this.children.set(selector, new MockElement());
    return this.children.get(selector);
  }

  querySelectorAll(selector) {
    const key = selector === '[data-field]' ? 'field' : 'icon';
    return Array.from(this.innerHTML.matchAll(new RegExp(`data-${key}="([^"]*)"`, 'g')), ([, value]) => {
      const element = this.querySelector(`[data-${key}="${value}"]`);
      element.dataset[key] = value;
      return element;
    });
  }

  setAttribute(name, value) { this[name] = String(value); }
  getAttribute(name) { return this[name] ?? null; }
  removeAttribute(name) { delete this[name]; }
  getBoundingClientRect() { return { left: 0, top: 0 }; }
  focus() { this.focused = true; }
}

test('HUD writes gold and creep scores only when the displayed values change', () => {
  const engine = createEngine({ botEnabled: false });
  const root = new MockElement();
  const hud = createHUD(root, engine);
  const fields = ['gold', 'creepScore'].map((name) => root.querySelector(`[data-field="${name}"]`));
  const writes = [0, 0];
  fields.forEach((element, index) => {
    let text = element.textContent;
    Object.defineProperty(element, 'textContent', {
      get: () => text,
      set(value) { text = value; writes[index]++; },
    });
  });
  const hero = engine.state.hero;
  hud.draw(hero);
  hud.draw(hero);
  assert.deepEqual(writes, [1, 1]);
  hero.gold += 2;
  hero.lastHits++;
  hud.draw(hero);
  hud.draw(hero);
  assert.deepEqual(writes, [2, 2]);
});

test('pause, death and blur clear Alt, targeting and interrupted inventory dragging', () => {
  const engine = createEngine({ mode: 'sandbox', botEnabled: false });
  const root = new MockElement();
  const surface = new MockElement();
  const events = new EventTarget();
  const documentEvents = root.ownerDocument = new EventTarget();
  const hud = createHUD(root, engine, undefined, { onPauseChange: () => input.reset() });
  const input = createInputHandler(surface, engine, new Camera(), hud, { events });
  const hero = engine.state.hero;
  assert.ok(engine.buyItem(hero.id, 'tango'));
  const source = root.querySelector('[data-item-slot="0"]');
  const target = root.querySelector('[data-backpack-slot="0"]');
  target.closest = () => target;
  documentEvents.elementFromPoint = () => target;
  const pointer = (node, type, clientX) => node.dispatchEvent(Object.assign(new Event(type), {
    button: 0, pointerId: 1, clientX, clientY: 0,
  }));
  const press = (code, altKey = false) =>
    events.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code, altKey }));
  const start = () => {
    input.activateItem(0);
    press('AltLeft', true);
    pointer(source, 'pointerdown', 0);
    pointer(documentEvents, 'pointermove', 10);
    assert.ok(input.aiming && hud.altPressed && target.classes.get('drop-target'));
  };
  const checkReset = () => {
    assert.equal(input.aiming, false);
    assert.equal(hud.altPressed, false);
    assert.equal(target.classes.get('drop-target'), false);
    pointer(documentEvents, 'pointerup', 10);
    assert.equal(hero.backpack[0], null);
  };

  start();
  press('F9');
  assert.equal(engine.paused, true);
  press('AltLeft', true);
  checkReset();
  press('F9');
  assert.equal(engine.paused, false);
  start();
  events.dispatchEvent(new Event('blur'));
  checkReset();
  start();
  hero.alive = false;
  input.updateCamera(0);
  press('KeyA');
  checkReset();
});

test('replacing a slot with an identical item clears targeting for the previous item', () => {
  const engine = createEngine({ mode: 'sandbox', botEnabled: false });
  const root = new MockElement();
  const input = createInputHandler(new MockElement(), engine, new Camera(), createHUD(root, engine),
    { events: new EventTarget() });
  const hero = engine.state.hero;
  assert.ok(engine.buyItem(hero.id, 'tango'));
  input.activateItem(0);
  assert.equal(input.treeAim.mode, 'treeTarget');
  hero.inventory[0] = { ...hero.inventory[0] };
  input.updateCamera(0);
  assert.equal(input.treeAim, null);
});

test('settings consumes pointer and click events and the toolbar shows live creep stats', () => {
  const engine = createEngine({ botEnabled: false });
  const root = new MockElement();
  const hud = createHUD(root, engine);
  const toolbar = root.innerHTML.match(/<section class="match-tools"[\s\S]*?<\/section>/)[0];
  const economy = root.innerHTML.match(/<aside class="economy-dock"[\s\S]*?<\/aside>/)[0];
  assert.match(toolbar, /title="Настройки"[\s\S]*<svg[\s\S]*LH\/DN/);
  assert.match(economy, /class="shop-toggle"[\s\S]*data-field="gold"[\s\S]*class="courier-button"/);
  assert.doesNotMatch(economy, /LH|DN/);

  const css = readFileSync(new URL('../src/ui/hud.css', import.meta.url), 'utf8');
  assert.match(css, /\.match-tools\s*\{[^}]*pointer-events:\s*auto/);
  const button = root.querySelector('.settings-button');
  for (const type of ['pointerdown', 'click']) {
    const event = new Event(type, { bubbles: true });
    assert.doesNotThrow(() => button.dispatchEvent(event));
    assert.equal(event.cancelBubble, true);
  }
  assert.equal(engine.state.moveMarkers.length, 0);
  assert.equal(hud.settingsOpen, true);
  hud.toggleSettings();

  const { hero } = engine.state;
  const stat = root.querySelector('[data-field="creepScore"]');
  hud.draw(hero);
  assert.equal(stat.textContent, '0 / 0');
  Object.assign(hero, { lastHits: 6, denies: 2 });
  hud.draw(hero);
  assert.equal(stat.textContent, '6 / 2');
});

test('the quick mute follows sound settings and audio can be previewed while the match is paused', () => {
  const engine = createEngine({ botEnabled: false });
  const root = new MockElement();
  let previews = 0;
  const hud = createHUD(root, engine, undefined, { onSoundTest: () => { previews++; } });
  const quickMute = root.querySelector('.sound-toggle');
  const click = new Event('click', { bubbles: true });
  quickMute.dispatchEvent(click);
  assert.equal(click.cancelBubble, true);
  assert.equal(hud.settings.getSettings().soundEnabled, false);
  assert.equal(quickMute.title, 'Включить звук');
  hud.toggleSettings();
  const mute = root.querySelector('.settings-mute');
  assert.equal(mute.getAttribute('aria-pressed'), 'true');
  mute.dispatchEvent(new Event('click'));
  assert.equal(mute.getAttribute('aria-pressed'), 'false');
  assert.equal(quickMute.title, 'Выключить звук');
  const volume = root.querySelector('[data-option="masterVolume"]');
  volume.value = '35';
  volume.dispatchEvent(new Event('input'));
  assert.equal(hud.settings.getSettings().masterVolume, 35);
  assert.equal(root.querySelector('[for="master-volume"]').textContent, '35%');
  root.querySelector('.settings-sound-test').dispatchEvent(new Event('click'));
  engine.update(0.5);
  assert.equal(previews, 1);
  assert.equal(engine.state.matchTime, -90);
});

test('the ward uses the inventory click and bind, shows stock, and can be aimed or canceled', () => {
  const engine = createEngine({ botEnabled: false, mode: 'sandbox' });
  const root = new MockElement();
  const surface = new MockElement();
  const events = new EventTarget();
  const hud = createHUD(root, engine, undefined, { onUseItem: (slot) => input.activateItem(slot) });
  const input = createInputHandler(surface, engine, new Camera(), hud, { events });
  hud.toggleShop();
  hud.draw(engine.state.hero);
  const shop = root.querySelector('[data-buy="observer_ward"]');
  assert.equal(ICONS.observer_ward, '/assets/icons/item_observer_ward.png');
  assert.equal(shop.dataset.purchasable, 'true');
  shop.dispatchEvent(new Event('contextmenu'));
  hud.draw(engine.state.hero);
  assert.equal(shop.dataset.purchasable, 'false');
  assert.match(root.querySelector('[data-field="ward-stock"]').textContent, /0.*90/);

  const { hero } = engine.state;
  const aim = () => root.querySelector('[data-item-slot="0"]').dispatchEvent(new Event('click'));
  const press = (code) => events.dispatchEvent(Object.assign(new Event('keydown'), { code }));
  const clickMap = (button) => surface.dispatchEvent(Object.assign(new Event(button === 2 ? 'mousedown' : 'pointerdown'), {
    pointerType: 'mouse', button, clientX: hero.x, clientY: hero.y,
  }));
  aim();
  assert.equal(input.wardPlacementMode, true);
  press('Escape');
  assert.equal(input.wardPlacementMode, false);
  assert.equal(hud.shopOpen, true);
  press('Space');
  clickMap(2);
  assert.equal(input.wardPlacementMode, false);
  assert.equal(hero.inventory[0].charges, 1);
  press('Space');
  clickMap(0);
  assert.equal(engine.state.wards.length, 1);
  assert.equal(input.wardPlacementMode, false);
  assert.equal(hero.inventory[0], null);
});

test('the shop quotes component discounts and Blink aims from the inventory or bind', () => {
  const engine = createEngine({ botEnabled: false, mode: 'sandbox' });
  const root = new MockElement();
  const surface = new MockElement();
  const events = new EventTarget();
  const hud = createHUD(root, engine, undefined, { onUseItem: (slot) => input.activateItem(slot) });
  const input = createInputHandler(surface, engine, new Camera(), hud, { events });
  const { hero } = engine.state;
  hero.gold = 5000;
  for (const id of ['boots', 'magic_stick', 'iron_branch', 'blink_dagger']) {
    assert.equal(engine.buyItem(hero.id, id), true);
    assert.equal(ICONS[id], `/assets/icons/item_${id}.png`);
  }
  assert.equal(ICONS.power_treads, '/assets/icons/item_power_treads.png');
  assert.equal(ICONS.magic_wand, '/assets/icons/item_magic_wand.png');
  assert.equal(ICONS.infused_raindrops, '/assets/icons/item_infused_raindrops.png');
  hud.toggleShop();
  hud.draw(hero);
  const field = (id) => root.querySelector(`[data-field="${id}"]`).textContent;
  assert.equal(field('price-power_treads'), 900);
  assert.equal(field('price-magic_wand'), 200);
  root.querySelector('[data-buy="power_treads"]').dispatchEvent(new Event('contextmenu'));
  hud.draw(hero);
  assert.equal(field('item-detail-0'), 'STR');
  assert.equal(root.querySelector('[data-field="item-icon-0"]').dataset.icon, 'power_treads_str');
  root.querySelector('[data-item-slot="0"]').dispatchEvent(new Event('click'));
  hud.draw(hero);
  assert.equal(field('item-detail-0'), 'INT');
  assert.equal(root.querySelector('[data-item-slot="0"]').dataset.treadAttr, 'int');

  const press = (code) => events.dispatchEvent(Object.assign(new Event('keydown'), { code }));
  const mapClick = (button) => surface.dispatchEvent(Object.assign(new Event(button === 2 ? 'mousedown' : 'pointerdown'), {
    pointerType: 'mouse', button, clientX: hero.x + 70, clientY: hero.y,
  }));
  root.querySelector('[data-item-slot="3"]').dispatchEvent(new Event('click'));
  assert.equal(input.blinkMode, true);
  press('Escape');
  assert.equal(input.blinkMode, false);
  assert.equal(hud.shopOpen, true);
  press('Digit4');
  mapClick(2);
  assert.equal(input.blinkMode, false);
  assert.equal(hero.inventory[3].cooldown, 0);
  press('Digit4');
  mapClick(0);
  assert.equal(input.blinkMode, false);
  assert.equal(hero.inventory[3].cooldown, 15);
});

test('shop, item hotkeys, rune click and rematch work through the HUD and input handler', (t) => {
  const engine = createLaneMatch({ botEnabled: false });
  const root = new MockElement();
  const canvas = new MockElement();
  const events = new EventTarget();
  globalThis.window = events;
  t.after(() => { delete globalThis.window; });
  let centeredOn;
  const hud = createHUD(root, engine, (hero) => { centeredOn = hero; }, { onUseItem: (slot) => input.activateItem(slot) });
  const camera = new Camera();
  const input = createInputHandler(canvas, engine, camera, hud);
  const key = (code) => events.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code }));
  const click = (selector, type = 'click') => root.querySelector(selector).dispatchEvent(new Event(type, { cancelable: true }));
  const field = (name) => root.querySelector(`[data-field="${name}"]`).textContent;

  key('KeyB');
  assert.equal(root.querySelector('.shop-panel').hidden, false);
  hud.draw(engine.state.hero);
  assert.equal(root.querySelector('[data-buy="bottle"]').dataset.purchasable, 'false');
  const { hero } = engine.state;
  const { x, y } = hero;
  const fountain = engine.state.map.bases.find((base) => base.faction === hero.team);
  Object.assign(hero, { x: fountain.x, y: fountain.y });
  click('[data-buy="tango"]', 'contextmenu');
  Object.assign(hero, { x, y });
  hud.draw(engine.state.hero);
  assert.equal(field('item-0'), ITEMS.tango.name);
  assert.equal(root.querySelector('[data-field="item-icon-0"]').src, ICONS.tango);
  assert.equal(field('item-detail-0'), 3);
  key('Space');
  assert.equal(input.treeAim.mode, 'treeTarget');
  assert.equal(hero.inventory[0].charges, 3);
  const tree = engine.state.trees.find((candidate) => candidate.biome === 'radiant');
  Object.assign(hero, { x: tree.x + 45, y: tree.y });
  canvas.dispatchEvent(Object.assign(new Event('pointerdown'), {
    pointerType: 'mouse', button: 0, clientX: tree.x, clientY: tree.y,
  }));
  assert.equal(input.treeAim, null);
  Object.assign(hero, { x, y });
  hud.draw(engine.state.hero);
  assert.equal(field('item-detail-0'), 2);
  assert.equal(field('time-tango'), '16с');
  click('[data-item-slot="0"]', 'contextmenu');
  assert.equal(engine.state.hero.inventory[0], null);
  assert.equal(engine.state.hero.gold, 540);
  key('Escape');
  assert.equal(root.querySelector('.shop-panel').hidden, true);

  const { state } = engine;
  const rune = { ...state.map.runeSpots[0], id: 'click-test', type: 'water' };
  state.runes[0] = rune;
  Object.assign(state.hero, { x: rune.x + 98, y: rune.y });
  canvas.dispatchEvent(Object.assign(new Event('mousedown'), {
    button: 2, clientX: rune.x, clientY: rune.y,
  }));
  assert.equal(state.hero.runeTargetId, rune.id);
  state.entities.direT1.alive = false;
  engine.update(0.01);
  hud.draw(state.hero);
  assert.equal(field('resultTitle'), 'ПОБЕДА');
  assert.equal(field('resultReason'), 'Башня T1 разрушена');
  const results = root.querySelector('[data-field="resultStats"]').innerHTML;
  assert.ok(results.includes('Точность Shadowraze'));
  assert.ok(!results.includes(escapeLabel(UI_LABELS.razeQ)));
  assert.equal(root.querySelector('.match-replay').focused, true);
  click('.match-replay');
  hud.draw(state.hero);
  assert.equal(centeredOn, state.hero);
  assert.equal(root.querySelector('.match-end').hidden, true);
  assert.equal(state.matchTime, -90);
  state.entities.radiantT1.alive = false;
  engine.update(.01);
  hud.draw(state.hero);
  assert.equal(field('resultTitle'), 'ПОРАЖЕНИЕ');
  assert.equal(root.querySelector('.match-replay').focused, true);
});

test('icon paths target the local PNG pack, with SVG for the fountain and small stat icons', () => {
  const files = {
    portrait: 'hero', innate: 'ability_innate',
    Q: 'ability_q', W: 'ability_w', E: 'ability_e', D: 'ability_d', R: 'ability_r',
    iron_branch: 'item_iron_branch', tango: 'item_tango', faerie_fire: 'item_faerie_fire',
    salve: 'item_salve', boots: 'item_boots', wraith_band: 'item_wraith_band',
  };
  for (const [key, filename] of Object.entries(files)) assert.equal(ICONS[key], `/assets/icons/${filename}.png`);
  for (const key of ['fountain', 'damage', 'armor', 'speed', 'gold']) assert.match(ICONS[key], /^data:image\/svg\+xml,/);
  const bottle = [];
  for (const charges of [3, 2, 1, 0]) {
    const key = getItemIcon({ id: 'bottle', charges });
    assert.equal(key, `bottle_${charges}`);
    assert.equal(ICONS[key], `/assets/icons/item_bottle_${charges}.png`);
    bottle.push(ICONS[key]);
  }
  for (const storedRune of ['dd', 'haste', 'regen', 'arcane']) {
    const key = getItemIcon({ id: 'bottle', charges: 0, storedRune });
    assert.equal(key, `bottle_${storedRune}`);
    assert.equal(ICONS[key], `/assets/icons/item_bottle_${storedRune}.png`);
    bottle.push(ICONS[key]);
  }
  assert.equal(new Set(bottle).size, 8);
});

test('failed PNGs use their own SVG, and changing an inventory slot retries the new PNG', () => {
  const image = new MockElement();
  attachIconFallbacks({ querySelectorAll: () => [image] });
  setIcon(image, 'portrait');
  assert.equal(image.src, ICONS.portrait);
  image.dispatchEvent(new Event('error'));
  assert.equal(image.src, '/assets/icons/ash-weaver.svg');
  assert.match(readFileSync(new URL(`../public${image.src}`, import.meta.url), 'utf8'), /<svg/);
  image.dispatchEvent(new Event('error'));
  assert.equal(image.src, FALLBACK_ICON);
  setIcon(image, 'bottle_3');
  assert.equal(image.src, ICONS.bottle_3);
  image.dispatchEvent(new Event('error'));
  assert.match(image.src, /^data:image\/svg\+xml,/);
  assert.notEqual(image.src, FALLBACK_ICON);
  const chargedBottleFallback = image.src;
  setIcon(image, 'bottle_3');
  assert.equal(image.src, chargedBottleFallback);
  setIcon(image, 'bottle_dd');
  assert.equal(image.src, ICONS.bottle_dd);
  image.dispatchEvent(new Event('error'));
  assert.notEqual(image.src, chargedBottleFallback);
  setIcon(image, null);
  assert.equal(image.hidden, true);
  assert.equal(image.getAttribute('src'), null);
});

test('HUD exposes the original hero, skill costs, scoreboard and timed debuffs', () => {
  const engine = createEngine({ botEnabled: false });
  const root = new MockElement();
  const hud = createHUD(root, engine);
  assert.deepEqual(Object.keys(UI_LABELS), ['heroName', 'innate', 'razeQ', 'razeW', 'razeE', 'auraD', 'ultR']);
  for (const name of Object.values(UI_LABELS)) assert.ok(root.innerHTML.includes(escapeLabel(name)));
  for (const key of ['razeQ', 'razeW', 'razeE', 'ultR']) {
    assert.ok(SETTINGS_MARKUP.includes(escapeLabel(UI_LABELS[key])));
  }
  assert.ok(SETTINGS_MARKUP.includes('Feast of Souls'));
  assert.equal(escapeLabel('A & <B> "C"'), 'A &amp; &lt;B&gt; &quot;C&quot;');
  const { hero, score } = engine.state;
  score.radiant = 1;
  engine.state.matchTime = 72;
  hero.modifiers.razeStack = { remaining: 3.5, stacks: 2, slow: 0.15 };
  hero.abilityCooldowns.Q = 10;
  hud.draw(hero);
  hero.abilityCooldowns.Q = 5;
  hud.draw(hero);
  const field = (name) => root.querySelector(`[data-field="${name}"]`).textContent;
  assert.equal(field('radiant-score'), 1);
  assert.equal(field('match-clock'), '01:12');
  assert.equal(field('mana-tip-Q'), '75 маны');
  assert.equal(root.querySelector('[data-slot="Q"]').querySelector('.ability-icon').style['--sweep'], '50%');
  assert.equal(field('time-razeStack'), '×2');
  assert.match(field('effect-remaining-razeStack'), /3\.5/);
  assert.equal(root.querySelector('[data-effect="razeStack"]').style['--effect-progress'], '50%');
});

test('open talent tree takes contextual binds before inventory and displays the current key', () => {
  const game = createEngine({ mode: 'sandbox', botEnabled: false });
  const root = new MockElement(), surface = new MockElement(), events = new EventTarget();
  const hud = createHUD(root, game);
  createInputHandler(surface, game, new Camera(), hud, { events });
  const { hero } = game.state;
  hero.level = 15;
  hero.skillPoints = 2;
  hero.mana = 25;
  assert.ok(game.buyItem(hero.id, 'enchanted_mango'));
  assert.ok(game.buyItem(hero.id, 'enchanted_mango'));
  assert.ok(game.buyItem(hero.id, 'salve'));
  hud.settings.setBind('item0', 'Digit1');
  const press = (code) => events.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code }));
  root.querySelector('.talent-medallion').dispatchEvent(new Event('click'));
  assert.equal(root.querySelector('[data-talent="10-left"]').querySelector('kbd').textContent, '[1]');
  assert.equal(root.querySelector('[data-talent="10-right"]').querySelector('kbd').textContent, '[2]');
  press('Digit1');
  assert.ok(hero.talents.feastAttackSpeed);
  assert.equal(hero.inventory[0].charges, 2);
  hud.settings.setBind('talentRight', 'Digit2');
  press('Digit2');
  assert.ok(hero.talents.presenceBuildings);
  assert.equal(hero.inventory[1].charges, 1);
  press('Digit2');
  assert.equal(hero.inventory[1].charges, 1);
  hud.closeTalents();
  press('Digit1');
  assert.equal(hero.inventory[0].charges, 1);
  press('Digit2');
  assert.equal(hero.inventory[1], null);
});

test('the innate tooltip uses the protected label, original icon and configured scaling', () => {
  const engine = createEngine({ botEnabled: false });
  const root = new MockElement();
  const hud = createHUD(root, engine);
  const { hero } = engine.state;
  const field = (name) => root.querySelector(`[data-field="${name}"]`);
  assert.ok(root.innerHTML.includes(escapeLabel(UI_LABELS.innate)));
  assert.ok(root.innerHTML.match(/id="effect-tip-innate"[\s\S]*?<\/div>/)[0].includes(ICONS.innate));
  assert.ok(!root.innerHTML.match(/class="innate-medallion"[\s\S]*?<\/button>/)[0].includes('data-field="souls"'));
  assert.ok(root.innerHTML.includes(`<dd data-field="soul-gain">${NECROMASTERY.creepSouls} / ${NECROMASTERY.heroSouls}</dd>`));
  assert.ok(root.innerHTML.includes(`${NECROMASTERY.deathLossFraction * 100}%`));
  hud.draw(hero);
  assert.equal(field('souls').textContent, 0);
  assert.equal(field('soul-damage-bonus').textContent, '+0');
  hero.souls = NECROMASTERY.limit;
  for (const level of NECROMASTERY.damageLevels) {
    hero.level = level;
    hud.draw(hero);
    assert.equal(field('souls').textContent, NECROMASTERY.limit);
    assert.equal(field('soul-total').textContent, `${NECROMASTERY.limit} / ${NECROMASTERY.limit}`);
    const damage = soulDamagePerSoul(hero);
    assert.equal(field('soul-unit-damage').textContent, `+${damage}`);
    assert.equal(field('soul-damage-bonus').textContent, `+${damage * NECROMASTERY.limit}`);
    for (const stage of NECROMASTERY.damageLevels) {
      assert.equal(field(`soul-stage-${stage}`).classes.get('current'), stage === level);
    }
  }
  const before = soulDamagePerSoul(hero);
  hero.talents.soulDamage = true;
  hud.draw(hero);
  assert.equal(field('souls').textContent, hero.souls);
  assert.equal(field('soul-limit').textContent, NECROMASTERY.limit);
  assert.equal(field('soul-unit-damage').textContent, `+${before + TALENT_VALUES.soulDamage}`);
});

test('Pudge displays rounded stats and keeps the fractional Graft Flesh bonus in the effects tooltip', () => {
  const engine = createEngine({ radiantHeroId: 'pudge' });
  const root = new MockElement();
  const hud = createHUD(root, engine);
  const { hero } = engine.state;
  const field = (name) => root.querySelector(`[data-field="${name}"]`);
  grantXp(engine.state, hero, 600);
  hero.graftFleshStacks = 1;
  hud.draw(hero);
  for (const name of ['hero-str', 'hero-agi', 'hero-int', 'damage', 'attack-speed', 'speed']) {
    assert.match(String(field(name).textContent), /^\d+$/);
  }
  assert.match(field('agi-breakdown').textContent, /\d+ \+ \d+$/);
  assert.match(field('armor').textContent, /^-?\d+\.\d$/);
  assert.match(field('hp-regen').textContent, /^\+\d+\.\d$/);
  assert.match(field('magic-resistance').textContent, /^\d+%$/);
  assert.equal(field('souls').textContent, 1);
  assert.match(field('graft-detail').textContent, /\+1\.1 силы/);
  assert.match(field('innate-effect-icon').src, /pudge_graft_flesh\.png$/);
  assert.equal(field('innate-effect-icon').src, field('innate-button-icon').src);
});

test('the portrait countdown updates separately from the level badge and clears on respawn', () => {
  const engine = createEngine({ botEnabled: false });
  const root = new MockElement();
  const hud = createHUD(root, engine);
  const { hero } = engine.state;
  const field = (name) => root.querySelector(`[data-field="${name}"]`);
  for (const [level, timer] of [[1, 1.6], [10, 9.4], [30, 59.4]]) {
    Object.assign(hero, { alive: false, level, respawnTimer: timer });
    hud.draw(hero);
    assert.equal(field('respawn-countdown').hidden, false);
    assert.equal(field('respawn-seconds').textContent, Math.ceil(timer));
    assert.equal(field('levelBadge').textContent, level);
    assert.equal(root.querySelector('.portrait-frame').classes.get('is-dead'), true);
  }
  hero.alive = true;
  hud.draw(hero);
  assert.equal(field('respawn-countdown').hidden, true);
  assert.equal(field('respawn-seconds').textContent, '');
  assert.equal(root.querySelector('.portrait-frame').classes.get('is-dead'), false);
});

test('settings pause the match, record and clear binds, and update HUD labels immediately', () => {
  const engine = createEngine({ botEnabled: false });
  const root = new MockElement();
  const canvas = new MockElement();
  const events = new EventTarget();
  const hud = createHUD(root, engine);
  createInputHandler(canvas, engine, new Camera(), hud, { events });
  const select = (selector) => root.querySelector(selector);
  const click = (selector) => select(selector).dispatchEvent(new Event('click'));
  const key = (code, modifiers) => events.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code, ...modifiers }));
  const mouse = (button, altKey) => select('.settings-backdrop').dispatchEvent(
    Object.assign(new Event('mousedown', { cancelable: true }), { button, altKey }));
  const field = (key) => select(`[data-field="${key}"]`).textContent;

  key('KeyB');
  assert.equal(hud.shopOpen, true);
  key('Escape');
  assert.equal(hud.shopOpen, false);
  assert.equal(hud.settingsOpen, false);
  key('KeyA');
  key('Escape');
  assert.equal(canvas.style.cursor, '');
  assert.equal(hud.settingsOpen, false);
  key('Escape');
  assert.equal(hud.settingsOpen, true);
  engine.update(1);
  assert.equal(engine.state.matchTime, -90);

  hud.settings.setBind('item0', 'Alt+KeyZ');
  click('[data-bind="abilityQ"]');
  key('AltLeft', { altKey: true });
  assert.equal(select('[data-bind="abilityQ"]').textContent, '…');
  mouse(2);
  assert.match(select('.settings-status').textContent, /ЛКМ и ПКМ/);
  key('KeyZ', { altKey: true });
  assert.equal(field('bind-abilityQ'), 'ALT+Z');
  assert.equal(field('bind-item0'), '—');
  assert.match(select('.settings-status').textContent, /снят с «Слот 1»/);

  click('[data-bind="toggleShop"]');
  mouse(3, true);
  assert.equal(field('shop-label'), 'Магазин [ALT+M4]');
  click('[data-bind="abilityQ"]');
  key('Escape');
  assert.equal(hud.settingsOpen, true);
  assert.equal(field('bind-abilityQ'), 'ALT+Z');
  click('[data-bind="abilityQ"]');
  key('Delete');
  assert.equal(field('bind-abilityQ'), '—');
  click('.settings-reset');
  assert.equal(field('bind-abilityQ'), 'Q');
  assert.equal(field('shop-label'), 'Магазин [B]');
  key('Escape');
  assert.equal(hud.settingsOpen, false);
  engine.update(0.1);
  assert.ok(engine.state.matchTime > -90);
});

test('telemetry shows the game version and one FPS reading without coordinate fields', () => {
  const engine = createEngine();
  const root = new MockElement();
  const hud = createHUD(root, engine);
  const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
  assert.equal(GAME_VERSION, version);
  assert.match(root.innerHTML, /class="hud-telemetry"[\s\S]*data-field="debug-version">v5\.1\.0<\/span>/);
  assert.doesNotMatch(root.innerHTML, /data-field="debug-(mouse|hero)"|>MOUSE<|>HERO</);
  assert.ok(root.innerHTML.includes(escapeLabel(UI_LABELS.heroName)));
  const panel = root.querySelector('.debug-panel');
  const field = root.querySelector('[data-field="debug-fps"]');
  hud.drawDebug(true, 100, 143.6);
  assert.equal(panel.hidden, false);
  assert.match(field.textContent, /^144\sFPS$/);
  hud.drawDebug(true, 150, 90);
  assert.match(field.textContent, /^144\sFPS$/);
  hud.drawDebug(true, 151, 90, true);
  assert.equal(field.hidden, true);
  hud.drawDebug(true, 152, 90, false);
  assert.equal(field.hidden, false);
  assert.match(field.textContent, /^90\sFPS$/);
  hud.drawDebug(false, 201, 90);
  assert.equal(panel.hidden, true);
  const ping = root.querySelector('[data-field="debug-ping"]');
  assert.equal(ping.hidden, true);
  engine.state.mode = 'multiplayer';
  hud.drawDebug(true, 202, 90);
  assert.equal(ping.hidden, true);
  engine.ping = 42;
  hud.drawDebug(false, 203, 90, true);
  assert.equal(ping.hidden, false);
  assert.match(ping.textContent, /^42\sms$/);
  engine.state.mode = 'sandbox';
  hud.drawDebug(true, 204, 90, true);
  assert.equal(ping.hidden, true);
});

test('the economy dock exposes empty stash in the shop and highlights courier delivery', () => {
  const engine = createLaneMatch({ botEnabled: false });
  const root = new MockElement();
  const hud = createHUD(root, engine);
  const { hero } = engine.state;
  const dock = root.innerHTML.match(/<aside class="economy-dock"[\s\S]*?<\/aside>/)[0];
  assert.equal([...dock.matchAll(/data-stash-slot=/g)].length, 6);
  assert.doesNotMatch(dock, /class="item-slot tp-slot/);
  const stash = root.querySelector('.stash-panel');
  const courier = root.querySelector('.courier-button');
  const status = root.querySelector('[data-field="courier-status"]');
  const health = root.querySelector('.courier-health').querySelector('i');
  hud.draw(hero);
  assert.equal(stash.hidden, true);
  assert.equal(status.textContent, 'На базе');
  assert.equal(health.style.width, '100%');
  hud.toggleShop();
  hud.draw(hero);
  assert.equal(stash.hidden, false);
  hud.closeShop();
  engine.buyItem(hero.id, 'tp_scroll');
  hud.draw(hero);
  assert.equal(stash.hidden, false);
  assert.equal(courier.classes.get('active'), true);
  courier.dispatchEvent(new Event('click'));
  hud.draw(hero);
  assert.equal(stash.hidden, true);
  assert.equal(status.textContent, 'Летит');
  assert.equal(courier.classes.get('active'), true);
  engine.update(15);
  hud.draw(hero);
  assert.equal(status.textContent, 'Возврат');
  assert.equal(hero.tpSlot.charges, 2);
});

test('3D renderer reuses combat cues and respects the enemy tower range setting', () => {
  const { state } = createEngine();
  const { x, y } = state.entities.direT1;
  state.wards.push({ x, y, team: 'radiant', expiresAt: 180 });
  const scene = new Scene();
  const draw = effects(scene);
  const drawRanges = createRangeIndicators(scene);
  const rangeState = { active: true, alt: false };
  draw(state, null, null, 1);
  drawRanges(state, { showEnemyTowerRange: true }, rangeState);
  const count = scene.children.length;
  assert.ok(scene.children.some((mesh) => mesh.isLineSegments && mesh.visible));
  draw(state, null, null, 1);
  drawRanges(state, { showEnemyTowerRange: false }, rangeState);
  assert.equal(scene.children.length, count);
  assert.ok(!scene.children.some((mesh) => mesh.isLineSegments && mesh.visible));
  assert.ok(scene.children.some((mesh) => mesh.visible && mesh.position.x === state.hero.x
    && mesh.scale.x === state.hero.radius + 8));
});

test('Alt expands existing item tooltips and blocked Ctrl upgrades remain hidden', () => {
  const engine = createEngine({ botEnabled: false, mode: 'sandbox' });
  const root = new MockElement();
  const events = new EventTarget();
  const hud = createHUD(root, engine);
  createInputHandler(new MockElement(), engine, new Camera(), hud, { events });
  const { hero } = engine.state;
  hero.gold = 5000;
  for (const id of ['magic_stick', 'iron_branch', 'iron_branch', 'recipe_magic_wand', 'iron_branch',
    'circlet', 'slippers', 'recipe_wraith_band', 'power_treads']) engine.buyItem(hero.id, id);
  hero.level = 3;
  hero.skillPoints = 3;
  engine.levelUpAbility(hero.id, 'raze');
  engine.levelUpAbility(hero.id, 'raze');
  hud.toggleShop();
  hud.draw(hero);
  const attributes = (index) => root.querySelector(`[data-field="attributes-item-${index}"]`).innerHTML;
  assert.match(attributes(1), /\+1 ко всем атрибутам[\s\S]*Удерживайте ALT/);
  assert.match(attributes(0), /\+3 ко всем атрибутам/);
  assert.match(root.innerHTML, /attributes-shop-iron_branch[\s\S]*\+1 ко всем атрибутам/);
  assert.equal(Boolean(root.classes.get('alt-pressed')), false);
  events.dispatchEvent(Object.assign(new Event('keydown'), { code: 'AltLeft', altKey: true }));
  assert.equal(root.classes.get('alt-pressed'), true);
  const runeBadge = root.querySelector('[data-field="rune-countdown"]');
  assert.equal(runeBadge.hidden, false);
  assert.match(runeBadge.textContent, /3:30$/);
  assert.match(attributes(1), /\+22 здоровья, \+0.1 реген. HP.*\+0.17 брони/);
  assert.match(attributes(0), /\+66 здоровья/);
  assert.match(attributes(2), /\+44 здоровья/);
  assert.match(attributes(3), /current-attribute">\s*<b>\+10 к силе[\s\S]*\+220 здоровья, \+1.0 реген. HP/);
  engine.useItem(hero.id, 3);
  hud.draw(hero);
  assert.match(attributes(3), /current-attribute">\s*<b>\+10 к интеллекту[\s\S]*\+120 маны, \+0.5 реген. MP/);
  events.dispatchEvent(Object.assign(new Event('keyup'), { code: 'AltLeft' }));
  assert.equal(root.classes.get('alt-pressed'), false);
  assert.equal(runeBadge.hidden, true);
  events.dispatchEvent(Object.assign(new Event('keydown'), { code: 'AltRight', altKey: true }));
  assert.equal(runeBadge.hidden, false);
  events.dispatchEvent(new Event('blur'));
  assert.equal(root.classes.get('alt-pressed'), false);
  assert.equal(runeBadge.hidden, true);
  const css = readFileSync(new URL('../src/ui/hud.css', import.meta.url), 'utf8');
  assert.match(css, /\.attribute-breakdown\s*\{\s*display: none/);
  assert.match(css, /\.alt-pressed \.attribute-breakdown\s*\{\s*display: block/);
  const q = root.querySelector('[data-slot="Q"]');
  assert.equal(q.querySelector('.ability-upgrade').hidden, true);
  assert.match(q.querySelector('.ability-tooltip span').textContent, /с уровня 5/);
  events.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyQ', ctrlKey: true }));
  assert.equal(hero.abilities.raze, 2);
  assert.equal(engine.consumeSoundEvents().at(-1).id, 'error');
});

test('HUD displays Requiem unlock levels and hides unspendable points at max ranks', () => {
  const engine = createEngine({ botEnabled: false });
  const root = new MockElement();
  const hud = createHUD(root, engine);
  const { hero } = engine.state;
  const slot = root.querySelector('[data-slot="R"]');
  const tooltip = slot.querySelector('.ability-tooltip span');
  const upgrade = slot.querySelector('.ability-upgrade');
  hero.skillPoints = 20;
  for (const [rank, level] of [6, 12, 18].entries()) {
    hero.abilities.requiem = rank;
    hero.level = level - 1;
    hud.draw(hero);
    assert.equal(upgrade.hidden, true);
    assert.ok(tooltip.textContent.includes(`с уровня ${level}`));
    hero.level = level;
    hud.draw(hero);
    assert.equal(upgrade.hidden, false);
  }
  hero.level = 30;
  Object.assign(hero.abilities, { raze: 4, presence: 4, requiem: 3 });
  for (const talent of Object.keys(TALENT_VALUES)) hero.talents[talent] = true;
  hud.draw(hero);
  assert.equal(root.querySelector('[data-field="level"]').textContent, 'Ур. 30');
  assert.equal(upgrade.hidden, true);
  assert.equal(root.querySelector('[data-field="xp-tooltip"]').textContent, 'Макс. уровень');
  assert.equal(root.querySelector('[data-field="xp-ring"]').getAttribute('stroke-dasharray'), '100 100');
});

test('F9 pauses gameplay once per press and the pause button resumes it', () => {
  const engine = createEngine({ botEnabled: false });
  const root = new MockElement();
  const events = new EventTarget();
  let menuOpen = true;
  const hud = createHUD(root, engine, undefined, { isMenuOpen: () => menuOpen });
  createInputHandler(new MockElement(), engine, new Camera(), hud, { events });
  const press = (repeat = false) => events.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }),
    { code: 'F9', repeat }));
  const pause = root.querySelector('.quick-pause');
  hud.syncOverlay();
  press();
  assert.equal(pause.hidden, true);
  menuOpen = false;
  hud.syncOverlay();
  press();
  assert.equal(engine.paused, true);
  assert.equal(pause.hidden, false);
  press(true);
  engine.update(1);
  assert.equal(engine.state.matchTime, -90);
  pause.querySelector('button').dispatchEvent(new Event('click'));
  assert.equal(engine.paused, false);
  engine.update(1);
  assert.ok(engine.state.matchTime > -90);
  engine.state.matchResult = { winner: 'dire' };
  press();
  assert.equal(engine.paused, false);
});
