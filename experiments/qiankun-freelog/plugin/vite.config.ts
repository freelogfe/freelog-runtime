import react from '@vitejs/plugin-react'
import { qiankun } from '@qiankunjs/bundler-plugin/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), qiankun()],
  base: './',
  server: { host: '127.0.0.1', port: 17422, strictPort: true },
  preview: { host: '127.0.0.1', port: 17432, strictPort: true },
  build: { modulePreload: false, assetsInlineLimit: 0, manifest: true },
  worker: { format: 'es' },
})
