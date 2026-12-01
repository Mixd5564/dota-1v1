import { readdirSync } from 'node:fs';
import { defineConfig } from 'vite';
export default defineConfig({
  server: { proxy: { '/ws': { target: 'ws://localhost:3000', ws: true } } },
  define: {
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
