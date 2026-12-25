import vue from '@vitejs/plugin-vue'
import { qiankun } from '@qiankunjs/bundler-plugin/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue(), qiankun()],
  base: './',
  server: { host: '127.0.0.1', port: 17421, strictPort: true },
  preview: { host: '127.0.0.1', port: 17431, strictPort: true },
  build: { modulePreload: false, assetsInlineLimit: 0, manifest: true },
  worker: { format: 'es' },
})
