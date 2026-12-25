import { build, defineConfig, createServer, type PreviewServer, type ViteDevServer } from 'vite'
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
    // 只为宿主的可选实验生成独立 ESM。交给当前插件的 Compartment 求值，
    // 不在宿主 import 框架后再把宿主 document 传给它，也不改变两个子应用的构建。
    name: 'freelog-dom-probes',
    resolveId(id) {
      if (/^virtual:dom-(react|vue)$/.test(id)) return '\0' + id
    },
    async load(id) {
      if (!id.startsWith('\0virtual:dom-')) return
      const name = id.slice('\0virtual:dom-'.length)
      const entry = fileURLToPath(new URL('./src/dom/probes/' + name + '.ts', import.meta.url))
      this.addWatchFile(entry)
      this.addWatchFile(fileURLToPath(new URL('./src/dom/probes/common.ts', import.meta.url)))
      const result = await build({
        configFile: false,
        logLevel: 'error',
        define: {
          'process.env.NODE_ENV': JSON.stringify('production'),
          __VUE_OPTIONS_API__: 'true',
          __VUE_PROD_DEVTOOLS__: 'false',
          __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
        },
        build: {
          write: false,
          lib: { entry, formats: ['es'] },
        },
      })
      const bundle = Array.isArray(result) ? result[0] : result
      if (!('output' in bundle) || bundle.output.length !== 1 || bundle.output[0].type !== 'chunk') {
        throw Error('DOM 实验只接受独立的单文件模块')
      }
      return 'export default ' + JSON.stringify(bundle.output[0].code)
    },
  }, {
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
