import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import WebSocket from 'ws';
import { SAMPLE_PATHS } from '../src/audio/samples.js';
import { WORLD } from '../src/engine/config.js';
import { auditMobile } from './release500-mobile.mjs';

const [origin, chrome, output] = process.argv.slice(2);
assert.ok(origin && chrome && output, 'Pass the production URL, Chrome executable and screenshots directory');
await mkdir(output, { recursive: true });

async function until(check, label) {
  const end = Date.now() + 45000;
  while (Date.now() < end) {
    const result = await check();
    if (result) return result;
    await wait(60);
  }
  assert.fail(label);
}

const assets = new URL('../public/assets/', import.meta.url);
const types = { glb: 'model/gltf-binary', png: 'image/png', svg: 'image/svg+xml', txt: 'application/octet-stream', wav: 'audio/wav' };
const paths = (await readdir(assets, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile())
  .map(({ parentPath, name }) => join(parentPath, name).split(/[\\/]assets[\\/]/).at(-1).replaceAll('\\', '/'));
assert.deepEqual(paths.filter((path) => path.endsWith('.wav')).sort(), SAMPLE_PATHS.map((path) => 'sounds/' + path).sort());
assert.equal((await fetch(origin)).status, 200);
const { ok, version } = await (await fetch(origin + '/health')).json();
assert.deepEqual({ ok, version }, { ok: true, version: '5.1.0' });
for (let index = 0; index < paths.length; index += 12) {
  await Promise.all(paths.slice(index, index + 12).map(async (path) => {
    const response = await fetch(origin + '/assets/' + path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('content-type'), types[path.split('.').at(-1)], path);
    assert.ok((await response.arrayBuffer()).byteLength > 0, path);
  }));
}
assert.equal((await fetch(origin + '/assets/sounds/missing.wav')).status, 404);
console.log('HTTP', Object.fromEntries(Object.keys(types).map((ext) => [ext, paths.filter((path) => path.endsWith('.' + ext)).length])));

const profile = await mkdtemp(join(tmpdir(), 'dota-wave4-chrome-'));
const browser = spawn(chrome, [
  '--headless=new', '--remote-debugging-port=0', '--no-first-run',
  `--user-data-dir=${profile}`, '--enable-gpu', '--use-angle=d3d11',
  '--disable-gpu-vsync', '--disable-frame-rate-limit', '--mute-audio', 'about:blank',
], { stdio: 'ignore' });

function connect(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const messages = [];
    const handlers = new Map();
    let pending = 0;
    socket.on('error', reject);
    socket.on('message', (data) => {
      const msg = JSON.parse(data);
      if (msg.id !== undefined) {
        const { answer, fail } = handlers.get(msg.id);
        handlers.delete(msg.id);
        if (msg.error) fail(new Error(JSON.stringify(msg.error)));
        else answer(msg.result);
      } else messages.push(msg);
    });
    socket.on('open', () => resolve({
      messages, socket,
      send(method, params = {}) {
        const id = ++pending;
        return new Promise((answer, fail) => {
          handlers.set(id, { answer, fail });
          socket.send(JSON.stringify({ id, method, params }));
        });
      },
    }));
  });
}

// Count global DOM listeners and live callbacks without counting DOM nodes owned by each screen.
function observePage(auditControls) {
  const listeners = new Set(), frames = new Set(), timers = new Set(), intervals = new Set(), sockets = new Set();
  const added = EventTarget.prototype.addEventListener, removed = EventTarget.prototype.removeEventListener;
  EventTarget.prototype.addEventListener = function (type, listener, options) {
    if (listener && (this === document || this === window || this.id === 'game')) {
      const capture = typeof options === 'boolean' ? options : Boolean(options?.capture);
      if (![...listeners].some((entry) => entry.target === this && entry.type === type && entry.listener === listener && entry.capture === capture)) {
        listeners.add({ target: this, type, listener, capture });
      }
    }
    return added.call(this, type, listener, options);
  };
  EventTarget.prototype.removeEventListener = function (type, listener, options) {
    const capture = typeof options === 'boolean' ? options : Boolean(options?.capture);
    for (const entry of listeners) {
      if (entry.target === this && entry.type === type && entry.listener === listener && entry.capture === capture) listeners.delete(entry);
    }
    return removed.call(this, type, listener, options);
  };
  for (const [request, cancel, handles, repeat] of [
    ['requestAnimationFrame', 'cancelAnimationFrame', frames, false],
    ['setTimeout', 'clearTimeout', timers, false],
    ['setInterval', 'clearInterval', intervals, true],
  ]) {
    const schedule = window[request].bind(window), clear = window[cancel].bind(window);
    window[request] = (callback, ...args) => {
      const handle = schedule((...values) => {
        if (!repeat) handles.delete(handle);
        callback(...values);
      }, ...args);
      handles.add(handle);
      return handle;
    };
    window[cancel] = (handle) => {
      handles.delete(handle);
      clear(handle);
    };
  }
  window.WebSocket = class extends WebSocket {
    constructor(...args) {
      super(...args);
      sockets.add(this);
      this.addEventListener('close', () => sockets.delete(this), { once: true });
    }
  };
  const samplePaths = new WeakMap(), bufferPaths = new WeakMap(), liveAudio = new Set(), plays = [];
  const wardRadii = new Set(), locks = [], fullscreenRequests = [];
  if (auditControls) {
    const arc = CanvasRenderingContext2D.prototype.arc;
    CanvasRenderingContext2D.prototype.arc = function (...args) {
      if (this.canvas.id === 'minimap' && [551.11, 344.44, 51.67].includes(args[2])) wardRadii.add(args[2]);
      return arc.apply(this, args);
    };
    const keyboard = navigator.keyboard;
    if (keyboard?.lock) {
      const { lock, unlock } = keyboard;
      keyboard.lock = async function (keys) {
        locks.push(keys);
        try {
          await lock.call(this, keys);
          locks.push('locked');
        } catch (error) {
          locks.push(String(error));
          throw error;
        }
      };
      keyboard.unlock = function () { locks.push('unlock'); return unlock.call(this); };
    }
    const request = Element.prototype.requestFullscreen;
    if (request) {
      Element.prototype.requestFullscreen = function (...args) {
        fullscreenRequests.push('requested');
        return request.apply(this, args).then((value) => {
          fullscreenRequests.push('entered');
          return value;
        }, (error) => {
          fullscreenRequests.push(String(error));
          throw error;
        });
      };
    }
  }
  const originalArrayBuffer = Response.prototype.arrayBuffer;
  Response.prototype.arrayBuffer = async function () {
    const buffer = await originalArrayBuffer.call(this);
    if (this.url.includes('/assets/sounds/')) samplePaths.set(buffer, this.url.split('/assets/sounds/').at(-1));
    return buffer;
  };
  const decoded = new Set(), decode = BaseAudioContext.prototype.decodeAudioData;
  BaseAudioContext.prototype.decodeAudioData = async function (buffer) {
    const audio = await decode.call(this, buffer);
    const path = samplePaths.get(buffer);
    if (path) {
      decoded.add(path);
      bufferPaths.set(audio, path);
    }
    return audio;
  };
  const start = AudioBufferSourceNode.prototype.start, stop = AudioBufferSourceNode.prototype.stop;
  AudioBufferSourceNode.prototype.start = function (...args) {
    const path = bufferPaths.get(this.buffer);
    if (path) {
      plays.push(path);
      liveAudio.add(this);
      this.addEventListener('ended', () => liveAudio.delete(this), { once: true });
    }
    return start.apply(this, args);
  };
  AudioBufferSourceNode.prototype.stop = function (...args) {
    if (!args.length) liveAudio.delete(this);
    return stop.apply(this, args);
  };
  window.releaseAudit = () => ({
    listeners: listeners.size, raf: frames.size, timers: timers.size, intervals: intervals.size, sockets: sockets.size,
    decoded: [...decoded].sort(), plays: [...plays], loops: [...liveAudio].filter((source) => source.loop).length,
    unloadGuards: [...listeners].filter(({ type }) => type === 'beforeunload').length,
    wardRadii: [...wardRadii].sort((a, b) => a - b), locks, fullscreenRequests,
  });
}

function measureBattleFrames() {
  const graphics = WebGL2RenderingContext.prototype;
  const bind = graphics.bindFramebuffer;
  const clear = graphics.clear;
  const targets = new WeakMap();
  let draws = 0;
  graphics.bindFramebuffer = function (target, buffer) {
    if (target !== this.READ_FRAMEBUFFER) targets.set(this, buffer);
    bind.call(this, target, buffer);
  };
  graphics.clear = function (mask) {
    if (this.canvas.id === 'game' && !targets.get(this) && (mask & this.COLOR_BUFFER_BIT)) draws++;
    clear.call(this, mask);
  };
  window.battleDraws = () => ({ draws, time: performance.now() });
}

function observeAndroidHud() {
  localStorage.setItem('dota1v1_settings_v1', JSON.stringify({ showFpsCounter: true, showDebugPanel: true }));
  const { arc, clearRect, drawImage } = CanvasRenderingContext2D.prototype;
  let firstMinimapHero = true, firstHeroPlate = true;
  let heroPosition, heroPlate;
  CanvasRenderingContext2D.prototype.arc = function (...args) {
    if (this.canvas.id === 'minimap' && firstMinimapHero && args[2] === 37) {
      firstMinimapHero = false;
      heroPosition = args.slice(0, 2);
    }
    return arc.apply(this, args);
  };
  CanvasRenderingContext2D.prototype.clearRect = function (...args) {
    if (this.canvas.id === 'world-overlay') firstHeroPlate = true;
    return clearRect.apply(this, args);
  };
  CanvasRenderingContext2D.prototype.drawImage = function (...args) {
    if (this.canvas.id === 'minimap') firstMinimapHero = true;
    if (this.canvas.id === 'world-overlay' && firstHeroPlate && args[3] === 82 && args[4] === 16) {
      firstHeroPlate = false;
      const [, left, top, width, height] = args;
      heroPlate = { left, top, right: left + width, bottom: top + height };
    }
    return drawImage.apply(this, args);
  };
  window.hudAudit = () => ({ heroPosition, heroPlate });
}

let cdp;
try {
  const port = await until(async () => (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0], 'Chrome did not start');
  const [tab] = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  cdp = await connect(tab.webSocketDebuggerUrl);
  const { send, messages } = cdp;
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  const auditControls = process.env.DOTA_AUDIT_FOUR === '1';
  if (auditControls) {
    await send('Page.bringToFront');
    for (const permission of [{ name: 'fullscreen', allowWithoutGesture: true }, { name: 'keyboard-lock' }]) {
      await send('Browser.setPermission', { permission, setting: 'granted', origin });
    }
  }
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${observePage})(${auditControls})` });
  const visualAudit = process.env.DOTA_AUDIT_VISUAL === '1';
  const mobileAudit = process.env.DOTA_AUDIT_MOBILE === '1';
  const desktopHudAudit = process.env.DOTA_AUDIT_DESKTOP_HUD === '1';
  const android105Audit = process.env.DOTA_AUDIT_ANDROID_105 === '1';
  if (android105Audit) {
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${observeAndroidHud})()` });
  }
  if (visualAudit || mobileAudit) {
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${measureBattleFrames})()` });
  }

  async function evaluate(expression) {
    const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? expression);
    return response.result.value;
  }
  let mobile = false;
  const visible = (selector) => evaluate(`
    [...document.querySelectorAll(${JSON.stringify(selector)})].some(el => el.checkVisibility({checkOpacity:true, checkVisibilityCSS:true}))
  `);
  const own = (selector) => '[data-page]:not([hidden]) ' + selector;
  async function pointFor(selector) {
    await until(() => visible(selector), 'Missing: ' + selector);
    return evaluate(`(() => {
      const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find(el => el.checkVisibility({checkOpacity:true, checkVisibilityCSS:true}));
      el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
      const {x,y,width,height} = el.getBoundingClientRect();
      return {x:x+width/2,y:y+height/2};
    })()`);
  }
  async function click(selector, { hold = 0, modifiers = 0 } = {}) {
    await clickPoint(await pointFor(selector), hold, modifiers);
  }
  async function clickPoint(point, hold = 0, modifiers = 0) {
    if (mobile) {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      if (hold) await wait(hold);
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1, modifiers });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1, modifiers });
    }
  }
  async function key(code, key = code.slice(-1).toLowerCase(), modifiers = 0) {
    const windowsVirtualKeyCode = code === 'Escape' ? 27 : code.startsWith('Key') ? code.charCodeAt(3) : 0;
    for (const type of ['keyDown', 'keyUp']) {
      await send('Input.dispatchKeyEvent', { type, code, key, windowsVirtualKeyCode, modifiers });
    }
  }
  async function bounds(...selectors) {
    const bad = await evaluate(`(${JSON.stringify(selectors)}).flatMap(selector => {
      const el = [...document.querySelectorAll(selector)].find(el => el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}));
      if (!el) return [selector + ' missing'];
      const {left,top,right,bottom} = el.getBoundingClientRect();
      return left >= -1 && top >= -1 && right <= innerWidth+1 && bottom <= innerHeight+1
        ? [] : [selector + ' ' + JSON.stringify({left,top,right,bottom})];
    })`);
    assert.deepEqual(bad, []);
  }
  async function shot(size, name) {
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(join(output, `${size}-${name}.png`), Buffer.from(data, 'base64'));
  }
  async function setViewport(width, height, touch) {
    mobile = touch;
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 1 });
    await until(() => evaluate(`innerWidth === ${width} && innerHeight === ${height}`), 'Wrong viewport');
  }
  const action = (id) => `button[data-action="${id}"]`;
  async function dismissFullscreenPrompt() {
    if (mobile || !await visible('.fullscreen-window')) return;
    await click('.fullscreen-skip');
    await click('.fullscreen-window');
  }
  const startLocal = async (hero, enemy, size) => {
    await click(own(action('modes')));
    await click(own(action('sandbox')));
    await click('[data-local-pick] .pick-hero[data-hero="queen_of_pain"]');
    assert.match(await evaluate("document.querySelector('#local-pick-hint').textContent"), /Скоро/);
    if (await evaluate("document.querySelector('[name=pickMirror]').checked")) await click('[name="pickMirror"]');
    await click(`[data-local-pick] .pick-hero[data-hero="${hero}"]`);
    await click('[data-local-pick] [data-pick-slot="1"]');
    await click(`[data-local-pick] .pick-hero[data-hero="${enemy}"]`);
    await bounds('.start-menu form');
    if (size) await shot(size, 'pick');
    await click('[data-local-pick] .pick-confirm');
    await dismissFullscreenPrompt();
    const loader = mobile ? '.loading-screen[data-loading="match"]' : '.match-loading';
    await until(() => visible(loader), 'VS did not appear');
    await bounds(loader, mobile ? '.loading-matchup' : '.vs-matchup');
    if (size) await shot(size, 'vs');
    await until(() => visible(mobile ? '.resource.health' : '.hero-attributes'), 'HUD did not appear');
    await until(() => evaluate('document.querySelector(' + JSON.stringify(loader) + ').hidden'), 'VS did not close');
  };
  async function exercise(hero) {
    if (mobile) await click('.sandbox-panel summary');
    await click('[data-sandbox="sandboxMaxLevel"]');
    await click('[data-sandbox="sandboxToggleWtf"]');
    await click('[data-sandbox="sandboxToggleFreezeBot"]');
    await click('[data-sandbox="sandboxToggleDayNight"]');
    await click('[data-sandbox="sandboxRespawnBot"]');
    if (mobile) await click('.sandbox-close');
    for (const slot of hero === 'pudge' ? ['Q', 'W'] : ['W', 'R']) {
      await click(`[data-slot="${slot}"] .ability-upgrade`);
    }
    await click('[aria-describedby="ability-tip-W"].ability-icon');
    if (hero === 'pudge') {
      await until(() => evaluate('releaseAudit().loops === 1'), 'Rot did not loop');
      const before = await evaluate("releaseAudit().plays.filter(path => path === 'pudge/rot.wav').length");
      await key('KeyS');
      await until(() => evaluate('releaseAudit().loops === 0'), 'Stop did not silence Rot');
      assert.equal(await evaluate("releaseAudit().plays.filter(path => path === 'pudge/rot.wav').length"), before);
      if (!mobile) {
        await key('KeyQ');
        await click('#game');
      }
    } else {
      await click('[aria-describedby="ability-tip-R"].ability-icon');
      await wait(220);
      await key('KeyS');
      await click('[aria-describedby="ability-tip-R"].ability-icon');
      await until(() => evaluate("releaseAudit().plays.includes('shadow_fiend/requiem_of_souls.wav')"), 'Requiem release was not played');
    }
    await bounds(mobile ? '.resource.health' : '.hero-attributes', '.shop-toggle');
  }
  async function exitMatch() {
    await click('.match-tools .settings-button');
    await click('.settings-menu');
    await until(() => visible(own(action('modes'))), 'Menu did not return');
    await wait(250);
  }
  const memory = () => evaluate(`(() => {
    const { geometries, textures } = document.querySelector('#game').dataset;
    const { listeners, raf, timers, intervals, sockets, loops } = releaseAudit();
    return { geometries:+geometries, textures:+textures, listeners, raf, timers, intervals, sockets, loops };
  })()`);

  async function networkResult(size) {
    const peer = new WebSocket(origin.replace(/^http/, 'ws') + '/ws');
    const packets = [];
    peer.on('message', (raw) => packets.push(JSON.parse(raw)));
    const message = (type, fields) => peer.send(JSON.stringify({ type, ...fields }));
    try {
      await once(peer, 'open');
      const code = await evaluate("document.querySelector('[data-code]').textContent");
      message('join', { code, name: 'Release audit' });
      await until(() => packets.some(({ type }) => type === 'room'), 'Peer did not join');
      message('ready', { heroId: 'shadow_fiend', ready: true });
      await click('[data-network-pick] .pick-confirm');
      await dismissFullscreenPrompt();
      const { matchId } = await until(() => packets.find(({ type }) => type === 'start'), 'Online session did not start');
      message('loaded', { matchId });
      await until(() => packets.some(({ type }) => type === 'live'), 'Online session did not go live');
      await until(() => visible(mobile ? '.resource.health' : '.hero-attributes'), 'Online HUD is missing');
      assert.equal(await evaluate('releaseAudit().unloadGuards'), 1);
      message('leave');
      await until(() => visible('.match-end'), 'Online match did not show results');
      assert.equal(await evaluate('releaseAudit().unloadGuards'), 0);
      await bounds('.match-end > section', '.match-results-actions', '.match-replay');
      assert.match(await evaluate("document.querySelector('[data-field=resultTitle]').textContent"), /победа/i);
      await shot(size, 'results');
      await click('.match-end .match-menu');
      await until(() => evaluate('releaseAudit().sockets === 0 && releaseAudit().intervals === 0'), 'A socket or ping timer survived leave');
    } finally {
      peer.close();
    }
  }

  async function checkAudioSettings(size) {
    await pointFor('.settings-mute');
    await bounds('#master-volume', '#music-volume', '#sfx-volume', '.settings-mute');
    await shot(size, 'audio-levels');
    const previous = await evaluate("JSON.parse(localStorage.getItem('dota1v1_settings_v1') || '{}')");
    for (const [id, name] of [['music-volume', 'musicVolume'], ['sfx-volume', 'sfxVolume']]) {
      const target = previous[name] === 50 ? 35 : 50;
      await evaluate(`(() => {
        const slider = document.querySelector('#${id}');
        slider.value = '${target}';
        slider.dispatchEvent(new Event('input'));
      })()`);
      assert.deepEqual(await evaluate(`[document.querySelector('[for=${id}]').textContent,
        JSON.parse(localStorage.getItem('dota1v1_settings_v1')).${name}]`), [target + '%', target]);
    }
    assert.equal(await evaluate("JSON.parse(localStorage.getItem('dota1v1_settings_v1')).masterVolume"), previous.masterVolume ?? 70);
    const muted = await evaluate("document.querySelector('.settings-mute').getAttribute('aria-pressed')");
    await click('.settings-mute');
    assert.notEqual(await evaluate("document.querySelector('.settings-mute').getAttribute('aria-pressed')"), muted);
    await click('.settings-mute');
  }
  async function auditFour() {
    for (const [width, height, touch] of [[1920, 1080, false], [667, 375, true]]) {
      const size = `${width}x${height}`;
      await setViewport(width, height, touch);
      await startLocal('pudge', 'shadow_fiend', size);
      assert.equal(await evaluate('releaseAudit().unloadGuards'), 1);
      if (!touch) {
        await click('[data-sandbox="sandboxMaxLevel"]');
        const rank = () => evaluate("document.querySelectorAll('[data-slot=W] .ability-rank .learned').length");
        await key('KeyW', 'ц', 1);
        await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'AltLeft', key: 'Alt', windowsVirtualKeyCode: 18 });
        await until(async () => await rank() === 1, 'Alt + W did not learn Rot with the Cyrillic key');
        await click('.match-tools .fullscreen-toggle');
        await until(() => evaluate('releaseAudit().fullscreenRequests.length >= 2'), 'Fullscreen request did not settle');
        assert.deepEqual(await evaluate('releaseAudit().fullscreenRequests'), ['requested', 'entered']);
        assert.ok(await evaluate('document.fullscreenElement === document.documentElement'));
        await until(() => evaluate("releaseAudit().locks.some(entry => typeof entry === 'string')"), 'Keyboard Lock did not settle');
        assert.deepEqual(await evaluate('releaseAudit().locks'), [['KeyQ', 'KeyW', 'KeyE', 'KeyD', 'KeyR', 'KeyF', 'Tab'], 'locked']);
        await key('KeyW', 'w', 2);
        await until(async () => await rank() === 2, 'Ctrl + W did not learn Rot in fullscreen');
        await click('.match-tools .settings-button');
        await click('.settings-fullscreen-toggle');
        await until(() => evaluate('!document.fullscreenElement'), 'Fullscreen control did not exit');
        await until(() => evaluate("releaseAudit().locks.includes('unlock')"), 'Leaving fullscreen did not unlock the keyboard');
        await click('.settings-close');
        const start = messages.length;
        const reload = send('Page.reload');
        await until(() => messages.slice(start).some(({ method, params }) =>
          method === 'Page.javascriptDialogOpening' && params.type === 'beforeunload'), 'Closing the active page did not request confirmation');
        await send('Page.handleJavaScriptDialog', { accept: false });
        await reload;
      }

      await click('.shop-toggle');
      for (const id of ['clarity', 'observer_ward', 'ward_sentry']) {
        const selector = `[data-buy="${id}"]`;
        if (touch) {
          await click(selector);
          if (id === 'clarity') await shot(size, 'clarity-shop');
          await click('[data-mobile-buy]');
        } else {
          const point = await pointFor(selector);
          if (id === 'clarity') {
            await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
            await shot(size, 'clarity-shop');
          }
          await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'right', clickCount: 1 });
          await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'right', clickCount: 1 });
        }
      }
      const decodedIcon = await evaluate(`[...document.images].some(img =>
        img.dataset.icon === 'clarity' && img.src.endsWith('/assets/icons/item_clarity.png') && img.naturalWidth > 0)`);
      assert.ok(decodedIcon, 'Clarity PNG did not load');
      assert.match(await evaluate("document.querySelector('#shop-tip-observer_ward').textContent"), /551\.11/);
      assert.match(await evaluate("document.querySelector('#shop-tip-ward_sentry').textContent"), /344\.44[\s\S]*51\.67[\s\S]*12/);
      await click('.shop-close');
      const slot = (id) => `[data-item-slot]:has(img[data-icon="${id}"])`;
      await click(slot('clarity'));
      await until(() => visible('[data-effect="clarity"]'), 'Clarity tap did not apply the buff');
      await until(() => evaluate("releaseAudit().plays.includes('items/clarity_potion.wav')"), 'Clarity WAV did not play');
      assert.ok(await evaluate("document.querySelector('[data-effect=clarity] img').src.endsWith('/assets/icons/item_clarity.png')"));
      await shot(size, 'clarity-buff');

      for (const [id, radius, dx] of [['observer_ward', 551.11, 64], ['ward_sentry', 344.44, 105]]) {
        const aimTarget = { x: width / 2 + dx, y: height / 2 + 19 };
        if (touch) {
          await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [await pointFor(slot(id))] });
          await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [aimTarget] });
          await shot(size, id + '-aim');
          await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } else {
          await click(slot(id));
          await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...aimTarget });
          await shot(size, id + '-aim');
          await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...aimTarget, button: 'left', clickCount: 1 });
          await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...aimTarget, button: 'left', clickCount: 1 });
        }
        await until(() => evaluate(`releaseAudit().wardRadii.includes(${radius})`), `Minimap did not draw the ${id} radius`);
      }
      assert.ok(await evaluate('releaseAudit().wardRadii.includes(51.67)'));
      await exitMatch();
      assert.equal(await evaluate('releaseAudit().unloadGuards'), 0);
      console.log('RELEASE CONTROLS', size, 'OK');
    }
  }

  async function auditVisuals() {
    const backdrop = () => evaluate(`({
      running: document.querySelector('.menu-landscape').dataset.running === 'true',
      width: document.querySelector('.menu-landscape').width, raf: releaseAudit().raf
    })`);
    async function cameraAt(x, y) {
      const point = await evaluate(`(() => {
        const rect = document.querySelector('#minimap').getBoundingClientRect();
        return { x: rect.left + rect.width * ${x / WORLD.width}, y: rect.top + rect.height * ${y / WORLD.height} };
      })()`);
      await clickPoint(point);
    }
    async function setPreset(...presets) {
      await click(await visible('.start-menu') ? own(action('settings')) : '.match-tools .settings-button');
      await click('#settings-tab-graphics');
      for (const preset of presets) {
        await evaluate(`(() => {
          const select = document.querySelector('[data-graphics="preset"]');
          select.value = '${preset}';
          select.dispatchEvent(new Event('change', { bubbles: true }));
        })()`);
        assert.equal(await evaluate("document.querySelector('[data-graphics=preset]').value"), preset);
      }
      await click('.settings-close');
    }

    for (const [width, height, touch] of [[1920, 1080, false], [1366, 768, false],
      [1280, 720, false], [844, 390, true], [667, 375, true]]) {
      const size = `${width}x${height}`;
      await setViewport(width, height, touch);
      await until(async () => (await backdrop()).width === Math.min(touch ? 720 : 1600, width), 'Backdrop was not resized');
      await bounds('.start-menu [role=dialog]');
      assert.deepEqual(await backdrop(), { running: true, width: Math.min(touch ? 720 : 1600, width), raf: 1 });
      await wait(300);
      await shot(size, 'menu');
      await click(own(action('updates')));
      await click('[data-release="5.0.0"]');
      await bounds('#release-details');
      await shot(size, 'release-details');
      await click('#release-details .changelog-close');
      await click('#game-changelog .changelog-close');
      await click(own(action('settings')));
      await bounds('.settings-modal');
      await shot(size, 'settings');
      await click('.settings-close');
      await click(own(action('modes')));
      await wait(290);
      await shot(size, 'modes');
      await click(own(action('network')));
      await click(own(action('create')));
      await until(() => visible('[data-page="lobby"]:not([hidden]) .pick-confirm'), 'Lobby did not open');
      await bounds('.start-menu form');
      await wait(280);
      await shot(size, 'lobby');
      await click('.start-menu ' + action('back'));
      await until(() => visible(own(action('create'))), 'Lobby did not close');
      await click('.start-menu ' + action('back'));
      await click('.start-menu ' + action('back'));
    }
    await evaluate("Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange'));");
    assert.deepEqual(await backdrop(), { running: false, width: 667, raf: 0 });
    await evaluate("delete document.hidden; document.dispatchEvent(new Event('visibilitychange'));");
    assert.equal((await backdrop()).raf, 1);

    const cycles = [], results = [];
    for (const [index, preset] of ['high', 'medium', 'low', 'medium', 'high'].entries()) {
      const touch = preset === 'low', width = touch ? 844 : 1920, height = touch ? 390 : 1080;
      const name = `${width}x${height}-${preset}`;
      await setViewport(width, height, touch);
      await setPreset('low', 'medium', 'high', preset);
      await startLocal('pudge', 'shadow_fiend');
      assert.equal((await backdrop()).running, false);
      for (const change of ['low', 'medium', 'high', preset]) {
        await setPreset(change);
        await wait(160);
        assert.equal((await backdrop()).running, false);
      }

      if (index < 3) await shot(name, 'base-day');
      if (touch) await click('.sandbox-panel summary');
      await click('[data-sandbox="sandboxSkipPrematch"]');
      await click('[data-sandbox="sandboxMaxLevel"]');
      await click('[data-sandbox="sandboxSpawnWaterRunes"]');
      await evaluate("document.querySelector('.sandbox-location').value = 'radiantT1'");
      await click('.sandbox-jump');
      if (touch && await visible('.sandbox-close')) await click('.sandbox-close');
      const rot = '[data-slot="W"] .ability-icon';
      for (let attempt = 0; attempt < 3 && !await visible(rot + '[aria-disabled="false"]'); attempt++) {
        await wait(300);
        await click('[data-slot="W"] .ability-upgrade');
        await wait(150);
      }
      assert.equal(await visible(rot + '[aria-disabled="false"]'), true, 'Rot was not learned');
      if (touch) await click(rot);
      else {
        await evaluate("document.querySelector('#game').focus()");
        await key('KeyW');
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: width / 2, y: height / 3 });
      }
      await until(() => visible(rot + '[aria-pressed="true"]'), 'Rot did not start');
      if (!touch) {
        await cameraAt(WORLD.width / 2 - 285, WORLD.height / 2 + 285);
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: width / 2, y: height / 3 });
      }
      await wait(2200);
      if (index < 3) {
        await shot(name, 'combat-day');
        const fps = [];
        const bufferSizes = new Set();
        let last = await evaluate('battleDraws()');
        for (let i = 0; i < 8; i++) {
          await wait(1000);
          const sample = await evaluate(`(() => {
            const canvas = document.querySelector('#game');
            return { ...battleDraws(), size: canvas.width + '×' + canvas.height };
          })()`);
          bufferSizes.add(sample.size);
          fps.push(Math.round(1000 * (sample.draws - last.draws) / (sample.time - last.time)));
          last = sample;
        }
        const ordered = fps.toSorted((a, b) => a - b);
        results.push({ name, min: ordered[0], median: (ordered[3] + ordered[4]) / 2, max: ordered.at(-1),
          buffers: [...bufferSizes], fps });
        console.log('VISUAL FPS', JSON.stringify(results.at(-1)));
        await cameraAt(WORLD.width / 2, WORLD.height / 2);
        await shot(name, 'mid-day');
        if (touch) await click('.sandbox-panel summary');
        await click('[data-sandbox="sandboxToggleDayNight"]');
        if (touch) await click('.sandbox-close');
        await wait(800);
        await cameraAt(WORLD.width / 2, WORLD.height / 2);
        await shot(name, 'mid-night');
      }
      const battle = await memory();
      battle.menuRaf = Number((await backdrop()).running);
      await exitMatch();
      const menu = await memory();
      menu.menuRaf = Number((await backdrop()).running);
      assert.equal(battle.menuRaf, 0);
      assert.equal(menu.menuRaf, 1);
      assert.equal(menu.raf, 1);
      assert.equal(menu.loops, 0);
      cycles.push({ cycle: index + 1, preset, battle, menu });
      console.log('VISUAL MEMORY', JSON.stringify(cycles.at(-1)));
    }
    for (const { menu } of cycles.slice(1)) {
      assert.equal(menu.textures, cycles[0].menu.textures);
      assert.equal(menu.geometries, cycles[0].menu.geometries);
    }
    const errors = messages.filter((msg) => msg.method === 'Runtime.exceptionThrown' ||
      msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error' ||
      msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error');
    assert.deepEqual(errors, []);
    console.log('VISUAL Chrome', await evaluate(`(() => {
      const gl = document.querySelector('#game').getContext('webgl2');
      return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
    })()`), '0 console errors or unhandled rejections');
    await writeFile(join(output, 'measurements.json'), JSON.stringify({ results, cycles }, null, 2));
    for (const result of results) assert.ok(result.min >= (result.name.endsWith('low') ? 55 : 144),
      `FPS target missed: ${JSON.stringify(result)}`);
  }

  await send('Page.navigate', { url: origin });
  await until(() => visible(own(action('modes'))), 'Menu failed to load');
  if (visualAudit) await auditVisuals();
  await setViewport(1920, 1080, false);
  if (auditControls) await auditFour();
  if (desktopHudAudit) {
    const snapshot = {};
    for (const [width, height] of [[1920, 1080], [1366, 768]]) {
      await setViewport(width, height, false);
      await startLocal('pudge', 'shadow_fiend');
      const size = `${width}x${height}`;
      snapshot[size] = await evaluate(`Object.fromEntries([
        '.match-score', '.match-tools', '.hero-identity', '.hero-emblem', '.hero-stat-list', '.hero-attributes',
        '.hero-effects', '.resource.health', '.resource.mana', '.aghanim-panel', '.talent-slot', '.inventory', '.shop-toggle'
      ].map(selector => {
        const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
        return [selector, [x, y, width, height]];
      }))`);
      assert.equal(await visible('.mobile-stats-toggle'), false);
      await shot(size, 'desktop-hud');
      await exitMatch();
    }
    const file = join(output, 'desktop-hud.json');
    const baseline = await readFile(file, 'utf8').catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (baseline) assert.deepEqual(snapshot, JSON.parse(baseline));
    else await writeFile(file, JSON.stringify(snapshot, null, 2));
    console.log('DESKTOP HUD', Object.keys(snapshot).join(', '), baseline ? 'matched baseline' : 'baseline saved');
  }
  if (mobileAudit) {
    await auditMobile({ send, evaluate, visible, click, pointFor, setViewport, until, shot });
    await setViewport(844, 390, true);
    await send('Page.navigate', { url: origin });
    await startLocal('pudge', 'shadow_fiend');
    await click('.mobile-stats-toggle');
    assert.ok(await visible('#hero-hud-stats'));
    await click('.sandbox-panel summary');
    await until(async () => !await visible('#hero-hud-stats'), 'Sandbox did not close the stats card');
    await click('.sandbox-close');
    assert.ok(!await visible('#hero-hud-stats'), 'Stats reopened after closing Sandbox');
    await exitMatch();
  }
  if (android105Audit) {
    const ability = (slot, control = 'icon') => `[data-slot="${slot}"] .ability-${control}`;
    const touch = (type, ...touchPoints) => send('Input.dispatchTouchEvent', { type, touchPoints });
    const telemetry = '.hud-telemetry';
    const fps = () => evaluate('parseInt(document.querySelector(".performance-counter > span").textContent, 10)');
    async function setCombatScale(preset) {
      await evaluate("document.querySelector('.settings-button').click()");
      if (!await visible('[data-option=combatScale]')) await click('#settings-tab-game');
      await pointFor('[data-option=combatScale]');
      await evaluate(`(() => {
        const select = document.querySelector('[data-option=combatScale]');
        select.value = ${JSON.stringify(preset)};
        select.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      assert.equal(await evaluate("JSON.parse(localStorage.getItem('dota1v1_settings_v1')).combatScale"), preset);
      await evaluate("document.querySelector('.settings-close').click()");
      await until(async () => !await visible('.settings-backdrop'), 'Settings did not close');
      assert.ok(await evaluate(`(() => {
        const bounds = selector => [...document.querySelectorAll(selector)].filter(el => el.checkVisibility())
          .map(el => el.getBoundingClientRect());
        const group = bounds('.ability-icon, [data-quick-item], .mobile-stop, .mobile-deny, .mobile-last-hit, .mobile-attack');
        const panels = bounds('.resource, .hero-effects, .inventory-cell, .tp-slot');
        const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        const circle = (a, b) => Math.hypot((a.left + a.right - b.left - b.right) / 2,
          (a.top + a.bottom - b.top - b.bottom) / 2) < (a.width + b.width) / 2;
        return group.every((a, i) => a.left >= 0 && a.right <= innerWidth && a.top >= 0 && a.bottom <= innerHeight
          && !group.slice(i + 1).some(b => circle(a, b)) && !panels.some(b => overlaps(a, b)));
      })()`), `Combat buttons overlap at scale ${preset}`);
    }
    async function buyQuickItems() {
      await click('.sandbox-panel summary');
      for (let i = 0; i < 5; i++) await click('[data-sandbox="sandboxAddGold"]');
      await click('.sandbox-close');
      await click('.shop-toggle');
      assert.equal(await visible(telemetry), false, 'Telemetry shines through the shop');
      for (const id of ['blink_dagger', 'cyclone', 'bottle']) {
        await click(`[data-buy="${id}"]`);
        await click('[data-mobile-buy]');
      }
      await click('[data-buy="blink_dagger"]');
      await click('[data-mobile-pin]');
      await click('.shop-close');
      await until(() => evaluate('document.querySelectorAll("[data-quick-item]:not([hidden])").length === 3'), 'Three quick items missing');
      const price = '[data-quickbuy-slot]:not([hidden]) small';
      await until(() => visible(price), 'Quickbuy price is missing');
      assert.ok(await evaluate(`(() => {
        const label = document.querySelector(${JSON.stringify(price)});
        const original = label.textContent;
        const values = [original, '50', '450', '1550', '2725', '5150'];
        const fits = values.every(value => {
          label.textContent = value;
          const text = document.createRange();
          text.selectNodeContents(label);
          const inside = text.getBoundingClientRect();
          const slot = label.closest('button').getBoundingClientRect();
          return inside.left >= slot.left && inside.right <= slot.right && label.scrollWidth <= label.clientWidth;
        });
        label.textContent = original;
        return /^\\d{4}$/.test(original) && fits;
      })()`), 'Quickbuy price is clipped');
    }
    async function checkTelemetry(mobile) {
      await until(async () => await fps() > 0 && await visible('[data-field=debug-version]'), 'Telemetry is missing');
      const reading = await evaluate(`(() => {
        const panel = document.querySelector('.hud-telemetry');
        const box = panel.getBoundingClientRect();
        const rows = new Set([...panel.querySelectorAll('span')].filter(el => el.checkVisibility())
          .map(el => el.getBoundingClientRect().top));
        const version = panel.querySelector('[data-field=debug-version]');
        const [fps, ms, drawCalls] = [...panel.querySelectorAll('.performance-counter span:not(.performance-detail)')].map(el => el.textContent);
        const score = document.querySelector('.match-score').getBoundingClientRect();
        const map = document.querySelector('.minimap').getBoundingClientRect();
        const timers = document.querySelector('.match-countdowns').getBoundingClientRect();
        return {
          version: version.textContent, fps, ms, drawCalls, rows: rows.size,
          coordinates: !!document.querySelector('[data-field=debug-mouse], [data-field=debug-hero]'),
          clickThrough: getComputedStyle(panel).pointerEvents === 'none',
          topGap: box.top === score.top && box.left >= map.right + 4 && box.right <= timers.left - 4
            && timers.right <= score.left - 4 && box.top >= 0,
          clipped: [...panel.querySelectorAll('span')].some(el => el.clientWidth < el.scrollWidth),
        };
      })()`);
      assert.equal(reading.version, 'v5.1.0');
      assert.match(reading.fps, /^\d+\sFPS$/);
      assert.match(reading.ms, /^(?:\d+\.\d|—)\sms$/);
      assert.match(reading.drawCalls, /^\d+\sdc$/);
      assert.ok(reading.clickThrough && !reading.coordinates && !reading.clipped, JSON.stringify(reading));
      if (mobile) {
        assert.ok(reading.topGap && reading.rows <= 2, JSON.stringify(reading));
        assert.ok(await evaluate(`(() => {
          const rune = document.querySelector('[data-field=rune-countdown]');
          const label = rune.textContent;
          rune.textContent = 'Руна усиления · 10:00';
          const telemetryRight = document.querySelector('.hud-telemetry').getBoundingClientRect().right;
          const runeLeft = rune.getBoundingClientRect().left;
          rune.textContent = label;
          return telemetryRight <= runeLeft - 4;
        })()`), 'The longer rune timer overlaps telemetry');
      }
    }
    async function checkCombatLayout(skillCount) {
      const layout = await evaluate(`(() => {
        const cross = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        const boxes = selector => [...document.querySelectorAll(selector)].filter(el => el.checkVisibility())
          .map(el => el.getBoundingClientRect());
        const box = selector => document.querySelector(selector).getBoundingClientRect();
        const center = el => ({ x: (el.left + el.right) / 2, y: (el.top + el.bottom) / 2 });
        const gap = (a, b) => Math.hypot(center(a).x - center(b).x, center(a).y - center(b).y) - (a.width + b.width) / 2;
        const quick = boxes('[data-quick-item]');
        const skills = boxes('.ability-icon');
        const cancel = box('.mobile-cancel');
        const aimStick = box('.mobile-aim-stick');
        const heroPlate = hudAudit().heroPlate;
        const panels = boxes('.hero-effects, .resource, .inventory-layout');
        const commands = boxes('.mobile-stop, .mobile-deny, .mobile-last-hit, .mobile-attack');
        const q = box('[data-slot=Q] .ability-icon');
        const skillWidth = document.querySelector('[data-slot=Q] .ability-icon').offsetWidth;
        const ult = box('[data-slot=R] .ability-icon');
        return {
          quickCount: quick.length, skills: skills.length,
          row: quick.every(item => Math.abs(item.top - quick[0].top) < 1),
          compact: quick.every(item => item.width / skillWidth >= .74 && item.width / skillWidth <= .78),
          compactArc: center(q).x > innerWidth - 215 && center(ult).x > center(q).x,
          clear: quick.every(item => item.left > innerWidth / 2 + 60
            && ![...panels, ...commands, ...skills, aimStick, heroPlate].filter(Boolean).some(other => cross(item, other))),
          heroPlateSeen: !!heroPlate,
          spaced: skills.every((skill, i) => skills.slice(i + 1).every(other => gap(skill, other) >= 5)),
          cancel: cancel.width <= 42 && cancel.bottom <= ult.top + 10 && cancel.top > box('.mobile-center').bottom
            && center(cancel).x > innerWidth - 125 && !boxes('.hud-telemetry, .ability-icon').some(other => cross(cancel, other)),
          stickClear: !panels.some(panel => cross(aimStick, panel)) && commands.every(button => gap(aimStick, button) >= 2)
            && boxes('.ability:not([data-slot=Q]) .ability-icon').every(skill => gap(aimStick, skill) >= 1),
        };
      })()`);
      assert.deepEqual(layout, { quickCount: 3, skills: skillCount, row: true, compact: true, compactArc: true,
        clear: true, heroPlateSeen: true, spaced: true, cancel: true, stickClear: true });
    }
    async function reloadAudit() {
      const offset = messages.length;
      let completed = false;
      const navigation = send('Page.navigate', { url: origin }).catch((error) => ({ error }))
        .finally(() => { completed = true; });
      await until(() => completed || messages.slice(offset).some(({ method }) => method === 'Page.javascriptDialogOpening'),
        'Navigation or its leave confirmation did not arrive');
      if (!completed) await send('Page.handleJavaScriptDialog', { accept: true });
      const { error } = await navigation;
      if (error) throw error;
    }
    for (const [width, height] of [[844, 390], [667, 375]]) {
      await setViewport(width, height, true);
      await reloadAudit();
      await startLocal('pudge', 'shadow_fiend');
      await click(ability('Q', 'upgrade'));
      await buyQuickItems();
      await checkTelemetry(true);
      if (width === 667) {
        for (const preset of ['compact', 'large', 'normal']) await setCombatScale(preset);
      }
      if (width === 844) {
        await click('.mobile-stats-toggle');
        await click('.mobile-stats-skills-tab');
        assert.ok(await visible('.mobile-stats-skills'));
        assert.equal(await visible(telemetry), false, 'Telemetry shines through Stats');
        await click('.mobile-stats-close');
        await until(() => visible(telemetry), 'Telemetry did not return after closing Stats');
      }
      const hook = await pointFor(ability('Q'));
      const mana = () => evaluate('Number(document.querySelector(".resource.mana > span").textContent.split("/")[0])');
      const before = await mana();
      await click(ability('Q'));
      assert.equal(await mana(), before, 'Tap launched Hook');
      await wait(120);
      await touch('touchStart', hook);
      await until(() => visible('.mobile-aim-stick'), 'Press did not open the Hook aiming stick');
      await touch('touchMove', { x: hook.x - 26, y: hook.y - 20 });
      await until(() => visible('.mobile-aim-stick.is-engaged'), 'Aim stick did not engage');
      await checkCombatLayout(4);
      if (width === 667) await shot(`${width}x${height}`, 'pudge-hook');
      const cancel = await pointFor('.mobile-cancel');
      await touch('touchMove', cancel);
      await until(() => visible('.mobile-cancel.is-targeted'), 'Cancel zone did not highlight');
      await touch('touchEnd');
      assert.equal(await mana(), before, 'Cancelled Hook consumed mana');
      await touch('touchStart', hook);
      await touch('touchMove', { x: hook.x - 36, y: hook.y - 12 });
      await touch('touchEnd');
      await until(async () => await mana() < before - 25, 'Aimed Hook did not cast');
      const beforeEul = await mana();
      await click('.mobile-quick-items button[aria-label^="Eul"]');
      await until(async () => await mana() < beforeEul - 100, 'Quick-slot Eul tap did not cast');
      console.log('ANDROID 1.0.6 mobile Pudge', width, height, 'OK');
    }
    for (const touchMode of [true, false]) {
      const [width, height] = touchMode ? [844, 390] : [1920, 1080];
      await setViewport(width, height, touchMode);
      await reloadAudit();
      await startLocal('shadow_fiend', 'pudge');
      await click(ability('Q', 'upgrade'));
      if (touchMode) {
        await buyQuickItems();
        await click('.sandbox-panel summary');
        await evaluate("document.querySelector('.sandbox-location').value = 'radiantT1'");
        await click('.sandbox-jump');
        if (await visible('.sandbox-close')) await click('.sandbox-close');
        await wait(150);
      }
      await checkTelemetry(touchMode);
      const cast = () => evaluate('releaseAudit().plays.filter(path => path.includes("raze")).length');
      const before = await cast();
      if (touchMode) {
        const start = await pointFor(ability('Q'));
        await touch('touchStart', start);
        await touch('touchMove', { x: start.x + 29, y: start.y - 20 });
        await until(() => visible('.mobile-aim-stick.is-engaged'), 'Raze stick missing');
        await checkCombatLayout(6);
        await shot(`${width}x${height}`, 'shadow-fiend');
        await touch('touchEnd');
      } else {
        assert.equal(await visible('.mobile-control-layer'), false);
        await key('KeyQ');
        const heroPosition = () => evaluate('JSON.stringify(hudAudit().heroPosition)');
        const position = await heroPosition();
        assert.ok(position, 'Desktop hero is missing from the minimap');
        const point = { x: width / 2 + 95, y: height / 2 - 60, button: 'right', clickCount: 1 };
        await until(async () => await cast() > before, 'Desktop keyboard did not cast');
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point });
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point });
        await until(async () => await heroPosition() !== position, 'Desktop right-click did not move the hero');
        await shot(`${width}x${height}`, 'shadow-fiend');
      }
      await until(async () => await cast() > before, 'Shadowraze input did not cast');
      if (touchMode) {
        await wait(650);
        const position = await evaluate('JSON.stringify(hudAudit().heroPosition)');
        const blink = await pointFor('.mobile-quick-items button[aria-label="Blink Dagger"]');
        await touch('touchStart', blink);
        await touch('touchMove', { x: blink.x - 26, y: blink.y - 22 });
        await touch('touchEnd');
        await until(() => evaluate(`JSON.stringify(hudAudit().heroPosition) !== ${JSON.stringify(position)}`),
          'Quick-slot Blink did not move the hero');
        const attackWidth = () => evaluate("document.querySelector('.mobile-attack').offsetWidth");
        const normal = await attackWidth();
        await setCombatScale('large');
        assert.ok(await attackWidth() > normal * 1.08);
        await setCombatScale('compact');
        assert.ok(await attackWidth() < normal * .92);
        await shot(`${width}x${height}`, 'combat-compact');
      }
      console.log('ANDROID 1.0.6 Shadow Fiend', width, height, 'OK');
    }
  }
  const selectedSize = android105Audit ? 'android-105' : visualAudit ? 'visual' : process.env.DOTA_AUDIT_VIEWPORT;
  const cycles = [];
  const fpsFailures = [];
  for (let i = 0; !auditControls && !mobileAudit && !desktopHudAudit && !selectedSize && i < 5; i++) {
    const hero = i % 2 ? 'shadow_fiend' : 'pudge';
    await startLocal(hero, i % 2 ? 'pudge' : 'shadow_fiend');
    await exercise(hero);
    if (i === 0 || i === 4) {
      await evaluate("document.querySelector('.sandbox-location').value = 'direFountain'");
      await click('.sandbox-jump');
      await until(() => evaluate("document.querySelector('.hero-console').dataset.unitAlive === 'false'"), 'Fountain did not kill the player');
      assert.ok(await evaluate("releaseAudit().plays.includes('pudge/death.wav')"));
      await click('.sandbox-reset');
      await until(() => visible('.match-loading'), 'Sandbox reset did not restart VS');
      await until(async () => !await visible('.match-loading'), 'Sandbox reset did not finish loading');
      await until(() => evaluate("document.querySelector('.hero-console').dataset.unitAlive === 'true'"), 'Sandbox reset did not respawn the player');
    }
    const battle = await memory();
    await exitMatch();
    const menu = await memory();
    cycles.push({ cycle: i + 1, battle, menu });
    console.log('CYCLE', JSON.stringify(cycles.at(-1)));
  }
  if (cycles.length) {
    const first = cycles[0].menu;
    for (const { menu } of cycles.slice(1)) {
      assert.ok(menu.geometries - first.geometries <= 1, JSON.stringify(cycles));
      assert.deepEqual({ ...menu, geometries: first.geometries }, first);
    }
    assert.deepEqual(cycles[4].menu, cycles[1].menu);
    assert.deepEqual(await evaluate('releaseAudit().decoded'), SAMPLE_PATHS);
  }

  for (const [width, height, touch] of [[1920, 1080, false], [1366, 768, false], [1280, 720, false], [844, 390, true], [667, 375, true]]) {
    if (auditControls || mobileAudit || desktopHudAudit) break;
    const size = `${width}x${height}`;
    if (selectedSize && selectedSize !== size) continue;
    await setViewport(width, height, touch);
    await bounds('.start-menu form');
    await shot(size, 'menu');
    await click(own(action('updates')));
    await click('[data-release="5.0.0"]');
    await bounds('#release-details', '.release-category-list', '#release-details .changelog-close');
    assert.equal(await evaluate("document.querySelectorAll('#release-details .release-category').length"), 8);
    await shot(size, 'release-details');
    if (touch) {
      const x = width / 2;
      const from = height - 33;
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: from }] });
      for (let y = from - 30; y >= 105; y -= 30) {
        await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
      }
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await until(() => evaluate("document.querySelector('.release-category-list').scrollTop > 40"), 'Release details did not scroll by touch');
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 3, y: 3 }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else await key('Escape', 'Escape');
    await until(() => evaluate("!document.querySelector('#release-details').open && document.querySelector('#game-changelog').open"), 'Closing release details closed the history');
    await until(() => evaluate("document.activeElement.dataset.release === '5.0.0'"), 'Release opener did not regain focus');
    await pointFor('[data-release="4.0.0"]');
    const historyScroll = await evaluate("document.querySelector('#game-changelog .changelog-list').scrollTop");
    await click('[data-release="4.0.0"]');
    await until(() => evaluate("document.querySelector('.release-version').textContent === 'v4.0.0'"), 'The oldest support release did not open');
    await click('#release-details .changelog-close');
    await until(() => evaluate("document.activeElement.dataset.release === '4.0.0'"), 'Scrolled history did not regain focus');
    assert.equal(await evaluate("document.querySelector('#game-changelog .changelog-list').scrollTop"), historyScroll);
    await click('#game-changelog .changelog-close');
    await click(own(action('settings')));
    await bounds('.settings-modal');
    await shot(size, 'settings');
    await checkAudioSettings(size);
    await click('.settings-close');
    await click(own(action('modes')));
    await click(own(action('network')));
    await click(own(action('create')));
    await until(() => visible('[data-page="lobby"]:not([hidden]) .pick-confirm'), 'Lobby did not open');
    await bounds('.start-menu form');
    await click('.pick-room-options summary');
    await shot(size, 'lobby');
    await networkResult(size);
    await startLocal('pudge', 'shadow_fiend', size);
    await bounds(touch ? '.resource.health' : '.hero-attributes', '.hero-effects');
    await shot(size, 'hud');
    if (touch) {
      await click('[data-slot="W"] .ability-icon', { hold: 450 });
      assert.equal(await visible('#ability-tip-W'), false);
      await click('.mobile-stats-toggle');
      await click('.mobile-stats-skills-tab');
      await bounds('.mobile-stats-skills');
    } else {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...await pointFor('[data-slot="W"] .ability-icon') });
      await until(() => visible('#ability-tip-W'), 'Ability scale tooltip is missing');
      await bounds('#ability-tip-W');
    }
    await shot(size, 'tooltip');
    await click('.shop-toggle');
    if (touch) assert.equal(await visible('.mobile-stats-skills'), false, 'Skills cover the shop');
    await until(async () => !await visible('#ability-tip-W'), 'Ability tooltip covers the shop');
    if (touch) {
      await click('[data-buy="boots"]');
      await click('[data-mobile-pin]');
      assert.equal(await visible('.quickbuy'), false, 'Quickbuy overlaps the open shop');
    } else await click('[data-buy="boots"]', { modifiers: 8 });
    await bounds('#item-shop');
    await shot(size, 'shop');
    await click('.shop-close');
    await bounds('.quickbuy');
    if (touch) {
      await click('.mobile-stats-toggle');
      await click('.mobile-stats-skills-tab');
      await click('.sandbox-panel summary');
      await until(async () => !await visible('.mobile-stats-skills'), 'Skills covers the sandbox drawer');
    }
    await bounds('.sandbox-panel');
    await shot(size, 'sandbox');
    if (touch) await click('.sandbox-close');
    if ((width === 1920) || (width === 844)) {
      if (touch) await click('.sandbox-panel summary');
      await click('[data-sandbox="sandboxMaxLevel"]');
      if (touch) await click('.sandbox-close');
      await click('[data-slot="W"] .ability-upgrade');
      await click('[data-slot="W"] .ability-icon');
      await until(() => evaluate('releaseAudit().loops >= 1'), 'Rot did not start for the FPS test');
      await wait(1000);
      const fps = [];
      for (let i = 0; i < 12; i++) {
        await wait(275);
        fps.push(await evaluate("parseInt(document.querySelector('[data-field=debug-fps]').textContent, 10)"));
      }
      const gpu = await evaluate(`(() => {
        const gl = document.querySelector('#game').getContext('webgl2');
        return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
      })()`);
      console.log('FPS', size, JSON.stringify(fps), gpu);
      const sorted = fps.toSorted((a, b) => a - b);
      const median = (sorted[5] + sorted[6]) / 2;
      if (touch ? sorted[0] < 50 : median < 144) fpsFailures.push({ size, median, minimum: sorted[0] });
    }
    await exitMatch();
    console.log('LAYOUT', size, 'OK');
  }
  const errors = messages.filter((msg) => msg.method === 'Runtime.exceptionThrown' ||
    msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error' ||
    msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error');
  assert.deepEqual(errors, []);
  assert.deepEqual(fpsFailures, [], 'FPS target missed');
  console.log('BROWSER', '0 console errors or unhandled rejections', selectedSize ?? '39 decoded WAV');
} catch (error) {
  if (cdp) {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(output, 'failure.png'), Buffer.from(data, 'base64'));
    console.error(cdp.messages.filter(({ method, params }) => method === 'Runtime.exceptionThrown' ||
      method === 'Log.entryAdded' && params.entry.level === 'error'));
  }
  throw error;
} finally {
  cdp?.socket.close();
  browser.kill();
}
