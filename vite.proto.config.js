import { defineConfig } from 'vite';
export default defineConfig({ root: 'proto', base: './', build: { outDir: '../dist-proto', emptyOutDir: true, assetsInlineLimit: 0, chunkSizeWarningLimit: 2000, rollupOptions: { output: { entryFileNames: 'app.js' } } } });
