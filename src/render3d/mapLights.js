import * as T from 'three';

export function createMapLights(scene) {
  const geometry = new T.PlaneGeometry(2, 2);
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false,
    vertexShader: `
      varying vec2 offset;
      varying vec3 tint;
      varying float ground;
      void main() {
        offset = position.xy;
        tint = instanceColor;
        ground = 1. - step(.01, instanceMatrix[1].y);
        vec4 spot = modelViewMatrix * instanceMatrix[3];
        vec4 halo = spot + vec4(position.xy * instanceMatrix[0].x, 0., 0.);
        vec4 spill = modelViewMatrix * instanceMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * mix(halo, spill, ground);
      }
    `,
    fragmentShader: `
      varying vec2 offset;
      varying vec3 tint;
      varying float ground;
      void main() {
        float radius = dot(offset, offset);
        float halo = pow(max(1. - radius, 0.), 4.);
        float spill = pow(max(1. - radius, 0.), 2.);
        gl_FragColor = vec4(tint, mix(halo, spill, ground));
        #include <colorspace_fragment>
      }
    `,
  });
  const lights = new T.InstancedMesh(geometry, material, 12);
  lights.count = 0;
  lights.frustumCulled = false;
  lights.instanceMatrix.setUsage(T.DynamicDrawUsage);
  lights.setColorAt(0, new T.Color());
  lights.instanceColor.setUsage(T.DynamicDrawUsage);
  scene.add(lights);
  const pose = new T.Object3D(), tint = new T.Color();

  return {
    begin() { lights.count = 0; },
    add(x, y, z, radius, color, strength, ground) {
      if (lights.count >= lights.instanceMatrix.count) return;
      pose.position.set(x, y, z);
      pose.rotation.x = ground ? -Math.PI / 2 : 0;
      pose.scale.setScalar(radius);
      pose.updateMatrix();
      lights.setMatrixAt(lights.count, pose.matrix);
      lights.setColorAt(lights.count++, tint.set(color).multiplyScalar(strength));
    },
    end() {
      if (!lights.count) return;
      lights.instanceMatrix.needsUpdate = lights.instanceColor.needsUpdate = true;
    },
    release() {
      lights.count = 0;
      lights.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
