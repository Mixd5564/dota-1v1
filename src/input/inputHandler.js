import { getManaCost } from '../engine/modifiers.js';
import { ABILITY_KEYS } from '../engine/abilities.js';
import { isPudge, PUDGE } from '../engine/heroes/pudge.js';
import { canCastPudge, isRestrained } from '../engine/heroes/pudgeCombat.js';
import { isItemEnabled, isWtfMode } from '../engine/config.js';
import { canCastTp, TP_DOUBLE_PRESS_MS, TP_SCROLL } from '../engine/tp.js';
import { isHoverTarget } from '../engine/targeting.js';
import { findTreeAt } from '../engine/trees.js';
import { getTreeItem, ITEMS } from '../engine/items.js';
import { getInspectableUnit, isEntityVisible, isPointVisible } from '../engine/vision.js';
import { getWardItem } from '../engine/wards.js';
import { createSettingsStore, isTalentBind, matchKeyboardEvent, matchMouseEvent, TALENT_BINDS } from '../settings/settingsStore.js';
import { biteTarget, canSelfCastItem, selfCastItem } from './abilityAim.js';

const HOLD_MS = 180;
const PULSE_MS = 450;
const RIGHT_REPEAT_MS = 95;
const RIGHT_MARKER_MS = 250;
const ITEM_DOUBLE_PRESS_MS = 320;

export function createInputHandler(canvas, engine, camera, hud, {
  settings = hud?.settings ?? createSettingsStore(),
  events = window,
  now = () => performance.now(),
  isMobile = () => false,
} = {}) {
  let pointer = null;
  let altPressed = false;
  let drag = null;
  let rightRepeat = null;
  let edgePointer = null;
  events.addEventListener('pointermove', event => {
    if (event.pointerType === 'mouse') edgePointer = getPosition(event);
  });
  events.addEventListener('pointerout', event => { if (!event.relatedTarget) edgePointer = null; });
  let attackMoveMode = false;
  let aimedItem = null;
  let aimedAbility = null;
  let selection = null;
  let lastTpAt = -Infinity;
  let lastItemAt = -Infinity;
  let lastConsumable;
  let pulseUntil = -Infinity;
  let observedHero = engine.state.hero;
  let wasAlive = observedHero.alive;
  const blocked = () => isMobile() || hud?.menuOpen || hud?.settingsOpen || engine.paused || Boolean(engine.state.matchResult);

  const stopRightRepeat = () => { rightRepeat = null; };
  let quickcast = settings.getSettings().quickcastHook;
  settings.subscribe(({ autoRepeatRightClick, quickcastHook }) => {
    if (!autoRepeatRightClick) stopRightRepeat();
    if (quickcast !== quickcastHook) {
      cancelAim();
      quickcast = quickcastHook;
    }
  });

  function cancelAim() {
    aimedItem = null;
    aimedAbility = null;
    lastTpAt = -Infinity;
    lastItemAt = -Infinity;
    setAttackMoveMode(false);
  }

  function setAttackMoveMode(active) {
    attackMoveMode = active;
    if (active) {
      stopRightRepeat();
      aimedItem = null;
      aimedAbility = null;
      lastTpAt = -Infinity;
      lastItemAt = -Infinity;
    }
    canvas.style.cursor = active || aimedItem || aimedAbility ? 'crosshair' : '';
  }

  function activateItem(slot, selfCast = false) {
    if (blocked()) return;
    const hero = engine.state.hero;
    const item = hero.inventory[slot];
    const previous = aimedItem;
    const time = now();
    const doublePress = time - lastItemAt <= ITEM_DOUBLE_PRESS_MS;
    cancelAim();
    stopRightRepeat();
    const consumable = item?.id === 'salve' || item?.id === 'clarity';
    if (consumable && item === lastConsumable?.item && time - lastConsumable.time <= ITEM_DOUBLE_PRESS_MS) return;
    const mode = engine.useItem(hero.id, slot);
    if (consumable && mode === true) lastConsumable = { item, time };
    const same = previous?.mode === mode && previous?.slot === slot && previous?.item === item;
    const doubleCast = canSelfCastItem(mode);
    if (doubleCast && (selfCast || (same && doublePress))) {
      selfCastItem(engine, mode, slot);
      return;
    }
    if (['wardPlacement', 'blinkPlacement', 'treeTarget', 'treePlacement', 'cycloneTarget', 'grenadePlacement'].includes(mode)) {
      aimedItem = same && !doubleCast ? null : { slot, mode, item };
      lastItemAt = doubleCast ? time : -Infinity;
      setAttackMoveMode(false);
    }
  }

  function activateTp(hotkey = false, selfCast = false) {
    if (blocked()) return;
    stopRightRepeat();
    const time = now();
    const same = aimedItem?.mode === 'tp';
    const doublePress = time - lastTpAt <= TP_DOUBLE_PRESS_MS;
    cancelAim();
    if (!canCastTp(engine.state, engine.state.hero)) return;
    if (selfCast || (same && doublePress)) {
      selfCastItem(engine, 'tp');
      return;
    }
    if (!hotkey && same) return;
    aimedItem = { mode: 'tp' };
    lastTpAt = time;
    setAttackMoveMode(false);
  }

  function selectTpTarget(x, y) {
    if (blocked() || aimedItem?.mode !== 'tp') return false;
    if (engine.issueTpCommand(x, y)) cancelAim();
    return true;
  }

  function getPosition(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function treeAt(x, y) {
    const state = engine.state;
    const selectable = (tree) => !tree.isPlanted || isPointVisible(state, state.hero.team, tree.x, tree.y);
    const trunk = findTreeAt(state.trees, x, y);
    if (trunk && selectable(trunk)) return trunk;
    if (!camera.worldToScreen) return null;
    let nearest;
    let best = Infinity;
    for (const tree of state.trees) {
      if (!tree.alive || Math.hypot(tree.x - x, tree.y - y) > 85 || !selectable(tree)) continue;
      const crown = camera.worldToScreen(tree.x, tree.y, tree.radius * 2.45);
      const edge = camera.worldToScreen(tree.x + tree.radius * 1.65, tree.y, tree.radius * 2.45);
      const delta = Math.hypot(crown.x - pointer.x, crown.y - pointer.y);
      if (delta > Math.abs(edge.x - crown.x) || delta >= best) continue;
      nearest = tree;
      best = delta;
    }
    return nearest;
  }

  function currentTarget({ x, y }, attackClick) {
    const allowAlly = attackClick || settings.getSettings().rightClickDeny;
    const picked = pointer && camera.pick?.(pointer.x, pointer.y);
    if (picked && engine.getTargetAt(picked.x, picked.y, allowAlly, !attackClick)?.id === picked.id) return picked;
    return engine.getTargetAt(x, y, allowAlly, !attackClick);
  }

  function selectHero(source) {
    const time = now();
    cancelAim();
    hud?.inspect?.(null);
    pulseUntil = time + PULSE_MS;
    selection = { source, started: time, following: false };
    camera.centerOn(engine.state.hero.x, engine.state.hero.y);
  }

  function commitAbility(slot, screen) {
    const hero = engine.state.hero;
    if (slot === 'Q') {
      if (!screen) return engine.castAbility(hero.id, slot);
      const { x, y } = camera.screenToWorld(screen.x, screen.y);
      return engine.issueHookCommand(hero.id, x, y);
    }
    const target = screen && biteTarget(engine.state, camera, screen);
    return target && engine.issueDismemberCommand(target.id, hero.id);
  }

  function activateAbility(slot) {
    if (blocked()) return;
    const { state } = engine;
    const { hero } = state;
    const previous = aimedAbility;
    cancelAim();
    stopRightRepeat();
    if (isPudge(hero) && (slot === 'Q' || slot === 'R')) {
      if (!canCastPudge(state, hero, slot)) return;
      if (slot === 'Q' && settings.getSettings().quickcastHook) commitAbility(slot, pointer ?? edgePointer);
      else if (previous !== slot) {
        aimedAbility = slot;
        canvas.style.cursor = 'crosshair';
      }
    } else engine.castAbility(hero.id, slot);
  }

  function runBinding(event, matches, source) {
    const { binds } = settings.getSettings();
    if (hud?.talentsOpen) {
      const side = matches(event, binds[TALENT_BINDS.left]) ? 'left'
        : matches(event, binds[TALENT_BINDS.right]) ? 'right' : null;
      if (side) {
        event.preventDefault();
        if (!event.repeat && !event.ctrlKey) hud.learnNextTalent(side);
        return true;
      }
    }
    let action = Object.keys(binds).find((id) => !isTalentBind(id) && matches(event, binds[id]));
    const altUpgrade = !action && event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey
      && /^Key[QWEDR]$/.test(event.code);
    if (altUpgrade) action = `ability${event.code.at(-1)}`;
    const selfCast = !action && event.altKey && !event.ctrlKey;
    if (selfCast) {
      const bare = { code: event.code, button: event.button, shiftKey: event.shiftKey, metaKey: event.metaKey };
      action = Object.keys(binds).find((id) => (id.startsWith('item') || id === 'tpScroll') && matches(bare, binds[id]));
    }
    if (!action || (event.ctrlKey && !action.startsWith('ability'))) return false;
    event.preventDefault();
    if (event.repeat) return true;
    const { id } = engine.state.hero;
    if (action.startsWith('ability')) {
      const slot = action.at(-1);
      if (event.ctrlKey || altUpgrade) {
        const key = isPudge(engine.state.hero) ? PUDGE.abilities[slot]?.key : ABILITY_KEYS[slot];
        if (key) engine.levelUpAbility(id, key);
      } else activateAbility(slot);
    } else if (action.startsWith('item')) {
      activateItem(Number(action.at(-1)), selfCast);
    } else if (action === 'tpScroll') {
      activateTp(true, selfCast);
    } else if (action === 'quickbuy') {
      engine.buyQuickbuy();
    } else if (action === 'buyTp') {
      engine.buyShopItem(id, TP_SCROLL);
    } else if (action === 'courierDeliver') {
      engine.commandCourierDeliver(engine.state.hero.team);
    } else if (action === 'attackMove') {
      if (engine.state.hero.alive && !engine.state.hero.modifiers.fear) setAttackMoveMode(true);
    } else if (action === 'glyph') {
      engine.triggerGlyph(engine.state.hero.team);
    } else if (action === 'stop' || action === 'holdPosition') {
      cancelAim();
      stopRightRepeat();
      if (action === 'holdPosition') engine.issueHoldCommand();
      else engine.issueStopCommand();
    } else if (action === 'toggleShop') {
      stopRightRepeat();
      hud?.toggleShop();
    } else if (action === 'selectHero') {
      selectHero(source);
    }
    return true;
  }

  function blockBrowserMouse(event) {
    if (event.button === 3 || event.button === 4) event.preventDefault();
  }

  function handleSideButton(event) {
    blockBrowserMouse(event);
    if ((event.button === 3 || event.button === 4) && !blocked()) {
      runBinding(event, matchMouseEvent, event.button);
    }
  }

  events.addEventListener('mousedown', blockBrowserMouse, true);
  events.addEventListener('auxclick', blockBrowserMouse, true);
  canvas.addEventListener('mousedown', handleSideButton);
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('auxclick', (event) => {
    if (event.button === 1) event.preventDefault();
  });
  function issueContextCommand(showMarker = true) {
    const { id } = engine.state.hero;
    const options = { showMarker };
    const target = camera.screenToWorld(pointer.x, pointer.y);
    if (altPressed && settings.getSettings().directionalMove) {
      engine.issueMoveCommand(target.x, target.y, id, { ...options, directional: true });
      return;
    }
    const rune = engine.getRuneAt(target.x, target.y);
    if (rune) {
      engine.issueRuneCommand(rune.id, id, options);
      return;
    }
    const unit = currentTarget(target, false);
    if (unit) engine.issueAttackCommand(unit.id, settings.getSettings().rightClickDeny, id, options);
    else engine.issueMoveCommand(target.x, target.y, id, options);
  }

  function canRepeatRightClick() {
    const hero = engine.state.hero;
    return settings.getSettings().autoRepeatRightClick && !blocked() && !hud?.shopOpen
      && pointer && !drag && !aimedItem && !aimedAbility && !attackMoveMode && hero.alive && !hero.casting && !hero.tpChannel;
  }

  function hasAimedOrder() {
    const hero = engine.state.hero;
    return hero.hasAimedOrder || hero.treeOrder || hero.wardOrder || hero.itemOrder || hero.dismemberOrder;
  }

  canvas.addEventListener('mousedown', (event) => {
    if (event.button !== 2 || blocked()) return;
    if (typeof event.altKey === 'boolean') altPressed = event.altKey;
    event.preventDefault();
    pointer = getPosition(event);
    stopRightRepeat();
    if (aimedItem || aimedAbility) {
      cancelAim();
      return;
    }
    if (hasAimedOrder()) {
      engine.issueStopCommand();
      return;
    }
    setAttackMoveMode(false);
    const repeat = canRepeatRightClick();
    issueContextCommand();
    if (repeat) {
      const time = now();
      rightRepeat = { nextOrder: time + RIGHT_REPEAT_MS, nextMarker: time + RIGHT_MARKER_MS };
    }
  });

  canvas.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'mouse' || event.button === 2 || blocked()) return;
    pointer = getPosition(event);
    if (aimedAbility && event.button === 0) {
      event.preventDefault();
      if (commitAbility(aimedAbility, pointer)) cancelAim();
      return;
    }
    if (aimedItem && event.button === 0) {
      event.preventDefault();
      const { x, y } = camera.screenToWorld(pointer.x, pointer.y);
      const { slot, mode, item } = aimedItem;
      if (mode === 'tp') {
        selectTpTarget(x, y);
        return;
      }
      if (engine.state.hero.inventory[slot] !== item) {
        cancelAim();
        return;
      }
      const place = { wardPlacement: engine.issueWardCommand, blinkPlacement: engine.issueBlinkCommand,
        treePlacement: engine.issuePlantCommand, grenadePlacement: engine.issueGrenadeCommand };
      let applied;
      if (mode === 'treeTarget') {
        const tree = treeAt(x, y);
        if (tree) applied = item.id === 'quelling_blade' ? engine.issueQuellingCommand(slot, tree.id)
          : engine.issueTangoCommand(slot, tree.id);
      } else if (mode === 'cycloneTarget') {
        const state = engine.state;
        const qualifies = (unit) => (unit.type === 'hero' || unit.type === 'neutral') && unit.alive && !unit.modifiers.cyclone
          && isEntityVisible(state, state.hero.team, unit);
        const target = camera.pick?.(pointer.x, pointer.y, qualifies)
          ?? state.units.find((unit) => qualifies(unit) && Math.hypot(unit.x - x, unit.y - y) <= unit.radius);
        if (target) applied = engine.issueCycloneCommand(slot, target.id);
      } else applied = place[mode](slot, x, y);
      if (applied) cancelAim();
      return;
    }
    if (event.button === 1) {
      if (runBinding(event, matchMouseEvent, event.button)) return;
      if (bindingsUseMiddleMouse()) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      drag = { id: event.pointerId, ...pointer };
      canvas.setPointerCapture(event.pointerId);
    }
    if (event.button === 0 && attackMoveMode) {
      event.preventDefault();
      setAttackMoveMode(false);
      const target = camera.screenToWorld(pointer.x, pointer.y);
      const unit = currentTarget(target, true);
      if (unit) engine.issueAttackCommand(unit.id, true);
      else engine.issueAttackMoveCommand(target.x, target.y);
    } else if (event.button === 0 && hud?.inspect) {
      const state = engine.state;
      const qualifies = (unit) => unit === state.hero || Boolean(getInspectableUnit(state, unit?.id));
      const { x, y } = camera.screenToWorld(pointer.x, pointer.y);
      const unit = camera.pick?.(pointer.x, pointer.y, qualifies)
        ?? state.units.findLast((candidate) => qualifies(candidate) && Math.hypot(candidate.x - x, candidate.y - y) <= candidate.radius);
      hud.inspect(unit?.id);
    }
  });
  function bindingsUseMiddleMouse() {
    return Object.values(settings.getSettings().binds).some((bind) => bind === 'Mouse3' || bind === 'Alt+Mouse3');
  }

  canvas.addEventListener('wheel', event => {
    if (!blocked()) { event.preventDefault(); camera.zoom(event.deltaY); }
  }, {passive:false});
  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return;
    pointer = getPosition(event);
    if (!(event.buttons & 2)) stopRightRepeat();
    if (!drag || drag.id !== event.pointerId) return;
    if (!(event.buttons & 4)) {
      drag = null;
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
      return;
    }
    camera.panBy(drag.x - pointer.x, drag.y - pointer.y);
    drag = { id: event.pointerId, ...pointer };
  });
  canvas.addEventListener('pointerleave', () => { pointer = null; stopRightRepeat(); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, (event) => {
      if (drag?.id === event.pointerId) drag = null;
      if (type === 'pointercancel') pointer = null;
    });
  }

  events.addEventListener('keydown', (event) => {
    const textField = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
    const editing = event.target?.closest?.(textField) || event.target?.matches?.(textField);
    if (editing && event.code !== 'Escape') return;
    if (!blocked() && engine.state.hero.alive && (event.altKey || event.code === 'AltLeft' || event.code === 'AltRight')) {
      altPressed = true;
      hud?.setAltPressed?.(true);
    }
    if (event.code === 'F9') {
      event.preventDefault();
      if (!event.repeat) hud?.toggleQuickPause?.();
      return;
    }
    if (hud?.captureSettingsKey?.(event)) return;
    if (hud?.menuOpen && !hud.settingsOpen) return;
    if (event.code === 'Escape') {
      event.preventDefault();
      stopRightRepeat();
      if (!event.repeat) {
        if (editing && hud?.shopOpen && event.target.matches('.shop-search')) {
          hud.closeShop();
        } else if (aimedItem || aimedAbility) {
          cancelAim();
        } else if (hud?.closeTalents?.()) {
          return;
        } else if (hud?.inspectedUnit) {
          hud.inspect(null);
        } else if (hasAimedOrder()) {
          engine.issueStopCommand();
        } else if (hud?.shopOpen) hud.closeShop();
        else if (attackMoveMode) setAttackMoveMode(false);
        else hud?.toggleSettings?.();
      }
      return;
    }
    if (blocked()) return;
    if (event.code === 'F1' && !event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey
      && !Object.entries(settings.getSettings().binds).some(([id, bind]) => !isTalentBind(id) && bind === 'F1')) {
      event.preventDefault();
      if (!event.repeat) selectHero(event.code);
      return;
    }
    runBinding(event, matchKeyboardEvent, event.code);
  });
  events.addEventListener('keyup', (event) => {
    altPressed = !blocked() && engine.state.hero.alive && Boolean(event.altKey);
    hud?.setAltPressed?.(altPressed);
    if (selection?.source === event.code) selection = null;
  });
  function releaseMouse(event) {
    if (selection?.source === event.button) selection = null;
  }
  events.addEventListener('mouseup', (event) => {
    if (event.button === 2) stopRightRepeat();
    releaseMouse(event);
  }, true);
  events.addEventListener('pointerup', releaseMouse);
  events.addEventListener('pointercancel', () => {
    stopRightRepeat();
    if (typeof selection?.source === 'number') selection = null;
  });

  function reset() {
    observedHero = engine.state.hero;
    wasAlive = observedHero.alive;
    stopRightRepeat();
    pointer = edgePointer = null;
    selection = null;
    pulseUntil = -Infinity;
    cancelAim();
    lastConsumable = null;
    altPressed = false;
    hud?.setAltPressed?.(false);
    hud?.resetItemDrag?.();
    if (drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id);
    drag = null;
  }
  events.addEventListener('blur', reset);
  events.document?.addEventListener('visibilitychange', () => {
    if (events.document.hidden) reset();
  });

  return {
    activateAbility,
    reset,
    updateRightRepeat() {
      if (!rightRepeat) return;
      if (!canRepeatRightClick()) return stopRightRepeat();
      const time = now();
      if (time < rightRepeat.nextOrder) return;
      const showMarker = time >= rightRepeat.nextMarker;
      issueContextCommand(showMarker);
      rightRepeat.nextOrder = time + RIGHT_REPEAT_MS;
      if (showMarker) rightRepeat.nextMarker = time + RIGHT_MARKER_MS;
    },
    activateItem,
    activateTp,
    selectTpTarget,
    moveFromMinimap(x, y) {
      if (blocked()) return;
      if (aimedItem) {
        cancelAim();
      } else if (attackMoveMode) {
        engine.issueAttackMoveCommand(x, y);
      } else {
        engine.issueMoveCommand(x, y);
      }
      setAttackMoveMode(false);
    },
    get aiming() { return Boolean(aimedItem || aimedAbility || attackMoveMode); },
    get abilityAim() { return aimedAbility; },
    get wardPlacementMode() { return aimedItem?.mode === 'wardPlacement'; },
    get itemAim() { return aimedItem; },
    get blinkMode() { return aimedItem?.mode === 'blinkPlacement'; },
    get tpMode() { return aimedItem?.mode === 'tp'; },
    get treeAim() {
      return aimedItem?.mode === 'treeTarget' || aimedItem?.mode === 'treePlacement' ? aimedItem : null;
    },
    getTreeTarget(x, y) { return pointer && aimedItem?.mode === 'treeTarget' ? treeAt(x, y) : null; },
    get pointer() { return pointer; },
    get selectionPulse() { return Math.max(0, (pulseUntil - now()) / PULSE_MS); },
    get hoveredTargetId() {
      if (!pointer || drag || blocked()) return null;
      const state = engine.state;
      const qualifies = (unit) => isHoverTarget(state.hero, unit) && isEntityVisible(state, state.hero.team, unit);
      if (camera.pick) return camera.pick(pointer.x, pointer.y, qualifies)?.id ?? null;
      const { x, y } = camera.screenToWorld(pointer.x, pointer.y);
      const unit = engine.getTargetAt(x, y, true, true);
      return qualifies(unit) ? unit.id : null;
    },
    updateCamera(dt) {
      const hero = engine.state.hero;
      if (aimedAbility && !canCastPudge(engine.state, hero, aimedAbility)) cancelAim();
      if (hero !== observedHero || (wasAlive && !hero.alive)) reset();
      observedHero = hero;
      wasAlive = hero.alive;
      if (blocked()) return;
      if (hero.modifiers.cyclone || hero.modifiers.stun || isRestrained(hero)
        || (hero.modifiers.fear && aimedItem?.mode !== 'cycloneTarget')) {
        if (aimedItem || attackMoveMode) cancelAim();
      }
      if (aimedItem) {
        const { slot, mode } = aimedItem;
        const item = hero.inventory[slot];
        const ready = mode === 'tp' ? canCastTp(engine.state, hero)
          : mode === 'wardPlacement' ? getWardItem(hero, slot)
          : mode === 'treeTarget' || mode === 'treePlacement' ? getTreeItem(engine.state, hero, slot)
          : isItemEnabled(item) && (isWtfMode(engine.state, hero)
            || (!item.cooldown && getManaCost(hero, ITEMS[item.id].manaCost ?? 0) <= hero.mana));
        if (!hero.alive || !ready || (mode !== 'tp' && item !== aimedItem.item)) {
          cancelAim();
        }
      }
      if (selection && now() - selection.started >= HOLD_MS) {
        const { x, y } = engine.state.hero;
        if (selection.following) camera.follow(x, y, dt);
        else {
          camera.centerOn(x, y);
          selection.following = true;
        }
      } else if (!drag) {
        camera.updateEdgePan(edgePointer ?? pointer, dt);
      }
    },
  };
}

