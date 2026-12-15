import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  base: './',
  server: {
    port: 5173,
    strictPort: true
  },
  build: {
    outDir: resolve(__dirname, 'dist/renderer'),
    emptyOutDir: true,
    target: 'chrome120',
    assetsInlineLimit: 8192,
    // 业务代码不做压缩/混淆，打包后的 bundle 仍可直接阅读
    minify: false,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'src/renderer/index.html'),
        desk3d: resolve(__dirname, 'src/renderer/desk.html')
      }
    }
  }
});
