import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WORLD } from '../engine/config.js';
import { map, laneToWorld, bankSegments, worldToLane } from '../engine/map.js';
import { elevationToWorldY, STAIR_STEPS } from './coords.js';
import { makeSurfaceTextures } from './terrainTextures.js';
import { disposeTintedMaterial } from './models3d.js';
const riverRunes = map.runeSpots.map(({ x, y }) => Math.round(worldToLane(x, y).across));
const waterColor = `
  vec2 p = vec2(mapUv.x, 1. - mapUv.y) * ${WORLD.width}.;
  float along = (p.x - p.y) * .70710678;
  float across = (p.x + p.y - ${WORLD.width}.) * .70710678;
  float waves = sin(across * .021 + along * .112 - rippleTime * 2.45 + sin(across * .031 + rippleTime) * .81);
  float shoreDistance = ${map.riverHalfWidth}. - abs(along);
  float shallows = 1. - smoothstep(1., 83., shoreDistance);
  float foam = (1. - smoothstep(2., 12., shoreDistance + waves * 4.)) * (.42 + waves * .25);
  float crest = smoothstep(.75, 1., waves);
  diffuseColor.rgb = mix(diffuseColor.rgb * .49, vec3(.052, .20, .204), shallows * .87);
  diffuseColor.rgb += crest * mix(vec3(.024,.043,.039), vec3(.018,.034,.054), nightMix);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.38,.57,.53), foam * .58);
  for (int i = 0; i < 2; i++) {
    float reach = length(vec2(along, across - (i == 0 ? ${riverRunes[0]}. : ${riverRunes[1]}.)));
    float ring = smoothstep(.67, 1., sin(reach * .32 - rippleTime * 2.4));
    diffuseColor.rgb += vec3(.033,.077,.109) * ring * (1. - smoothstep(8., 37., reach));
  }
  if (terrainDetail > 0.) {
    float ripple = sin(across*.061 + along*.182 - rippleTime*2.9 + cos(across*.033)*.88);
    float glint = cos(across*.071 + along*.038 - rippleTime + sin(across*.029 - along*.02));
    float hair = smoothstep(.91, 1., ripple) * smoothstep(.22, .97, glint);
    float wake = (1. - smoothstep(5., 18., shoreDistance + ripple*3.2)) * (1. - foam);
    vec3 gleam = mix(vec3(.124,.132,.102), vec3(.083,.138,.222), nightMix);
    float mist = .5 + .5 * sin(across * .010 + rippleTime * .13 + sin(along * .031));
    float fog = mist * (1. - smoothstep(.05, 1., shallows));
    diffuseColor.rgb += gleam * hair + vec3(.037,.062,.081) * wake;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.11,.18,.20), fog * (.19 + terrainDetail * .045));
  }
  if (terrainDetail > 1.) {
    float ribbons = sin(across * .046 - along * .084 - rippleTime * 1.7 + waves * .37);
    float shimmer = smoothstep(.71, 1., ribbons) * smoothstep(.28, 1., waves);
    float reflection = (1. - smoothstep(.42, 1., abs(along) / ${map.riverHalfWidth}.))
      * (.32 + .68 * cos(across * .008 - rippleTime * .15) * cos(across * .008 - rippleTime * .15));
    diffuseColor.rgb += mix(vec3(.18,.115,.045), vec3(.064,.12,.19), nightMix) * reflection * shimmer;
  }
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

const landColor = (camps) => `
  vec2 p = vec2(mapUv.x - .5, .5 - mapUv.y) * ${WORLD.width}.;
  float along = (p.x - p.y) * .70710678;
  float across = (p.x + p.y) * .70710678;
  float patches = soilNoise(p * .013);
  float ruts = soilNoise(vec2(along * .030, across * .061));
  float fringe = 83. + 25. * patches + 13. * ruts;
  float path = 1. - smoothstep(fringe - 24., fringe + 20., abs(across));
  vec3 meadow;
  vec3 track;
  ${camps[0].side < 0 ? `
    meadow = mix(vec3(.058,.22,.123), vec3(.15,.43,.207), patches);
    meadow = mix(meadow, vec3(.35,.25,.079), smoothstep(.68,.95,ruts) * .38);
    track = mix(vec3(.26,.16,.07), vec3(.47,.33,.17), patches * .6 + ruts * .4);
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
  {
    vec2 pavers = vec2(along + across*.09, across - along*.035) / vec2(41., 31.);
    pavers.x += mod(floor(pavers.y), 2.) * .5;
    vec2 tile = floor(pavers), center = abs(fract(pavers) - .5);
    float chip = soilHash(tile + .27);
    float slabEdge = max(center.x*.96, center.y) + min(center.x, center.y) * (.22 + chip*.36);
    float slab = 1. - smoothstep(.39, .51, slabEdge);
    float tileMask = (1. - smoothstep(67., 98., abs(across))) * smoothstep(.03, .44, chip);
    vec3 stone = ${camps[0].side < 0 ? 'mix(vec3(.31,.27,.19),vec3(.59,.51,.36),chip)' :
      'mix(vec3(.13,.105,.13),vec3(.32,.259,.26),chip)'};
    float curb = 1. - smoothstep(3., 12., abs(abs(across) - 87. - 6.*ruts));
    float bevel = smoothstep(.33,.46,slabEdge) * slab;
    track = mix(track, mix(track*.57, stone * (1. - bevel * .27), slab), tileMask * .92);
    track += stone * curb * (1. - .32 * smoothstep(.39,.5,abs(fract(along / 31.)-.5)));
    if (terrainDetail > 1.) {
      float wear = soilNoise(p * .13) + soilNoise(p * .309) * .5;
      float fracture = abs(soilNoise(vec2(along *.12, across*.078) + chip) - .52);
      track *= .86 + .21 * wear - slab * tileMask * (1. - smoothstep(.012,.046,fracture)) * .24;
      meadow *= .76 + .31 * wear;
    }
  }
  diffuseColor.rgb *= mix(meadow, track, path);
  ${camps.map((camp) => `{
    vec2 campOffset = vec2((along - ${camp.along}.) / ${camp.halfAlong}., (across - ${camp.across}.) / ${camp.halfAcross}.);
    float clearing = 1. - smoothstep(.69, 1.20, length(campOffset) + ruts * .18);
    diffuseColor.rgb = mix(diffuseColor.rgb, track * ${camp.side < 0 ? '.73' : '.70'} * (.91 + patches*.26), clearing * .90);
  }`).join('')}
`;

const courtyard = `
  {
    vec2 p = vec2(mapUv.x - .5, .5 - mapUv.y) * ${WORLD.width}.;
    float along = abs((p.x - p.y) * .70710678);
    float across = (p.x + p.y) * .70710678;
    vec2 stone = vec2(along / 37., across / 32.);
    stone.x += mod(floor(stone.y), 2.) * .5;
    vec2 edge = abs(fract(stone) - .5);
    float mortar = smoothstep(.43, .5, max(edge.x, edge.y));
    float radius = length(vec2((along - 2790.)*.96, across));
    float inlay = 1. - smoothstep(1.2, 5., abs(mod(radius + 14., 38.) - 19.));
    diffuseColor.rgb *= .78 + (1. - mortar) * (.19 + .18 * sin(dot(floor(stone), vec2(7.5, 1.9))));
    diffuseColor.rgb += vec3(.16,.098,.065) * inlay * (1. - smoothstep(112., 138., radius));
  }
`;

export function makeTerrain(scene, mask) {
  const surfaces = new Map(), textures = new Map(), geometries = new Set();
  const fog = new T.CanvasTexture(mask);
  fog.minFilter = fog.magFilter = T.LinearFilter;
  fog.generateMipmaps = false;
  const clock = { value: 0 };
  const terrainDetail = { value: 0 };
  let detail = -1;
  const lightPhase = { value: 0 };
  const ground = [], extent = Math.hypot(WORLD.width, WORLD.height) / 2 + 40, bank = map.riverHalfWidth;
  const top = elevationToWorldY(1), upper = elevationToWorldY(2);
  function surface(color, kind, textureKind, { vertexColors = false } = {}) {
    const water = kind === 'water';
    const land = kind === 'radiant' || kind === 'dire';
    const court = kind.endsWith('court');
    const mat = new T.MeshStandardMaterial({
      color, vertexColors, side: T.DoubleSide, flatShading: kind === 'cliff',
      normalScale: new T.Vector2(land ? .55 : .85, land ? .55 : .85),
      transparent: water, depthWrite: !water, opacity: water ? .75 : 1,
      roughness: water ? .22 : land ? .91 : .78, metalness: water ? .16 : .02,
    });
    surfaces.set(mat, textureKind);
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.visibility = { value: fog };
      shader.uniforms.rippleTime = clock;
      shader.uniforms.terrainDetail = terrainDetail;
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
        'uniform float rippleTime; uniform float nightMix; uniform float terrainDetail; uniform sampler2D visibility; varying vec2 mapUv;\n' +
        (land ? terrainNoise : '') +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          '#include <color_fragment>\n' +
          'if(any(lessThan(mapUv,vec2(0.)))||any(greaterThan(mapUv,vec2(1.))))discard;' +
          (water ? waterColor
            : land ? landColor(map.camps.filter((camp) => camp.faction === kind)) : court ? courtyard : '') +
          'diffuseColor.rgb=mix(diffuseColor.rgb, diffuseColor.rgb*vec3(.08,.13,.23)+vec3(.008,.013,.025),texture2D(visibility,mapUv).a);',
        );
      if (water) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        if (terrainDetail > 0.) {
        float u = (mapUv.x + mapUv.y) * 121. + rippleTime * 2.35;
        float v = (mapUv.x - mapUv.y) * 143. - rippleTime * 1.55;
        vec3 ripple = vec3(cos(u + sin(v)) * .032, 0., sin(v + cos(u)) * .039);
        normal = normalize(normal + mat3(viewMatrix) * ripple);
        }
      `);
      if (water) shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        if (terrainDetail > 1.) {
          float facing = 1. - clamp(dot(normalize(vViewPosition), normal), 0., 1.);
          vec3 sky = mix(vec3(.10,.18,.22), vec3(.064,.12,.20), nightMix);
          totalEmissiveRadiance += (facing * facing * facing) * sky * (1. - texture2D(visibility,mapUv).a);
        }
      `);
      if (kind === 'dire') shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        if (terrainDetail > 1.) {
          float heat = ember * smoothstep(29., 75., abs(across));
          totalEmissiveRadiance += vec3(.31,.075,.014) * heat * (.5 + nightMix*.5)
            * (1. - texture2D(visibility,mapUv).a);
        }
      `);
    };
    mat.customProgramCacheKey = () => kind;
    return mat;
  }

  function mount(geo, mat, name, { pickable = true, castShadow = false } = {}) {
    geometries.add(geo);
    const mesh = new T.Mesh(geo, mat);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.castShadow = castShadow;
    scene.add(mesh);
    if (pickable) ground.push(mesh);
    return mesh;
  }

  function floor(a, b, l, r, height) {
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
    return geo;
  }

  function mountFloors(floors, mat, name) {
    mount(mergeGeometries(floors), mat, name);
    for (const geometry of floors) geometry.dispose();
  }

  function block({ along, across, length, width, base, height, tint, tileSize }) {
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
    const normals = geo.getAttribute('normal');
    const colors = new Float32Array(positions.count * 3);
    const color = new T.Color(tint);
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i) + across, y = positions.getY(i) + along, z = positions.getZ(i);
      if (tileSize) {
        const topFace = Math.abs(normals.getZ(i)) > .65;
        const acrossFace = Math.abs(normals.getX(i)) > Math.abs(normals.getY(i));
        const u = !topFace && acrossFace ? y : x;
        const v = topFace ? y : z + base;
        uv.setXY(i, u / tileSize, v / tileSize);
      } else uv.setXY(i, x / 47, (y + z * .72) / 47);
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

  function cliff(side, left, right, boundary = bank, low = -10, high = top) {
    const positions = [], uv = [], colors = [], indices = [];
    const segments = Math.ceil((right - left) / 35);
    const palette = side < 0 ? [0xbfc6b3, 0xd9d7c6, 0xb9cbb6, 0xe7e4d7]
      : [0x86828d, 0xa39ba7, 0x8f8797, 0xc3acaa];
    for (let col = 0; col <= segments; col++) {
      const across = left + (right - left) * col / segments
        + (col === 0 || col === segments ? 0 : Math.sin(col * 8.59) * 7);
      for (let row = 0; row <= 4; row++) {
        const detail = Math.sin(col * 4.23 + row * 7.7);
        const y = low + (high - low) * row / 4 + (row === 0 || row === 4 ? 0 : detail * 4.5);
        const inset = row === 0 || row === 4 || col === 0 || col === segments ? 0 : 4 + detail * (side < 0 ? 6 : 8);
        const point = laneToWorld(side * (boundary - inset), across);
        positions.push(point.x, y, point.y);
        uv.push(across / 96, y / 96);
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
    const blocks = [geo.toNonIndexed()];
    geo.dispose();
    const courseHeight = (high - low) * .32;
    const columns = Math.ceil((right - left) / (side < 0 ? 63 : 76));
    const stride = (right - left) / columns;
    const colorAt = (i) => palette[i % palette.length];
    for (let row = 0; row < 2; row++) {
      let start = left;
      for (let col = 0; start < right - 1; col++) {
        const shift = row ? -.38 : 0;
        const end = Math.min(right, left + stride * (col + 1 + shift) + Math.sin(col * 5 + row) * 8);
        const width = end - start;
        if (width > 3) blocks.push(block({
          along: side * (boundary + 4 + Math.sin(col * 4 + row) * 3),
          across: (start + end) / 2, length: side < 0 ? 25 : 31, width: width - 2,
          base: low + courseHeight * row, height: courseHeight - 1.7, tint: colorAt(col + row), tileSize: 96,
        }));
        start = end;
      }
    }
    for (let col = 0; col < columns; col++) {
      blocks.push(block({
        along: side * (boundary + 6), across: left + stride * (col + .5),
        length: side < 0 ? 29 : 36, width: stride - 1.8, base: high - 4,
        height: side < 0 ? 6 : 7 + col % 2, tint: colorAt(col + 1), tileSize: 96,
      }));
    }
    return blocks;
  }

  mount(floor(-bank, bank, -extent, extent, -10), surface(0x536866, 'riverbed', 'stone'), 'Riverbed');
  mount(floor(-bank, bank, -extent, extent, 0), surface(0x328c9b, 'water', 'water'), 'River');
  const outerGround = new T.MeshBasicMaterial({ color: 0x26312c, side: T.DoubleSide });
  mount(floor(-extent - 1200, extent + 1200, -extent - 1200, extent + 1200, -125),
    outerGround, 'Ground beyond perimeter', { pickable: false });
  const masonry = surface(0xffffff, 'masonry', 'stone', { vertexColors: true });
  const architecture = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: .82 });
  surfaces.set(architecture, 'stone');
  for (const s of [-1, 1]) {
    const rockFace = surface(0xffffff, 'cliff', s < 0 ? 'limestone' : 'basalt', { vertexColors: true });
    const centerRamp = s < 0 ? map.radiantStairs : map.direStairs;
    const flankRamps = map.sideRamps.filter(({ riverAlong }) => riverAlong * s > 0);
    const ramps = [flankRamps[0], centerRamp, flankRamps[1]];
    const biome = s < 0 ? 'radiant' : 'dire';
    const land = surface(0xffffff, biome, s < 0 ? 'turf' : 'ash');
    const banks = bankSegments(ramps, extent);
    const floors = banks.map(([l, r]) => floor(centerRamp.riverAlong, s * map.baseApproach, l, r, top));
    for (const { highAlong, across, halfWidth } of ramps) {
      floors.push(floor(highAlong, s * map.baseApproach, across - halfWidth, across + halfWidth, top));
    }
    mountFloors(floors, land, biome + ' bank');
    const span = extent - bank;
    masonryBatch(banks.flatMap(([l, r]) => cliff(s, Math.max(l, -span), Math.min(r, span))),
      rockFace, biome + ' river cliff', false);
    const base = map.baseRamps[s < 0 ? 0 : 1];
    const baseFlanks = bankSegments([base], extent);
    mountFloors(baseFlanks.map(([l, r]) => floor(base.riverAlong, s * extent, l, r, upper)), land, biome + ' base flank');
    const baseSpan = extent - map.baseApproach;
    masonryBatch(baseFlanks.flatMap(([l, r]) =>
      cliff(s, Math.max(l, -baseSpan), Math.min(r, baseSpan), map.baseApproach, top, upper)),
    rockFace, biome + ' base cliff', false);
    const court = surface(s < 0 ? 0xa39c7c : 0x645266, biome + 'court', 'stone');
    mount(floor(base.highAlong, s * extent, -base.halfWidth, base.halfWidth, upper), court, biome + ' base court');
    const treadColors = s < 0 ? [0xb9a68c, 0xa89b80, 0xa4a681, 0xc2ad93]
      : [0x696068, 0x7d6a70, 0x665d65, 0x715b60];
    const treads = [], parapets = [];
    for (const { riverAlong, highAlong, across, halfWidth } of ramps) {
      const depth = Math.abs(highAlong - riverAlong) / STAIR_STEPS;
      for (let i = 0; i < STAIR_STEPS; i++) {
        const along = riverAlong + s * (i + .5) * depth;
        const height = elevationToWorldY((i + 1) / STAIR_STEPS);
        treads.push(block({ along, across, length: depth, width: halfWidth * 2, base: -1,
          height: height + 1, tint: treadColors[i % treadColors.length] }));
      }
      for (const flank of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          parapets.push(block({ along: riverAlong + s * (i + .5) * depth * 2, across: across + flank * (halfWidth + 8),
            length: depth * 2 - .35, width: 16, base: -1, height: top + 8 + (i % 3) * 2,
            tint: treadColors[(i + 1) % treadColors.length] }));
        }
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

  const perimeter = new T.Group();
  perimeter.name = 'Map perimeter';
  scene.add(perimeter);
  const perimeterStone = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide });
  for (const [x0, y0, x1, y1, dx, dy] of [
    [0, 0, WORLD.width, 0, 0, -1], [WORLD.width, 0, WORLD.width, WORLD.height, 1, 0],
    [WORLD.width, WORLD.height, 0, WORLD.height, 0, 1], [0, WORLD.height, 0, 0, -1, 0],
  ]) {
    const positions = [], indices = [], colors = [];
    for (let i = 0; i <= 82; i++) {
      const progress = i / 82, x = T.MathUtils.lerp(x0, x1, progress), y = T.MathUtils.lerp(y0, y1, progress);
      const along = (x - y) * Math.SQRT1_2;
      const crest = Math.abs(along) < bank ? -10 : Math.abs(along) < map.baseApproach ? top : upper;
      const edge = along > 0 ? new T.Color(0x443a47) : new T.Color(0x565947);
      for (let tier = 0; tier < 4; tier++) {
        const irregular = Math.sin(i * 3.89 + tier * 4.23);
        const offset = tier * (42 + (tier ? irregular * 11 : 0));
        positions.push(x + dx * offset, crest - tier * 38 + (tier ? irregular * 7 : 0), y + dy * offset);
        colors.push(...edge.clone().multiplyScalar(.82 + irregular * .14 - tier * .13).toArray());
        if (tier && i) {
          const end = i * 4 + tier;
          indices.push(end - 5, end - 4, end, end - 5, end, end - 1);
        }
      }
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometries.add(geometry);
    perimeter.add(new T.Mesh(geometry, perimeterStone));
  }
  function clearTextures() {
    for (const textureSet of textures.values()) {
      for (const texture of Object.values(textureSet)) texture?.dispose();
    }
    textures.clear();
  }
  return {
    ground, visibility: fog, architecture,
    setDetail(level) {
      if (detail === level) return;
      const keepWater = textures.get('water');
      textures.delete('water');
      clearTextures();
      if (keepWater) textures.set('water', keepWater);
      detail = level;
      terrainDetail.value = level;
      fog.needsUpdate = true;
      perimeter.visible = level > 0;
      for (const [mat, kind] of surfaces) {
        if (!textures.has(kind)) {
          const water = kind === 'water';
          textures.set(kind, makeSurfaceTextures(mask.ownerDocument, kind, water ? 256 : 256 << level,
            level > 0 && !water));
        }
        if (mat.map && kind !== 'water') {
          if (mat === architecture) disposeTintedMaterial(mat);
          else mat.dispose();
        }
        Object.assign(mat, textures.get(kind));
        mat.needsUpdate = true;
      }
    },
    release() {
      if (detail < 0) return;
      detail = -1;
      clearTextures();
      for (const mat of surfaces.keys()) {
        mat.map = mat.normalMap = mat.roughnessMap = null;
        if (mat === architecture) disposeTintedMaterial(mat);
        else mat.dispose();
      }
      for (const geometry of geometries) geometry.dispose();
      perimeterStone.dispose();
      outerGround.dispose();
      fog.dispose();
    },
    update(time, fogChanged, night = 0) {
      clock.value = time;
      lightPhase.value = night;
      if (fogChanged) fog.needsUpdate = true;
    },
  };
}
