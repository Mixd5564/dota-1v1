import { readFileSync, readdirSync } from 'node:fs';
import { defineConfig } from 'vite';
import packageInfo from './package.json' with { type: 'json' };
import { getAndroidBuildVersion } from './scripts/android-version.mjs';
import { HERO_MODEL_DIRECTORY, HERO_MODEL_PATHS } from './src/render3d/heroModelPaths.js';

const models = readdirSync(new URL(`./public/${HERO_MODEL_DIRECTORY}/`, import.meta.url))
  .filter((name) => name.endsWith('.glb'));

function validateHeroModels() {
  for (const path of Object.values(HERO_MODEL_PATHS)) {
    if (!models.includes(path.split('/').at(-1))) {
      throw new Error(`Missing hero model at public${path} (paths are case-sensitive)`);
    }
    const buffer = readFileSync(new URL(`./public${path}`, import.meta.url));
    if (buffer.length < 20 || buffer.toString('ascii', 0, 4) !== 'glTF' ||
        buffer.readUInt32LE(4) !== 2 || buffer.readUInt32LE(8) !== buffer.length) {
      throw new Error(`Invalid GLB at public${path}`);
    }
  }
}

export default defineConfig({
  plugins: [{ name: 'validate-hero-models', apply: 'build', buildStart: validateHeroModels }],
  server: { proxy: {
    '/ws': { target: 'ws://localhost:3000', ws: true },
    '/health': { target: 'http://localhost:3000' },
    '/api/': { target: 'http://localhost:3000' },
  } },
  define: {
    __APP_VERSION__: JSON.stringify(packageInfo.version),
    __ANDROID_VERSION__: JSON.stringify(getAndroidBuildVersion().versionName),
    __MODEL_FILES__: JSON.stringify(models),
  },
  build: {
    rollupOptions: {
      output: { manualChunks: (id) => (id.includes('/node_modules/three/') ? 'three' : undefined) },
    },
    chunkSizeWarningLimit: 650,
  },
});
