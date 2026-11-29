import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:7760', '/mcp': 'http://localhost:7760' } },
  // relative asset URLs, so the same build works at / and under a proxy path (SWSuite serves it at /swunja/)
  base: './',
  build: { outDir: 'dist', emptyOutDir: true },
});
