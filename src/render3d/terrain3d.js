import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WORLD } from '../engine/config.js';
import { map, laneToWorld } from '../engine/map.js';
import { elevationToWorldY, STAIR_STEPS } from './coords.js';
const waterColor = `
  vec2 p = vec2(mapUv.x, 1. - mapUv.y) * ${WORLD.width}.;
  float along = (p.x - p.y) * .70710678;
  float across = (p.x + p.y - ${WORLD.width}.) * .70710678;
  float waves = sin(across * .055 + along * .09 - rippleTime * 1.8 + sin(along * .04 + rippleTime) * 1.25);
  float crossWave = sin(across * .104 - along * .06 + rippleTime * 1.3);
  float crest = smoothstep(.57, .98, waves * .67 + crossWave * .33);
  float shoreDistance = ${map.riverHalfWidth}. - abs(along);
  float shallows = 1. - smoothstep(0., 45., shoreDistance);
  float foam = 1. - smoothstep(1.5, 9., shoreDistance + waves * 3.);
  foam *= .29 + .71 * smoothstep(-.25, .78, crossWave);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.085, .23, .24), shallows * .48);
  diffuseColor.rgb += crest * vec3(.012, .04, .045);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.46,.7,.66), foam * .46);
  diffuseColor.a += foam * .14;
`;

const terrainNoise = `
  float soilHash(vec2 p) {
    p = fract(p * vec2(.1031, .11369));
    p += dot(p, p.yx + 19.19);
    return fract((p.x + p.y) * p.x);
  }
  float soilNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 q = f * f * (3. - 2. * f);
    return mix(mix(soilHash(i), soilHash(i + vec2(1., 0.)), q.x),
      mix(soilHash(i + vec2(0., 1.)), soilHash(i + 1.), q.x), q.y);
  }
`;

const landColor = (side) => `
  vec2 p = vec2(mapUv.x - .5, .5 - mapUv.y) * ${WORLD.width}.;
  float along = (p.x - p.y) * .70710678;
  float across = (p.x + p.y) * .70710678;
  float patches = soilNoise(p * .013);
  float ruts = soilNoise(vec2(along * .030, across * .061));
  float fringe = 83. + 25. * patches + 13. * ruts;
  float path = 1. - smoothstep(fringe - 24., fringe + 20., abs(across));
  vec3 meadow;
  vec3 track;
  ${side < 0 ? `
    meadow = mix(vec3(.095,.143,.045), vec3(.24,.29,.095), patches);
    meadow = mix(meadow, vec3(.25,.171,.075), smoothstep(.62, .91, ruts) * .48);
    track = mix(vec3(.22,.136,.065), vec3(.44,.301,.147), patches * .6 + ruts * .4);
    vec2 slabUv = vec2(along + across * .23, across - along * .09) / vec2(51., 39.);
    vec2 cell = floor(slabUv);
    vec2 edge = abs(fract(slabUv) - .5 - (soilHash(cell) - .5) * .19);
    float slab = max(edge.x, edge.y * 1.33) + min(edge.x, edge.y) * (.21 + soilHash(cell + .3) * .53);
    float plate = step(.90, soilHash(cell + 73.)) * (1. - smoothstep(.30,.37,slab));
    track = mix(track, mix(vec3(.31,.28,.16), vec3(.34,.32,.27), patches) *
      (.71 + .29 * (1. - smoothstep(.24,.34,slab))), plate * .86);
  ` : `
    meadow = mix(vec3(.071,.061,.079), vec3(.155,.142,.158), patches);
    track = mix(vec3(.099,.083,.086), vec3(.247,.209,.204), patches * .52 + ruts * .48);
    vec2 veins = vec2(along * .033, across * .081 + patches * 3.);
    float crack = abs(soilNoise(veins) - .5);
    track = mix(track, track * .51, (1. - smoothstep(.018,.056,crack)) * .72);
    float ember = (1. - smoothstep(.008,.028,crack)) * smoothstep(.56,.82,patches)
      * smoothstep(48., 102., abs(across));
    track += vec3(.24,.046,.014) * ember;
  `}
  diffuseColor.rgb *= mix(meadow, track, path);
`;

function texture(stone) {
  const c = document.createElement('canvas');
  c.width = c.height = 192;
  const g = c.getContext('2d');
  let seed = 2400;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  g.fillStyle = stone ? '#c1bbb0' : '#ece8df';
  g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 4300; i++) {
    g.fillStyle = i % 2 ? '#807871' : '#fffaf0';
    g.globalAlpha = .1 + random() * .28;
    const size = random() * (stone ? 2.3 : 1.6);
    const x = random() * c.width, y = random() * c.height;
    g.fillRect(x, y, size * (stone ? 2.5 : 1.2), size);
  }
  for (let i = 0; i < 55; i++) {
    const x = 6 + random() * 180, y = 6 + random() * 180;
    const width = 1.1 + random() * (stone ? 13 : 3.8);
    const height = width * (.22 + random() * .35);
    const angle = random() * Math.PI;
    for (const [offset, color] of [[.85, '#6d665c'], [0, '#fffdf1']]) {
      g.beginPath();
      g.ellipse(x, y + offset, width, height, angle, 0, 2 * Math.PI);
      g.globalAlpha = stone ? .18 : .58;
      g.fillStyle = color;
      g.fill();
    }
  }
  const t = new T.CanvasTexture(c);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.colorSpace = T.SRGBColorSpace;
  return t;
}
export function makeTerrain(scene, mask) {
  const grit = texture(false), stone = texture(true), fog = new T.CanvasTexture(mask);
  fog.minFilter = fog.magFilter = T.LinearFilter;
  fog.generateMipmaps = false;
  const clock = { value: 0 };
  const ground = [], extent = 1730, bank = map.riverHalfWidth;
  const top = elevationToWorldY(1);
  function surface(color, kind, tex, { vertexColors = false } = {}) {
    const water = kind === 'water';
    const land = kind === 'radiant' || kind === 'dire';
    const mat = new T.MeshStandardMaterial({
      color, map: tex, vertexColors, side: T.DoubleSide, flatShading: kind === 'cliff',
      transparent: water, opacity: water ? .72 : 1, roughness: water ? .37 : .95,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.visibility = { value: fog };
      shader.uniforms.rippleTime = clock;
      shader.vertexShader =
        'varying vec2 mapUv;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vec4 surfacePoint = modelMatrix * vec4(position, 1.);
          mapUv = vec2(surfacePoint.x / ${WORLD.width}., 1. - surfacePoint.z / ${WORLD.height}.);`,
        );
      shader.fragmentShader =
        'uniform float rippleTime; uniform sampler2D visibility; varying vec2 mapUv;\n' +
        (land ? terrainNoise : '') +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          '#include <color_fragment>\n' +
          'if(any(lessThan(mapUv,vec2(0.)))||any(greaterThan(mapUv,vec2(1.))))discard;' +
          (water ? waterColor : land ? landColor(kind === 'radiant' ? -1 : 1) : '') +
          'diffuseColor.rgb=mix(diffuseColor.rgb, diffuseColor.rgb*vec3(.08,.13,.23)+vec3(.008,.013,.025),texture2D(visibility,mapUv).a);',
        );
    };
    mat.customProgramCacheKey = () => kind;
    return mat;
  }

  function mount(geo, mat, name, { pickable = true, castShadow = false } = {}) {
    const mesh = new T.Mesh(geo, mat);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = castShadow;
    scene.add(mesh);
    if (pickable) ground.push(mesh);
    return mesh;
  }

  function floor(a, b, l, r, height, mat, name) {
    const points = [], uv = [];
    for (const [along, across] of [[a, l], [a, r], [b, r], [b, l]]) {
      const { x, y } = laneToWorld(along, across);
      points.push(x, height, y);
      uv.push(along / 88, across / 88);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(points, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.computeVertexNormals();
    mount(geo, mat, name);
  }

  function block({ along, across, length, width, base, height, tint }) {
    const bevel = .5;
    const l = length / 2 - bevel, w = width / 2 - bevel;
    const shape = new T.Shape();
    const corners = [[-w + 1, -l], [w - .9, -l], [w, -l + .7], [w, l - .7],
      [w - 1.2, l], [-w + .6, l], [-w, l - .95], [-w, -l + .7]];
    corners.forEach(([x, y], i) => i ? shape.lineTo(x, y) : shape.moveTo(x, y));
    shape.closePath();
    const geo = new T.ExtrudeGeometry(shape, {
      depth: height - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1,
    });
    const positions = geo.getAttribute('position');
    const uv = geo.getAttribute('uv');
    const colors = new Float32Array(positions.count * 3);
    const color = new T.Color(tint);
    for (let i = 0; i < positions.count; i++) {
      uv.setXY(i, (positions.getX(i) + across) / 47, (positions.getY(i) + along + positions.getZ(i) * .72) / 47);
      color.toArray(colors, i * 3);
    }
    geo.setAttribute('color', new T.BufferAttribute(colors, 3));
    geo.rotateX(-Math.PI / 2).rotateY(-Math.PI / 4);
    const { x, y } = laneToWorld(along, across);
    geo.translate(x, base + bevel, y);
    return geo;
  }

  function masonryBatch(blocks, mat, name, pickable) {
    mount(mergeGeometries(blocks), mat, name, { pickable, castShadow: true });
    for (const geo of blocks) geo.dispose();
  }

  function cliff(side, left, right, mat) {
    const positions = [], uv = [], colors = [], indices = [];
    const segments = Math.ceil((right - left) / 31);
    const palette = side < 0 ? [0x514d3b, 0x827b62, 0x6b674f, 0x9b9472]
      : [0x3e373e, 0x64555a, 0x4c484f, 0x726368];
    for (let col = 0; col <= segments; col++) {
      const across = left + (right - left) * col / segments
        + (col === 0 || col === segments ? 0 : Math.sin(col * 8.59) * 7);
      for (let row = 0; row <= 4; row++) {
        const detail = Math.sin(col * 4.23 + row * 7.7);
        const y = row === 0 ? -10 : row === 4 ? top : row * 12 - 9 + detail * 3.5;
        const inset = row === 0 || row === 4 || col === 0 || col === segments ? 0 : 2 + detail * 3.25;
        const point = laneToWorld(side * (bank - inset), across);
        positions.push(point.x, y, point.y);
        uv.push(across / 62, y / 45);
        const tint = new T.Color(palette[Math.floor((detail + 1) * 1.99)]);
        colors.push(...tint.multiplyScalar(.83 + row * .045).toArray());
        if (row && col) {
          const i = col * 5 + row;
          indices.push(i - 6, i - 5, i, i - 6, i, i - 1);
        }
      }
    }
    const geo = new T.BufferGeometry();
    geo.setIndex(indices);
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    mount(geo, mat, 'River cliff', { castShadow: true });
  }

  floor(-bank, bank, -extent, extent, -10, surface(0x485b52, 'riverbed', grit), 'Riverbed');
  floor(-bank, bank, -extent, extent, 0, surface(0x317c80, 'water', grit), 'River');
  const masonry = surface(0xffffff, 'masonry', stone, { vertexColors: true });
  const rockFace = surface(0xffffff, 'cliff', stone, { vertexColors: true });
  for (const s of [-1, 1]) {
    const { riverAlong, highAlong, halfWidth: w } = s < 0 ? map.radiantStairs : map.direStairs;
    const biome = s < 0 ? 'radiant' : 'dire';
    const land = surface(0xffffff, biome, grit);
    for (const [l, r] of [[-extent, -w], [w, extent]]) {
      floor(riverAlong, s * extent, l, r, top, land, biome + ' bank');
      cliff(s, l, r, rockFace);
    }
    floor(highAlong, s * extent, -w, w, top, land, biome + ' mid');
    const depth = Math.abs(highAlong - riverAlong) / STAIR_STEPS;
    const treadColors = s < 0 ? [0xb9a68c, 0xa89b80, 0xa4a681, 0xc2ad93]
      : [0x696068, 0x7d6a70, 0x665d65, 0x715b60];
    const treads = [], parapets = [];
    for (let i = 0; i < STAIR_STEPS; i++) {
      const along = riverAlong + s * (i + .5) * depth;
      const height = elevationToWorldY((i + 1) / STAIR_STEPS);
      treads.push(block({ along, across: 0, length: depth, width: w * 2, base: -1,
        height: height + 1, tint: treadColors[i % treadColors.length] }));
    }
    for (const flank of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        parapets.push(block({ along: riverAlong + s * (i + .5) * depth * 2, across: flank * (w + 8),
          length: depth * 2 - .35, width: 16, base: -1, height: top + 8 + (i % 3) * 2,
          tint: treadColors[(i + 1) % treadColors.length] }));
      }
    }
    masonryBatch(treads, masonry, biome + ' stairs', true);
    masonryBatch(parapets, masonry, biome + ' stair parapets', false);
  }
  return {
    ground, visibility: fog,
    update(time, fogChanged) {
      clock.value = time;
      if (fogChanged) fog.needsUpdate = true;
    },
  };
}
