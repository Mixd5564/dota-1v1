import { createBotShop } from './botShop.js';
import { isItemEnabled } from './config.js';
import { collectBotShopOrders, DELIVERY_RANGE } from './courier.js';
import { isPudge } from './heroes/pudge.js';
import { getEnergyItem, getTreeItem, isInBaseShop, isItemReserved, ITEMS } from './items.js';
import { laneToWorld, worldToLane } from './map.js';
import { distanceBetween } from './movement.js';
import { TANGO_RANGE } from './trees.js';

function passesInRange(from, to, target, range) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const dot = (target.x - from.x) * dx + (target.y - from.y) * dy;
  const fraction = Math.max(0, Math.min(1, dot / (dx * dx + dy * dy || 1)));
  return Math.hypot(target.x - from.x - dx * fraction, target.y - from.y - dy * fraction) <= range;
}

export function createBotEconomy(engine, hero, fountain, vision, profile) {
  const { state } = engine;
  const courier = state.couriers[hero.team];
  courier.botHandoff = true;
  const shop = createBotShop(engine, hero, profile);
  const activeSlot = (id) => hero.inventory.findIndex((item) => item?.id === id && isItemEnabled(item) && !item.cooldown);
  const useReady = (id) => engine.useItem(hero.id, activeSlot(id));
  const side = hero.team === 'dire' ? 1 : -1;
  const enemyTowers = state.map.towers.filter(({ faction }) => faction !== hero.team).map(({ id }) => state.entities[id]);

  function dispatch(rival, atBase) {
    const pending = [...hero.stash, ...courier.cargo];
    if (!pending.some(Boolean)) {
      if (courier.status === 'returning' && rival && distanceBetween(courier, rival) < rival.attackRange + 100) {
        engine.commandCourierBoost(hero.team);
      }
      return;
    }
    if (atBase) {
      shop.prepareDelivery([...hero.stash, ...(courier.alive && distanceBetween(courier, courier.base) <= DELIVERY_RANGE ? courier.cargo : [])]);
      collectBotShopOrders(state, hero);
    }
    if (!courier.alive) return;
    const routingFrom = courier.status === 'returning' ? courier.base : courier;
    const unsafe = (point) => enemyTowers.some((tower) => tower.alive
      && passesInRange(routingFrom, point, tower, tower.attackRange + 30))
      || (rival && passesInRange(routingFrom, point, rival, rival.attackRange + 42));
    if (unsafe(courier.rendezvous ?? hero)) {
      const start = worldToLane(hero.x, hero.y).along * side;
      const behind = [165, 295, 440, 640, 920, 1200].map((gap) => laneToWorld((start + gap) * side));
      courier.rendezvous = behind.find((point) => !unsafe(point)) ?? courier.base;
    }
    if (courier.status === 'delivering') {
      if (distanceBetween(courier, hero) <= DELIVERY_RANGE + 24) shop.prepareDelivery(courier.cargo);
      if (profile.advanced && state.matchTime - courier.flightStartedAt < 1 && distanceBetween(courier, courier.rendezvous ?? hero) > 400) {
        engine.commandCourierBoost(hero.team);
      }
      return;
    }
    if (courier.status === 'returning') {
      if (!courier.fetchAtBase && hero.stash.some(Boolean)) engine.commandCourierDeliver(hero.team);
      return;
    }
    if (engine.commandCourierDeliver(hero.team) && profile.advanced && distanceBetween(courier, hero) > 400) {
      engine.commandCourierBoost(hero.team);
    }
  }

  function equip(health, threat) {
    const priority = (item) => {
      if (!item) return -1;
      if (item.id === 'tango' && health < .75 || item.id === 'bottle' && state.matchTime >= 95) return 3000;
      if (item.id === 'salve' && health < .58 || item.id === 'enchanted_mango' && hero.maxMana - hero.mana >= 100
        || item.id === 'faerie_fire' && health < .36 || item.id === 'clarity' && hero.mana < hero.maxMana * .42) return 2500;
      if (!threat && item.id === 'observer_ward' && !state.wards.some((ward) => ward.team === hero.team && !ward.sentry)) return 1800;
      if (!threat && item.id === 'ward_sentry' && !state.wards.some((ward) => ward.team === hero.team && ward.sentry)) return 1750;
      if (ITEMS[item.id].recipeFor) return 0;
      if (item.id === 'bottle') return 1200;
      return ITEMS[item.id].cost;
    };
    const reserve = (item) => item && (item.backpackCooldown > 0 || isItemReserved(hero, item, state));
    const storageSlots = (storage) => hero[storage].map((item, slot) => ({ storage, slot, score: priority(item), item }))
      .filter(({ item }) => !reserve(item));
    const best = storageSlots('backpack').filter(({ item }) => item).sort((a, b) => b.score - a.score)[0];
    const worst = storageSlots('inventory').sort((a, b) => a.score - b.score)[0];
    if (best && worst && best.score > worst.score && (!threat || !worst.item || best.score >= 2500)) {
      engine.moveItem(hero.id, { storage: best.storage, slot: best.slot }, { storage: worst.storage, slot: worst.slot });
    }
  }

  function use(health, threat, rival, recoveryRisk) {
    const missingMana = hero.maxMana - hero.mana;
    const atBase = isInBaseShop(hero);
    if (health < (profile.advanced ? .32 : .25)) useReady('faerie_fire');
    if (missingMana >= 100 && (threat || hero.mana < hero.maxMana * .46)) useReady('enchanted_mango');
    if (missingMana >= 155) useReady('arcane_boots');
    if (!recoveryRisk && !atBase) {
      if (health < .65 && !hero.modifiers.salve) useReady('salve');
      if (missingMana >= 110 && !hero.modifiers.clarity) useReady('clarity');
    }
    const energy = getEnergyItem(hero);
    if (energy?.charges > 0 && (health < .24 || energy.charges >= 3 && (health < .49 || threat && missingMana >= energy.charges * 15))) {
      engine.useItem(hero.id, hero.inventory.indexOf(energy));
    }
    const bottle = activeSlot('bottle');
    if (bottle >= 0) {
      const item = hero.inventory[bottle];
      if (item.storedRune ? threat || item.storedRuneTimer < 12
        : !threat && !atBase && !hero.modifiers.bottle && (hero.maxHp - hero.hp >= 90 || missingMana >= 55)) {
        engine.useItem(hero.id, bottle);
      }
    }
    if (!profile.advanced) return;
    const treadSlot = activeSlot('power_treads');
    const tread = hero.inventory[treadSlot];
    const desired = health < .43 ? 'str' : missingMana > 100 && hero.mana < 145 ? 'int' : isPudge(hero) ? 'str' : 'agi';
    for (let i = 0; tread && tread.treadAttr !== desired && i < 2; i++) engine.useItem(hero.id, treadSlot);
    if (rival && vision.unit(rival) && distanceBetween(hero, rival) <= ITEMS.blood_grenade.range
      && !rival.modifiers.blood_grenade && (rival.hp / rival.maxHp < .5 || rival.modifiers.hookPull || rival.casting?.slot === 'R')) {
      engine.issueGrenadeCommand(activeSlot('blood_grenade'), rival.x, rival.y, hero.id);
    }
  }

  return {
    update(health, threat, rival, canPunish, recoveryRisk) {
      const atBase = isInBaseShop(hero);
      if (atBase && hero.stash.some(Boolean)) {
        shop.prepareDelivery(hero.stash);
        collectBotShopOrders(state, hero);
      }
      shop.update(health, threat, rival);
      dispatch(rival, atBase);
      equip(health, threat);
      use(health, threat, canPunish ? rival : null, recoveryRisk);
    },
    shiftClock(delta) {
      shop.shiftClock(delta);
    },
    get meetingPoint() {
      return courier.status === 'delivering' && courier.rendezvous
        && distanceBetween(courier, courier.rendezvous) < Math.max(270, distanceBetween(hero, courier.rendezvous) + 60)
        ? courier.rendezvous : null;
    },
    get shouldRecover() {
      return (hero.modifiers.salve && hero.hp < hero.maxHp * .84)
        || (hero.hp < hero.maxHp * .58 && activeSlot('salve') >= 0)
        || (hero.mana < hero.maxMana * .33 && (hero.modifiers.clarity || activeSlot('clarity') >= 0));
    },
    recoverWithTree(health, threat) {
      if (health >= .76 || hero.modifiers.tango) return false;
      const slot = activeSlot('tango');
      if (slot < 0 || !getTreeItem(state, hero, slot)) return false;
      let nearest, range = threat ? TANGO_RANGE : 225;
      for (const tree of state.trees) {
        if (!tree.alive || !vision.point(tree)) continue;
        const distance = distanceBetween(hero, tree);
        if (distance <= range) { nearest = tree; range = distance; }
      }
      if (nearest) return engine.issueTangoCommand(slot, nearest.id, hero.id) && Boolean(hero.treeOrder);
      if (profile.elite && !threat && health < .52 && !hero.treeOrder && distanceBetween(hero, fountain) > 400) {
        return engine.issueQuickPlantCommand(activeSlot('iron_branch'), hero.id);
      }
      return false;
    },
    activeSlot,
  };
}
