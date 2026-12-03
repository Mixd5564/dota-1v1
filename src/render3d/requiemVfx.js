import * as T from 'three';
import { WAVE_RANGE } from '../engine/abilities.js';
import { terrainDecalHeight, terrainHeight } from './coords.js';

const CAPACITY = 128;
const spiritVertex = `
  attribute vec4 wave;
  uniform float clock;
  uniform float detail;
  varying vec2 trailUv;
  varying vec3 crown;
  varying vec4 style;
  void main() {
    float s = position.x + .5;
    float phase = clock * 7. + wave.x - s * 10.;
    float body = mix(.04, 1., smoothstep(0., .82, s)) * (1. - smoothstep(.88, 1., s));
    body *= .83 + .17 * sin(phase * 1.17);
    vec3 p = vec3(s * 1.08 - .97, position.y * body, position.z * body);
    p.y += (1. - s) * .63 * sin(phase) + .22 * s;
    p.z += (1. - s) * .68 * cos(phase + wave.x);
    trailUv = vec2(s, uv.x);
    crown = position;
    style = wave;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.);
  }
`;

const spiritFragment = `
  uniform float clock;
  uniform float detail;
  varying vec2 trailUv;
  varying vec3 crown;
  varying vec4 style;
  void main() {
    float s = trailUv.x;
    float coil = .5 + .5 * sin(trailUv.y * 19. + s * 29. - clock * 10. + style.x);
    float band = clamp(coil + (detail - 1.) * .16 * sin(s * 63. - trailUv.y * 42. + clock * 8.), 0., 1.);
    float face = smoothstep(.65, .94, s);
    float eyes = (1. - smoothstep(.025, .09, abs(s - .87)))
      * (1. - smoothstep(.05, .18, abs(abs(crown.z) - .59))) * smoothstep(.16, .67, crown.y);
    vec3 ember = mix(vec3(.94, .12, .028), vec3(.67, .065, .29), style.z);
    vec3 smoke = mix(vec3(.020, .008, .016), vec3(.046, .016, .054), style.z);
    vec3 color = mix(smoke, ember, pow(band, 2.) * (.63 + .23 * face));
    color = mix(color, vec3(1., .49, .16), face * .46 + eyes * .46);
    color = mix(color, vec3(.94, .37, .88), style.w * face);
    float opacity = smoothstep(0., .38, s) * (.58 + band * .3) * style.y;
    gl_FragColor = vec4(color, opacity);
    #include <colorspace_fragment>
  }
`;

const groundVertex = `
  attribute vec4 wave;
  varying vec2 trailUv;
  varying float strength;
  void main() {
    trailUv = uv;
    strength = wave.y;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
  }
`;
const groundFragment = `
  varying vec2 trailUv;
  varying float strength;
  void main() {
    float taper = sin(trailUv.x * 3.14159);
    float fade = 1. - smoothstep(.04, .5, abs(trailUv.y - .5) / max(.1, taper));
    gl_FragColor = vec4(.19, .013, .043, fade * taper * strength * .43);
  }
`;

const chargeVertex = `
  attribute vec4 wave;
  varying vec2 strand;
  varying vec3 shape;
  void main() {
    strand = uv;
    float charge = wave.y;
    float phase = fract(.16 + charge * (1.13 + 1.08 * charge) + wave.z);
    float raw = phase - (1. - uv.x) * (.31 + charge * .13);
    float travel = clamp(raw, 0., 1.);
    float distance = (107. + wave.w * 19.) * pow(1. - travel, 1.37) + 2.;
    float angle = wave.x + travel * (2.78 + charge * .80) + charge * 1.32;
    vec2 radial = vec2(cos(angle), sin(angle));
    vec2 across = normalize(radial + vec2(-radial.y, radial.x) * .63);
    float taper = sin(uv.x * 2.92) * (1. - .82 * smoothstep(.83, 1., uv.x));
    float width = (uv.y * 2. - 1.) * (1.2 + taper * (5.4 + charge * 2.1));
    vec2 xz = radial * distance + across * width;
    float height = 8. + wave.w * 22. + pow(travel, 1.42) * (41. + charge * 29.)
      + sin(angle * 2. + charge * 8.) * (4. + 5. * travel);
    shape = vec3(raw, phase, wave.w);
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(xz.x, height + width * .64, xz.y, 1.);
  }
`;

const chargeFragment = `
  varying vec2 strand;
  varying vec3 shape;
  void main() {
    float edge = abs(strand.y * 2. - 1.);
    float vein = 1. - smoothstep(.10, .80, edge + .08 * sin(strand.x * 19. + shape.x * 16.));
    float glow = vein * vein * (.26 + .66 * shape.z) * (.35 + .65 * strand.x);
    float tail = smoothstep(0., .24, strand.x) * (1. - smoothstep(.89, 1., strand.x));
    float travel = smoothstep(0., .12, shape.x) * (1. - smoothstep(.90, 1., shape.y));
    vec3 coal = vec3(.008, .0015, .003);
    vec3 ember = mix(vec3(.26, .008, .012), vec3(.91, .073, .017), shape.z * shape.z);
    gl_FragColor = vec4(mix(coal, ember, glow), (.48 + glow * .39) * (1. - smoothstep(.24, 1., edge)) * tail * travel);
    #include <colorspace_fragment>
  }
`;

const funnelVertex = `
  attribute vec4 wave;
  varying vec2 point;
  varying vec2 state;
  ${terrainDecalHeight}
  void main() {
    point = uv * 2. - 1.;
    state = wave.xy;
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.);
    world.y = decalHeight(world.xz) + 3.2;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const funnelFragment = `
  varying vec2 point;
  varying vec2 state;
  void main() {
    float r = length(point);
    float charge = state.x;
    if (state.y > .5) {
      float radius = .11 + .85 * pow(charge, .74);
      float gust = sin(dot(point, vec2(25., 19.))) * sin(dot(point, vec2(-24., 13.)));
      float edge = abs(r - radius) + gust * .022;
      float crest = 1. - smoothstep(.011, .046, edge);
      float soot = 1. - smoothstep(.022, .14, edge);
      float fade = 1. - smoothstep(.16, 1., charge);
      vec3 color = mix(vec3(.013, .0018, .0033), vec3(.42, .014, .012), crest);
      gl_FragColor = vec4(color, fade * max(crest * .82, soot * .41));
    } else {
      float spiral = sin(atan(point.y, point.x + .00001) * 3. + r * 13. - charge * 15.);
      float haze = (1. - smoothstep(.16, .95, r + spiral * .093)) * (.19 + .18 * charge);
      float heart = (1. - smoothstep(.08, .39, r)) * (.14 + .66 * charge);
      vec3 ember = mix(vec3(.19, .004, .006), vec3(.83, .067, .016), heart);
      gl_FragColor = vec4(mix(vec3(.009, .002, .004), ember, heart), max(haze, heart));
    }
    #include <colorspace_fragment>
  }
`;

const skull = new T.Shape().moveTo(-1, .27).lineTo(-.72, .82).lineTo(0, 1).lineTo(.72, .82)
  .lineTo(1, .27).lineTo(.79, -.25).lineTo(.46, -.39).lineTo(.36, -.94).lineTo(.12, -.77)
  .lineTo(0, -1).lineTo(-.12, -.77).lineTo(-.36, -.94).lineTo(-.46, -.39).lineTo(-.79, -.25).closePath();
for (const side of [-1, 1]) {
  skull.holes.push(new T.Path().moveTo(side * .77, .35).lineTo(side * .21, .19)
    .lineTo(side * .35, -.11).lineTo(side * .65, .02).closePath());
}
skull.holes.push(new T.Path().moveTo(0, -.07).lineTo(-.12, -.42).lineTo(.12, -.42).closePath());
export const fearSymbol = new T.ShapeGeometry(skull);

function batch(scene, geometry, material, style, capacity = CAPACITY) {
  geometry.setAttribute('wave', style);
  const mesh = new T.InstancedMesh(geometry, material, capacity);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  scene.add(mesh);
  return mesh;
}

export function createRequiemVfx(scene) {
  const style = new T.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(T.DynamicDrawUsage);
  const uniforms = { clock: { value: 0 }, detail: { value: 1 } };
  const body = batch(scene, new T.CylinderGeometry(1, 1, 1, 10, 12, true).rotateZ(-Math.PI / 2),
    new T.ShaderMaterial({ uniforms, vertexShader: spiritVertex, fragmentShader: spiritFragment,
      transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true }), style);
  const ground = batch(scene, new T.PlaneGeometry(1, 2).rotateX(-Math.PI / 2).translate(-.43, 0, 0),
    new T.ShaderMaterial({ vertexShader: groundVertex, fragmentShader: groundFragment, transparent: true, depthWrite: false }), style);
  const strands = new T.InstancedBufferAttribute(new Float32Array(32 * 4), 4).setUsage(T.DynamicDrawUsage);
  const funnelStyle = new T.InstancedBufferAttribute(new Float32Array(4 * 4), 4).setUsage(T.DynamicDrawUsage);
  const ribbons = batch(scene, new T.PlaneGeometry(1, 1, 20, 1),
    new T.ShaderMaterial({ vertexShader: chargeVertex, fragmentShader: chargeFragment,
      transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true }), strands, strands.count);
  const funnel = batch(scene, new T.PlaneGeometry(2, 2, 20, 20).rotateX(-Math.PI / 2),
    new T.ShaderMaterial({ vertexShader: funnelVertex, fragmentShader: funnelFragment,
      transparent: true, depthWrite: false }), funnelStyle, funnelStyle.count);
  funnel.renderOrder = 2;
  ribbons.renderOrder = 3;
  const pose = new T.Object3D();

  function upload(attribute, count) {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, count * attribute.itemSize);
    attribute.needsUpdate = true;
  }

  function drawFunnel(p, progress, release) {
    if (funnel.count === funnelStyle.count) return;
    const index = funnel.count++;
    pose.position.set(p.x, 0, p.y);
    pose.rotation.y = 0;
    pose.scale.setScalar(release ? 166 : 82);
    pose.updateMatrix();
    funnel.setMatrixAt(index, pose.matrix);
    funnelStyle.setXY(index, progress, Number(release));
  }

  return {
    begin(time, layers) {
      body.count = ground.count = ribbons.count = funnel.count = 0;
      uniforms.clock.value = time;
      uniforms.detail.value = layers;
    },
    draw(p) {
      if (body.count >= CAPACITY) return;
      const distance = p.distance ?? WAVE_RANGE * .5;
      const progress = distance / WAVE_RANGE;
      const returning = Boolean(p.returning);
      const opacity = returning || p.canReturn ? 1 : Math.min(1, (1 - progress) * 6 + .1);
      const turn = returning ? Math.max(0, 1 - distance / 58) : 0;
      const length = Math.min(63, 24 + distance * .52);
      const height = terrainHeight(p.x, p.y);
      const index = body.count++;
      style.setXYZW(index, p.angle * 1.8, opacity, Number(returning), turn);
      pose.rotation.y = -p.angle;
      pose.position.set(p.x, height + 24 + Math.sin(p.angle * 5 + uniforms.clock.value * 8) * 3, p.y);
      pose.scale.set(length, 14 + turn * 6, 12 + turn * 6);
      pose.updateMatrix();
      body.setMatrixAt(index, pose.matrix);
      if (uniforms.detail.value === 1) return;
      pose.position.y = height + 2.5;
      pose.scale.set(length * 1.47, 1, 8);
      pose.updateMatrix();
      ground.setMatrixAt(ground.count++, pose.matrix);
    },
    charge(p, progress) {
      drawFunnel(p, progress, false);
      const count = 7 + uniforms.detail.value * 3;
      pose.position.set(p.x, terrainHeight(p.x, p.y), p.y);
      pose.rotation.y = 0;
      pose.scale.setScalar(1);
      pose.updateMatrix();
      for (let i = 0; i < count && ribbons.count < strands.count; i++) {
        const index = ribbons.count++;
        const phase = i * .381966;
        strands.setXYZW(index, i * Math.PI * 2 / count, progress, phase, phase % 1);
        ribbons.setMatrixAt(index, pose.matrix);
      }
    },
    release(p, progress) {
      drawFunnel(p, progress, true);
    },
    flush() {
      if (body.count) {
        upload(body.instanceMatrix, body.count);
        upload(style, body.count);
      }
      if (ground.count) upload(ground.instanceMatrix, ground.count);
      if (ribbons.count) {
        upload(ribbons.instanceMatrix, ribbons.count);
        upload(strands, ribbons.count);
      }
      if (funnel.count) {
        upload(funnel.instanceMatrix, funnel.count);
        upload(funnelStyle, funnel.count);
      }
    },
  };
}
