import { AGHANIM } from './config.js';
import { isPudge } from './heroes/pudge.js';
import { canBuyItem, canReceiveItem, getAvailableItems, getItemPrice, getRecipeComponents, getSellPrice, isInBaseShop, isItemReserved, ITEMS } from './items.js';
import { getNextAffordableQuickbuyItem, getQuickbuyComponents } from './quickbuy.js';

const BOOTS = ['power_treads', 'phase_boots', 'arcane_boots'];
const COMBINED = ['kaya_and_sange', 'sange_and_yasha', 'yasha_and_kaya'];
const INVENTORY_STORAGE = ['inventory', 'backpack'];
export const BOT_SHOP_ITEMS = Object.freeze(Object.keys(ITEMS).filter((id) => id !== 'quelling_blade'));

export function createBotShop(engine, hero, profile) {
  const { state } = engine;
  const pudge = isPudge(hero);
  const enemy = state.entities[hero.team === 'dire' ? 'radiantHero' : 'direHero'];
  const againstPudge = isPudge(enemy);
  const easy = profile.farmPrediction === 0;
  const startingBand = pudge ? 'bracer' : 'wraith_band';
  const start = easy ? ['tango', 'faerie_fire', 'iron_branch', 'circlet']
    : pudge && profile.elite ? ['tango', 'circlet', 'gauntlets', 'faerie_fire']
    : profile.advanced ? ['tango', 'faerie_fire', 'iron_branch',
      'circlet', pudge ? 'gauntlets' : 'slippers']
      : ['tango', 'faerie_fire', 'iron_branch', 'iron_branch'];
  const upgrades = pudge
    ? (againstPudge && !profile.elite ? ['arcane_boots', 'blink_dagger', 'sange', 'kaya_and_sange']
      : ['phase_boots', 'blink_dagger', 'cyclone', 'kaya_and_sange'])
    : (againstPudge ? ['phase_boots', 'cyclone', 'blink_dagger', 'kaya'] : ['power_treads', 'yasha', 'blink_dagger', 'yasha_and_kaya']);
  const boughtAt = new Map();
  let opening = true, nextShopAt = -Infinity, goal;

  function buy(id, complete = false) {
    if (!BOT_SHOP_ITEMS.includes(id)) return false;
    if (!engine.buyItem(hero.id, id, true, complete)) return false;
    boughtAt.set(id, state.matchTime);
    return true;
  }

  function makeSpace(incoming, keep, emergency = false) {
    if (hero.backpack.includes(null) || hero.inventory.includes(null)) return true;
    let cheapest;
    for (const storage of INVENTORY_STORAGE) {
      hero[storage].forEach((item, slot) => {
        const cost = getSellPrice(item);
        const disposable = item.id === 'iron_branch' || ITEMS[item.id].stackable || ITEMS[item.id].recipeFor;
        if (keep.includes(item.id) || isItemReserved(hero, item, state)
          || (!disposable && ITEMS[item.id].cost >= ITEMS[incoming.id].cost)
          || (!emergency && item.id === 'tango' && hero.hp < hero.maxHp * .75)) return;
        if (!cheapest || cost < cheapest.cost) cheapest = { storage, slot, cost };
      });
    }
    return Boolean(cheapest && engine.sellItem(hero.id, cheapest.slot, cheapest.storage));
  }

  function rank(id, owned, health) {
    const spec = ITEMS[id];
    const has = (target) => owned.includes(target);
    if (id === 'bottle') return profile.elite ? 110 : 106;
    if (id === 'magic_stick') {
      if (!profile.advanced || !has('bottle') || has('magic_wand')) return 0;
      return profile.elite && owned.length <= 4 ? 109 : 97;
    }
    if (spec.charges != null || id === 'iron_branch' || spec.recipeFor) return 0;
    if (id === 'boots') {
      if (BOOTS.some(has)) return 0;
      if (pudge && profile.elite) return 112;
      return profile.advanced ? 108 : 104;
    }
    if (BOOTS.includes(id)) {
      if (BOOTS.some(has) || !has('boots')) return 0;
      return id === upgrades[0] ? 88 : 0;
    }
    if (id === 'magic_wand') return has('magic_stick') ? 96 : 0;
    if (id === startingBand) return profile.advanced && has('circlet') ? (pudge && profile.elite ? 114 : 111) : 99;
    if (id === 'blink_dagger') return pudge ? 79 : againstPudge ? 66 : 53;
    if (id === 'cyclone') return pudge ? 52 : againstPudge ? 80 : 67;
    if (id === AGHANIM.shard.id) return hero.level >= 7 && !hero.hasAghsShard ? (pudge ? 69 : 64) : 0;
    if (id === AGHANIM.scepter.id) return hero.level >= 10 ? (pudge ? 74 : 75) : 0;
    if (COMBINED.includes(id)) {
      const matching = getRecipeComponents(id, owned).filter(has).length;
      return matching ? 58 + matching * 10 : 0;
    }
    if (COMBINED.some(has) && ['kaya', 'sange', 'yasha'].includes(id)) return 0;
    if (upgrades.includes(id)) return 75 - upgrades.indexOf(id);
    return Math.min(51, (spec.cost >= 1000 ? 13 : 2)
      + (spec.attributes?.[pudge ? 'str' : 'agi'] ?? 0)
      + (spec.stats?.attackSpeed ?? 0) * (pudge ? .2 : .65)
      + (spec.stats?.spellAmp ?? 0) * 90
      + (spec.stats?.manaRegen ?? 0) * 5
      + (spec.stats?.healthRestoration ?? 0) * (health < .7 ? 78 : 35));
  }

  function buySupplies(has, health, threat) {
    const missingMana = hero.maxMana - hero.mana;
    const supplies = [];
    if (health < .74 && !hero.modifiers.tango) supplies.push(['tango', 50]);
    if (health < (profile.elite && has('bottle') ? .33 : .45) && !hero.modifiers.salve && !has('tango')) supplies.push(['salve', 70]);
    if (hero.mana < hero.maxMana * .32 && !has('bottle')) supplies.push(threat ? ['enchanted_mango', 55] : ['clarity', 60]);
    if (profile.advanced && state.matchTime >= 0) {
      const wards = state.wards.filter((ward) => ward.team === hero.team);
      if (isInBaseShop(hero) || state.couriers[hero.team].status === 'idle_base') {
        if (!wards.some((ward) => !ward.sentry)) supplies.push(['observer_ward', 85]);
        if (wards.some((ward) => !ward.sentry) && !wards.some((ward) => ward.sentry)) supplies.push(['ward_sentry', 130]);
      }
      if (!hero.tpSlot.charges) supplies.push(['tp_scroll', 45]);
      if (health < .38 && threat && (has('bottle') || has('boots'))) supplies.push(['faerie_fire', 95]);
      if (profile.elite && threat && has('boots') && hero.gold > 425) supplies.push(['blood_grenade', 130]);
      if (threat && missingMana > 100 && hero.mana < 70 && !has('bottle')) supplies.push(['enchanted_mango', 85]);
      if (threat && !againstPudge && has('bottle') && has('boots') && hero.gold > 420) supplies.push(['infused_raindrops', 150]);
    }
    for (const [id, interval] of supplies) {
      if (has(id) || state.matchTime - (boughtAt.get(id) ?? -Infinity) < interval) continue;
      if (hero.gold < ITEMS[id].cost + (id === 'observer_ward' ? 0 : health < .38 ? 50 : profile.advanced ? 240 : 110)) continue;
      buy(id);
    }
  }

  return {
    shiftClock(delta) {
      nextShopAt += delta;
      for (const [id, time] of boughtAt) boughtAt.set(id, time + delta);
    },
    prepareDelivery(pending) {
      const blocked = pending.filter((item) => item && !canReceiveItem(hero, item, state))
        .sort((a, b) => ITEMS[b.id].cost - ITEMS[a.id].cost)[0];
      if (blocked) makeSpace(blocked, getQuickbuyComponents(goal, []), true);
    },
    update(health, threat) {
      if (state.matchTime < nextShopAt) return;
      nextShopAt = state.matchTime + profile.shopInterval;
      if (opening) {
        for (const id of start) buy(id);
        opening = false;
        if (!easy) buy('bottle');
        if (profile.advanced && state.matchTime >= 0) buy('observer_ward');
        return;
      }
      const owned = getAvailableItems(hero, state);
      const ids = owned.map((item) => item.id);
      const has = (id) => ids.includes(id);
      if (easy) {
        for (const id of ['boots', startingBand]) {
          if (!has(id) && hero.gold >= getItemPrice(hero, id, state, true)) {
            buy(id, true);
            return;
          }
        }
        buySupplies(has, health, threat);
        return;
      }
      if (!profile.advanced && (has('boots') || BOOTS.some(has)) && hero.inventory.includes(null)) {
        if (!has('magic_stick') && !has('magic_wand')) buy('magic_stick');
        if (!has('infused_raindrops')) buy('infused_raindrops');
      }
      if (!goal || has(goal) || rank(goal, ids, health) === 0) {
        const choices = profile.advanced ? BOT_SHOP_ITEMS : ['bottle', 'boots', startingBand, 'power_treads', 'phase_boots', 'magic_wand'];
        goal = choices.filter((id) => !has(id)).map((id) => [id, rank(id, ids, health)])
          .sort((a, b) => b[1] - a[1]).find(([, score]) => score > 0)?.[0];
      }
      if (goal) {
        const recipe = getRecipeComponents(goal, ids) ?? [];
        if (isInBaseShop(hero) && hero.gold >= getItemPrice(hero, goal, state, true)) makeSpace({ id: goal }, recipe);
        // Complete shop purchases credit components already owned, including those in transit.
        if (canBuyItem(hero, goal, state, true, true) && buy(goal, true)) {
          goal = null;
          return;
        }
        const part = getNextAffordableQuickbuyItem(goal, owned, hero.gold, (id) => canBuyItem(hero, id, state, true));
        if (part && (!boughtAt.has(part) || recipe.includes(part)) && buy(part)) return;
        if (profile.advanced && owned.length < 6 && !has('magic_stick') && !has('magic_wand')
          && (has('bottle') || has('boots')) && hero.gold >= ITEMS.magic_stick.cost + 75 && buy('magic_stick')) return;
        if (profile.elite && owned.length < 5 && !has('wind_lace') && !has('cyclone')
          && has('bottle') && hero.gold >= ITEMS.wind_lace.cost + 90 && buy('wind_lace')) return;
      }
      buySupplies(has, health, threat);
    },
  };
}
