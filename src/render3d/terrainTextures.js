import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';

const PALETTES = {
  turf: ['#9aaa82', '#cfce9d', '#527b58', '#e3dbaf'],
  ash: ['#a29ba9', '#c4b8be', '#545064', '#deaa83'],
  stone: ['#b2a794', '#ddd6ba', '#706c64', '#b6be9a'],
  limestone: ['#9ca39a', '#ccd0ba', '#566255', '#82965e'],
  basalt: ['#4e4b59', '#827483', '#252532', '#ae6648'],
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
  const size = kind === 'bark' || kind === 'water' ? 256 : 512;
  const color = layer(doc, size), height = layer(doc, size);
  const rough = kind === 'bark' || kind === 'water' ? null : layer(doc, size);
  const paint = color.getContext('2d'), relief = height.getContext('2d');
  const grain = rough?.getContext('2d');
  const brushes = grain ? [paint, relief, grain] : [paint, relief];
  const palette = PALETTES[kind];
  let seed = 2400 + Object.keys(PALETTES).indexOf(kind) * 818;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  paint.fillStyle = palette[0];
  paint.fillRect(0, 0, size, size);
  relief.fillStyle = '#777';
  relief.fillRect(0, 0, size, size);
  if (grain) {
    grain.fillStyle = '#d7d7d7';
    grain.fillRect(0, 0, size, size);
  }

  function stamp(x, y, width, tall, angle, shade, alpha) {
    paint.fillStyle = palette[shade];
    relief.fillStyle = ['#888', '#aaa', '#414141', '#c6c6c6'][shade];
    if (grain) grain.fillStyle = ['#d7d7d7', '#b6b6b6', '#eeeeee', '#9d9d9d'][shade];
    for (const brush of brushes) {
      brush.globalAlpha = alpha;
      brush.beginPath();
      brush.ellipse(x, y, width, tall, angle, 0, Math.PI * 2);
      brush.fill();
    }
  }

  if (kind === 'limestone' || kind === 'basalt') {
    const radiant = kind === 'limestone';
    for (let i = 0; i < 36; i++) {
      const x = rand() * size, y = rand() * size;
      const length = 20 + rand() * 85;
      const points = [[x, y], [x + length * .23, y + length * .2],
        [x + length * .56, y + length * .09], [x + length, y + length * .31]];
      const ember = !radiant && i % 4 === 0;
      for (const [index, brush] of brushes.entries()) {
        brush.globalAlpha = index === 0 ? .56 : .8;
        brush.strokeStyle = index === 0 ? (ember ? '#d57548' : palette[2]) : index === 1 ? '#353535' : '#ededed';
        brush.lineWidth = radiant ? 2 : 2.8;
        for (const dx of [-size, 0]) for (const dy of [-size, 0]) {
          brush.beginPath();
          points.forEach(([px, py], point) => point
            ? brush.lineTo(px + dx, py + dy) : brush.moveTo(px + dx, py + dy));
          brush.stroke();
        }
      }
      if (radiant) for (let j = 0; j < 6; j++) {
        stamp(x + rand() * 30, y + rand() * 12, 4 + rand() * 8, 2 + rand() * 3, .2, 3, .5);
      }
    }
  }

  const count = size === 512 ? 9600 : 4600;
  for (let i = 0; i < count; i++) {
    const x = rand() * size, y = rand() * size, radius = .3 + rand() * 1.65;
    stamp(x, y, radius, radius * (.26 + rand() * .74), rand() * Math.PI, i % 2 + 1, .14 + rand() * .24);
  }
  for (let i = 0; i < 480; i++) {
    const x = rand() * size, y = rand() * size;
    const radius = (size / 256) * (1.5 + rand() * (kind === 'stone' ? 12 : 5));
    const angle = kind === 'bark' ? Math.PI / 2 + rand() * .25 : rand() * Math.PI;
    const tall = radius * (kind === 'stone' ? .42 : .22);
    stamp(x, y + .95, radius, tall, angle, 2, .40);
    stamp(x, y, radius, tall, angle, i % 2 ? 3 : 1, .35);
  }
  return {
    map: tiledTexture(color, true), bumpMap: tiledTexture(height), roughnessMap: rough ? tiledTexture(rough) : null,
  };
}
