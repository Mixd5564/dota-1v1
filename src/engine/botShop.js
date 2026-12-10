import { AGHANIM } from './config.js';
import { isPudge } from './heroes/pudge.js';
import { canBuyItem, canReceiveItem, getAvailableItems, getItemPrice, getRecipeComponents, getSellPrice, isInBaseShop, isItemReserved, ITEMS } from './items.js';
import { getNextAffordableQuickbuyItem, getQuickbuyComponents } from './quickbuy.js';

const BOOTS = ['power_treads', 'phase_boots', 'arcane_boots'];
const COMBINED = ['kaya_and_sange', 'sange_and_yasha', 'yasha_and_kaya'];
const INVENTORY_STORAGE = ['inventory', 'backpack'];
const STARTER_COMPONENTS = ['iron_branch', 'circlet', 'gauntlets', 'slippers', 'mantle'];
const LATE_REPLACEMENTS = [...STARTER_COMPONENTS, 'tango', 'infused_raindrops', 'wraith_band', 'bracer', 'null_talisman'];
const LATE_SHOP_TIME = 14 * 60;
const major = (id) => !ITEMS[id].recipeFor && ITEMS[id].cost >= 2000;
export const BOT_SHOP_ITEMS = Object.freeze(Object.keys(ITEMS).filter((id) => id !== 'quelling_blade'));

export function createBotShop(engine, hero, profile) {
  const { state } = engine;
  const pudge = isPudge(hero);
  const enemy = state.entities[hero.team === 'dire' ? 'radiantHero' : 'direHero'];
  const againstPudge = isPudge(enemy);
  const easy = profile.farmPrediction === 0;
  const startingBand = pudge ? 'bracer' : 'wraith_band';
  const start = easy ? ['tango', 'faerie_fire', 'iron_branch', 'circlet']
    : profile.advanced ? ['tango', 'faerie_fire', 'iron_branch',
      'circlet', pudge ? 'gauntlets' : 'slippers']
      : ['tango', 'faerie_fire', 'iron_branch', 'iron_branch'];
  const upgrades = pudge
    ? (againstPudge && !profile.elite ? ['arcane_boots', 'blink_dagger', 'sange', 'kaya_and_sange']
      : ['phase_boots', 'blink_dagger', 'cyclone', 'kaya_and_sange'])
    : (againstPudge ? ['phase_boots', 'cyclone', 'blink_dagger', 'kaya'] : ['power_treads', 'yasha', 'blink_dagger', 'yasha_and_kaya']);
  const boughtAt = new Map();
  let opening = true, nextShopAt = -Infinity, goal, lastMagicDamage = 0, magicPressure = 0, nextSaleAt = 600;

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

  function replaceEarlyItems(id, owned) {
    const keep = getRecipeComponents(id, owned) ?? [];
    const disposable = state.matchTime >= 21 * 60 ? [...LATE_REPLACEMENTS, 'bottle'] : LATE_REPLACEMENTS;
    const candidates = ['backpack', 'inventory'].flatMap((storage) => hero[storage].flatMap((item, slot) =>
      item && disposable.includes(item.id) && !item.storedRune && !keep.includes(item.id)
        && !isItemReserved(hero, item, state) ? [{ storage, slot, refund: getSellPrice(item) }] : []));
    candidates.sort((a, b) => Number(a.storage === 'inventory') - Number(b.storage === 'inventory')
      || b.refund - a.refund);
    const price = getItemPrice(hero, id, state, true);
    if (hero.gold + candidates.reduce((total, item) => total + item.refund, 0) < price) return;
    for (const { storage, slot } of candidates) {
      if (storage === 'inventory' && hero.gold >= price && hero.inventory.includes(null)) break;
      engine.sellItem(hero.id, slot, storage);
    }
  }

  function rank(id, owned, health, ahead) {
    const spec = ITEMS[id];
    const has = (target) => owned.includes(target);
    if (id === 'bottle') return profile.elite ? 110 : 106;
    if (id === 'magic_stick') {
      if (has('magic_wand') || (!profile.advanced || !has('bottle')) && magicPressure < 200) return 0;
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
    if (id === 'magic_wand') return has('magic_stick') ? (magicPressure >= 200 ? 109 : 96) : 0;
    if (id === startingBand) return profile.advanced && has('circlet') ? (pudge && profile.elite ? 114 : 111) : 99;
    if (id === 'blink_dagger') return ahead ? (pudge ? 106 : 84) : pudge ? 79 : againstPudge ? 66 : 53;
    if (id === 'cyclone') {
      if (pudge) return 52;
      if (ahead) return 105;
      return hero.abilities.requiem ? 87 : againstPudge ? 80 : 67;
    }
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
    if (health < (profile.advanced && state.matchTime >= LATE_SHOP_TIME ? .44 : .74) && !hero.modifiers.tango) supplies.push(['tango', 50]);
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
      nextSaleAt += delta;
      for (const [id, time] of boughtAt) boughtAt.set(id, time + delta);
    },
    prepareDelivery(pending) {
      const blocked = pending.filter((item) => item && !canReceiveItem(hero, item, state))
        .sort((a, b) => ITEMS[b.id].cost - ITEMS[a.id].cost)[0];
      if (blocked) makeSpace(blocked, getQuickbuyComponents(goal, []), true);
    },
    update(health, threat, rival) {
      if (state.matchTime < nextShopAt) return;
      nextShopAt = state.matchTime + profile.shopInterval;
      const damage = state.matchStats[hero.team].magicHeroDamageTaken;
      magicPressure = magicPressure * Math.exp(-profile.shopInterval / 75) + Math.max(0, damage - lastMagicDamage);
      lastMagicDamage = damage;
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
      if (state.matchTime >= nextSaleAt && owned.length >= 7) {
        nextSaleAt = state.matchTime + 25;
        const keep = (goal && getRecipeComponents(goal, ids)) || [];
        for (const storage of ['backpack', 'inventory']) {
          const slot = hero[storage].findIndex((item) => item && STARTER_COMPONENTS.includes(item.id)
            && !keep.includes(item.id) && !isItemReserved(hero, item, state));
          if (slot >= 0 && engine.sellItem(hero.id, slot, storage)) return;
        }
      }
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
      const late = profile.advanced && state.matchTime >= LATE_SHOP_TIME;
      if (!late && magicPressure >= 230 && (has('boots') || BOOTS.some(has)) && !has('infused_raindrops')
        && state.matchTime - (boughtAt.get('infused_raindrops') ?? -Infinity) >= 200
        && hero.gold >= ITEMS.infused_raindrops.cost + (pudge ? 220 : 180) && buy('infused_raindrops')) return;
      if (!profile.advanced && (has('boots') || BOOTS.some(has)) && hero.inventory.includes(null)) {
        if (!has('magic_stick') && !has('magic_wand')) buy('magic_stick');
        if (!has('infused_raindrops') && !boughtAt.has('infused_raindrops') && !againstPudge
          && hero.gold >= ITEMS.infused_raindrops.cost + 800) buy('infused_raindrops');
      }
      const ahead = profile.advanced && state.matchTime > 255 && (state.score[hero.team] > state.score[enemy.team]
        || rival && hero.level >= rival.level + 2);
      const choices = profile.advanced ? BOT_SHOP_ITEMS
        : ['bottle', 'boots', startingBand, 'power_treads', 'phase_boots', 'magic_stick', 'magic_wand'];
      const priority = (id) => {
        if (!late || BOOTS.includes(id) || id === 'boots') return rank(id, ids, health, ahead);
        if (!major(id)) return 0;
        const recipe = getRecipeComponents(id, ids) ?? [];
        return 110 + rank(id, ids, health, ahead) + recipe.filter(has).length * 9;
      };
      const ranked = choices.filter((id) => !has(id)).map((id) => [id, priority(id)])
        .sort((a, b) => b[1] - a[1]);
      const [best, score] = ranked[0] ?? [];
      const current = goal && !has(goal) ? priority(goal) : 0;
      const comboReady = best === 'cyclone' && !pudge && hero.abilities.requiem;
      if (!current || (ahead || magicPressure >= 200 || comboReady) && score >= current + 10) {
        goal = score > 0 ? best : null;
      }
      if (goal) {
        const recipe = getRecipeComponents(goal, ids) ?? [];
        if (late && major(goal)) replaceEarlyItems(goal, ids);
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
