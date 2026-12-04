import { readdirSync } from 'node:fs';
import { defineConfig } from 'vite';
import packageInfo from './package.json' with { type: 'json' };
import { getAndroidBuildVersion } from './scripts/android-version.mjs';
export default defineConfig({
  server: { proxy: {
    '/ws': { target: 'ws://localhost:3000', ws: true },
    '/health': { target: 'http://localhost:3000' },
    '/api/': { target: 'http://localhost:3000' },
  } },
  define: {
    __APP_VERSION__: JSON.stringify(packageInfo.version),
    __ANDROID_VERSION__: JSON.stringify(getAndroidBuildVersion().versionName),
    __MODEL_FILES__: JSON.stringify(
      readdirSync(new URL('./public/assets/models/', import.meta.url)).filter((name) =>
        name.endsWith('.glb'),
      ),
    ),
  },
  build: {
    rollupOptions: {
      output: { manualChunks: (id) => (id.includes('/node_modules/three/') ? 'three' : undefined) },
    },
    chunkSizeWarningLimit: 650,
  },
});
