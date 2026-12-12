import { defineConfig } from 'vite';

// The app lives in src/web; the API (src/server) runs on port 8787 during development.
export default defineConfig({
  root: 'src/web',
  build: { outDir: '../../dist', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  worker: { format: 'es' },
  server: { proxy: { '/api': 'http://localhost:8787' } },
});
