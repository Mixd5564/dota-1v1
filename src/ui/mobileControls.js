import { getSellPrice, isInBaseShop, isItemReserved, ITEMS } from '../engine/items.js';
import { isPudge } from '../engine/heroes/pudge.js';
import { canCastPudge } from '../engine/heroes/pudgeCombat.js';
import { nearestVisibleEnemyHero } from '../input/abilityAim.js';
import { canCastTp } from '../engine/tp.js';
import { JOYSTICK_DEADZONE } from '../engine/touchControls.js';
import { fullscreenElement, supportsFullscreen, toggleFullscreen } from './fullscreen.js';
import { itemDescriptionText } from './shop.js';
import { bindPress, DOUBLE_TAP_INTERVAL, movedBeyondTap, outsideViewport, touchFeedback } from './mobileInput.js';
import { MOBILE_ICONS } from './mobileIcons.js';
import { getItemIcon, setIcon } from './icons.js';
import { AIM_RADIUS, ITEM_MODES, aimPoint, aimVector, castMobileAim, itemUnavailable, mobileTreeTarget, mobileUnitTarget, quickItemSlots } from './mobileAim.js';
import { minimapToWorld } from './minimap.js';

const STICK_RADIUS = 38;
const ORDER_INTERVAL = 36;
const COMMAND_GRACE = 180;
const STORAGE = { inventory: 'Инвентарь', backpack: 'Рюкзак', stash: 'Тайник' };

export function createMobileControls(root, surface, engine, camera, hud) {
  const doc = root.ownerDocument;
  root.insertAdjacentHTML('beforeend', `
    <div class="mobile-control-layer mobile-only" hidden>
      <button type="button" class="mobile-attack" data-combat="attack">${MOBILE_ICONS.attack}<span>Атака</span></button>
      <button type="button" class="mobile-last-hit" data-combat="lastHit">${MOBILE_ICONS.lastHit}<span>Ластхит</span></button>
      <button type="button" class="mobile-deny" data-combat="deny">${MOBILE_ICONS.deny}<span>Денай</span></button>
      <button type="button" class="mobile-stop" aria-label="Стоп (S)">Стоп</button>
      <button type="button" class="mobile-center">${MOBILE_ICONS.center}<span>Центр</span></button>
      <button type="button" class="mobile-pause" aria-label="Пауза">${MOBILE_ICONS.pause}</button>
      <button type="button" class="mobile-pack" aria-label="Управление вещами">${MOBILE_ICONS.pack}<span>Вещи</span><b class="stash-badge" hidden></b></button>
      <section class="mobile-storage" aria-label="Вещи" hidden>
        <header><strong>Вещи</strong><span data-pack-status></span><button type="button" data-pack-close aria-label="Закрыть">×</button></header>
        ${Object.entries(STORAGE).map(([storage, label]) => `<div class="mobile-storage-row">
          <span>${label}</span><div>${Array.from({ length: engine.state.hero[storage].length }, (_, slot) =>
            `<button type="button" data-pack-storage="${storage}" data-pack-slot="${slot}"><img alt="" hidden><b></b></button>`).join('')}</div>
        </div>`).join('')}
        <div class="mobile-storage-actions">
          <button type="button" data-pack-collect>Забрать всё</button>
          <button type="button" data-pack-deliver>Доставить курьером</button>
        </div>
        <div class="mobile-storage-actions">
          <button type="button" data-pack-transfer="inventory">В инвентарь</button>
          <button type="button" data-pack-transfer="backpack">В рюкзак</button>
          <button type="button" data-pack-sell>Продать</button>
        </div>
      </section>
      <div class="mobile-stick" aria-hidden="true" hidden><i></i></div>
      <div class="mobile-stick mobile-aim-stick" aria-hidden="true" hidden><i></i></div>
      <div class="mobile-quick-items" hidden>
        ${Array.from({ length: 3 }, () => '<button type="button" data-quick-item hidden><img alt=""><span></span><b></b></button>').join('')}
      </div>
      <div class="mobile-cancel" aria-hidden="true" hidden><span>×</span><small>Отмена</small></div>
      <section class="mobile-item-menu" aria-label="Управление предметом" hidden>
        <header><strong></strong><button type="button" data-item-close aria-label="Закрыть">×</button></header>
        <p></p><button type="button" data-item-sell></button>
        <label>Перенести в <select data-item-destination></select></label>
        <button type="button" data-item-move>Перенести</button>
      </section>
    </div>`);
  doc.body.insertAdjacentHTML('beforeend', `
    <section class="mobile-orientation" aria-label="Ориентация устройства" hidden>
      <svg viewBox="0 0 64 64" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.5">
        <rect x="22" y="12" width="22" height="38" rx="4" transform="rotate(-38 33 31)"/>
        <path d="M47 13a22 22 0 0 1 4 25m-8-4 8 6 6-8M17 51a22 22 0 0 1-4-25m8 4-8-6-6 8"/>
      </svg>
      <strong>Поверните телефон горизонтально для игры</strong>
      <button type="button">Во весь экран</button>
    </section>`);
  const layer = root.querySelector('.mobile-control-layer');
  const sandbox = root.querySelector('.sandbox-panel');
  const minimap = root.querySelector('#minimap');
  const orientation = doc.querySelector('.mobile-orientation');
  const fullscreen = orientation.querySelector('button');
  fullscreen.hidden = !supportsFullscreen(doc);
  fullscreen.addEventListener('click', async () => {
    await toggleFullscreen(doc);
    if (fullscreenElement(doc)) {
      try { await doc.defaultView.screen.orientation?.lock?.('landscape'); } catch { /* Rotation is also handled by resize. */ }
    }
  });
  const stick = layer.querySelector('.mobile-stick');
  const knob = stick.querySelector('i');
  const aimStick = layer.querySelector('.mobile-aim-stick');
  const aimKnob = aimStick.querySelector('i');
  const quickItems = layer.querySelector('.mobile-quick-items');
  const quickButtons = [...quickItems.children];
  const cancel = layer.querySelector('.mobile-cancel');
  const pack = layer.querySelector('.mobile-pack');
  const badge = pack.querySelector('.stash-badge');
  const drawer = layer.querySelector('.mobile-storage');
  const packStatus = drawer.querySelector('[data-pack-status]');
  const packCollect = drawer.querySelector('[data-pack-collect]');
  const packDeliver = drawer.querySelector('[data-pack-deliver]');
  const packSell = drawer.querySelector('[data-pack-sell]');
  const packTransfers = [...drawer.querySelectorAll('[data-pack-transfer]')];
  const packSlots = [...drawer.querySelectorAll('[data-pack-storage]')].map((button) => ({
    button, image: button.querySelector('img'), count: button.querySelector('b'),
    storage: button.dataset.packStorage, slot: Number(button.dataset.packSlot),
  }));
  let selectedItem;
  const itemMenu = layer.querySelector('.mobile-item-menu');
  const destination = itemMenu.querySelector('select');
  const sell = itemMenu.querySelector('[data-item-sell]');
  const move = itemMenu.querySelector('[data-item-move]');
  let mobile = false, portrait = false, observedHero, wasPlayable = false;
  let movement, pan, aim, pendingRaze, lastConsumable, managed, cancelBounds, minimapBounds;
  let quickSignature, quickSlots = [];
  let nextOrder = -Infinity, followAt = 0, exploringMap = false;
  const playable = () => mobile && !portrait && !hud.menuOpen && !hud.settingsOpen
    && !engine.paused && !engine.state.matchResult;
  const combatReady = () => playable() && engine.state.hero.alive && !hud.shopOpen && !hud.talentsOpen && !managed && !sandbox.open
    && !root.classList.contains('mobile-items-open');

  function center() {
    followAt = 0;
    const hero = engine.state.hero;
    camera.centerOn(hero.x, hero.y);
  }
  bindPress(layer.querySelector('.mobile-center'), center);
  bindPress(layer.querySelector('.mobile-pause'), () => hud.toggleQuickPause());
  bindPress(layer.querySelector('.mobile-stop'), () => {
    if (!combatReady()) return;
    endAim(true);
    if (movement) anchorStick(movement.lastX, movement.lastY);
    engine.issueStopCommand(engine.state.hero.id);
  });
  for (const button of layer.querySelectorAll('[data-combat]')) {
    bindPress(button, () => {
      if (combatReady()) {
        endAim(true);
        const hero = engine.state.hero;
        if (engine.issueMobileAttack(hero.id, button.dataset.combat) && movement) {
          const now = performance.now();
          movement.attackGraceUntil = now + COMMAND_GRACE;
          movement.attackUntil = now + 1200;
          movement.attackCooldown = hero.cooldownRemaining;
        }
      }
    });
  }
  bindPress(pack, () => {
    if (!playable()) return;
    if (sandbox.open) sandbox.open = false;
    root.classList.toggle('mobile-items-open');
    selectedItem = null;
    stopMovement();
    endAim(true);
    closeItemMenu();
    drawStorage();
  });
  drawer.querySelector('[data-pack-close]').addEventListener('click', () => {
    root.classList.remove('mobile-items-open');
    drawStorage();
  });
  packCollect.addEventListener('click', () => engine.collectStash(engine.state.hero.id));
  packDeliver.addEventListener('click', () => engine.commandCourierDeliver(engine.state.hero.team));
  packSell.addEventListener('click', () => {
    if (!selectedItem) return;
    engine.sellItem(engine.state.hero.id, selectedItem.slot, selectedItem.storage);
    selectedItem = null;
    drawStorage();
  });
  function moveSelected(to) {
    const { hero } = engine.state;
    const { storage, slot } = selectedItem;
    engine.moveItem(hero.id, { storage, slot }, to);
    selectedItem = null;
    drawStorage();
  }
  for (const button of packTransfers) {
    button.addEventListener('click', () => {
      if (!selectedItem) return;
      const storage = button.dataset.packTransfer;
      const slot = engine.state.hero[storage].indexOf(null);
      if (slot >= 0) moveSelected({ storage, slot });
    });
  }
  for (const { button, storage, slot } of packSlots) {
    button.addEventListener('click', () => {
      const { hero } = engine.state;
      const item = hero[storage][slot];
      if (selectedItem?.storage === storage && selectedItem.slot === slot) selectedItem = null;
      else if (selectedItem && (isInBaseShop(hero) || storage !== 'stash' && selectedItem.storage !== 'stash')) {
        moveSelected({ storage, slot });
        return;
      } else if (item) selectedItem = { storage, slot, id: item.id, instance: item.instance };
      drawStorage();
    });
  }

  function drawStorage() {
    const { state } = engine;
    const { hero } = state;
    const count = hero.stash.filter(Boolean).length;
    if (badge.textContent !== String(count)) badge.textContent = count;
    badge.hidden = count === 0;
    const open = root.classList.contains('mobile-items-open');
    drawer.hidden = !open;
    pack.setAttribute('aria-expanded', String(open));
    pack.setAttribute('aria-label', count ? `Вещи, в тайнике ${count}` : 'Управление вещами');
    if (!open) { selectedItem = null; return; }
    const selected = selectedItem && hero[selectedItem.storage][selectedItem.slot];
    if (selectedItem && (!selected || selected.id !== selectedItem.id || selected.instance !== selectedItem.instance)) selectedItem = null;
    const courier = state.couriers[hero.team], atBase = isInBaseShop(hero);
    const status = !courier.alive ? `Возродится через ${Math.ceil(courier.respawnTimer)} с`
      : { idle_base: 'На базе', delivering: 'Доставляет', returning: 'Возвращается' }[courier.status];
    const label = `Курьер · ${status}${courier.cargo.length ? ` · груз: ${courier.cargo.length}` : ''}`;
    if (packStatus.textContent !== label) packStatus.textContent = label;
    packCollect.disabled = !hero.alive || !atBase || !count;
    packDeliver.disabled = !hero.alive || !courier.alive || !(count || courier.cargo.length) || courier.status === 'delivering';
    packSell.disabled = !selectedItem || selected.id === 'aghanims_shard'
      || (selectedItem.storage === 'stash' && !atBase) || isItemReserved(hero, selected, state);
    for (const button of packTransfers) {
      const storage = button.dataset.packTransfer;
      button.disabled = !hero.alive || !selectedItem || selectedItem.storage === storage
        || selectedItem.storage === 'stash' && !atBase || !hero[storage].includes(null);
    }
    for (const { button, image, count: charges, storage, slot } of packSlots) {
      const item = hero[storage][slot];
      const active = selectedItem?.storage === storage && selectedItem.slot === slot;
      setIcon(image, getItemIcon(item));
      const quantity = String(item?.charges ?? '');
      if (charges.textContent !== quantity) charges.textContent = quantity;
      const name = `${STORAGE[storage]} ${slot + 1} · ${item ? ITEMS[item.id].name : 'Свободно'}`;
      if (button.getAttribute('aria-label') !== name) button.setAttribute('aria-label', name);
      button.classList.toggle('selected', active);
      button.classList.toggle('occupied', Boolean(item));
    }
  }
  sandbox.addEventListener('toggle', () => {
    if (!mobile || !sandbox.open) return;
    stopMovement();
    endAim(true);
    closeItemMenu();
    root.classList.remove('mobile-items-open');
  });

  function closeItemMenu() {
    if (!managed) return false;
    managed = null;
    itemMenu.hidden = true;
    return true;
  }
  itemMenu.querySelector('[data-item-close]').addEventListener('click', closeItemMenu);
  itemMenu.addEventListener('change', () => { if (managed) managed.selected = destination.value; });
  sell.addEventListener('click', () => {
    if (managed) engine.sellItem(engine.state.hero.id, managed.slot, managed.storage);
    closeItemMenu();
  });
  move.addEventListener('click', () => {
    if (!managed || !destination.value) return;
    const [storage, slot] = destination.value.split(':');
    engine.moveItem(engine.state.hero.id, { storage: managed.storage, slot: managed.slot }, { storage, slot: Number(slot) });
    closeItemMenu();
  });
  function drawItemMenu() {
    if (!managed) return;
    if (!hud.shopOpen) return closeItemMenu();
    if (managed.storage === 'tpSlot') return;
    const { state } = engine;
    const { hero } = state;
    const item = hero[managed.storage][managed.slot];
    if (!item || item.instance !== managed.instance || item.id !== managed.id) return closeItemMenu();
    const signature = [isInBaseShop(hero), ...Object.keys(STORAGE).flatMap((key) => hero[key].map((entry) => entry?.id))].join('|');
    if (signature !== managed.signature) {
      managed.signature = signature;
      destination.replaceChildren();
      for (const [storage, label] of Object.entries(STORAGE)) {
        if ((managed.storage === 'stash' || storage === 'stash') && !isInBaseShop(hero)) continue;
        const group = doc.createElement('optgroup');
        group.label = label;
        hero[storage].forEach((current, slot) => {
          if (storage === managed.storage && slot === managed.slot) return;
          const option = doc.createElement('option');
          option.value = `${storage}:${slot}`;
          option.textContent = `${slot + 1} · ${current ? ITEMS[current.id].name : 'Свободно'}`;
          group.append(option);
        });
        destination.append(group);
      }
      if (managed.selected && [...destination.options].some(({ value }) => value === managed.selected)) {
        destination.value = managed.selected;
      }
    }
    const seconds = Math.ceil(item.fullSellTimer ?? 0);
    const label = `Продать за ${Math.floor(getSellPrice(item))} · ${seconds ? `100% · ${seconds} с` : '50%'}`;
    if (sell.textContent !== label) sell.textContent = label;
    const reserved = isItemReserved(hero, item, state);
    sell.disabled = reserved || item.id === 'aghanims_shard';
    move.disabled = !destination.value;
  }
  function openItemMenu(button) {
    const dataset = button.dataset;
    const tp = button.classList.contains('tp-slot');
    const storage = tp ? 'tpSlot' : dataset.backpackSlot !== undefined ? 'backpack' : dataset.stashSlot !== undefined ? 'stash' : 'inventory';
    const slot = Number(dataset.backpackSlot ?? dataset.stashSlot ?? dataset.itemSlot);
    const { hero } = engine.state;
    const stored = hero[storage];
    const item = tp ? stored : stored[slot];
    if (!item) return;
    managed = { storage, slot, id: item.id, instance: item.instance };
    const spec = ITEMS[item.id];
    itemMenu.querySelector('strong').textContent = spec.name;
    itemMenu.querySelector('p').textContent = itemDescriptionText(spec, hero);
    itemMenu.classList.toggle('read-only', tp);
    itemMenu.hidden = false;
    drawItemMenu();
  }
  root.addEventListener('click', (event) => {
    if (!playable() || !hud.shopOpen || hud.inspectedUnit) return;
    const button = event.target.closest('[data-item-slot],[data-backpack-slot],[data-stash-slot],.tp-slot');
    if (!button) return;
    openItemMenu(button);
  });

  function stopMovement() {
    if (!movement) return;
    const { id, sent, hero } = movement;
    movement = null;
    if (sent && hero === engine.state.hero) engine.issueJoystick(hero.id, 0, 0);
    if (surface.hasPointerCapture(id)) surface.releasePointerCapture(id);
    stick.hidden = true;
  }
  function stopPan() {
    const id = pan?.id;
    pan = null;
    if (id !== undefined && surface.hasPointerCapture(id)) surface.releasePointerCapture(id);
  }
  function anchorStick(x, y) {
    Object.assign(movement, { x, y, lastX: x, lastY: y, dx: 0, dy: 0, sent: false,
      approachAt: 0, attackGraceUntil: 0, attackUntil: 0 });
    nextOrder = -Infinity;
    stick.style.transform = `translate3d(${x}px,${y}px,0)`;
    knob.style.transform = 'translate3d(0,0,0)';
    stick.classList.remove('is-engaged');
    stick.hidden = false;
  }
  function overCancel(x, y) {
    if (cancel.hidden) return false;
    const { left, right, top, bottom } = cancelBounds ??= cancel.getBoundingClientRect();
    return x >= left && x < right && y >= top && y < bottom;
  }
  function mapPoint(x, y) {
    const bounds = minimapBounds ??= minimap?.getBoundingClientRect();
    if (!bounds || x < bounds.left || x >= bounds.right || y < bounds.top || y >= bounds.bottom) return null;
    return minimapToWorld(x, y, bounds);
  }
  function endAim(cancelled = false) {
    cancelBounds = minimapBounds = undefined;
    const previous = aim;
    aim = null;
    if (cancelled) pendingRaze = null;
    if (previous?.button.hasPointerCapture(previous.id)) previous.button.releasePointerCapture(previous.id);
    if (previous?.mode === 'tp') minimap?.classList.remove('tp-map-aiming');
    cancel.classList.remove('is-targeted');
    cancel.hidden = true;
    aimStick.hidden = true;
  }
  function reset() {
    stopMovement();
    stopPan();
    pendingRaze = null;
    lastConsumable = null;
    exploringMap = false;
    followAt = 0;
    endAim();
    closeItemMenu();
    root.classList.remove('mobile-items-open');
  }
  function stickOrder(now) {
    if (!movement || pendingRaze || sampleHeroBusy()) return;
    const hero = movement.hero;
    if (movement.approachAt) {
      if (now < movement.approachAt || hero.hasAimedOrder || hero.dismemberOrder || hero.itemOrder || hero.wardOrder || hero.treeOrder) return;
      movement.approachAt = 0;
    }
    // Let the online snapshot acknowledge the attack before a held stick can replace it.
    if (movement.attackGraceUntil > now) return;
    if (movement.attackUntil > now && movement.hero.attackTargetId
      && movement.hero.cooldownRemaining <= movement.attackCooldown) return;
    const { dx, dy, sent } = movement;
    const active = Math.hypot(dx, dy) > JOYSTICK_DEADZONE;
    if (active === sent && (!active || now < nextOrder)) return;
    engine.issueJoystick(engine.state.hero.id, active ? dx : 0, active ? dy : 0);
    movement.sent = active;
    nextOrder = now + ORDER_INTERVAL;
  }
  function sampleHeroBusy() {
    const hero = engine.state.hero;
    return hero.casting || hero.tpChannel || hero.modifiers.cyclone || hero.modifiers.fear;
  }
  surface.addEventListener('pointerdown', (event) => {
    if (!playable() || hud.shopOpen || managed || sandbox.open || event.button !== 0) {
      if (mobile && event.button === 0) hud.closeMobileStats();
      return;
    }
    const closedTip = hud.dismissDescriptions();
    const closedPack = root.classList.contains('mobile-items-open');
    root.classList.remove('mobile-items-open');
    const { clientX: x, clientY: y, pointerId: id } = event;
    if (x < camera.width * .38 && y > camera.height * .56 && combatReady()) {
      if (movement) return;
      movement = { id, hero: engine.state.hero };
      anchorStick(x, y);
    } else {
      if (pan) return;
      pan = { id, x, y, startX: x, startY: y, dragged: false, dismissed: closedTip || closedPack };
    }
    surface.setPointerCapture(id);
    event.preventDefault();
  });
  surface.addEventListener('pointermove', ({ clientX: x, clientY: y, pointerId }) => {
    if (movement?.id === pointerId) {
      if (outsideViewport(x, y, camera.width, camera.height)) return stopMovement();
      const rx = x - movement.x, ry = y - movement.y;
      const distance = Math.hypot(rx, ry);
      const scale = Math.max(STICK_RADIUS, distance);
      if (Math.hypot(x - movement.lastX, y - movement.lastY) > 4) {
        movement.approachAt = 0;
        movement.attackGraceUntil = 0;
        movement.attackUntil = 0;
      }
      movement.lastX = x;
      movement.lastY = y;
      movement.dx = rx / scale;
      movement.dy = ry / scale;
      knob.style.transform = `translate3d(${movement.dx * STICK_RADIUS}px,${movement.dy * STICK_RADIUS}px,0)`;
      const engaged = distance > STICK_RADIUS * JOYSTICK_DEADZONE;
      stick.classList.toggle('is-engaged', engaged);
      if (engaged) stick.style.setProperty('--stick-angle', `${Math.atan2(rx, -ry)}rad`);
      stickOrder(performance.now());
    } else if (pan?.id === pointerId) {
      if (outsideViewport(x, y, camera.width, camera.height)) {
        stopPan();
        return;
      }
      pan.dragged ||= movedBeyondTap(pan, x, y);
      if (pan.dragged) {
        camera.panBy(pan.x - x, pan.y - y);
        followAt = performance.now() + 3500;
      }
      pan.x = x;
      pan.y = y;
    }
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    surface.addEventListener(type, (event) => {
      if (movement?.id === event.pointerId) stopMovement();
      if (pan?.id !== event.pointerId) return;
      if (!pan.dragged && !pan.dismissed && type === 'pointerup' && combatReady()) {
        const point = camera.screenToWorld(event.clientX, event.clientY);
        const rune = engine.getRuneAt(point.x, point.y);
        if (rune) engine.issueRuneCommand(rune.id, engine.state.hero.id);
      }
      pan = null;
    });
  }

  function drawQuickItems(hero, active) {
    if (!active) {
      if (!quickItems.hidden) quickItems.hidden = true;
      return;
    }
    const signature = hero.inventory.map((item) => item?.id).join('|');
    if (signature !== quickSignature) {
      quickSignature = signature;
      quickSlots = quickItemSlots(hero.inventory);
      quickButtons.forEach((button, index) => {
        button.hidden = quickSlots[index] === undefined;
        button.dataset.quickItem = quickSlots[index] ?? '';
        if (!button.hidden) button.setAttribute('aria-label', ITEMS[hero.inventory[quickSlots[index]].id].name);
      });
    }
    const empty = quickSlots.length === 0;
    if (quickItems.hidden !== empty) quickItems.hidden = empty;
    for (const [index, slot] of quickSlots.entries()) {
      const button = quickButtons[index];
      const item = hero.inventory[slot];
      const [icon, charges, cooldown] = button.children;
      setIcon(icon, getItemIcon(item));
      button.classList.toggle('is-cooling', itemUnavailable(item));
      const count = item.charges ?? '';
      if (charges.textContent !== String(count)) charges.textContent = count;
      const seconds = Math.ceil(Math.max(item.cooldown || 0, item.backpackCooldown || 0));
      const remaining = seconds || '';
      if (cooldown.textContent !== String(remaining)) cooldown.textContent = remaining;
    }
  }

  root.addEventListener('pointerdown', (event) => {
    if (!combatReady() || aim || event.button !== 0) return;
    const button = event.target.closest('.ability-icon,[data-item-slot],[data-quick-item],.tp-slot');
    if (!button || button.disabled || hud.inspectedUnit) return;
    const ability = button.closest('[data-slot]')?.dataset.slot;
    const hero = engine.state.hero;
    const pudge = isPudge(hero);
    hud.dismissDescriptions();
    const tp = button.classList.contains('tp-slot');
    const slot = tp ? null : Number(button.dataset.quickItem ?? button.dataset.itemSlot);
    const item = hero.inventory[slot];
    if (ability === 'P' || (!ability && !item && !tp)) return;
    if (tp && !canCastTp(engine.state, hero)) return;
    const directional = ability && (pudge ? 'QR' : 'QWE').includes(ability);
    if (directional && pudge && !canCastPudge(engine.state, hero, ability)) return;
    const mode = ability ? directional && (pudge ? ability === 'Q' ? 'hook' : 'bite' : 'raze')
      : tp ? 'tp' : ITEM_MODES[item.id];
    touchFeedback(button);
    if (!mode) {
      if (ability) engine.castAbility(hero.id, ability);
      else {
        const time = performance.now();
        const consumable = item.id === 'salve' || item.id === 'clarity';
        if (consumable && item === lastConsumable?.item && time - lastConsumable.time <= DOUBLE_TAP_INTERVAL) return;
        if (engine.useItem(hero.id, slot) === true && consumable) lastConsumable = { item, time };
      }
      event.preventDefault();
      return;
    }
    const { clientX: x, clientY: y } = event;
    aim = { id: event.pointerId, button, ability, item, slot, mode, startX: x, startY: y,
      bottomGap: camera.height - y, pointer: { x, y } };
    cancel.hidden = false;
    aimStick.hidden = false;
    aimStick.classList.remove('is-engaged');
    aimStick.style.transform = `translate3d(${x}px,${Math.min(y, camera.height - AIM_RADIUS - 7)}px,0)`;
    aimKnob.style.transform = 'translate3d(0,0,0)';
    if (mode === 'tp') minimap?.classList.add('tp-map-aiming');
    button.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  root.addEventListener('pointermove', (event) => {
    if (aim?.id !== event.pointerId) return;
    if (outsideViewport(event.clientX, event.clientY, camera.width, camera.height)) return endAim(true);
    aim.pointer.x = event.clientX;
    aim.pointer.y = event.clientY;
    const { dx, dy, aimed } = aimVector(aim, event.clientX, event.clientY);
    aimKnob.style.transform = `translate3d(calc(${dx * 16}px * var(--m-combat-scale)),calc(${dy * 16}px * var(--m-combat-scale)),0)`;
    aimStick.classList.toggle('is-engaged', aimed);
    aimStick.style.setProperty('--stick-angle', `${Math.atan2(dx, -dy)}rad`);
    cancel.classList.toggle('is-targeted', overCancel(event.clientX, event.clientY));
  });

  function applyAim(current, { clientX: x, clientY: y }) {
    return castMobileAim(engine, camera, current, x, y, {
      cancelled: outsideViewport(x, y, camera.width, camera.height) || overCancel(x, y),
      tpPoint: current.mode === 'tp' ? mapPoint(x, y) : null,
      aimRaze(point, ability) {
        pendingRaze = { angle: point.angle, ability, expires: performance.now() + 850 };
        engine.issueFaceCommand(engine.state.hero.id, point.x, point.y);
        return true;
      },
    });
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    root.addEventListener(type, (event) => {
      if (aim?.id !== event.pointerId) return;
      const commit = type === 'pointerup' && combatReady();
      if (commit && applyAim(aim, event) && movement && ['bite', 'treeTarget', 'treePlacement', 'wardPlacement', 'cycloneTarget'].includes(aim.mode)) {
        movement.approachAt = performance.now() + COMMAND_GRACE;
      }
      endAim(!commit);
    });
  }
  doc.defaultView.addEventListener('blur', reset);
  doc.addEventListener('visibilitychange', () => { if (doc.hidden) reset(); });
  return {
    reset,
    shopChanged(open) {
      if (open) {
        stopMovement();
        endAim(true);
      } else closeItemMenu();
    },
    dismissDescriptions() {
      const hadItemMenu = closeItemMenu();
      const hadPack = root.classList.contains('mobile-items-open');
      if (hadPack) root.classList.remove('mobile-items-open');
      return hadItemMenu || hadPack;
    },
    hide() {
      reset();
      layer.hidden = true;
      orientation.hidden = true;
    },
    setMode(enabled, rotated) {
      cancelBounds = minimapBounds = undefined;
      if (mobile !== enabled || portrait !== rotated) reset();
      mobile = enabled;
      portrait = rotated;
      orientation.hidden = !portrait || hud.menuOpen;
    },
    explore(active) {
      exploringMap = active;
      followAt = performance.now() + 3500;
    },
    frame(dt, now) {
      const hero = engine.state.hero;
      const active = playable();
      orientation.hidden = !portrait || hud.menuOpen;
      if (observedHero !== hero || wasPlayable && !active) reset();
      observedHero = hero;
      wasPlayable = active;
      if (layer.hidden === active) layer.hidden = !active;
      if (!active) return;
      const ready = combatReady();
      drawQuickItems(hero, ready && !hud.inspectedUnit);
      if (!ready) {
        pendingRaze = null;
        stopMovement();
        stopPan();
        if (aim) endAim(true);
      } else {
        if (pendingRaze) {
          const delta = pendingRaze.angle - hero.angle;
          if (now >= pendingRaze.expires) pendingRaze = null;
          else if (Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) < .055) {
            engine.castAbility(hero.id, pendingRaze.ability);
            pendingRaze = null;
          }
        } else stickOrder(now);
      }
      if (hero.alive && !pan && !exploringMap && now >= followAt) camera.follow(hero.x, hero.y, dt);
      drawItemMenu();
      drawStorage();
    },
    get pointer() { return aim?.pointer; },
    get worldAim() {
      if (!aim) return null;
      const { x, y } = aim.pointer;
      const vector = aimVector(aim, x, y);
      if (aim.mode === 'tp' && vector.aimed) {
        const point = mapPoint(x, y);
        return point ?? aimPoint(camera, engine.state.hero, aim, vector);
      }
      return aimPoint(camera, engine.state.hero, aim, vector);
    },
    get itemAim() { return aim?.mode && !aim.ability ? aim : null; },
    get abilityAim() { return aim?.ability ?? null; },
    get targetId() {
      if (aim?.mode !== 'cycloneTarget' && aim?.mode !== 'bite') return null;
      const vector = aimVector(aim, aim.pointer.x, aim.pointer.y);
      const { state } = engine;
      const target = vector.aimed ? mobileUnitTarget(state, aim.mode, aimPoint(camera, state.hero, aim, vector))
        : aim.mode === 'bite' ? nearestVisibleEnemyHero(state) : state.hero;
      return target?.id ?? null;
    },
    get rangeHover() {
      return aim?.item && aim.mode ? { itemIndex: aim.slot } : null;
    },
    treeTarget(point) { return aim?.mode === 'treeTarget' ? mobileTreeTarget(engine.state, aim, point) : null; },
  };
}
