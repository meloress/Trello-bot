import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root,
  plugins: [react()],
  css: { postcss: root },
  build: { outDir: fileURLToPath(new URL('../dist', import.meta.url)), emptyOutDir: true, chunkSizeWarningLimit: 900,
    // Kutubxonalar alohida fayl: deploydan keyin faqat o'zimizning kod qayta yuklanadi, grafiklar va React keshda qoladi
    rollupOptions: { output: { manualChunks(id) {
      const lib = id.replace(/\\/g, '/').split('/node_modules/')[1];
      if (!lib || lib.startsWith('lucide-react/')) return undefined;
      return /^(react|react-dom|scheduler)\//.test(lib) ? 'react' : 'charts';
    } } },
  },
  // `npm run dev:client` — API'ni ishlab turgan Express'ga (WEB_PORT) yo'naltiradi.
  server: { proxy: { '/api': `http://localhost:${process.env.WEB_PORT || 3000}` } },
});
