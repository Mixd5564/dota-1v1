import { AGHANIM, isItemEnabled } from './config.js';
import { isPudge } from './heroes/pudge.js';
import { canBuyItem, getAvailableItems, getEnergyItem, isItemReserved, ITEMS } from './items.js';
import { distanceBetween } from './movement.js';
import { getNextAffordableQuickbuyItem } from './quickbuy.js';
import { inRange } from './targeting.js';
import { isEntityVisible } from './vision.js';

const BUILDS = {
  medium: ['bottle', 'boots', 'wraith_band'],
  hard: ['bottle', 'power_treads', 'blink_dagger', 'cyclone', 'kaya_and_sange', AGHANIM.scepter.id],
  unfair: ['bottle', 'phase_boots', 'cyclone', 'blink_dagger', 'yasha_and_kaya', AGHANIM.scepter.id],
};
const PUDGE_BUILDS = {
  medium: ['bottle', 'phase_boots', 'bracer'],
  hard: ['bottle', 'power_treads', 'blink_dagger', 'cyclone', 'kaya_and_sange', AGHANIM.scepter.id],
  unfair: ['bottle', 'phase_boots', 'blink_dagger', 'kaya_and_sange', 'cyclone', AGHANIM.scepter.id],
};

export function createBotEconomy(engine, hero, rival, fountain) {
  const { state } = engine;
  const courier = state.couriers[hero.team];
  const difficulty = state.botDifficulty;
  const advanced = difficulty === 'hard' || difficulty === 'unfair';
  const build = (isPudge(hero) ? PUDGE_BUILDS : BUILDS)[difficulty] ?? [];
  let opening = true, nextShopAt = -Infinity, holdCourierUntil = -Infinity;
  let upgrade = 0, bootUpgrade;
  const buy = (id) => engine.buyItem(hero.id, id, true);
  const activeSlot = (id) => hero.inventory.findIndex((item) => item?.id === id && isItemEnabled(item) && !item.cooldown);

  function shop(health, inCombat) {
    const time = state.matchTime;
    if (time < nextShopAt) return;
    nextShopAt = time + (advanced ? .65 : 1.1);
    const owned = getAvailableItems(hero, state);
    const has = (id) => owned.some((item) => item.id === id);
    if (opening) {
      if (!has('tango')) buy('tango');
      if (!has('faerie_fire')) buy('faerie_fire');
      if (!has('iron_branch')) {
        buy('iron_branch');
        if (!advanced && difficulty !== 'easy') buy('iron_branch');
      }
      opening = false;
    }
    if (difficulty === 'easy') return;

    const supplies = [];
    if (health < .82) supplies.push('tango');
    if (health < .69) supplies.push('salve');
    if (hero.maxMana - hero.mana >= 95) supplies.push('enchanted_mango');
    if (advanced && !inCombat && hero.mana < hero.maxMana * .58) supplies.push('clarity');
    if (advanced && health < .62) supplies.push('faerie_fire');
    if (advanced && time >= 0) {
      if (!state.wards.some((ward) => ward.team === hero.team && !ward.sentry)) supplies.push('observer_ward');
      if (time >= 60 && !state.wards.some((ward) => ward.team === hero.team && ward.sentry)) supplies.push('ward_sentry');
      if (!hero.tpSlot.charges) supplies.push('tp_scroll');
    }
    for (const id of supplies) {
      if (!has(id)) buy(id);
    }

    if (upgrade === 0 && has('bottle')) upgrade++;
    if (advanced && upgrade === 1 && !bootUpgrade) {
      bootUpgrade = !isPudge(hero) && hero.mana < hero.maxMana * .43 ? 'arcane_boots' : build[1];
    }
    const plannedItem = (index) => index === 1 && bootUpgrade ? bootUpgrade : build[index];
    while (upgrade < build.length && has(plannedItem(upgrade))) upgrade++;
    const target = plannedItem(upgrade);
    if (difficulty === 'medium' && upgrade >= 2 && hero.inventory.includes(null)) {
      if (!has('magic_stick')) buy('magic_stick');
      if (!has('infused_raindrops')) buy('infused_raindrops');
    }
    if (target) {
      const part = getNextAffordableQuickbuyItem(target, owned, hero.gold, (id) => canBuyItem(hero, id, state, true));
      if (part) buy(part);
    }
    if (advanced && time >= 0 && upgrade >= 3 && !hero.hasAghsShard && !has(AGHANIM.shard.id)) buy(AGHANIM.shard.id);
  }

  function dispatch(inCombat) {
    if (!courier.alive) return;
    const time = state.matchTime;
    const rivalVisible = rival.alive && isEntityVisible(state, hero.team, rival);
    const danger = advanced && ((rivalVisible && distanceBetween(courier, rival) < rival.attackRange + 100)
      || state.map.towers.some(({ id, faction }) => faction !== hero.team
        && state.entities[id].alive && inRange(state.entities[id], courier)));
    if (danger) {
      if (courier.status === 'delivering') {
        engine.commandCourierReturn(hero.team);
        engine.commandCourierBoost(hero.team);
      }
      holdCourierUntil = time + 2.5;
      return;
    }
    if (time < holdCourierUntil || (advanced && inCombat && rivalVisible && distanceBetween(hero, rival) < 160)) return;
    if (hero.stash.some(Boolean) || (courier.cargo.length && hero.inventory.concat(hero.backpack).includes(null))) {
      const sent = engine.commandCourierDeliver(hero.team);
      if (sent && advanced && distanceBetween(courier, hero) > 720) engine.commandCourierBoost(hero.team);
    }
  }

  function equipSupply(health, inCombat) {
    if (inCombat) return;
    const priority = health < .68 ? ['tango', 'salve', 'faerie_fire', 'bottle']
      : hero.mana < hero.maxMana * .58 ? ['enchanted_mango', 'clarity', 'bottle'] : ['observer_ward', 'ward_sentry'];
    let from = hero.backpack.findIndex((item) => item && priority.includes(item.id) && !isItemReserved(hero, item, state)
      && !hero.inventory.some((held) => held?.id === item.id));
    const empty = hero.inventory.indexOf(null);
    if (from < 0 && empty >= 0) from = hero.backpack.findIndex((item) => item && !isItemReserved(hero, item, state));
    if (from < 0) return;
    const to = empty >= 0 ? empty : hero.inventory.findIndex((item) => item && !priority.includes(item.id) && !isItemReserved(hero, item, state)
      && (ITEMS[item.id].cost <= 1000 || item.id === 'blink_dagger' || item.id === 'cyclone'));
    if (to >= 0) engine.moveItem(hero.id, { storage: 'backpack', slot: from }, { storage: 'inventory', slot: to });
  }

  function use(health, inCombat) {
    const useReady = (id) => engine.useItem(hero.id, activeSlot(id));
    const missingMana = hero.maxMana - hero.mana;
    if (health < .25) useReady('faerie_fire');
    if (missingMana >= 95 && (inCombat || hero.mana < hero.maxMana * .45)) useReady('enchanted_mango');
    if (missingMana >= 160) useReady('arcane_boots');
    if (!inCombat && distanceBetween(hero, fountain) > state.map.fountainRadius) {
      if (health < .65 && !hero.modifiers.salve) useReady('salve');
      if (missingMana >= 100 && !hero.modifiers.clarity) useReady('clarity');
    }
    const energy = getEnergyItem(hero);
    if (energy?.charges >= 3 && (health < .4 || (inCombat && missingMana >= energy.charges * 15))) {
      engine.useItem(hero.id, hero.inventory.indexOf(energy));
    }
    const bottle = activeSlot('bottle');
    if (bottle < 0) return;
    if (hero.inventory[bottle].storedRune ? inCombat
      : !inCombat && !hero.modifiers.bottle && (health < .7 || missingMana > 60)) {
      engine.useItem(hero.id, bottle);
    }
  }

  return {
    update(health, inCombat) {
      shop(health, inCombat);
      dispatch(inCombat);
      equipSupply(health, inCombat);
      use(health, inCombat);
    },
    shiftClock(delta) {
      nextShopAt += delta;
      holdCourierUntil += delta;
    },
    activeSlot,
  };
}
