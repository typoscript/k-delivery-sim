import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// The open-world data is a plain file (public/map/suwon/world.json, fetched at start): its content hash goes into the
// request so a new deploy never serves cached old map data to new code
const WORLD_FILE = fileURLToPath(new URL('./public/map/suwon/world.json', import.meta.url));
const worldVersion = existsSync(WORLD_FILE) ? createHash('sha1').update(readFileSync(WORLD_FILE)).digest('hex').slice(0, 10) : '';

// Relative base path ensures the build works on any GitHub Pages repository URL
export default defineConfig({
  base: './',
  define: {
    __WORLD_VERSION__: JSON.stringify(worldVersion),
  },
  server: {
    watch: {
      // Required on WSL (/mnt/c) so Vite detects file edits reliably
      usePolling: true,
      interval: 300,
    },
  },
  // Large JSON (the legacy district maps) is emitted as JSON.parse("...") which parses much faster than an object literal
  json: { stringify: true },
  test: {
    // The game downloads the legacy district maps on demand at startup; unit tests get them synchronously here
    setupFiles: ['./src/test/provideMapData.ts'],
  },
  build: {
    outDir: 'dist',
    // The game code chunk is ~650kB, three.js ~530kB (the open-world data is a separate file, not a chunk)
    chunkSizeWarningLimit: 800,
    sourcemap: false,
    rollupOptions: {
      // Game + standalone open-world chunk streaming preview
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        openworld: fileURLToPath(new URL('./openworld.html', import.meta.url)),
      },
      output: {
        // three.js and the 1.5MB open-world map in their own long-cached chunks: they download in parallel with
        // the game code, and a game code update does not re-download them
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) return 'three';
          return undefined;
        },
      },
    },
  },
});
