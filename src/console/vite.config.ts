import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

// ops-console SPA（MVP-1）
// - root 即本目录（src/console）；构建产物输出到仓库根 dist/（防腐扫描目录之外）
// - /api 同源代理到 ops-bff：默认 http://127.0.0.1:7301（仓库 AGENTS.md 平台对接拓扑）
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 7302,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:7301',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: '../../dist',
    emptyOutDir: true,
  },
});
