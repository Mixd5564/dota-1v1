import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import WebSocket from 'ws';
import { createGameServer } from '../server/index.js';
import { ITEM_CAST_RANGE, WORLD } from '../src/engine/config.js';
import { laneToWorld, isWardPointWalkable } from '../src/engine/map.js';
import { Camera } from '../src/render3d/camera3d.js';

const ability = (slot) => `[data-slot="${slot}"] .ability-icon`;
const item = (slot) => `[data-item-slot="${slot}"]`;
const pick = (id) => `[data-network-pick] .pick-hero[data-hero="${id}"]`;
const action = (id) => `[data-page]:not([hidden]) [data-action="${id}"]`;
const decks = () => [
  { id: 'blink_dagger' }, { id: 'cyclone' }, { id: 'bottle', charges: 3 },
  { id: 'tango', charges: 3 }, { id: 'observer_ward', charges: 2 }, null,
].map((item) => item && { ...item, cooldown: 0 });

export async function auditMobile({ send, evaluate, visible, click, pointFor, setViewport, until, shot }) {
  const server = createGameServer();
  server.http.listen(0, '127.0.0.1');
  await once(server.http, 'listening');
  const origin = `http://127.0.0.1:${server.http.address().port}`;
  const selectedSize = process.env.DOTA_AUDIT_VIEWPORT;
  const selectedHero = process.env.DOTA_AUDIT_HERO;
  const sizes = [[844, 390], [667, 375], [915, 412]];
  let left;
  const touch = (type, ...touchPoints) => send('Input.dispatchTouchEvent', { type, touchPoints });
  const point = (point, id = 2) => ({ ...point, id, radiusX: 6, radiusY: 6 });
  const withLeft = (right) => left ? [left, right] : [right];
  async function pressRight(selector, end, { cancel = false, beforeRelease } = {}) {
    const start = point(await pointFor(selector));
    await touch('touchStart', ...withLeft(start));
    if (end) await touch('touchMove', ...withLeft(point(end)));
    if (beforeRelease) await beforeRelease();
    await (cancel ? touch('touchCancel') : touch('touchEnd', ...(left ? [end ? point(end) : start] : [])));
    if (cancel) left = undefined;
  }
  async function pauseForSnapshot() { await wait(110); }

  try {
    for (const [width, height] of sizes) {
      const size = `${width}x${height}`;
      if (selectedSize && size !== selectedSize) continue;
      for (const heroId of ['shadow_fiend', 'pudge']) {
        if (selectedHero && heroId !== selectedHero) continue;
        await setViewport(width, height, true);
        await send('Page.navigate', { url: origin });
        await until(() => visible(action('modes')), 'Mobile audit menu is missing');
        await click(action('modes'));
        await click(action('network'));
        assert.equal(await evaluate('document.querySelector(\'[data-page="network"] .mirror-option\')'), null);
        await click(action('create'));
        const code = await until(() => evaluate("document.querySelector('[data-code]')?.textContent"), 'Room has no code');
        assert.equal(await evaluate('document.querySelector(\'[data-page="lobby"] .mirror-option\')'), null);
        const peer = new WebSocket(origin.replace('http:', 'ws:') + '/ws');
        const packets = [];
        peer.on('message', (raw) => packets.push(JSON.parse(raw)));
        await once(peer, 'open');
        try {
          const message = (type, fields) => peer.send(JSON.stringify({ type, ...fields }));
          message('join', { code, name: 'Touch audit' });
          await until(() => packets.some(({ type }) => type === 'room'), 'Touch peer did not join');
          message('ready', { heroId: heroId === 'pudge' ? 'shadow_fiend' : 'pudge', ready: true });
          await click(pick(heroId));
          await click('[data-network-pick] .pick-confirm');
          const start = await until(() => packets.find(({ type }) => type === 'start'), 'Mobile match did not start');
          message('loaded', { matchId: start.matchId });
          await until(() => packets.some(({ type }) => type === 'live'), 'Mobile match did not go live');
          await until(async () => await visible('.mobile-attack') && !await visible('.match-loading'), 'Mobile combat HUD is missing');

          const { engine } = server.manager.rooms.get(code).match;
          const { state } = engine;
          const hero = state.hero, enemy = state.entities.direHero;
          assert.equal(hero.heroId, heroId);
          const pudge = heroId === 'pudge';
          const originPoint = laneToWorld(-240);
          const closeEnemy = laneToWorld(-169);
          const camera = new Camera();
          camera.resize(width, height);
          state.nextWaveAt = Infinity;
          state.matchTime = 31;
          const resetUnits = async () => {
            engine.issueStopCommand(hero.id);
            Object.assign(hero, originPoint, { angle: 0, targetX: originPoint.x, targetY: originPoint.y,
              mana: 5000, maxMana: 5000, hp: 3000, maxHp: 3000, modifiers: {}, hookInFlight: false,
              souls: 25, level: 20, cooldownRemaining: 0, lastSpell: null });
            engine.issueStopCommand(enemy.id);
            Object.assign(enemy, closeEnemy, { targetX: closeEnemy.x, targetY: closeEnemy.y,
              hp: 4000, maxHp: 4000, modifiers: {} });
            state.hooks.length = state.projectiles.length = 0;
            state.soulWaves.length = 0;
            for (const key of Object.keys(hero.abilityCooldowns)) hero.abilityCooldowns[key] = 0;
            await pauseForSnapshot();
            await click('.mobile-center');
            camera.centerOn(hero.x, hero.y);
          };
          const rank = pudge ? { meat_hook: 4, rot: 4, flesh_heap: 4, dismember: 3 }
            : { raze: 4, feast: 4, requiem: 3 };
          Object.assign(hero.abilities, rank);
          hero.inventory = decks();
          hero.gold = 2600;
          await resetUnits();
          await until(() => evaluate('releaseAudit().decoded.length === 39'), 'The first tap did not unlock and decode the sound pack');
          const stats = '#hero-hud-stats', statsToggle = '.mobile-stats-toggle';
          assert.equal(await visible(stats), false);
          const hudLayout = await evaluate(String.raw`(() => {
            const box = (selector) => document.querySelector(selector).getBoundingClientRect();
            const score = box('.match-score'), hp = box('.resource.health'), mana = box('.resource.mana');
            const buffs = box('.hero-effects'), slot = box('.tp-slot'), stats = box('.mobile-stats-toggle');
            const pack = box('.mobile-pack');
            const blocked = [...document.querySelectorAll('.ability-icon, .mobile-stop, .mobile-attack')].some((el) => {
              if (!el.checkVisibility()) return false;
              const rect = el.getBoundingClientRect();
              return rect.left < hp.right && rect.right > hp.left && rect.top < mana.bottom && rect.bottom > buffs.top;
            });
            return {
              centerClear: document.elementFromPoint(innerWidth / 2, score.bottom + 32)?.id === 'game',
              vitalsHeight: mana.bottom - hp.top,
              dockAligned: hp.left === mana.left && hp.width === mana.width && mana.bottom < slot.top &&
                hp.right >= slot.right && hp.right - slot.right <= 5,
              vitalsPassthrough: ['health', 'mana'].every((name) =>
                getComputedStyle(document.querySelector('.resource.' + name)).pointerEvents === 'none'),
              buffsAboveVitals: buffs.height >= 24 && buffs.height <= 26 && buffs.bottom <= hp.top,
              statsBesidePack: stats.left > pack.right && stats.top === pack.top,
              skillClear: !blocked,
              rounded: [...document.querySelectorAll('.resource > span')].every((label) => /^\d+ \/ \d+$/.test(label.textContent)),
              decimalRegen: [...document.querySelectorAll('.resource > small')].every((label) => /^[+-]\d+\.\d$/.test(label.textContent)),
            };
          })()`);
          assert.deepEqual(hudLayout, {
            centerClear: true, vitalsHeight: 25, dockAligned: true, vitalsPassthrough: true,
            buffsAboveVitals: true, statsBesidePack: true, skillClear: true, rounded: true, decimalRegen: true,
          });
          if (pudge) await shot(size, 'stats-closed');
          await click(statsToggle);
          await until(() => visible(stats), 'Stats card did not open');
          await until(() => evaluate(`[...document.querySelectorAll('#hero-hud-stats .mobile-stats-status dd')]
            .every(el => el.textContent.trim())`), 'Mobile stat statuses missing');
          assert.ok(await evaluate(`(() => {
            const card = document.querySelector('#hero-hud-stats').getBoundingClientRect();
            return card.bottom < innerHeight * .56 && card.right <= innerWidth &&
              card.left > document.querySelector('.mobile-stats-toggle').getBoundingClientRect().right;
          })()`), 'Stats card extends into the stick area or covers its toggle');
          if (pudge) await shot(size, 'stats-open');
          await click(statsToggle);
          assert.equal(await visible(stats), false, 'Second tap did not close the stats card');
          await click(statsToggle);
          await click('#game');
          assert.equal(await visible(stats), false, 'Field tap did not close the stats card');
          const hitboxes = await evaluate(`[...document.querySelectorAll(
            '.mobile-attack,.mobile-last-hit,.mobile-deny,.mobile-stop,.ability-icon,.tp-slot,[data-item-slot]'
          )].filter(el=>el.checkVisibility({checkVisibilityCSS:true}) && el.closest('[data-slot]')?.dataset.slot !== 'P')
            .map(el=>{const box=el.getBoundingClientRect();return {
              name:el.getAttribute('aria-label')||el.className,
              w:box.width,h:box.height,hit:el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2))
            }});`);
          assert.ok(hitboxes.length >= 15);
          assert.deepEqual(hitboxes.filter(({ w, h, hit }) => w < 37 || h < 37 || !hit), []);

          // The left pointer remains down while independent right taps cast and release.
          const stickStart = { x: 121, y: height - 108 };
          await click(statsToggle);
          left = point(stickStart, 1);
          await touch('touchStart', left);
          const beforeMove = hero.x;
          left = point({ x: stickStart.x + 2, y: stickStart.y }, 1);
          await touch('touchMove', left);
          await pauseForSnapshot();
          assert.ok(!hero.joystick && Math.abs(hero.x - beforeMove) < 1, 'Joystick dead zone did not absorb minor movement');
          left = point({ x: stickStart.x + 78, y: stickStart.y }, 1);
          await touch('touchMove', left);
          await until(() => hero.joystick && hero.x > beforeMove + 5, 'Movement outside stick radius did not work');
          assert.equal(await visible(stats), false, 'The stick did not dismiss the stats card');
          if (pudge) {
            await pressRight(ability('W'));
            await until(() => hero.modifiers.rot && hero.joystick, 'Rot interrupted movement');
            await until(() => visible('.rot-active'), 'Active Rot is not indicated');
            await pressRight(ability('W'));
            await until(() => !hero.modifiers.rot && hero.joystick, 'Rot did not switch back off');
            await pressRight(ability('E'));
            await until(() => hero.modifiers.fleshHeap && hero.joystick, 'Flesh Heap interrupted movement');
          } else {
            for (const slot of ['Q', 'W', 'E']) {
              await pressRight(ability(slot));
              await until(() => hero.lastSpell?.slot === slot && hero.joystick, `Did not resume movement after ${slot}`);
            }
            await pressRight(ability('D'));
            await until(() => hero.modifiers.feast && hero.joystick, 'Feast interrupted movement');
            await pressRight(ability('R'));
            await until(() => hero.casting?.slot === 'R', 'Requiem did not start');
          }
          const charges = hero.inventory[2].charges;
          await pressRight(item(2));
          await until(() => hero.inventory[2].charges === charges - 1, 'Bottle did not use exactly one charge');
          await pressRight('.mobile-stop');
          await until(() => !hero.casting && !hero.joystick, 'Stop did not cancel channel and movement');
          assert.ok(await visible('.mobile-stick'), 'Stop released the left pointer');
          const beforeResume = hero.x;
          left = point({ x: left.x - 65, y: left.y }, 1);
          await touch('touchMove', left);
          await until(() => hero.joystick && hero.x < beforeResume - 2, 'The same finger could not resume after Stop');
          await touch('touchCancel');
          left = undefined;
          await until(async () => !hero.joystick && !await visible('.mobile-stick'), 'Touchcancel left the joystick active');

          await resetUnits();
          async function aimAt(selector, world, range) {
            const start = await pointFor(selector);
            const from = camera.worldToScreen(hero.x, hero.y);
            const dx = world.x - hero.x, dy = world.y - hero.y;
            const distance = Math.hypot(dx, dy);
            const direction = camera.worldToScreen(hero.x + dx / distance, hero.y + dy / distance);
            const sx = direction.x - from.x, sy = direction.y - from.y;
            const length = Math.hypot(sx, sy);
            const reach = 7 + 29 * Math.min(1, distance / range);
            return { x: start.x + sx / length * reach, y: start.y + sy / length * reach };
          }
          if (pudge) {
            const hookSequence = state.hookSequence;
            await pressRight(ability('Q'), { x: width / 2, y: height / 2 }, { cancel: true });
            await pauseForSnapshot();
            assert.equal(state.hookSequence, hookSequence, 'Touchcancel launched Hook');
            const cancel = await evaluate(`(() => {
              const el=document.querySelector('.mobile-cancel');
              el.hidden=false;
              const {left,top,width,height}=el.getBoundingClientRect();
              el.hidden=true;
              return {x:left+width/2,y:top+height/2};
            })()`);
            await pressRight(ability('Q'), cancel, { beforeRelease: async () => {
              await until(() => visible('.mobile-cancel.is-targeted'), 'Hook cancel zone does not highlight');
              await shot(size, 'pudge-hook-cancel');
            } });
            await pauseForSnapshot();
            assert.equal(state.hookSequence, hookSequence, 'Releasing on cancel launched Hook');
            await pressRight(ability('Q'));
            await pauseForSnapshot();
            assert.equal(state.hookSequence, hookSequence, 'A tap launched Hook');
            await pressRight(ability('Q'), await aimAt(ability('Q'), enemy, 90), { beforeRelease: () => shot(size, 'pudge-hook-aim') });
            await until(() => state.hookSequence === hookSequence + 1, 'Hook swipe did not launch exactly once');
            await resetUnits();
            await pressRight(ability('R'));
            await until(() => hero.casting?.kind === 'dismember' && hero.channelTargetId === enemy.id, 'Dismember did not target Dire');
            await click('.mobile-stop');
            await until(() => !hero.casting && !enemy.modifiers.dismembered, 'Stop left the Dismember target restrained');

            await resetUnits();
            const distant = laneToWorld(-505);
            Object.assign(enemy, distant, { targetX: distant.x, targetY: distant.y });
            await pauseForSnapshot();
            left = point(stickStart, 1);
            await touch('touchStart', left);
            left = point({ x: stickStart.x + 14, y: stickStart.y }, 1);
            await touch('touchMove', left);
            await until(() => hero.joystick, 'Joystick did not engage before the approach test');
            await pressRight(ability('R'));
            await until(() => hero.dismemberOrder === enemy.id, 'Out-of-range Dismember did not queue an approach');
            await wait(230);
            assert.equal(hero.dismemberOrder, enemy.id, 'Held joystick replaced the approach');
            left = point({ x: left.x - 55, y: left.y }, 1);
            await touch('touchMove', left);
            await until(() => hero.joystick && !hero.dismemberOrder, 'A deliberate stick move could not override the approach');
            await touch('touchCancel');
            left = undefined;
          }
          await resetUnits();
          left = point(stickStart, 1);
          await touch('touchStart', left);
          left = point({ x: stickStart.x + 14, y: stickStart.y }, 1);
          await touch('touchMove', left);
          await until(() => hero.joystick, 'Joystick did not engage before attack');
          const attackTime = state.matchTime;
          await pressRight('.mobile-attack');
          await until(() => hero.attackTargetId === enemy.id || hero.lastAttack?.time >= attackTime, 'Attack did not acquire the enemy under multitouch');
          await pressRight('.mobile-stop');
          await until(() => !hero.attackTargetId && !hero.joystick, 'Stop did not cancel the multitouch attack');
          await touch('touchCancel');
          left = undefined;
          await resetUnits();
          await pressRight('[data-quick-item="1"]');
          await until(() => hero.modifiers.cyclone?.self, 'Quick-slot Eul tap did not self-cast');
          hero.inventory[1].cooldown = 0;
          await resetUnits();
          await pressRight(item(1), await aimAt(item(1), enemy, ITEM_CAST_RANGE.cyclone));
          await until(() => enemy.modifiers.cyclone?.attackerId === hero.id, 'Enemy Eul missed the selected hero');
          await resetUnits();
          const blink = await aimAt(item(0), { x: hero.x - 138, y: hero.y }, ITEM_CAST_RANGE.blink_dagger);
          const beforeBlink = hero.x;
          await pressRight(item(0), blink);
          await until(() => hero.x < beforeBlink - 50, 'Blink did not move to the aimed point');
          await resetUnits();
          const wardPoint = [45, 70, 90, 110].map((dy) => ({ x: hero.x - 30, y: hero.y + dy })).find(({ x, y }) => isWardPointWalkable(x, y));
          assert.ok(wardPoint);
          await pressRight(item(4), await aimAt(item(4), wardPoint, ITEM_CAST_RANGE.observer_ward));
          await until(() => state.wards.some(({ team }) => team === hero.team), 'Ward swipe did not place a ward');
          const tree = state.trees.find((tree) => tree.alive && Math.hypot(tree.x - hero.x, tree.y - hero.y) < 280);
          assert.ok(tree, 'No nearby tree to exercise Tango');
          const tangoCharges = hero.inventory[3].charges;
          await pressRight(item(3), await aimAt(item(3), tree, ITEM_CAST_RANGE.tango));
          await until(() => !tree.alive && hero.inventory[3].charges === tangoCharges - 1, 'Tango did not target the tree');
          await resetUnits();
          const tower = state.entities.radiantT1;
          const map = await evaluate(`(() => {const {left,top,width,height}=document.querySelector('#minimap').getBoundingClientRect();
            return {left,top,width,height}})()`);
          const mapTarget = { x: map.left + tower.x / WORLD.width * map.width, y: map.top + tower.y / WORLD.height * map.height };
          await pressRight('.tp-slot', mapTarget, { beforeRelease: () => shot(size, heroId + '-tp-map') });
          await until(() => hero.tpChannel?.targetId === tower.id, 'TP swipe on the minimap missed T1');
          await click('.mobile-stop');
          await until(() => !hero.tpChannel, 'TP did not cancel');
          Object.assign(hero.tpSlot, { charges: 1, cooldown: 0 });
          await pauseForSnapshot();
          await pressRight('.tp-slot');
          await until(() => hero.tpChannel?.targetId === 'radiantFountain', 'TP tap did not select the fountain');
          await click('.mobile-stop');

          await click('.shop-toggle');
          await click('[data-buy="boots"]');
          await click('[data-mobile-pin]');
          await until(() => hero.quickbuyTarget === 'boots', 'Mobile Quickbuy pin did not reach the server');
          await click('.shop-close');
          await until(() => visible('.quickbuy'), 'Mobile Quickbuy is hidden with a pinned item');
          await click(statsToggle);
          assert.ok(await visible(stats) && await visible('.quickbuy'), 'Quickbuy disappeared when opening the stats card');
          await click('.shop-toggle');
          assert.ok(!await visible(stats) && !await visible('.resource.health'), 'Stats or vitals overlap the shop');
          await click('.shop-close');
          await shot(size, heroId + '-quickbuy');
          await click('[data-quickbuy-slot]:not([hidden])');
          await until(() => hero.quickbuyTarget === null, 'Tap did not buy the Quickbuy step');
          await click(ability('W'), { hold: 450 });
          assert.equal(await visible('#ability-tip-W'), false, 'Long press showed the ability tooltip');
          await click(statsToggle);
          await click('.mobile-stats-skills-tab');
          await until(() => visible('.mobile-stats-skills'), 'Skills tab did not open');
          await shot(size, heroId + '-scale');
          await click('.mobile-stats-close');
          if (pudge && width === 844) {
            const fps = [];
            let last = await evaluate('battleDraws()');
            for (let i = 0; i < 5; i++) {
              await wait(1000);
              const sample = await evaluate('battleDraws()');
              fps.push(Math.round(1000 * (sample.draws - last.draws) / (sample.time - last.time)));
              last = sample;
            }
            assert.ok(fps.every((rate) => rate >= 55), `Low touch FPS below target: ${fps.join(', ')}`);
            console.log('MOBILE HUD FPS', size, JSON.stringify(fps));
          }
          await click('.settings-button');
          const volume = await pointFor('#master-volume');
          await touch('touchStart', point({ x: volume.x - 20, y: volume.y }));
          await touch('touchEnd');
          await until(() => evaluate("JSON.parse(localStorage.getItem('dota1v1_settings_v1'))?.masterVolume < 70"), 'Volume slider did not persist a quieter setting');
          await click('.settings-menu');
          await until(async () => await visible(action('modes')) && await evaluate('releaseAudit().sockets === 0'), 'Mobile exit left the old session active');
          console.log('TOUCH', size, heroId, 'OK');
        } finally {
          left = undefined;
          peer.close();
        }
      }
    }
  } finally { await server.close(); }
}
