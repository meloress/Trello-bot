import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root,
  plugins: [react()],
  css: { postcss: root },
  build: { outDir: fileURLToPath(new URL('../dist', import.meta.url)), emptyOutDir: true, chunkSizeWarningLimit: 900 },
  // `npm run dev:client` — API'ni ishlab turgan Express'ga (WEB_PORT) yo'naltiradi.
  server: { proxy: { '/api': `http://localhost:${process.env.WEB_PORT || 3000}` } },
});
