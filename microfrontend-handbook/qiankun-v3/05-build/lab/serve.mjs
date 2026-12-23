// 只提供固定的教学文件与项目已安装的库。命令从仓库根目录执行。
import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, extname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const local = path => readFileSync(join(root, path), 'utf8')
const pc = createRequire(resolve('packages/pc-ui/package.json'))
const docs = createRequire(resolve('docs-new/package.json'))
const pkg = (req, name) => dirname(req.resolve(name + '/package.json'))
const vite = await import(pathToFileURL(join(pkg(pc, 'vite'), 'dist/node/index.js')))
const buildRequire = createRequire(pc.resolve('vite/package.json'))
const ant = createRequire(pc.resolve('antd/package.json'))
const element = process.env.ELEMENT_PLUS_ROOT
const versions = { vite: vite.version, vue: docs('vue/package.json').version,
  react: pc('react/package.json').version, antd: pc('antd/package.json').version }
const files = new Map()
for (const name of ['app.mjs', 'widgets.mjs', 'store.mjs', 'label.mjs', 'notes.mjs',
  'kernel.mjs', 'main.mjs', 'entry.mjs', 'runners.mjs', 'history.mjs', 'surface.mjs', 'reader.css'])
  files.set('/' + name, local(name))
files.set('/', local('index.html'))
files.set('/source.html', local('reader.html'))
files.set('/vendor/lexer.js', readFileSync(buildRequire.resolve('es-module-lexer/js')))
files.set('/vendor/vue.js', readFileSync(join(pkg(docs, 'vue'), 'dist/vue.global.prod.js')))
for (const name of ['react', 'react-dom'])
  files.set('/vendor/' + name + '.js', readFileSync(join(pkg(pc, name), 'umd/' + name + '.production.min.js')))
files.set('/vendor/dayjs.js', readFileSync(ant.resolve('dayjs/dayjs.min.js')))
files.set('/vendor/antd.js', readFileSync(join(pkg(pc, 'antd'), 'dist/antd.min.js')))
if (element && existsSync(join(element, 'dist/index.full.min.js'))) {
  versions.element = JSON.parse(readFileSync(join(element, 'package.json'), 'utf8')).version
  files.set('/vendor/element.js', readFileSync(join(element, 'dist/index.full.min.js')))
  files.set('/vendor/element.css', readFileSync(join(element, 'dist/index.css')))
}
files.set('/versions.json', JSON.stringify(versions))

for (const format of ['es', 'iife']) {
  const module = format === 'es'
  const prefix = module ? '/esm/' : '/classic/'
  const { output } = await vite.build({
    root, configFile: false, envFile: false, publicDir: false, logLevel: 'error',
    build: { write: false, minify: false, target: 'es2022', modulePreload: false,
      rollupOptions: {
        input: join(root, 'app.mjs'), preserveEntrySignatures: 'strict',
        output: { format, name: 'Reader', inlineDynamicImports: !module,
          entryFileNames: 'main.js', chunkFileNames: 'parts/[name]-[hash].js' }
      }
    }
  })
  for (const file of output) files.set(prefix + file.fileName, file.code ?? file.source)
  files.set(prefix.slice(0, -1) + '.html', local('reader.html')
    .replace('/app.mjs', prefix + 'main.js').replace('type="module"', module ? 'type="module"' : ''))
  console.log(prefix, output.map(x => x.fileName))
}
const types = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.json': 'application/json',
  '.css': 'text/css', '.html': 'text/html' }
export const server = createServer((req, res) => {
  const path = req.url.split('?')[0]
  if (!['GET', 'HEAD'].includes(req.method) || !files.has(path)) {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Type': (types[extname(path)] || 'text/html') + '; charset=utf-8' })
  res.end(req.method === 'HEAD' ? undefined : files.get(path))
})
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  server.listen(Number(process.env.READER_PORT || 4377), '127.0.0.1', () => {
  console.log('http://127.0.0.1:' + server.address().port, versions)
})
