import * as T from 'three';
import { WAVE_RANGE } from '../engine/abilities.js';
import { terrainHeight } from './coords.js';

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

const skull = new T.Shape().moveTo(-1, .27).lineTo(-.72, .82).lineTo(0, 1).lineTo(.72, .82)
  .lineTo(1, .27).lineTo(.79, -.25).lineTo(.46, -.39).lineTo(.36, -.94).lineTo(.12, -.77)
  .lineTo(0, -1).lineTo(-.12, -.77).lineTo(-.36, -.94).lineTo(-.46, -.39).lineTo(-.79, -.25).closePath();
for (const side of [-1, 1]) {
  skull.holes.push(new T.Path().moveTo(side * .77, .35).lineTo(side * .21, .19)
    .lineTo(side * .35, -.11).lineTo(side * .65, .02).closePath());
}
skull.holes.push(new T.Path().moveTo(0, -.07).lineTo(-.12, -.42).lineTo(.12, -.42).closePath());
export const fearSymbol = new T.ShapeGeometry(skull);

function batch(scene, geometry, material, style) {
  geometry.setAttribute('wave', style);
  const mesh = new T.InstancedMesh(geometry, material, CAPACITY);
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
  const pose = new T.Object3D();

  function upload(attribute, count) {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, count * attribute.itemSize);
    attribute.needsUpdate = true;
  }

  return {
    begin(time, layers) {
      body.count = ground.count = 0;
      uniforms.clock.value = time;
      uniforms.detail.value = layers;
    },
    draw(p) {
      if (body.count >= CAPACITY) return;
      const progress = p.distance / WAVE_RANGE;
      const returning = Boolean(p.returning);
      const opacity = returning || p.canReturn ? 1 : Math.min(1, (1 - progress) * 6 + .1);
      const turn = returning ? Math.max(0, 1 - p.distance / 58) : 0;
      const length = Math.min(63, 24 + p.distance * .52);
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
    flush() {
      if (body.count) {
        upload(body.instanceMatrix, body.count);
        upload(style, body.count);
      }
      if (ground.count) upload(ground.instanceMatrix, ground.count);
    },
  };
}
