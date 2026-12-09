import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Capacitor 把 dist/ 装进 WebView，资源必须用相对路径（绝对路径 /assets/... 会 404）
  base: './',
  plugins: [react()],
});

