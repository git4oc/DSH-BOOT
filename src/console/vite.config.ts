import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

// ops-console SPA（MVP-1）
// - root 即本目录（src/console）；构建产物输出到仓库根 dist/（防腐扫描目录之外）
// - /api 同源代理到 ops-bff：默认 http://127.0.0.1:7306（可用 OPS_BFF_URL 覆盖）
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // 7301=dsh-boot 控制面、7302=已被占用——ops-console 专用端口 7312，冲突即报错不漂移
    // host:true 双栈绑定（IPv4+IPv6）：仅绑 ::1 时 IPv4 localhost 会 ECONNREFUSED
    // allowedHosts：公网测试域名家族 *.lab.ihunt.top（frpc-dyn 隧道），Vite dev server 默认拒绝未知 Host
    host: true,
    port: 7312,
    strictPort: true,
    allowedHosts: ['.lab.ihunt.top'],
    proxy: {
      '/api': {
        target: process.env.OPS_BFF_URL ?? 'http://127.0.0.1:7306',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: '../../dist',
    emptyOutDir: true,
  },
});
