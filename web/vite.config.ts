import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '0.0.0.0',
    port: Number(process.env.WEB_PORT ?? 5173),
    // Cloud preview hosts (e.g. *.e2b.app); add your own domain here if you proxy the dev server.
    allowedHosts: ['.e2b.app'],
    proxy: { '/api': process.env.API_URL ?? 'http://127.0.0.1:4000' },
  },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 900,
  },
});
