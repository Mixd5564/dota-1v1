import { ITEMS, UPGRADE_COMPONENTS } from './items.js';

export function getQuickbuyComponents(targetItemId, ownedItems = []) {
  if (!Object.hasOwn(ITEMS, targetItemId)) return [];
  const recipe = UPGRADE_COMPONENTS[targetItemId];
  // Pinning a standalone consumable or item requests one additional purchase.
  if (!recipe) return [targetItemId];

  const ids = ownedItems.map((item) => typeof item === 'string' ? item : item?.id);
  if (ids.includes(targetItemId)) return [];
  const missing = [];
  for (const id of recipe) {
    const index = ids.indexOf(id);
    if (index >= 0) ids.splice(index, 1);
    else missing.push(id);
  }
  return ITEMS[recipe.at(-1)].recipeFor ? missing : [...missing, targetItemId];
}

export function getQuickbuyPrice(targetItemId, itemId) {
  const recipe = UPGRADE_COMPONENTS[targetItemId];
  if (recipe && itemId === targetItemId) {
    return ITEMS[itemId].cost - recipe.reduce((credit, id) => credit + ITEMS[id].cost, 0);
  }
  return ITEMS[itemId].cost;
}

export function isQuickbuyStepReady(targetItemId, itemId, components) {
  return components.includes(itemId) &&
    (itemId !== targetItemId || components.length === 1);
}

export function getNextAffordableQuickbuyItem(targetItemId, ownedItems, gold, canBuy = () => true) {
  const components = getQuickbuyComponents(targetItemId, ownedItems);
  return components.find((id) => isQuickbuyStepReady(targetItemId, id, components)
    && gold >= getQuickbuyPrice(targetItemId, id) && canBuy(id)) ?? null;
}
