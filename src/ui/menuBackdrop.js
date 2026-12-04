export function createMenuBackdrop(surface) {
  const context = surface.getContext('2d');
  const owner = surface.ownerDocument, view = owner.defaultView;
  const motion = view.matchMedia('(prefers-reduced-motion: reduce)');
  const landscape = owner.createElement('img');
  const glow = owner.createElement('canvas');
  glow.width = glow.height = 64;
  const brush = glow.getContext('2d');
  const mist = brush.createRadialGradient(32, 32, 0, 32, 32, 32);
  mist.addColorStop(0, '#b8e4edcf');
  mist.addColorStop(.42, '#83b3c273');
  mist.addColorStop(1, '#719ebb00');
  brush.fillStyle = mist;
  brush.fillRect(0, 0, 64, 64);

  let visible = false, economy = false, frame, last, seconds = 0;
  let pointerX = 0, pointerY = 0, panX = 0, panY = 0;

  function draw() {
    const clientWidth = surface.clientWidth, clientHeight = surface.clientHeight;
    if (!clientWidth || !clientHeight) return;
    const width = Math.min(economy ? 720 : 1600, clientWidth);
    const height = Math.round(width * clientHeight / clientWidth);
    if (surface.width !== width || surface.height !== height) {
      surface.width = width;
      surface.height = height;
    }

    context.clearRect(0, 0, width, height);
    const t = motion.matches ? 0 : seconds;
    const x = motion.matches ? 0 : panX + Math.sin(t * .22) * .28;
    const y = motion.matches ? 0 : panY + Math.cos(t * .16) * .18;
    let runeX = width * .475, runeY = height * .849;
    if (landscape.complete && landscape.naturalWidth) {
      const scale = 1.055 * Math.max(width / landscape.naturalWidth, height / landscape.naturalHeight);
      const w = landscape.naturalWidth * scale, h = landscape.naturalHeight * scale;
      const left = (width - w) / 2 + x * width * .014;
      const top = (height - h) / 2 + y * height * .015;
      context.drawImage(landscape, left, top, w, h);
      runeX = left + .475 * w;
      runeY = top + .849 * h;
    }

    const bands = economy ? 4 : 7;
    for (let i = 0; i < bands; i++) {
      const layer = i / (bands - 1);
      const drift = Math.sin(t * (.11 + layer * .07) + i * 2.4) * .16;
      const left = (.12 + layer * .76 + drift + x * (.025 + layer * .02)) * width;
      const top = (.5 + layer * .26 + Math.cos(t * .18 + i) * .035 + y * .025) * height;
      context.globalAlpha = .12 + .14 * layer;
      context.drawImage(glow, left - width * .25, top, width * .50, height * (.15 + layer * .1));
    }

    // Disturb the river highlights near the rune without shifting the painted shoreline.
    context.globalAlpha = .19 + Math.sin(t * 1.7) * .07;
    context.drawImage(glow, runeX - width * .06, runeY - height * .052, width * .12, height * .104);
    for (let i = 0; i < 4; i++) {
      const phase = (t * .36 + i * .25) % 1;
      const radius = (.008 + phase * .029) * width;
      context.globalAlpha = .22 * (1 - phase);
      context.strokeStyle = '#b3bded';
      context.beginPath();
      context.ellipse(runeX, runeY + phase * height * .045, radius, radius * .14, 0, 0, Math.PI * 2);
      context.stroke();
    }

    for (let i = 0; i < (economy ? 21 : 68); i++) {
      const depth = .25 + (i % 5) * .18;
      const age = (i * .113 + t * (.02 + depth * .022)) % 1;
      const right = i % 2;
      const px = ((i * .618 % .44) + (right ? .56 : 0) + x * depth * .026 +
        Math.sin(t * .54 + i) * .023) * width;
      const py = (1.01 - age * (.58 + depth * .19) + y * depth * .035) * height;
      const size = (.65 + depth * 2.4) * width / 1000;
      const alpha = Math.sin(Math.PI * age) * (.28 + depth * .34);
      if (depth > .65) {
        context.globalAlpha = alpha * .32;
        context.drawImage(glow, px - size * 3, py - size * 3, size * 6, size * 6);
      }
      context.globalAlpha = alpha;
      context.fillStyle = right ? '#ff8b57' : '#f6df92';
      context.fillRect(px, py, size, size);
    }
    context.globalAlpha = 1;
  }

  function tick(now) {
    frame = undefined;
    if (!visible || owner.hidden) return;
    const elapsed = last === undefined ? 0 : now - last;
    if (last === undefined || elapsed >= 1000 / (economy ? 24 : 36) - 2) {
      last = now;
      seconds += Math.min(elapsed, 80) / 1000;
      panX += (pointerX - panX) * .065;
      panY += (pointerY - panY) * .065;
      draw();
    }
    if (!motion.matches) frame = view.requestAnimationFrame(tick);
  }

  function refresh() {
    if (frame !== undefined) view.cancelAnimationFrame(frame);
    frame = last = undefined;
    if (visible && !owner.hidden) {
      if (motion.matches) draw();
      else frame = view.requestAnimationFrame(tick);
    }
    surface.dataset.running = String(frame !== undefined);
  }

  landscape.addEventListener('load', () => { if (visible && !owner.hidden) draw(); });
  landscape.src = new URL('./menu-river.png', import.meta.url).href;
  owner.addEventListener('visibilitychange', refresh);
  motion.addEventListener('change', refresh);
  view.addEventListener('resize', () => { if (visible && motion.matches) refresh(); });
  view.addEventListener('pointermove', (event) => {
    if (!visible || owner.hidden || event.pointerType !== 'mouse') return;
    pointerX = event.clientX / view.innerWidth * 2 - 1;
    pointerY = event.clientY / view.innerHeight * 2 - 1;
  }, { passive: true });

  return {
    ready: () => landscape.decode().catch(() => {}),
    setVisible(value) {
      if (visible === value) return;
      visible = value;
      refresh();
    },
    setEconomy(value) {
      if (economy === value) return;
      economy = value;
      refresh();
    },
  };
}
