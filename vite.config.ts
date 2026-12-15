import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// The apps live in src/web; the API (src/server) runs on port 8787 during development.
// Pages: / (3D driving view), /app.html (mobile app), /dashboard.html (dashboard), /demo.html (QR code for the pitch).
export default defineConfig({
  root: 'src/web',
  publicDir: resolve(__dirname, 'src/web/public'),
  build: {
    outDir: '../../dist', emptyOutDir: true, chunkSizeWarningLimit: 2000,
    rollupOptions: { input: {
      main: resolve(__dirname, 'src/web/index.html'),
      app: resolve(__dirname, 'src/web/app.html'),
      dashboard: resolve(__dirname, 'src/web/dashboard.html'),
      demo: resolve(__dirname, 'src/web/demo.html'),
    } },
  },
  worker: { format: 'es' },
  server: { proxy: { '/api': 'http://localhost:8787' } },
});
