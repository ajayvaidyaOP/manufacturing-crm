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
    // Cloud previews proxy HTTP but often drop the HMR websocket, which makes
    // the Vite client reload the page mid-session. Set VITE_DISABLE_HMR=1 there.
    hmr: process.env.VITE_DISABLE_HMR ? false : undefined,
    proxy: { '/api': process.env.API_URL ?? 'http://127.0.0.1:4000' },
    // Never let browsers/proxies cache dev modules: the preview must always
    // serve the latest UI instead of a stale bundle from an earlier session.
    headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate' },
  },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 900,
  },
});
