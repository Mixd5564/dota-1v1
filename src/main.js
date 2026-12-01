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
import { createFullscreenPrompt } from './ui/fullscreen.js';
import { createNetClient } from './net/netClient.js';
import './ui/hud.css';
import './ui/shop.css';

const canvas = document.querySelector('#game');
const localEngine = createEngine();
let activeEngine = localEngine;
const engine = new Proxy({}, {get: (_,key) => activeEngine[key]});
const camera = new Camera();
const fog = createFogLayer(canvas);
const renderer = createRenderer(canvas, fog, camera);
const settings = createSettingsStore();
const sound = createSoundManager();
let previousTime;
let startMenu;

function applySettings(options) {
  camera.setOptions(options);
  sound.setOptions(options);
  renderer.setGraphics(options.graphics);
}
applySettings(settings.getSettings());
settings.subscribe(applySettings);
window.addEventListener('pointerdown', sound.unlock, true);
window.addEventListener('keydown', sound.unlock, true);

function resetView(hero) {
  sound.reset();
  input.reset();
  hud.inspect(null);
  camera.centerOn(hero.x, hero.y);
  previousTime = undefined;
}

const hudRoot = document.querySelector('#hero-hud');
const fullscreen = createFullscreenPrompt(document.body);
const hud = createHUD(hudRoot, engine, resetView, {
  settings,
  onUseItem: (slot) => input.activateItem(slot),
  onTp: () => input.activateTp(),
  isTpAiming: () => input.tpMode,
  isMenuOpen: () => fullscreen.open || Boolean(startMenu?.open),
  onMenu() {
    net.leave();
    activeEngine = localEngine;
    engine.resetMatch();
    startMenu.show('home');
    startMenu.setOpen(true);
    hud.syncOverlay();
    resetView(engine.state.hero);
  },
  onSoundTest: () => { void sound.play('gold'); },
  onPauseChange(paused) {
    previousTime = undefined;
    input.reset();
    if (!paused) canvas.focus();
  },
  onSettingsOpen(open) {
    startMenu?.setSettingsOpen(open);
    previousTime = undefined;
    input.reset();
  },
});
const input = createInputHandler(canvas, engine, camera, hud);
const net = createNetClient({
  room: room => startMenu.lobby(room),
  status: text => startMenu.status(text),
  expired() {
    fullscreen.dismiss();
    activeEngine = localEngine;
    startMenu.show('network');
    startMenu.setOpen(true);
    hud.syncOverlay();
  },
  start(game) {
    const reconnect = !fullscreen.open && activeEngine.room?.code === game.room?.code
      && activeEngine.pauseBy === 'Переподключение…';
    activeEngine = game;
    if (reconnect) enterMatch(game.state.hero);
    else fullscreen.beforeStart(() => enterMatch(game.state.hero));
    hud.syncOverlay();
  },
});
startMenu = createMainMenu(hudRoot, {
  net,
  onStart(options) {
    fullscreen.beforeStart(() => {
      net.leave();
      activeEngine = localEngine;
      engine.startNewMatch(options);
      enterMatch(engine.state.hero);
    });
  },
  onSettings: hud.toggleSettings,
});
function enterMatch(hero) {
  startMenu.setOpen(false);
  hud.syncOverlay();
  resetView(hero);
  canvas.focus();
}
startMenu.setOpen(true);
net.resume(new URLSearchParams(location.search).get('room'));
hud.syncOverlay();
const minimap = createMinimap(document.querySelector('#minimap'), camera, input, fog,
  () => engine.paused || Boolean(engine.state.matchResult));

function resize() {
  const { width, height } = canvas.getBoundingClientRect();
  camera.resize(width, height);
  renderer.resize(width, height, window.devicePixelRatio);
  minimap.resize(window.devicePixelRatio);
}

window.addEventListener('resize', resize);
resize();
camera.centerOn(engine.state.hero.x, engine.state.hero.y);

let fps = 0;
let lastPanelDraw = -Infinity;

function frame(now) {
  const elapsed = previousTime === undefined ? 0 : (now - previousTime) / 1000;
  previousTime = now;
  const dt = Math.min(elapsed, 0.05);
  if (elapsed > 0) {
    const currentFps = 1 / elapsed;
    fps = fps === 0 ? currentFps : fps + (currentFps - fps) * 0.1;
  }

  if (!engine.paused && !engine.state.matchResult) {
    engine.update(dt);
    input.updateCamera(dt);
    camera.tick(dt);
  }
  input.updateRightRepeat();
  sound.playEvents(engine.consumeSoundEvents());
  const options = settings.getSettings();
  const pointer = input.pointer;
  const mouse = pointer && camera.screenToWorld(pointer.x, pointer.y);
  renderer.draw(engine.state, camera, mouse, input.hoveredTargetId,
    options, input.selectionPulse, input.wardPlacementMode, input.blinkMode, input.tpMode, {
      active: !engine.paused && !engine.state.matchResult,
      hover: input.aiming || engine.state.hero.casting || engine.state.hero.tpChannel ? null : hud.rangeHover,
      treeAim: input.treeAim,
      itemAim: input.itemAim,
      pointer,
      treeTarget: mouse && input.getTreeTarget(mouse.x, mouse.y),
      inspectedUnit: hud.inspectedUnit,
      alt: hud.altPressed,
    });
  // Keep the 3D view on every frame and refresh the HUD at the local or network UI rate.
  const panelInterval = 1000 / (activeEngine === localEngine ? 60 : 30);
  if (now - lastPanelDraw >= panelInterval || elapsed === 0) {
    minimap.draw(engine.state);
    hud.draw(engine.state.hero);
    lastPanelDraw = now;
  }
  hud.drawDebug(options.showDebugPanel, now, fps, mouse, engine.state.hero);
  requestAnimationFrame(frame);
}

startMenu.setLoading(true);
requestAnimationFrame(() => {
  Promise.all([renderer.warmup(engine.state), prepareTreadIcons()]).catch((error) => {
    console.error('Ошибка прогрева 3D-рендера', error);
  }).finally(() => {
    requestAnimationFrame((now) => {
      frame(now);
      // Let the menu's real scene paint once with the warmed programs before enabling play.
      requestAnimationFrame(() => startMenu.setLoading(false));
    });
  });
});
