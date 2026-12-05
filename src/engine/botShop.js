import { AGHANIM } from './config.js';
import { isPudge } from './heroes/pudge.js';
import { canBuyItem, getAvailableItems, getItemPrice, getRecipeComponents, isInBaseShop, isItemReserved, ITEMS } from './items.js';
import { getNextAffordableQuickbuyItem, getQuickbuyComponents } from './quickbuy.js';

const BOOTS = ['power_treads', 'phase_boots', 'arcane_boots'];
const COMBINED = ['kaya_and_sange', 'sange_and_yasha', 'yasha_and_kaya'];
const INVENTORY_STORAGE = ['inventory', 'backpack'];
export const BOT_SHOP_ITEMS = Object.freeze(Object.keys(ITEMS));

export function createBotShop(engine, hero, profile) {
  const { state } = engine;
  const pudge = isPudge(hero);
  const enemy = state.entities[hero.team === 'dire' ? 'radiantHero' : 'direHero'];
  const againstPudge = isPudge(enemy);
  const easy = profile.farmPrediction === 0;
  const startingBand = pudge ? 'bracer' : 'wraith_band';
  const start = easy ? ['tango', 'faerie_fire', 'iron_branch', 'circlet']
    : profile.advanced ? ['tango', 'faerie_fire', pudge || profile.elite ? 'quelling_blade' : 'iron_branch',
      'circlet', pudge ? 'gauntlets' : 'slippers']
      : ['tango', 'faerie_fire', 'iron_branch', 'iron_branch', ...(pudge ? ['quelling_blade'] : [])];
  const boughtAt = new Map();
  let opening = true, nextShopAt = -Infinity, goal;

  function buy(id, complete = false) {
    if (!engine.buyItem(hero.id, id, true, complete)) return false;
    boughtAt.set(id, state.matchTime);
    return true;
  }

  function makeSpace(incoming, keep) {
    if (hero.backpack.includes(null) || hero.inventory.includes(null)) return true;
    let cheapest;
    for (const storage of INVENTORY_STORAGE) {
      hero[storage].forEach((item, slot) => {
        const cost = ITEMS[item.id].cost;
        if (keep.includes(item.id) || cost >= ITEMS[incoming.id].cost || isItemReserved(hero, item, state)) return;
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
    if (id === 'boots') return BOOTS.some(has) ? 0 : profile.advanced ? 108 : 104;
    if (BOOTS.includes(id)) {
      if (BOOTS.some(has) || !has('boots')) return 0;
      const preferred = pudge ? (againstPudge ? 'arcane_boots' : 'phase_boots') : againstPudge ? 'phase_boots' : 'power_treads';
      return id === preferred ? 58 : 30;
    }
    if (id === 'magic_wand') return has('magic_stick') ? 96 : 0;
    if (id === startingBand) return profile.advanced && has('circlet') ? 111 : 99;
    if (id === 'blink_dagger') return pudge ? 79 : againstPudge ? 66 : 53;
    if (id === 'cyclone') return pudge ? 52 : againstPudge ? 80 : 67;
    if (id === AGHANIM.shard.id) return hero.level >= 7 && !hero.hasAghsShard ? (pudge ? 69 : 64) : 0;
    if (id === AGHANIM.scepter.id) return hero.level >= 10 ? (pudge ? 74 : 75) : 0;
    if (COMBINED.includes(id)) {
      const matching = getRecipeComponents(id, owned).filter(has).length;
      return matching ? 58 + matching * 10 : 0;
    }
    if (COMBINED.some(has) && ['kaya', 'sange', 'yasha'].includes(id)) return 0;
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
    if (health < .62 && !hero.modifiers.tango) supplies.push(['tango', 75]);
    if (health < .43 && !hero.modifiers.salve && !threat && !has('bottle')) supplies.push(['salve', 85]);
    if (hero.mana < hero.maxMana * .29 && !has('bottle')) supplies.push(threat ? ['enchanted_mango', 75] : ['clarity', 85]);
    if (profile.advanced && state.matchTime >= 0) {
      const wards = state.wards.filter((ward) => ward.team === hero.team);
      if (!wards.some((ward) => !ward.sentry)) supplies.push(['observer_ward', 85]);
      if (wards.some((ward) => !ward.sentry) && !wards.some((ward) => ward.sentry)) supplies.push(['ward_sentry', 130]);
      if (!hero.tpSlot.charges) supplies.push(['tp_scroll', 45]);
      if (health < .52 && threat) supplies.push(['faerie_fire', 65]);
      if (profile.elite && threat && has('boots')) supplies.push(['blood_grenade', 115]);
      if (threat && missingMana > 100 && hero.mana < 100) supplies.push(['enchanted_mango', 60]);
      if (threat && !againstPudge && has('bottle') && state.matchTime > 60) supplies.push(['infused_raindrops', 120]);
    }
    for (const [id, interval] of supplies) {
      if (has(id) || state.matchTime - (boughtAt.get(id) ?? -Infinity) < interval) continue;
      if (hero.gold < ITEMS[id].cost + (id === 'observer_ward' ? 0 : profile.advanced ? 285 : 120)) continue;
      buy(id);
    }
  }

  return {
    shiftClock(delta) {
      nextShopAt += delta;
      for (const [id, time] of boughtAt) boughtAt.set(id, time + delta);
    },
    prepareDelivery(pending) {
      if (!pending.some((item) => item?.components?.length) && pending.some((item) => item && ITEMS[item.id].cost >= 400)) {
        const premium = pending.filter(Boolean).sort((a, b) => ITEMS[b.id].cost - ITEMS[a.id].cost)[0];
        makeSpace(premium, getQuickbuyComponents(goal, []));
      }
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
      }
      buySupplies(has, health, threat);
    },
  };
}
