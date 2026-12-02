import { AGHANIM } from '../engine/config.js';
import { isPudge, PUDGE } from '../engine/heroes/pudge.js';
import { canBuyItem, getAvailableItems, getItemPrice, hasPendingShard, isInBaseShop, ITEMS, TREAD_COMPONENTS, UPGRADE_COMPONENTS } from '../engine/items.js';
import { getQuickbuyComponents } from '../engine/quickbuy.js';
import { WARD_ITEM } from '../engine/wards.js';
import { attachIconFallbacks, getItemIcon, iconMarkup } from './icons.js';
import { escapeLabel } from './labels.js';

const GROUPS = [
  ['base', 'Расходники', 'tp_scroll tango salve clarity faerie_fire enchanted_mango blood_grenade bottle observer_ward ward_sentry infused_raindrops'],
  ['base', 'Атрибуты', 'iron_branch gauntlets slippers mantle circlet belt_of_strength boots_of_elves robe ogre_axe blade_of_alacrity staff_of_wizardry'],
  ['base', 'Снаряжение', 'quelling_blade magic_stick wind_lace boots gloves void_stone blink_dagger'],
  ['upgrades', 'Артефакты', 'magic_wand wraith_band bracer null_talisman power_treads phase_boots arcane_boots kaya sange yasha kaya_and_sange sange_and_yasha yasha_and_kaya cyclone ultimate_scepter aghanims_shard'],
  ['upgrades', 'Рецепты', 'recipe_magic_wand recipe_wraith_band recipe_bracer recipe_null_talisman recipe_euls recipe_phase_boots recipe_arcane_boots recipe_kaya recipe_sange recipe_yasha'],
];
const FILTERS = { all: 'Все', base: 'Базовые', upgrades: 'Улучшения' };
const STAT_LABELS = { maxHp: 'макс. HP', maxMana: 'макс. маны', hpRegen: 'HP/с', attackDamage: 'урона', armor: 'брони',
  attackSpeed: 'скорости атаки', moveSpeed: 'скорости передвижения', manaRegen: 'маны/с' };

const RATE_LABELS = { maxManaRate: 'макс. маны', moveSpeedRate: 'скорости передвижения',
  spellAmp: 'урона заклинаний', manaRestoration: 'восстановления маны', healthRestoration: 'восстановления HP',
  slowResistance: 'сопротивления замедлениям', manaCostReduction: 'к расходу маны', castSpeed: 'скорости каста' };
const DISCOUNTED_ITEMS = new Set(['power_treads', 'phase_boots', 'arcane_boots',
  'kaya_and_sange', 'sange_and_yasha', 'yasha_and_kaya']);

export function itemStatsText({ stats } = {}) {
  return Object.entries(stats ?? {}).map(([id, value]) => RATE_LABELS[id]
    ? `${id === 'manaCostReduction' ? '−' : '+'}${Math.round(value * 100)}% ${RATE_LABELS[id]}` : `+${value} ${STAT_LABELS[id]}`).join(', ');
}

export function heroItemDescription(item, hero) {
  if (isPudge(hero)) {
    if (item === ITEMS[AGHANIM.scepter.id]) return PUDGE.aghanim.scepter.description;
    if (item === ITEMS[AGHANIM.shard.id]) return PUDGE.aghanim.shard.description;
  }
  return item.description;
}

export function itemDescriptionText(item, hero) {
  const attributes = Object.entries(item.attributes ?? {}).map(([key, value]) =>
    `+${value} ${{ all: 'ко всем атрибутам', str: 'силы', agi: 'ловкости', int: 'интеллекта' }[key]}`);
  return [itemStatsText(item), ...attributes, heroItemDescription(item, hero)].filter(Boolean).join(' · ');
}

export function shopMarkup(attributeMarkup, itemType) {
  return `<header><strong>Магазин</strong><button type="button" class="shop-close" aria-label="Закрыть магазин">×</button></header>
    <small class="shop-destination" data-field="shop-destination"></small>
    <input class="shop-search" type="search" aria-label="Поиск предметов" placeholder="Поиск предметов" autocomplete="off">
    <nav class="shop-filters" aria-label="Категории магазина">
      ${Object.entries(FILTERS).map(([id, title]) =>
        `<button type="button" data-shop-filter="${id}" aria-pressed="${id === 'all'}">${title}</button>`).join('')}
    </nav>
    <div class="shop-list">
      ${GROUPS.map(([, title, ids], index) => `<section class="shop-group" data-shop-group="${index}">
        <h3>${title}</h3><div class="shop-grid">${ids.split(' ').map((id) => {
    const item = ITEMS[id];
    return `<div class="shop-entry" data-shop-entry="${id}">
      <button type="button" class="shop-item" data-buy="${id}" aria-describedby="shop-tip-${id}" aria-pressed="false">
        <span class="shop-item-art">${iconMarkup(getItemIcon({ id }))}</span>
        <b>${escapeLabel(item.name)}</b><strong data-field="price-${id}">${item.cost}</strong>
      </button>
      <div class="ability-tooltip" id="shop-tip-${id}" role="tooltip">
        <strong>${escapeLabel(item.name)}</strong><small>${itemType(item)} · ${item.cost} золота</small>
        ${id === WARD_ITEM ? '<small class="ward-stock" data-field="ward-stock"></small>' : ''}
        ${id === AGHANIM.shard.id ? '<small data-field="shop-shard-status"></small>' : ''}
        <span${id === AGHANIM.scepter.id || id === AGHANIM.shard.id ? ` data-field="shop-desc-${id}"` : ''}>${escapeLabel(item.description ?? '')}</span><span>${itemStatsText(item)}</span>
        <div data-field="attributes-shop-${id}">${attributeMarkup(item)}</div>
      </div>
    </div>`;
  }).join('')}</div></section>`).join('')}
    </div>
    <section class="shop-build" aria-label="Дерево сборки"></section>
    <div class="mobile-shop-actions mobile-only">
      <button type="button" data-mobile-buy>Купить</button>
      <button type="button" data-mobile-pin>В быструю покупку</button>
    </div>`;
}

export function createShop(root, engine, fields) {
  const tree = root.querySelector('.shop-build');
  const catalog = root.querySelector('.shop-list');
  const search = root.querySelector('.shop-search');
  const isMobile = () => Boolean(root.closest?.('[data-interface="mobile"]'));
  let selected = 'magic_wand';
  let descriptionOpen = false;
  let lastTree;
  let lastCatalog;
  let hoveredTip, focusedTip;
  let category = 'all';
  let lastTap, lastTapAt = -Infinity;
  root.querySelector('[data-mobile-buy]').addEventListener('click', () => purchase(selected));
  root.querySelector('[data-mobile-pin]').addEventListener('click', () => engine.pinQuickbuy(selected));
  const purchases = Object.keys(ITEMS).map((id) => {
    const button = root.querySelector(`[data-buy="${id}"]`);
    const entry = root.querySelector(`[data-shop-entry="${id}"]`);
    const tip = root.querySelector(`#shop-tip-${id}`);
    const placeTip = () => {
      tip.style.setProperty('--shop-tooltip-y', `${button.getBoundingClientRect().top}px`);
      tip.style.setProperty('--shop-tooltip-height', `${tip.offsetHeight}px`);
    };
    button.addEventListener('mouseenter', () => { hoveredTip = placeTip; placeTip(); });
    button.addEventListener('mouseleave', () => { if (hoveredTip === placeTip) hoveredTip = null; });
    button.addEventListener('focus', () => { focusedTip = placeTip; placeTip(); });
    button.addEventListener('blur', () => { if (focusedTip === placeTip) focusedTip = null; });
    button.addEventListener('click', (event) => {
      select(id, event.shiftKey);
      if (!isMobile() || event.shiftKey) return;
      showDescription();
      const now = performance.now();
      if (lastTap === id && now - lastTapAt <= 320) {
        purchase(id);
        lastTap = null;
      } else {
        lastTap = id;
        lastTapAt = now;
      }
    });
    button.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      purchase(id);
    });
    return { id, button, entry, price: fields[`price-${id}`], searchKey: `${ITEMS[id].name} ${id}`.toLowerCase() };
  });
  catalog.addEventListener('scroll', () => (hoveredTip ?? focusedTip)?.());
  const groups = GROUPS.map(([id, , entries], index) => {
    const ids = entries.split(' ');
    return [id, root.querySelector(`[data-shop-group="${index}"]`), purchases.filter(({ id }) => ids.includes(id))];
  });
  const filters = Object.keys(FILTERS).map((id) => [id, root.querySelector(`[data-shop-filter="${id}"]`)]);
  function filterCatalog() {
    const words = (search.value ?? '').toLowerCase().trim().split(/\s+/);
    for (const [id, group, entries] of groups) {
      for (const row of entries) row.entry.hidden = !words.every((word) => row.searchKey.includes(word));
      group.hidden = (category !== 'all' && category !== id) || entries.every(({ entry }) => entry.hidden);
    }
    catalog.scrollTop = 0;
  }
  search.addEventListener('input', filterCatalog);
  for (const [id, button] of filters) button.addEventListener('click', () => {
    category = id;
    for (const [key, tab] of filters) tab.setAttribute('aria-pressed', String(key === id));
    filterCatalog();
  });

  function select(id, shift) {
    selected = id;
    if (shift) engine.pinQuickbuy(id);
    drawTree(engine.state.hero);
  }

  function showDescription() {
    descriptionOpen = true;
    tree.classList.toggle('show-description', true);
  }

  tree.addEventListener('click', (event) => {
    const id = event.target.closest('[data-shop-part]')?.dataset.shopPart;
    if (!id) return;
    select(id, event.shiftKey);
    if (isMobile()) showDescription();
  });
  tree.addEventListener('contextmenu', (event) => {
    const id = event.target.closest('[data-shop-part]')?.dataset.shopPart;
    if (!id) return;
    event.preventDefault();
    purchase(id);
  });

  function recipePurchase(id, hero) {
    if (DISCOUNTED_ITEMS.has(id)) return null;
    if (!ITEMS[UPGRADE_COMPONENTS[id]?.at(-1)]?.recipeFor) return null;
    return getQuickbuyComponents(id, getAvailableItems(hero, engine.state).filter((item) => item.id !== id));
  }

  function canPurchaseParts(parts, hero) {
    return parts.length > 0 && hero.gold >= parts.reduce((total, part) => total + ITEMS[part].cost, 0)
      && canBuyItem(hero, parts[0], engine.state);
  }

  function purchase(id) {
    const hero = engine.state.hero;
    const parts = recipePurchase(id, hero);
    if (parts === null) engine.buyItem(hero.id, id);
    else if (canPurchaseParts(parts, hero)) {
      for (const part of parts) if (!engine.buyItem(hero.id, part)) break;
    }
  }

  function drawTree(hero) {
    const owned = [...hero.inventory, ...hero.backpack, ...hero.stash].filter(Boolean).map(({ id }) => id);
    const parts = (UPGRADE_COMPONENTS[selected] ?? []).map((id) => {
      const index = owned.indexOf(id);
      if (index >= 0) owned.splice(index, 1);
      return { id, owned: index >= 0 };
    });
    const signature = hero.heroId + '/' + selected + parts.map((part) => +part.owned).join('');
    if (signature === lastTree) return;
    lastTree = signature;
    for (const { id, button } of purchases) button.setAttribute('aria-pressed', String(selected === id));
    const node = (id, hasItem) => {
      const item = ITEMS[id];
      const label = `${item.name} · ${item.cost} золота${hasItem ? ' · Уже есть' : ''}`;
      const attributes = Object.entries(item.attributes ?? {}).map(([key, value]) =>
        `+${value} ${{ all: 'ко всем атрибутам', str: 'силы', agi: 'ловкости', int: 'интеллекта' }[key]}`).join(', ');
      const tip = [label, attributes, itemStatsText(item), heroItemDescription(item, hero)].filter(Boolean).join('\n');
      return `<button type="button" data-shop-part="${id}" class="${hasItem ? 'owned' : ''}"
        aria-label="${escapeLabel(label)}" title="${escapeLabel(tip)}">${iconMarkup(getItemIcon({ id }))}
        <small>${item.cost}</small>${hasItem ? '<span aria-hidden="true">✓</span>' : ''}</button>`;
    };
    const item = ITEMS[selected];
    const renderPart = ({ id, owned }) => node(id, owned);
    const partNodes = selected === 'power_treads'
      ? parts.slice(0, 2).map(renderPart).join('') + '<div class="shop-build-alternatives" aria-label="Любой один компонент атрибута">'
        + parts.filter(({ id }) => Object.hasOwn(TREAD_COMPONENTS, id)).map(renderPart).join('') + '</div>'
      : parts.map(renderPart).join('');
    const upgrades = Object.entries(UPGRADE_COMPONENTS).filter(([, recipe]) => recipe.includes(selected));
    tree.innerHTML = `<div class="shop-build-parent">${node(selected, false)}<strong>${escapeLabel(item.name)}</strong></div>
      <div class="mobile-shop-description mobile-only">${escapeLabel(itemDescriptionText(item, hero))}</div>
        ${parts.length ? `<div class="shop-build-parts">${partNodes}</div>` : ''}
      ${upgrades.length ? `<div class="shop-build-upgrades"><small>Улучшается в</small>${upgrades.map(([id]) => node(id, false)).join('')}</div>` : ''}`;
    attachIconFallbacks(tree);
  }

  function drawShop(hero) {
    const { state } = engine;
    const slots = [hero.inventory, hero.backpack, hero.stash, state.couriers[hero.team].cargo];
    const signature = [hero.id, hero.heroId, Math.floor(hero.gold), isInBaseShop(hero), hero.hasAghsShard,
      state.matchTime >= 0, state.wardShop[hero.team].stock, ...slots.map((items) => items.map(
        (item) => item ? `${item.id}:${item.charges}:${item.components?.length ?? 0}` : '',
      ).join(','))].join('|');
    if (signature === lastCatalog) return;
    lastCatalog = signature;
    for (const id of [AGHANIM.scepter.id, AGHANIM.shard.id]) {
      const description = heroItemDescription(ITEMS[id], hero);
      if (fields[`shop-desc-${id}`].textContent !== description) fields[`shop-desc-${id}`].textContent = description;
    }
    for (const { id, button, price } of purchases) {
      const parts = recipePurchase(id, hero);
      button.dataset.purchasable = String(parts ? canPurchaseParts(parts, hero) : canBuyItem(hero, id, state));
      if (id === AGHANIM.shard.id) {
        const status = hero.hasAghsShard ? 'Активно' : hasPendingShard(hero, state) ? 'Куплено'
          : state.matchTime < 0 ? 'С 0:00' : '';
        button.setAttribute('aria-disabled', String(Boolean(status)));
        fields['shop-shard-status'].textContent = status;
        price.textContent = status || ITEMS[id].cost;
      } else price.textContent = DISCOUNTED_ITEMS.has(id) ? getItemPrice(hero, id, state) : ITEMS[id].cost;
    }
    drawTree(hero);
  }
  drawShop.dismissDescription = () => {
    if (!descriptionOpen) return false;
    descriptionOpen = false;
    lastTap = null;
    tree.classList.toggle('show-description', false);
    return true;
  };
  return drawShop;
}
