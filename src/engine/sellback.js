export const FULL_SELL_TIME = 10;

export function updateSellTimers(state, hero, dt) {
  const cargo = state.couriers[hero.team].cargo;
  for (const storage of [hero.inventory, hero.backpack, hero.stash, cargo]) {
    for (const item of storage) decrement(item, dt);
  }
  decrement(hero.tpSlot, dt);
}

function decrement(item, dt) {
  if (item?.fullSellTimer > 0) {
    item.fullSellTimer = item.fullSellTimer > dt + 1e-8 ? item.fullSellTimer - dt : 0;
  }
}
