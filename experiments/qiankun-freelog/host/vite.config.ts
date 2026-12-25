import { defineConfig, createServer, type PreviewServer, type ViteDevServer } from 'vite'
import { fileURLToPath } from 'node:url'
import { labServer } from '../server/main.ts'

function gateway(server: ViteDevServer | PreviewServer) {
  const lab = labServer()
  server.middlewares.use((req, res, next) => {
    if (req.url?.startsWith('/api/') || req.url?.startsWith('/r/')) lab.emit('request', req, res)
    else next()
  })
  server.httpServer?.once('close', () => lab.close())
}

export default defineConfig({
  // 两个 HTML 各自创建页面，全局路由注册和故障注入不会留在原有展品实验里。
  build: { rolldownOptions: { input: ['index.html', 'api.html'] } },
  server: { host: '127.0.0.1', port: 17420, strictPort: true },
  preview: { host: '127.0.0.1', port: 17430, strictPort: true },
  plugins: [{
    name: 'freelog-local-apps',
    configurePreviewServer: gateway,
    async configureServer(server) {
      gateway(server)
      if (!server.httpServer) throw Error('源码联调需要 Vite HTTP 服务')
      // A single origin lets native Worker URLs resolve while running both Vite source graphs.
      for (const name of ['theme', 'plugin']) {
        const base = '/apps/' + name + '/'
        const app = await createServer({
          root: fileURLToPath(new URL('../' + name + '/', import.meta.url)),
          base,
          cacheDir: 'node_modules/.vite-host',
          server: { middlewareMode: true, ws: { server: server.httpServer } },
        })
        server.middlewares.use((req, res, next) => {
          if (req.url?.startsWith(base)) app.middlewares(req, res, next)
          else next()
        })
        server.httpServer?.once('close', () => void app.close())
      }
    },
  }],
})
