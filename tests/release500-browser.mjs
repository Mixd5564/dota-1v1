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
assert.deepEqual({ ok, version }, { ok: true, version: '5.0.0' });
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
    await until(() => visible('.match-loading'), 'VS did not appear');
    await bounds('.match-loading', '.vs-matchup');
    if (size) await shot(size, 'vs');
    await until(() => visible(mobile ? '.resource.health' : '.hero-attributes'), 'HUD did not appear');
    await until(async () => !await visible('.match-loading'), 'VS did not close');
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
  const selectedSize = visualAudit ? 'visual' : process.env.DOTA_AUDIT_VIEWPORT;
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
        fps.push(await evaluate("Number(document.querySelector('[data-field=debug-fps]').textContent)"));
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
