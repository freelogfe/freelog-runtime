import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { qiankun } from '@qiankunjs/bundler-plugin/vite'

export default defineConfig({
  base: './',
  plugins: [vue(), qiankun()],
  build: { modulePreload: false },
})
