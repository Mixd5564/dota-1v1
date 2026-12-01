import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';

const SIZE = 256;
const PALETTES = {
  turf: ['#9aaa82', '#cfce9d', '#527b58', '#e3dbaf'],
  ash: ['#a29ba9', '#c4b8be', '#545064', '#deaa83'],
  stone: ['#b2a794', '#ddd6ba', '#706c64', '#b6be9a'],
  water: ['#aab5a8', '#d2ded0', '#657e77', '#a2c2ab'],
  bark: ['#a79a94', '#dfc6a9', '#4b3b40', '#c9ada2'],
};

function layer(doc, size) {
  const surface = doc.createElement('canvas');
  surface.width = surface.height = size;
  return surface;
}

function tiledTexture(surface, srgb = false) {
  const texture = new CanvasTexture(surface);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  if (srgb) texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function makeSurfaceTextures(doc, kind) {
  const color = layer(doc, SIZE), height = layer(doc, SIZE);
  const paint = color.getContext('2d'), relief = height.getContext('2d');
  const palette = PALETTES[kind];
  let seed = 2400 + Object.keys(PALETTES).indexOf(kind) * 818;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  paint.fillStyle = palette[0];
  paint.fillRect(0, 0, SIZE, SIZE);
  relief.fillStyle = '#777';
  relief.fillRect(0, 0, SIZE, SIZE);

  function stamp(x, y, width, tall, angle, shade, alpha) {
    paint.fillStyle = palette[shade];
    relief.fillStyle = ['#888', '#aaa', '#414141', '#c6c6c6'][shade];
    paint.globalAlpha = relief.globalAlpha = alpha;
    for (const brush of [paint, relief]) {
      brush.beginPath();
      brush.ellipse(x, y, width, tall, angle, 0, Math.PI * 2);
      brush.fill();
    }
  }

  for (let i = 0; i < 4600; i++) {
    const x = rand() * SIZE, y = rand() * SIZE, radius = .3 + rand() * 1.65;
    stamp(x, y, radius, radius * (.26 + rand() * .74), rand() * Math.PI, i % 2 + 1, .14 + rand() * .24);
  }
  for (let i = 0; i < 480; i++) {
    const x = rand() * SIZE, y = rand() * SIZE;
    const radius = 1.5 + rand() * (kind === 'stone' ? 12 : 5);
    const angle = kind === 'bark' ? Math.PI / 2 + rand() * .25 : rand() * Math.PI;
    const tall = radius * (kind === 'stone' ? .42 : .22);
    stamp(x, y + .95, radius, tall, angle, 2, .40);
    stamp(x, y, radius, tall, angle, i % 2 ? 3 : 1, .35);
  }
  return { map: tiledTexture(color, true), bumpMap: tiledTexture(height) };
}
