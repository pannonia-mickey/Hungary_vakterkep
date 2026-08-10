import { defineConfig } from 'vite';

export default defineConfig({
  // Relatív útvonalak kellenek, mert a build fájlrendszerről is fut
  // (Capacitor WebView Androidon, Electron Windowson).
  base: './',
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsDir: 'assets',
  },
  server: {
    host: true,
    port: 5173,
  },
});
