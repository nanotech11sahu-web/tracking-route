import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { fileURLToPath } from 'url';

const api = process.env.API_URL ?? 'http://localhost:3100';

export default defineConfig({
  base: '/app/',
  plugins: [react(), tailwind()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5173, proxy: { '/api': api, '/ws': { target: api.replace('http', 'ws'), ws: true } } },
  build: {
    outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 900,
    // Two pages: the dashboard, and the public landing page the API serves at "/".
    rollupOptions: { input: ['index.html', 'landing.html'].map((f) => fileURLToPath(new URL('./' + f, import.meta.url))) },
  },
});
