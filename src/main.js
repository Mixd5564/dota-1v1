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
import { createLoadingScreen, LOADING_FADE_MS } from './ui/loadingScreen.js';
import { bindFullscreenButton, bindFullscreenKeyboard, createFullscreenPrompt } from './ui/fullscreen.js';
import { createMatchLeaveGuard } from './ui/matchLeaveGuard.js';
import { createNetClient } from './net/netClient.js';
import { CLIENT_PLATFORM } from './net/clientInfo.js';
import { bindAndroidBack } from './platform/androidBack.js';
import { createFramePacer, resolveFrameLimit } from './platform/framePacer.js';
import { createMobileControls } from './ui/mobileControls.js';
import { resolveInterfaceMode } from './settings/interfaceMode.js';
import { renderPixelRatio, resolveGraphics } from './settings/graphicsPresets.js';
import { isEntityVisible } from './engine/vision.js';
import './ui/hud.css';
import './ui/shop.css';
import './ui/mobile.css';
import './ui/loadingScreen.css';

const android = CLIENT_PLATFORM === 'android';
const androidLoading = android ? createLoadingScreen(document.body) : null;
androidLoading?.show('boot');
const canvas = document.querySelector('#game');
const localEngine = createEngine({ seed: crypto.getRandomValues(new Uint32Array(1))[0] });
let activeEngine = localEngine;
const engine = new Proxy({}, {get: (_,key) => activeEngine[key]});
const camera = new Camera();
const fog = createFogLayer(canvas);
let renderer;
const settings = createSettingsStore();
const sound = createSoundManager(android ? { maxVoices: 12 } : undefined);
const guardMatchLeave = createMatchLeaveGuard(window);
bindFullscreenKeyboard(document);
let previousTime;
let startMenu;
let interfaceMode, portrait = false, currentGraphics, lastSize;
const coarsePointer = window.matchMedia('(pointer: coarse)');
const isMobile = () => interfaceMode === 'mobile';

function applySettings(options) {
  document.documentElement.dataset.combatScale = options.combatScale;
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
const performanceCounter = hudRoot.querySelector('.performance-counter');
const [fpsCounter, frameTimeCounter, drawCallCounter] = performanceCounter.querySelectorAll('span:not(.performance-detail)');
const input = createInputHandler(canvas, engine, camera, hud, { isMobile });
const mobile = createMobileControls(hudRoot, canvas, engine, camera, hud);
document.addEventListener('pointerdown', (event) => {
  if (event.target.closest(editable)) return;
  window.getSelection()?.removeAllRanges();
  if (isMobile() && event.target === canvas) return;
  if (event.button !== 0 || event.target.closest(
    'button, select, label, summary, [tabindex]:not(#game), [role="dialog"], #hero-hud-stats, .ability-tooltip, .xp-tooltip, .mobile-item-menu, .mobile-shop-description, .talent-tree',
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
      void loadMatch({ ...options, direHeroId: engine.state.direHeroId });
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
  androidLoading?.hide();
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
  if (android) androidLoading.show('match');
  else loading.show(matchup);
  const stage = android ? androidLoading.stage : loading.stage;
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
    stage(1);
    await paint();
    if (signal.aborted) return;
    const state = engine.state;
    await Promise.all([
      loading.loadAssets(matchup), prepareTreadIcons(),
      renderer.warmup(state, async () => {
        if (signal.aborted) return;
        stage(2);
        await paint();
      }),
    ]);
    if (signal.aborted) return;
    if (!android) await delay(Math.max(0, visibleUntil - performance.now()));
    if (signal.aborted) return;
    if (!android) stage(3);
    if (game) {
      game.markLoaded();
      if (!await game.whenLive || signal.aborted) return;
      enteredMatchId = game.matchup.matchId;
    }
    if (android) stage(3);
    const firstFrames = android ? waitForLoad(signal, (done) => {
      firstBattleFrames = { remaining: 2, done };
    }, () => { firstBattleFrames = undefined; }) : null;
    startMenu.setLoading(false);
    enterMatch(engine.state.hero);
    if (firstFrames) await firstFrames;
    if (signal.aborted) return;
    const screen = androidLoading ?? loading;
    screen.fade();
    await delay(android ? LOADING_FADE_MS : 180);
    if (!signal.aborted) screen.hide();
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

if (android) {
  const startup = window.Capacitor?.Plugins?.StartupScreen;
  startup?.ready().catch(() => {});
  void startMenu.ready().then(() => {
    // Let the menu be painted below the overlay before fading it out.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (matchLoad) return;
      androidLoading.stage(3);
      androidLoading.fade();
      setTimeout(() => { if (!matchLoad) androidLoading.hide(); }, LOADING_FADE_MS);
    }));
  });
}

let fps = 0, sampledFrames = 0, sampledSeconds = 0;
let lastPanelDraw = -Infinity;
let lastMinimapDraw = -Infinity;
let frameRequest, frameTimer, firstBattleFrames;
let nextCounterAt = -Infinity;
const pacer = createFramePacer();
const aimedRange = {}, battleRanges = {};

function reportMemory() {
  if (!renderer || !settings.getSettings().showDebugPanel) return;
  const { geometries, textures } = renderer.memory;
  if (Number(canvas.dataset.geometries) !== geometries) canvas.dataset.geometries = geometries;
  if (Number(canvas.dataset.textures) !== textures) canvas.dataset.textures = textures;
}

function stopFrames() {
  cancelAnimationFrame(frameRequest);
  clearTimeout(frameTimer);
  frameRequest = frameTimer = previousTime = undefined;
  lastPanelDraw = lastMinimapDraw = nextCounterAt = -Infinity;
  performanceCounter.hidden = true;
  fps = 0;
  sampledFrames = sampledSeconds = 0;
  pacer.reset();
}

function startFrames() {
  if (frameRequest === undefined && !startMenu.open && !document.hidden) {
    frameRequest = requestAnimationFrame(frame);
    // Keep capped frames moving when the compositor delays its callback.
    const remaining = pacer.remaining(performance.now());
    if (remaining !== null) frameTimer = setTimeout(frame, remaining);
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopFrames();
    void sound.setBackground(true);
    engine.consumeSoundEvents();
  } else {
    void sound.setBackground(false);
    startFrames();
  }
});

function frame() {
  cancelAnimationFrame(frameRequest);
  clearTimeout(frameTimer);
  frameRequest = frameTimer = undefined;
  if (startMenu.open || document.hidden) return;
  const now = performance.now();
  const lowMobile = isMobile() && currentGraphics.preset === 'low';
  const options = settings.getSettings();
  if (!pacer.shouldDraw(now, resolveFrameLimit(options.frameLimit, CLIENT_PLATFORM, lowMobile))) {
    startFrames();
    return;
  }
  const elapsed = previousTime === undefined ? 0 : (now - previousTime) / 1000;
  previousTime = now;
  const dt = Math.min(elapsed, 0.05);
  if (elapsed > 0) {
    sampledFrames++;
    sampledSeconds += elapsed;
    if (sampledSeconds >= .5) {
      fps = sampledFrames / sampledSeconds;
      sampledFrames = sampledSeconds = 0;
    }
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
  if (portrait) {
    if (!performanceCounter.hidden) performanceCounter.hidden = true;
    startFrames();
    return;
  }
  const pointer = isMobile() ? mobile.pointer : input.pointer;
  const mouse = isMobile() ? mobile.worldAim : pointer && camera.screenToWorld(pointer.x, pointer.y);
  const itemAim = isMobile() ? mobile.itemAim : input.itemAim;
  const mode = itemAim?.mode;
  const abilityAim = isMobile() ? mobile.abilityAim : input.abilityAim;
  aimedRange.ability = abilityAim;
  aimedRange.aim = mouse;
  battleRanges.active = !engine.paused && !state.matchResult;
  battleRanges.hover = abilityAim ? aimedRange : isMobile() ? mobile.rangeHover
    : input.aiming || state.hero.casting || state.hero.tpChannel ? null : hud.rangeHover;
  battleRanges.treeAim = isMobile() ? itemAim : input.treeAim;
  battleRanges.itemAim = itemAim;
  battleRanges.pointer = pointer;
  battleRanges.treeTarget = mouse && (isMobile() ? mobile.treeTarget(mouse) : input.getTreeTarget(mouse.x, mouse.y));
  battleRanges.inspectedUnit = hud.inspectedUnit;
  battleRanges.alt = hud.altPressed;
  battleRanges.mobileHud = isMobile();
  renderer.draw(state, camera, mouse, isMobile() ? mobile.targetId : input.hoveredTargetId,
    options, input.selectionPulse, mode === 'wardPlacement', mode === 'blinkPlacement', mode === 'tp', battleRanges);
  if (firstBattleFrames && --firstBattleFrames.remaining === 0) {
    const { done } = firstBattleFrames;
    firstBattleFrames = undefined;
    done();
  }
  // Keep the 3D view on every frame and refresh the HUD at the local or network UI rate.
  const panelInterval = 1000 / (isMobile() || activeEngine !== localEngine ? 30 : 60);
  const mobileMinimap = isMobile() || android;
  const minimapInterval = mobileMinimap ? 1000 / 18 : panelInterval;
  const minimapAge = now - lastMinimapDraw;
  // Avoid repainting both fog and the minimap on a frame already running below 30 FPS.
  const deferMinimap = mobileMinimap && fog.updated && elapsed > 1 / 30
    && minimapAge < minimapInterval + Math.min(elapsed * 1000, 100);
  if (elapsed === 0 || (minimapAge >= minimapInterval - .8 && !deferMinimap)) {
    minimap.draw(engine.state);
    lastMinimapDraw = now;
  }
  if (now - lastPanelDraw >= panelInterval || elapsed === 0) {
    hud.draw(engine.state.hero);
    lastPanelDraw = now;
    reportMemory();
  }
  hud.drawCast();
  hud.drawDebug(options.showDebugPanel, now, fps, options.showFpsCounter);
  if (!options.showFpsCounter) {
    if (!performanceCounter.hidden) performanceCounter.hidden = true;
  } else if (performanceCounter.hidden || now >= nextCounterAt) {
    performanceCounter.hidden = false;
    fpsCounter.textContent = `${Math.round(fps)} FPS`;
    frameTimeCounter.textContent = `${fps ? (1000 / fps).toFixed(1) : '—'} ms`;
    drawCallCounter.textContent = `${renderer.drawCalls} dc`;
    nextCounterAt = now + 500;
  }
  startFrames();
}
