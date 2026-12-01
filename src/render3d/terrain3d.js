import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WORLD } from '../engine/config.js';
import { map, laneToWorld } from '../engine/map.js';
import { elevationToWorldY, STAIR_STEPS } from './coords.js';
import { makeSurfaceTextures } from './terrainTextures.js';
const waterColor = `
  vec2 p = vec2(mapUv.x, 1. - mapUv.y) * ${WORLD.width}.;
  float along = (p.x - p.y) * .70710678;
  float across = (p.x + p.y - ${WORLD.width}.) * .70710678;
  float waves = sin(across * .021 + along * .112 - rippleTime * 2.45 + sin(across * .031 + rippleTime) * .81);
  float crossWave = sin(across * .104 - along * .06 + rippleTime * 1.3);
  float crest = smoothstep(.76, .995, waves + crossWave * .045);
  crest *= .25 + .75 * smoothstep(-.65,.92,sin(across*.019 + along*.16 - rippleTime*.85));
  float shoreDistance = ${map.riverHalfWidth}. - abs(along);
  float shallows = 1. - smoothstep(0., 45., shoreDistance);
  float foam = 1. - smoothstep(1.5, 9., shoreDistance + waves * 3.);
  foam *= .29 + .71 * smoothstep(-.25, .78, crossWave);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.085, .23, .24), shallows * .48);
  diffuseColor.rgb += crest * mix(vec3(.066,.095,.086), vec3(.043,.070,.11), nightMix);
  diffuseColor.rgb *= mix(.69, 1.09, shallows);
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
    meadow = mix(vec3(.058,.22,.123), vec3(.15,.43,.207), patches);
    meadow = mix(meadow, vec3(.35,.25,.079), smoothstep(.68,.95,ruts) * .38);
    track = mix(vec3(.26,.16,.07), vec3(.47,.33,.17), patches * .6 + ruts * .4);
    vec2 slabUv = vec2(along + across * .13, across - along * .08) / vec2(39., 27.);
    slabUv.x += mod(floor(slabUv.y), 2.)*.5;
    vec2 cell = floor(slabUv);
    vec2 edge = abs(fract(slabUv) - .5 - (soilHash(cell) - .5) * .19);
    float slab = max(edge.x, edge.y * 1.33) + min(edge.x, edge.y) * (.21 + soilHash(cell + .3) * .53);
    float plate = step(.16 + smoothstep(44.,106.,abs(across))*.6, soilHash(cell + 73.));
    plate *= 1. - smoothstep(.43,.64,slab);
    vec3 pavement = mix(vec3(.35,.25,.124), vec3(.58,.47,.334), soilHash(cell + 11.));
    pavement = mix(pavement, vec3(.27,.34,.15), smoothstep(.53,.87,patches)*.5);
    track = mix(track * (.74 + plate*.26), pavement, plate * .92);
  ` : `
    meadow = mix(vec3(.065,.05,.077), vec3(.226,.182,.23), patches);
    track = mix(vec3(.095,.068,.075), vec3(.29,.2,.17), patches * .52 + ruts * .48);
    vec2 veins = vec2(along * .033, across * .081 + patches * 3.);
    float crack = abs(soilNoise(veins) - .5);
    track = mix(track, track * .51, (1. - smoothstep(.018,.056,crack)) * .72);
    float ember = (1. - smoothstep(.008,.028,crack)) * smoothstep(.56,.82,patches)
      * mix(.35, 1., smoothstep(32., 102., abs(across)));
    track += vec3(.47,.14,.031) * ember;
    meadow += vec3(.19,.04,.008) * ember;
  `}
  diffuseColor.rgb *= mix(meadow, track, path);
`;

export function makeTerrain(scene, mask) {
  const textures = Object.fromEntries(['turf', 'ash', 'stone', 'water'].map((kind) =>
    [kind, makeSurfaceTextures(mask.ownerDocument, kind)]));
  const fog = new T.CanvasTexture(mask);
  fog.minFilter = fog.magFilter = T.LinearFilter;
  fog.generateMipmaps = false;
  const clock = { value: 0 };
  const simpleWater = { value: false };
  const lightPhase = { value: 0 };
  const ground = [], extent = Math.hypot(WORLD.width, WORLD.height) / 2 + 40, bank = map.riverHalfWidth;
  const top = elevationToWorldY(1), upper = elevationToWorldY(2);
  function surface(color, kind, texture, { vertexColors = false } = {}) {
    const water = kind === 'water';
    const land = kind === 'radiant' || kind === 'dire';
    const mat = new T.MeshStandardMaterial({
      color, map: texture.map, vertexColors, side: T.DoubleSide, flatShading: kind === 'cliff',
      bumpMap: water ? null : texture.bumpMap, bumpScale: land ? .72 : 1.8,
      transparent: water, depthWrite: !water, opacity: water ? .75 : 1,
      roughness: water ? .22 : land ? .91 : .78, metalness: water ? .16 : .02,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.visibility = { value: fog };
      shader.uniforms.rippleTime = clock;
      shader.uniforms.simpleWater = simpleWater;
      shader.uniforms.nightMix = lightPhase;
      shader.vertexShader =
        'varying vec2 mapUv;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vec4 surfacePoint = modelMatrix * vec4(position, 1.);
          mapUv = vec2(surfacePoint.x / ${WORLD.width}., 1. - surfacePoint.z / ${WORLD.height}.);`,
        );
      shader.fragmentShader =
        'uniform float rippleTime; uniform float nightMix; uniform bool simpleWater; uniform sampler2D visibility; varying vec2 mapUv;\n' +
        (land ? terrainNoise : '') +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          '#include <color_fragment>\n' +
          'if(any(lessThan(mapUv,vec2(0.)))||any(greaterThan(mapUv,vec2(1.))))discard;' +
          (water ? `if (!simpleWater) {${waterColor}} else { diffuseColor.rgb *= .82; }`
            : land ? landColor(kind === 'radiant' ? -1 : 1) : '') +
          'diffuseColor.rgb=mix(diffuseColor.rgb, diffuseColor.rgb*vec3(.08,.13,.23)+vec3(.008,.013,.025),texture2D(visibility,mapUv).a);',
        );
      if (water) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        if (!simpleWater) {
        float u = (mapUv.x + mapUv.y) * 121. + rippleTime * 2.35;
        float v = (mapUv.x - mapUv.y) * 143. - rippleTime * 1.55;
        vec3 ripple = vec3(cos(u + sin(v)) * .032, 0., sin(v + cos(u)) * .039);
        normal = normalize(normal + mat3(viewMatrix) * ripple);
        }
      `);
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

  function cliff(side, left, right, mat, boundary = bank, low = -10, high = top, name = 'River cliff') {
    const positions = [], uv = [], colors = [], indices = [];
    const segments = Math.ceil((right - left) / 31);
    const palette = side < 0 ? [0x514d3b, 0x827b62, 0x6b674f, 0x9b9472]
      : [0x3e373e, 0x64555a, 0x4c484f, 0x726368];
    for (let col = 0; col <= segments; col++) {
      const across = left + (right - left) * col / segments
        + (col === 0 || col === segments ? 0 : Math.sin(col * 8.59) * 7);
      for (let row = 0; row <= 4; row++) {
        const detail = Math.sin(col * 4.23 + row * 7.7);
        const y = low + (high - low) * row / 4 + (row === 0 || row === 4 ? 0 : detail * 3.5);
        const inset = row === 0 || row === 4 || col === 0 || col === segments ? 0 : 2 + detail * 3.25;
        const point = laneToWorld(side * (boundary - inset), across);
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
    mount(geo, mat, name, { castShadow: true });
  }

  floor(-bank, bank, -extent, extent, -10, surface(0x557268, 'riverbed', textures.stone), 'Riverbed');
  floor(-bank, bank, -extent, extent, 0, surface(0x328c9b, 'water', textures.water), 'River');
  const masonry = surface(0xffffff, 'masonry', textures.stone, { vertexColors: true });
  const rockFace = surface(0xffffff, 'cliff', textures.stone, { vertexColors: true });
  for (const s of [-1, 1]) {
    const { riverAlong, highAlong, halfWidth: w } = s < 0 ? map.radiantStairs : map.direStairs;
    const biome = s < 0 ? 'radiant' : 'dire';
    const land = surface(0xffffff, biome, s < 0 ? textures.turf : textures.ash);
    for (const [l, r] of [[-extent, -w], [w, extent]]) {
      floor(riverAlong, s * map.baseApproach, l, r, top, land, biome + ' bank');
      cliff(s, l, r, rockFace);
    }
    floor(highAlong, s * map.baseApproach, -w, w, top, land, biome + ' mid');
    const base = map.baseRamps[s < 0 ? 0 : 1];
    for (const [l, r] of [[-extent, -base.halfWidth], [base.halfWidth, extent]]) {
      floor(base.riverAlong, s * extent, l, r, upper, land, biome + ' base flank');
      cliff(s, l, r, rockFace, map.baseApproach, top, upper, biome + ' base cliff');
    }
    const court = surface(s < 0 ? 0xa39c7c : 0x645266, biome + 'court', textures.stone);
    floor(base.highAlong, s * extent, -base.halfWidth, base.halfWidth, upper, court, biome + ' base court');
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
    const baseDepth = Math.abs(base.highAlong - base.riverAlong) / STAIR_STEPS;
    const baseTreads = Array.from({ length: STAIR_STEPS }, (_, i) => block({
      along: base.riverAlong + s * (i + .5) * baseDepth, across: 0, length: baseDepth,
      width: base.halfWidth * 2, base: top - 1, height: elevationToWorldY((i + 1) / STAIR_STEPS) + 1,
      tint: treadColors[i % treadColors.length],
    }));
    masonryBatch(baseTreads, masonry, biome + ' base stairs', true);
    const rails = [-1, 1].flatMap((side) => Array.from({ length: 4 }, (_, i) => block({
      along: base.riverAlong + s * (i + .5) * baseDepth * 2, across: side * (base.halfWidth + 7),
      length: baseDepth * 2 - .35, width: 14, base: top - 1, height: 50 + i * 2,
      tint: treadColors[i % treadColors.length],
    })));
    masonryBatch(rails, masonry, biome + ' base parapets', false);
  }
  return {
    ground, visibility: fog,
    setSimpleWater(active) { simpleWater.value = active; },
    update(time, fogChanged, night = 0) {
      clock.value = time;
      lightPhase.value = night;
      if (fogChanged) fog.needsUpdate = true;
    },
  };
}
