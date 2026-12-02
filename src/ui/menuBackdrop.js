export function createMenuBackdrop(surface) {
  const context = surface.getContext('2d');
  const owner = surface.ownerDocument, view = owner.defaultView;
  const motion = view.matchMedia('(prefers-reduced-motion: reduce)');
  const landscape = owner.createElement('canvas');
  const sky = landscape.getContext('2d');
  const haze = owner.createElement('canvas');
  haze.width = 160;
  haze.height = 64;
  const mist = haze.getContext('2d');
  mist.scale(2.5, 1);
  const gradient = mist.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, '#99b3ae6b');
  gradient.addColorStop(1, '#73848000');
  mist.fillStyle = gradient;
  mist.fillRect(0, 0, 64, 64);
  let visible = false, frame = 0, last = -Infinity;

  function paintLandscape() {
    const { width, height } = landscape;
    const land = (points, color) => {
      sky.fillStyle = color;
      sky.beginPath();
      points.forEach(([x, y], i) => i ? sky.lineTo(x * width, y * height) : sky.moveTo(x * width, y * height));
      sky.closePath();
      sky.fill();
    };
    land([[0, .53], [.10, .45], [.22, .45], [.36, .51], [.49, .67], [.28, .94], [0, .85]], '#132b2c');
    land([[1, .47], [.89, .37], [.73, .43], [.58, .54], [.52, .69], [.82, .93], [1, .86]], '#36262c');
    land([[0, .60], [.12, .48], [.29, .51], [.42, .62], [.49, .69], [.27, 1], [0, 1]], '#0b171b');
    land([[1, .53], [.89, .44], [.72, .50], [.59, .61], [.53, .69], [.83, 1], [1, 1]], '#231519');
    for (const [left, color] of [[true, '#0f2223'], [false, '#27171d']]) {
      for (let i = 0; i < 9; i++) {
        const x = left ? i * .041 : 1 - i * .043;
        const y = .589 - .1 * Math.sin(i / 8 * Math.PI) + .007 * Math.cos(i * 3);
        const size = .022 + (i % 5) * .009;
        land([[x - .012, y], [x - .005, y - size * .5], [x, y - size], [x + .006, y - size * .52], [x + .014, y]], color);
      }
    }
    for (const [x, y, scale, color, accent] of [
      [.17, .71, .105, '#091616', '#5bc995'], [.30, .67, .064, '#142526', '#3b866d'],
      [.81, .70, .105, '#22151b', '#e67653'], [.71, .63, .065, '#342027', '#a9463c'],
    ]) {
      land([[x - scale * .24, y], [x - scale * .17, y - scale * .61], [x - scale * .28, y - scale * .8],
        [x - scale * .15, y - scale], [x + scale * .16, y - scale], [x + scale * .29, y - scale * .81],
        [x + scale * .16, y - scale * .6], [x + scale * .25, y]], color);
      land([[x, y - scale * 1.33], [x + scale * .1, y - scale * 1.16], [x, y - scale * 1.02],
        [x - scale * .1, y - scale * 1.16]], accent);
    }
    for (let i = 0; i < 10; i++) {
      const y = .69 + (i / 9) ** 2 * .31, spread = .017 + i * .023;
      sky.strokeStyle = i % 2 ? '#69574742' : '#40736a55';
      sky.beginPath();
      sky.moveTo((.51 - spread) * width, y * height);
      sky.lineTo((.51 + spread) * width, (y + .012) * height);
      sky.stroke();
    }
  }

  function draw(now) {
    const width = Math.min(1152, surface.clientWidth), height = Math.round(width * surface.clientHeight / Math.max(1, surface.clientWidth));
    if (!width || !height) return;
    if (surface.width !== width || surface.height !== height) {
      landscape.width = surface.width = width;
      landscape.height = surface.height = height;
      paintLandscape();
    }
    context.clearRect(0, 0, width, height);
    context.drawImage(landscape, 0, 0);
    const seconds = motion.matches ? 0 : now / 1000;
    for (let band = 0; band < 7; band++) {
      const x = (.17 + band * .115 + .13 * Math.sin(seconds * .09 + band * 1.72)) * width;
      const y = (.5 + .13 * Math.cos(seconds * .07 + band * 1.34)) * height;
      context.globalAlpha = .44 + band * .045;
      context.drawImage(haze, x - .24 * width, y, .48 * width, .24 * height);
    }
    for (let i = 0; i < 42; i++) {
      const age = (i * .113 + seconds * (.025 + i % 7 * .004)) % 1;
      const x = ((i * .618 + .05 * Math.sin(seconds * .7 + i)) % 1) * width;
      const y = (1 - age * .65) * height;
      context.globalAlpha = Math.sin(Math.PI * age) * (.28 + i % 4 * .14);
      context.fillStyle = x < width / 2 ? '#99f2ae' : '#ff9960';
      const size = i % 3 + .7;
      context.fillRect(x, y, size, size);
    }
    context.globalAlpha = 1;
  }

  function tick(now) {
    frame = 0;
    if (!visible || owner.hidden) return;
    if (now - last >= 1000 / 30 - 2) {
      last = now;
      draw(now);
    }
    if (!motion.matches) frame = view.requestAnimationFrame(tick);
  }
  function refresh() {
    if (frame) view.cancelAnimationFrame(frame);
    frame = 0;
    last = -Infinity;
    if (visible && !owner.hidden) frame = view.requestAnimationFrame(tick);
    surface.dataset.running = String(Boolean(frame) && !motion.matches);
  }
  owner.addEventListener('visibilitychange', refresh);
  motion.addEventListener('change', refresh);
  view.addEventListener('resize', () => { if (visible && motion.matches) refresh(); });
  return { setVisible(value) { visible = value; refresh(); } };
}
