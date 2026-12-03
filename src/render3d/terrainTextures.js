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

export function makeSurfaceTextures(doc, kind, size = 256, detailed = false) {
  const color = layer(doc, size);
  const paint = color.getContext('2d');
  const height = detailed ? layer(doc, size) : null;
  const relief = height?.getContext('2d', { willReadFrequently: true });
  const brushes = relief ? [paint, relief] : [paint];
  const scale = size / 256;
  const palette = PALETTES[kind];
  let seed = 2400 + Object.keys(PALETTES).indexOf(kind) * 818;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  paint.fillStyle = palette[0];
  paint.fillRect(0, 0, size, size);
  if (relief) {
    relief.fillStyle = '#777';
    relief.fillRect(0, 0, size, size);
  }

  function stamp(x, y, width, tall, angle, shade, alpha) {
    paint.fillStyle = palette[shade];
    if (relief) relief.fillStyle = ['#888', '#aaa', '#414141', '#c6c6c6'][shade];
    for (const brush of brushes) {
      brush.globalAlpha = alpha;
      brush.beginPath();
      brush.ellipse(x, y, width, tall, angle, 0, Math.PI * 2);
      brush.fill();
    }
  }

  for (let i = 0; i < 280; i++) {
    const radius = (2 + rand() * 15) * scale;
    stamp(rand() * size, rand() * size, radius, radius * (.26 + rand() * .52),
      rand() * Math.PI, i % 4, .18 + rand() * .22);
  }

  if (['limestone', 'basalt', 'stone', 'ash'].includes(kind)) {
    const radiant = kind === 'limestone' || kind === 'stone';
    for (let i = 0; i < 29; i++) {
      const x = rand() * size, y = rand() * size;
      const length = (9 + rand() * 30) * scale;
      const points = [[x, y], [x + length * .23, y + length * .2],
        [x + length * .56, y + length * .09], [x + length, y + length * .31]];
      const ember = !radiant && i % 4 === 0;
      for (const [index, brush] of brushes.entries()) {
        brush.globalAlpha = index === 0 ? .56 : .8;
        brush.strokeStyle = index === 0 ? (ember ? '#c57551' : palette[2]) : '#454545';
        brush.lineWidth = (radiant ? .85 : 1.15) * scale;
        for (const dx of [-size, 0]) for (const dy of [-size, 0]) {
          brush.beginPath();
          points.forEach(([px, py], point) => point
            ? brush.lineTo(px + dx, py + dy) : brush.moveTo(px + dx, py + dy));
          brush.stroke();
        }
      }
      if (radiant) for (let j = 0; j < 6; j++) {
        stamp(x + rand() * 14 * scale, y + rand() * 6 * scale,
          (1 + rand() * 4) * scale, (.6 + rand() * 1.4) * scale, .2, 3, .45);
      }
    }
  }

  const count = size * 15;
  for (let i = 0; i < count; i++) {
    const x = rand() * size, y = rand() * size, radius = .35 + rand() * 1.85 * Math.sqrt(scale);
    const aspect = kind === 'turf' || kind === 'bark' ? .19 : .48;
    stamp(x, y, radius, radius * (aspect + rand() * .37), rand() * Math.PI, i % 4, .20 + rand() * .32);
  }
  for (let i = 0; i < 480; i++) {
    const x = rand() * size, y = rand() * size;
    const radius = (size / 256) * (1.5 + rand() * (kind === 'stone' ? 12 : 5));
    const angle = kind === 'bark' ? Math.PI / 2 + rand() * .25 : rand() * Math.PI;
    const tall = radius * (kind === 'stone' ? .42 : .22);
    stamp(x, y + .95, radius, tall, angle, 2, .40);
    stamp(x, y, radius, tall, angle, i % 2 ? 3 : 1, .35);
  }
  const map = tiledTexture(color, true);
  if (!relief) return { map, normalMap: null, roughnessMap: null };

  const heights = relief.getImageData(0, 0, size, size).data;
  const normal = layer(doc, size).getContext('2d');
  const rough = layer(doc, size).getContext('2d');
  const normalPixels = normal.createImageData(size, size);
  const roughPixels = rough.createImageData(size, size);
  const wrap = size - 1;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const offset = (y * size + x) * 4;
      const dx = (heights[(y * size + ((x - 1) & wrap)) * 4] -
        heights[(y * size + ((x + 1) & wrap)) * 4]) / 140;
      const dy = (heights[(((y + 1) & wrap) * size + x) * 4] -
        heights[(((y - 1) & wrap) * size + x) * 4]) / 140;
      const unit = 127.5 / Math.sqrt(1 + dx * dx + dy * dy);
      normalPixels.data[offset] = 127.5 + dx * unit;
      normalPixels.data[offset + 1] = 127.5 + dy * unit;
      normalPixels.data[offset + 2] = 127.5 + unit;
      normalPixels.data[offset + 3] = 255;
      const grit = 251 - heights[offset] * .26;
      roughPixels.data.fill(grit, offset, offset + 3);
      roughPixels.data[offset + 3] = 255;
    }
  }
  normal.putImageData(normalPixels, 0, 0);
  rough.putImageData(roughPixels, 0, 0);
  return { map, normalMap: tiledTexture(normal.canvas), roughnessMap: tiledTexture(rough.canvas) };
}
