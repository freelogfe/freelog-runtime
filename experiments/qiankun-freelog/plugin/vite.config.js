import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { qiankun } from '@qiankunjs/bundler-plugin/vite'

export default defineConfig({
  base: './',
  plugins: [react(), qiankun()],
  build: { modulePreload: false },
})
