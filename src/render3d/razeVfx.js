import * as T from 'three';
import { terrainDecalHeight, terrainHeight } from './coords.js';

const SIZE = 128;
const LIFETIME = 1.35;
const POOL_SIZE = 12;
const MAX_SMOKE = 11;
const tau = Math.PI * 2;
const smooth = T.MathUtils.smoothstep;

function random(i) {
  const n = Math.sin(i * 123.791 + 2.4) * 43758.5453;
  return n - Math.floor(n);
}

function canvasTexture(draw, color = false) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  draw(ctx);
  const texture = new T.CanvasTexture(canvas);
  if (color) texture.colorSpace = T.SRGBColorSpace;
  return texture;
}

function spikes(ctx) {
  const c = SIZE / 2;
  for (let i = 0; i < 30; i++) {
    const angle = (i + random(i) * .72) * tau / 30;
    const length = (.59 + random(i * 2 + 11) * .41) * (c - 1);
    const width = 1.05 + random(i * 3 + 2) * 2.65;
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(angle);
    const gradient = ctx.createLinearGradient(10, 0, length, 0);
    gradient.addColorStop(0, '#fff3');
    gradient.addColorStop(.31, '#ffff');
    gradient.addColorStop(.96, '#ffff');
    gradient.addColorStop(1, '#fff5');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(11, -width * .35);
    ctx.lineTo(length * .49, -width);
    ctx.lineTo(length, (random(i + 27) - .5) * 6);
    ctx.lineTo(12, width * .75);
    ctx.fill();
    ctx.restore();
  }
}

function pixels(ctx, sample) {
  const data = ctx.createImageData(SIZE, SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      sample(data.data, (y * SIZE + x) * 4, (x + .5) / SIZE * 2 - 1, 1 - (y + .5) / SIZE);
    }
  }
  ctx.putImageData(data, 0, 0);
}

function flame(ctx) {
  pixels(ctx, (data, i, x, y) => {
    const sway = .13 * Math.sin(y * 12) + .08 * Math.sin(y * 26);
    const width = (.96 - .79 * y) * (.83 + .13 * Math.cos(y * 24));
    const edge = Math.abs(x - sway) / width;
    const tips = 1 - smooth(y + .09 * Math.sin(x * 18), .68, 1);
    const tongues = (.5 + .5 * Math.sin(x * 12 + 2 * Math.sin(y * 9) + y * 13)) ** 2;
    const heat = (1 - smooth(edge, .13, .86)) * (.56 + .44 * tongues) * (1 - smooth(y, .11, .77));
    data[i] = 22 + heat * 229;
    data[i + 1] = 15 + heat ** 3.1 * 60;
    data[i + 2] = 18 + heat ** 2 * 10;
    data[i + 3] = 222 * (1 - smooth(edge, .45, 1.12)) * smooth(y, 0, .055) * tips;
  });
}

function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y);
  const u = smooth(x - i, 0, 1), v = smooth(y - j, 0, 1);
  const seed = i * 31 + j * 57;
  return T.MathUtils.lerp(T.MathUtils.lerp(random(seed), random(seed + 31), u),
    T.MathUtils.lerp(random(seed + 57), random(seed + 88), u), v);
}

function smoke(ctx) {
  pixels(ctx, (data, i, x, y) => {
    const z = y * 2 - 1;
    const curl = noise(x * 2.1 + 3.5, z * 2.4 + 8.7);
    const density = (1 - smooth(Math.hypot(x + (curl - .5) * .42, z), .13, .98));
    const shade = 19 + 40 * curl + 9 * noise(x * 4.7 - 3.3, z * 5.2 + 1.8);
    data[i] = shade;
    data[i + 1] = shade * .84;
    data[i + 2] = shade * .90;
    data[i + 3] = 237 * density * (.61 + curl * .39);
  });
}

const groundVertex = `
  varying vec2 uvGround;
  ${terrainDecalHeight}
  void main() {
    uvGround = uv;
    vec4 world = modelMatrix * vec4(position, 1.);
    world.y = 2.6 + decalHeight(world.xz);
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

const groundFragment = `
  varying vec2 uvGround;
  uniform float age;
  uniform sampler2D spikeMap;
  void main() {
    vec2 p = uvGround * 2. - 1.;
    float r = length(p);
    float ash = sin(dot(p, vec2(19., 11.))) * sin(dot(p, vec2(-16., 21.))) * .5 + .5;
    float scorch = (1. - smoothstep(.20, .92, r + (ash - .5) * .072))
      * .71 * (1. - smoothstep(.59, 1.35, age));
    float shock = smoothstep(0., .107, age);
    vec2 spikeUV = p / (.74 + 1.26 * shock) + .5;
    float within = 1. - step(.5, max(abs(spikeUV.x - .5), abs(spikeUV.y - .5)));
    float blades = texture2D(spikeMap, spikeUV).a * within * (1. - smoothstep(.112, .205, age));
    vec3 coal = mix(vec3(.012, .010, .013) + ash * .006, vec3(.0015, .0011, .0016), blades);
    float warmth = 1. - smoothstep(.04, .34, r);
    float hot = warmth * (1. - smoothstep(.105, .33, age));
    vec3 ember = mix(vec3(.34, .0035, .0035), vec3(1., .102, .006), warmth * warmth);
    gl_FragColor = vec4(mix(coal, ember, hot), max(max(scorch, blades), hot));
    #include <colorspace_fragment>
  }`;

const flameVertex = `
  varying vec2 vFlame;
  void main() {
    vFlame = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }`;

const flameFragment = `
  varying vec2 vFlame;
  uniform sampler2D fireMap;
  uniform float age;
  uniform float opacity;
  void main() {
    vec2 uv = vFlame;
    uv.x += sin(uv.y * 19. - age * 36.) * (.019 + uv.y * .024);
    vec4 fire = texture2D(fireMap, uv);
    float flicker = .83 + .17 * cos(uv.y * 28. - age * 46. + uv.x * 13.);
    fire.rgb *= flicker;
    gl_FragColor = vec4(fire.rgb, fire.a * opacity);
    #include <colorspace_fragment>
  }`;

const smokeVertex = `
  attribute vec2 puff;
  varying vec2 vSmoke;
  varying float alpha;
  void main() {
    vSmoke = uv;
    alpha = puff.x;
    float c = cos(puff.y), s = sin(puff.y);
    vec2 size = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
    vec2 corner = mat2(c, -s, s, c) * (position.xy * size);
    vec4 center = modelViewMatrix * instanceMatrix[3];
    center.xy += corner;
    gl_Position = projectionMatrix * center;
  }`;

const smokeFragment = `
  uniform sampler2D smokeMap;
  varying vec2 vSmoke;
  varying float alpha;
  void main() {
    vec4 soot = texture2D(smokeMap, vSmoke);
    gl_FragColor = vec4(soot.rgb, soot.a * alpha);
    #include <colorspace_fragment>
  }`;

function flameGeometry() {
  const positions = [], uv = [], indices = [];
  for (let i = 0; i < 3; i++) {
    const angle = i * Math.PI / 3;
    for (const [x, y] of [[-.5, 0], [.5, 0], [-.5, 1], [.5, 1]]) {
      positions.push(x * Math.cos(angle), y, x * Math.sin(angle));
      uv.push(x + .5, y);
    }
    const offset = i * 4;
    indices.push(offset, offset + 1, offset + 2, offset + 2, offset + 1, offset + 3);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  return geometry;
}

export function createShadowrazeVfx(scene) {
  const ground = new T.PlaneGeometry(2, 2, 24, 24).rotateX(-Math.PI / 2);
  const column = flameGeometry();
  const materials = { transparent: true, depthWrite: false };
  const spikeMap = { value: canvasTexture(spikes) };
  const fireMap = { value: canvasTexture(flame, true) };
  const pool = Array.from({ length: POOL_SIZE }, () => {
    const scar = new T.Mesh(ground, new T.ShaderMaterial({
      ...materials, vertexShader: groundVertex, fragmentShader: groundFragment,
      uniforms: { spikeMap, age: { value: 0 } },
    }));
    const fire = new T.Mesh(column, new T.ShaderMaterial({
      ...materials, vertexShader: flameVertex, fragmentShader: flameFragment,
      side: T.DoubleSide, forceSinglePass: true,
      uniforms: { fireMap, age: { value: 0 }, opacity: { value: 0 } },
    }));
    scar.frustumCulled = false;
    scar.visible = fire.visible = false;
    scar.renderOrder = 2;
    fire.renderOrder = 3;
    scene.add(scar, fire);
    return { scar, fire, start: -Infinity };
  });
  const puffData = new T.InstancedBufferAttribute(new Float32Array(POOL_SIZE * MAX_SMOKE * 2), 2)
    .setUsage(T.DynamicDrawUsage);
  const smokeGeometry = new T.PlaneGeometry(1, 1);
  smokeGeometry.setAttribute('puff', puffData);
  const cloud = new T.InstancedMesh(smokeGeometry, new T.ShaderMaterial({
    ...materials, vertexShader: smokeVertex, fragmentShader: smokeFragment,
    uniforms: { smokeMap: { value: canvasTexture(smoke, true) } },
  }), POOL_SIZE * MAX_SMOKE);
  cloud.count = 0;
  cloud.frustumCulled = false;
  cloud.renderOrder = 4;
  cloud.instanceMatrix.setUsage(T.DynamicDrawUsage);
  scene.add(cloud);
  const puff = new T.Object3D();
  const cloudSeeds = Array.from({ length: MAX_SMOKE }, (_, i) => ({
    angle: i * Math.PI * (3 - Math.sqrt(5)),
    drift: .52 + random(i + 98) * .48,
    twist: (random(i + 123) - .5) * .41,
    delay: random(i + 151) * .14,
  }));
  const point = {};

  function draw(state, visible, nearby, smokeCount, flash) {
    const time = state.matchTime;
    for (const burst of state.razeBursts) {
      if (!nearby(burst) || !visible(burst)) continue;
      const start = time - burst.age;
      const active = pool.find((entry) => entry.x === burst.x && entry.y === burst.y && Math.abs(entry.start - start) < .035);
      if (active) continue;
      const entry = pool.find((candidate) => time - candidate.start >= LIFETIME);
      if (entry) Object.assign(entry, { x: burst.x, y: burst.y, radius: burst.radius, start });
    }
    cloud.count = 0;
    for (const { scar, fire, start, x, y, radius } of pool) {
      const age = Math.max(0, time - start);
      point.x = x;
      point.y = y;
      const active = age < LIFETIME && nearby(point) && visible(point);
      scar.visible = active;
      fire.visible = active && age < .59;
      if (!active) continue;
      scar.position.set(x, 0, y);
      scar.scale.setScalar(radius);
      scar.material.uniforms.age.value = age;
      const groundY = terrainHeight(x, y);
      if (fire.visible) {
        const rise = smooth(age, .025, .24);
        const fade = (1 - smooth(age, .27, .59)) * smooth(age, .01, .09);
        fire.position.set(x, groundY + 1.8, y);
        fire.scale.set(29 + rise * 21, 22 + rise * 146, 29 + rise * 21);
        fire.material.uniforms.age.value = age;
        fire.material.uniforms.opacity.value = fade;
        const intensity = 14800 * (1 - smooth(age, .025, .23));
        if (flash.parent && intensity > flash.intensity) {
          flash.position.set(x, groundY + 25, y);
          flash.intensity = intensity;
        }
      }
      if (age < .155) continue;
      for (let i = 0; i < smokeCount; i++) {
        const seed = cloudSeeds[i];
        const layer = i / (smokeCount - 1);
        const t = (age - .155 - seed.delay) / (1.18 - seed.delay);
        if (t <= 0) continue;
        const opacity = smooth(t, 0, .23) * (1 - smooth(t, .41, 1)) * (.59 - .21 * layer);
        const angle = seed.angle + 2.1 * t;
        const drift = (6 + t * 27) * seed.drift * (.42 + .58 * layer);
        const rise = 29 + t * 92 + layer * (43 + 29 * t);
        puff.position.set(x + drift * Math.cos(angle), groundY + rise, y + drift * Math.sin(angle));
        puff.scale.set(26 + t * 44 - 13 * layer, 43 + t * 58 - 9 * layer, 1);
        puff.updateMatrix();
        cloud.setMatrixAt(cloud.count, puff.matrix);
        puffData.setXY(cloud.count++, opacity, seed.twist + t * .21);
      }
    }
    if (cloud.count) {
      cloud.instanceMatrix.needsUpdate = true;
      puffData.needsUpdate = true;
    }
  }

  draw.clear = () => {
    cloud.count = 0;
    for (const entry of pool) {
      entry.start = -Infinity;
      entry.scar.visible = entry.fire.visible = false;
    }
  };
  return draw;
}
