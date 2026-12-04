import { createSoundManager } from './audio/soundManager.js';
import { createEngine } from './engine/engine.js';
import { createInputHandler } from './input/inputHandler.js';
import { Camera } from './render3d/camera3d.js';
import { createRenderer } from './render3d/renderer.js';
import { createFogLayer } from './ui/fogLayer.js';
import { createSettingsStore } from './settings/settingsStore.js';
import { createHUD } from './ui/hud.js';
import { prepareTreadIcons } from './ui/icons.js';
import { createMinimap } from './ui/minimap.js';
import { createMainMenu } from './ui/mainMenu.js';
import { createMatchLoading } from './ui/matchLoading.js';
import { bindFullscreenButton, bindFullscreenKeyboard, createFullscreenPrompt } from './ui/fullscreen.js';
import { createMatchLeaveGuard } from './ui/matchLeaveGuard.js';
import { createNetClient } from './net/netClient.js';
import { bindAndroidBack } from './platform/androidBack.js';
import { createMobileControls } from './ui/mobileControls.js';
import { resolveInterfaceMode } from './settings/interfaceMode.js';
import { renderPixelRatio, resolveGraphics } from './settings/graphicsPresets.js';
import { isEntityVisible } from './engine/vision.js';
import './ui/hud.css';
import './ui/shop.css';
import './ui/mobile.css';

const canvas = document.querySelector('#game');
const localEngine = createEngine();
let activeEngine = localEngine;
const engine = new Proxy({}, {get: (_,key) => activeEngine[key]});
const camera = new Camera();
const fog = createFogLayer(canvas);
let renderer;
const settings = createSettingsStore();
const sound = createSoundManager();
const guardMatchLeave = createMatchLeaveGuard(window);
bindFullscreenKeyboard(document);
let previousTime;
let startMenu;
let interfaceMode, portrait = false, currentGraphics, lastSize;
const coarsePointer = window.matchMedia('(pointer: coarse)');
const isMobile = () => interfaceMode === 'mobile';

function applySettings(options) {
  camera.setOptions(options);
  sound.setOptions(options);
  updateLayout(options);
}
window.addEventListener('click', sound.unlock, true);
window.addEventListener('keydown', sound.unlock, true);
const editable = 'input, textarea, [contenteditable="true"]';
for (const type of ['selectstart', 'dragstart']) {
  document.addEventListener(type, (event) => {
    if (!event.target.closest?.(editable)) event.preventDefault();
  });
}

function resetView(hero) {
  sound.reset();
  input.reset();
  mobile.reset();
  hud.inspect(null);
  camera.centerOn(hero.x, hero.y);
  previousTime = undefined;
}

const hudRoot = document.querySelector('#hero-hud');
let matchLoad, localMirrorOnly = true, enteredMatchId;
const fullscreen = createFullscreenPrompt(document.body);
const hud = createHUD(hudRoot, engine, () => {
  const { radiantHeroId, direHeroId, mode } = engine.state;
  void loadMatch({ radiantHeroId, direHeroId, mode, mirrorOnly: localMirrorOnly });
}, {
  settings,
  onUseItem: (slot) => { if (!isMobile()) input.activateItem(slot); },
  onUseAbility: (slot) => input.activateAbility(slot),
  onTp: () => { if (!isMobile()) input.activateTp(); },
  isTpAiming: () => isMobile() ? mobile.itemAim?.mode === 'tp' : input.tpMode,
  isMobile,
  onShopChange: (open) => mobile.shopChanged(open),
  isMenuOpen: () => fullscreen.open || Boolean(startMenu?.open),
  onMenu: () => enterMenu('home'),
  onSoundTest: () => { void sound.play('gold'); },
  onPauseChange(paused) {
    previousTime = undefined;
    input.reset();
    mobile.reset();
    if (!paused) canvas.focus();
  },
  onSettingsOpen(open) {
    startMenu?.setSettingsOpen(open);
    previousTime = undefined;
    input.reset();
    mobile.reset();
  },
});
const loading = createMatchLoading(hudRoot);
const input = createInputHandler(canvas, engine, camera, hud, { isMobile });
const mobile = createMobileControls(hudRoot, canvas, engine, camera, hud);
document.addEventListener('pointerdown', (event) => {
  if (event.target.closest(editable)) return;
  window.getSelection()?.removeAllRanges();
  if (isMobile() && event.target === canvas) return;
  if (event.button !== 0 || event.target.closest(
    'button, select, label, summary, [tabindex]:not(#game), [role="dialog"], .ability-tooltip, .xp-tooltip, .mobile-item-menu, .mobile-shop-description, .talent-tree',
  )) return;
  const closedHud = hud.dismissDescriptions();
  const closedMobile = mobile.dismissDescriptions();
  if (closedHud || closedMobile) {
    event.preventDefault();
    event.stopPropagation();
  }
}, true);
bindFullscreenButton(hudRoot.querySelector('.match-tools .fullscreen-toggle'));
const net = createNetClient({
  room: room => startMenu.lobby(room),
  status: text => startMenu.status(text),
  expired: () => enterMenu('network'),
  updateRequired(details) {
    enterMenu('modes');
    startMenu.requireUpdate(details);
  },
  start(game) {
    activeEngine = game;
    if (enteredMatchId === game.matchup.matchId) enterMatch(game.state.hero);
    else void loadMatch({ ...game.matchup, mode: 'multiplayer' }, game);
  },
});
startMenu = createMainMenu(hudRoot, {
  net,
  onStart(options) {
    const start = () => {
      net.leave();
      activeEngine = localEngine;
      engine.startNewMatch(options);
      localMirrorOnly = options.mirrorOnly;
      void loadMatch(options);
    };
    if (isMobile()) start();
    else fullscreen.beforeStart(start);
  },
  onSettings: hud.toggleSettings,
  onSound: sound.play,
  beforeReady: (confirm) => isMobile() ? confirm() : fullscreen.beforeStart(confirm),
});
function enterMenu(page) {
  guardMatchLeave(false);
  matchLoad?.abort();
  stopFrames();
  renderer?.releaseMatch();
  reportMemory();
  loading.hide();
  startMenu.setLoading(false);
  mobile.hide();
  fullscreen.dismiss();
  net.leave();
  activeEngine = localEngine;
  engine.resetMatch();
  startMenu.show(page);
  startMenu.setOpen(true);
  hud.syncOverlay();
  resetView(engine.state.hero);
}
function enterMatch(hero) {
  guardMatchLeave(!engine.state.matchResult);
  startMenu.setOpen(false);
  hud.syncOverlay();
  resetView(hero);
  canvas.focus();
  startFrames();
}
function waitForLoad(signal, schedule, cancel) {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const handle = schedule(finish);
    function finish() {
      signal.removeEventListener('abort', abort);
      resolve();
    }
    function abort() {
      cancel(handle);
      finish();
    }
    signal.addEventListener('abort', abort, { once: true });
  });
}
async function loadMatch(matchup, game) {
  guardMatchLeave(false);
  matchLoad?.abort();
  const load = matchLoad = new AbortController();
  const { signal } = load;
  const delay = (ms) => waitForLoad(signal, (done) => setTimeout(done, ms), clearTimeout);
  const nextPaint = () => waitForLoad(signal, (done) => requestAnimationFrame(done), (handle) => cancelAnimationFrame(handle));
  const paint = async () => {
    await nextPaint();
    await nextPaint();
  };
  stopFrames();
  renderer?.releaseMatch();
  fullscreen.dismiss();
  startMenu.setOpen(true);
  startMenu.setLoading(true);
  hud.syncOverlay();
  loading.show(matchup);
  sound.preload([matchup.radiantHeroId, matchup.direHeroId]);
  const visibleUntil = performance.now() + 1000;
  try {
    await paint();
    if (signal.aborted) return;
    if (!renderer) {
      renderer = createRenderer(canvas, fog, camera);
      lastSize = undefined;
      updateLayout();
    }
    resetView(engine.state.hero);
    loading.stage(1);
    await paint();
    if (signal.aborted) return;
    const state = engine.state;
    await Promise.all([
      loading.loadAssets(matchup), prepareTreadIcons(),
      renderer.warmup(state, async () => {
        if (signal.aborted) return;
        loading.stage(2);
        await paint();
      }),
    ]);
    if (signal.aborted) return;
    await delay(Math.max(0, visibleUntil - performance.now()));
    if (signal.aborted) return;
    loading.stage(3);
    if (game) {
      game.markLoaded();
      if (!await game.whenLive || signal.aborted) return;
      enteredMatchId = game.matchup.matchId;
    }
    startMenu.setLoading(false);
    enterMatch(engine.state.hero);
    loading.fade();
    await delay(180);
    if (!signal.aborted) loading.hide();
  } catch (error) {
    if (signal.aborted) return;
    console.error('Ошибка загрузки матча', error);
    enterMenu(game ? 'network' : 'modes');
    startMenu.status('Не удалось загрузить арену. Попробуйте ещё раз.');
  } finally {
    if (matchLoad === load) matchLoad = undefined;
  }
}
startMenu.setOpen(true);
bindAndroidBack(hudRoot);
net.resume(new URLSearchParams(location.search).get('room'));
hud.syncOverlay();
const minimap = createMinimap(document.querySelector('#minimap'), camera, input, fog,
  () => portrait || hud.menuOpen || hud.settingsOpen || engine.paused || Boolean(engine.state.matchResult),
  (active) => { if (isMobile()) mobile.explore(active); });

function updateLayout(options = settings.getSettings()) {
  const viewportWidth = window.innerWidth, viewportHeight = window.innerHeight;
  const next = resolveInterfaceMode(options.interfaceMode, {
    width: viewportWidth, height: viewportHeight, coarse: coarsePointer.matches, touchPoints: navigator.maxTouchPoints,
  });
  if (next !== interfaceMode) {
    input.reset();
    if (next === 'mobile') hudRoot.querySelector('.sandbox-panel').open = false;
  }
  interfaceMode = next;
  portrait = isMobile() && viewportHeight > viewportWidth;
  if (document.documentElement.dataset.interface !== interfaceMode) document.documentElement.dataset.interface = interfaceMode;
  mobile.setMode(isMobile(), portrait);
  hud.setSettingsMode(isMobile());
  currentGraphics = resolveGraphics(options.graphics, interfaceMode);
  startMenu.setBackdropEconomy(isMobile() || currentGraphics.preset === 'low');
  renderer?.setGraphics(currentGraphics);
  if (portrait) previousTime = undefined;
  const { width, height } = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const size = `${width}:${height}:${dpr}:${interfaceMode}:${currentGraphics.renderScale}`;
  if (lastSize === size) return;
  lastSize = size;
  camera.resize(width, height);
  renderer?.resize(width, height, dpr);
  minimap.resize(isMobile() ? renderPixelRatio(currentGraphics.renderScale, dpr) : dpr, isMobile());
}

window.addEventListener('resize', () => updateLayout());
window.addEventListener('orientationchange', () => updateLayout());
coarsePointer.addEventListener('change', () => updateLayout());
applySettings(settings.getSettings());
settings.subscribe(applySettings);
camera.centerOn(engine.state.hero.x, engine.state.hero.y);

let fps = 0;
let lastPanelDraw = -Infinity;
let lastMinimapDraw = -Infinity;
let nextMobileFrame, mobileTimer, frameRequest;
const MOBILE_FRAME_INTERVAL = 1000 / 60;

function reportMemory() {
  if (!renderer || !settings.getSettings().showDebugPanel) return;
  const { geometries, textures } = renderer.memory;
  if (Number(canvas.dataset.geometries) !== geometries) canvas.dataset.geometries = geometries;
  if (Number(canvas.dataset.textures) !== textures) canvas.dataset.textures = textures;
}

function stopFrames() {
  clearTimeout(mobileTimer);
  cancelAnimationFrame(frameRequest);
  frameRequest = mobileTimer = undefined;
  previousTime = nextMobileFrame = undefined;
}

function startFrames() {
  if (frameRequest === undefined && !startMenu.open && !document.hidden) {
    frameRequest = requestAnimationFrame(frame);
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopFrames();
    sound.reset();
    engine.consumeSoundEvents();
  } else startFrames();
});

function drawScheduledMobileFrame() {
  clearTimeout(mobileTimer);
  cancelAnimationFrame(frameRequest);
  frame(performance.now());
}

function checkMobileDeadline() {
  if (performance.now() >= nextMobileFrame) drawScheduledMobileFrame();
  else frameRequest = requestAnimationFrame(checkMobileDeadline);
}

function frame(now) {
  frameRequest = undefined;
  if (startMenu.open || document.hidden) return;
  const lowMobile = isMobile() && currentGraphics.preset === 'low';
  const elapsed = previousTime === undefined ? 0 : (now - previousTime) / 1000;
  previousTime = now;
  const dt = Math.min(elapsed, 0.05);
  if (elapsed > 0) {
    const currentFps = 1 / elapsed;
    fps = fps === 0 ? currentFps : fps + (currentFps - fps) * 0.1;
  }

  if (isMobile()) mobile.frame(dt, now);
  if (!engine.paused && !engine.state.matchResult && (!portrait || activeEngine !== localEngine)) {
    engine.update(dt);
    if (!isMobile()) input.updateCamera(dt);
    camera.tick(dt);
  }
  input.updateRightRepeat();
  const state = engine.state;
  if (state.matchResult) guardMatchLeave(false);
  sound.playEvents(engine.consumeSoundEvents(), state.entities, (unit) => isEntityVisible(state, state.hero.team, unit),
    !engine.paused && !state.matchResult);
  const options = settings.getSettings();
  if (portrait) {
    nextMobileFrame = undefined;
    startFrames();
    return;
  }
  const pointer = isMobile() ? mobile.pointer : input.pointer;
  const mouse = (isMobile() && mobile.tpMapPoint) || (pointer && camera.screenToWorld(pointer.x, pointer.y));
  const itemAim = isMobile() ? mobile.itemAim : input.itemAim;
  const mode = itemAim?.mode;
  const abilityAim = isMobile() ? mobile.abilityAim : input.abilityAim;
  renderer.draw(engine.state, camera, mouse, isMobile() ? mobile.targetId : input.hoveredTargetId,
    options, input.selectionPulse, mode === 'wardPlacement', mode === 'blinkPlacement', mode === 'tp', {
      active: !engine.paused && !engine.state.matchResult,
      hover: abilityAim ? { ability: abilityAim, aim: mouse } : isMobile() ? mobile.rangeHover
        : input.aiming || engine.state.hero.casting || engine.state.hero.tpChannel ? null : hud.rangeHover,
      treeAim: isMobile() ? itemAim : input.treeAim,
      itemAim,
      pointer,
      treeTarget: mouse && (isMobile() ? mobile.treeTarget(mouse) : input.getTreeTarget(mouse.x, mouse.y)),
      inspectedUnit: hud.inspectedUnit,
      alt: hud.altPressed,
    });
  // Keep the 3D view on every frame and refresh the HUD at the local or network UI rate.
  const panelInterval = 1000 / (isMobile() || activeEngine !== localEngine ? 30 : 60);
  const minimapInterval = lowMobile ? 1000 / 18 : panelInterval;
  const minimapAge = now - lastMinimapDraw;
  if (elapsed === 0 || (minimapAge >= minimapInterval
    && (!lowMobile || !fog.updated || minimapAge >= minimapInterval + MOBILE_FRAME_INTERVAL))) {
    minimap.draw(engine.state);
    lastMinimapDraw = now;
  }
  if (now - lastPanelDraw >= panelInterval || elapsed === 0) {
    hud.draw(engine.state.hero);
    lastPanelDraw = now;
    reportMemory();
  }
  hud.drawCast();
  hud.drawDebug(options.showDebugPanel, now, fps, mouse, engine.state.hero);
  if (lowMobile) {
    // A fixed deadline avoids alternating two and three refreshes on a 144 Hz display.
    const finishedAt = performance.now();
    nextMobileFrame = Math.max((nextMobileFrame ?? now) + MOBILE_FRAME_INTERVAL, finishedAt + 1);
    mobileTimer = setTimeout(drawScheduledMobileFrame, nextMobileFrame - finishedAt);
    // Let the display callback take over if the timer is late.
    frameRequest = requestAnimationFrame(checkMobileDeadline);
  } else {
    nextMobileFrame = undefined;
    startFrames();
  }
}
