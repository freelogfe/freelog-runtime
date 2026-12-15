import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const pc = createRequire(new URL('../../packages/pc-ui/package.json', import.meta.url))
const docs = createRequire(new URL('../../docs-new/package.json', import.meta.url))
const vite = await import(pathToFileURL(join(dirname(pc.resolve('vite/package.json')), 'dist/node/index.js')))
const read = file => readFileSync(join(root, file))
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' }

// Separate builds make the plugin deployable under /reader/ without importing host chunks.
async function bundle(files, base, entries) {
  const aliases = ['react', 'react-dom', 'react-dom/client'].map(name => ({
    find: new RegExp('^' + name + '$'), replacement: pc.resolve(name),
  }))
  aliases.push({ find: /^vue$/, replacement: docs.resolve('vue/dist/vue.runtime.esm-browser.prod.js') })
  const { output } = await vite.build({
    root, base, configFile: false, envFile: false, publicDir: false, logLevel: 'warn',
    resolve: { alias: aliases },
    build: {
      write: false, minify: false, target: 'es2022',
      rollupOptions: {
        input: Object.fromEntries(Object.entries(entries).map(([name, path]) => [name, join(root, path)])),
        preserveEntrySignatures: 'strict',
        output: { entryFileNames: '[name].js', chunkFileNames: 'chunks/[name]-[hash].js' },
      },
    },
  })
  for (const item of output) {
    // Simulate one incomplete deployment. Normal builds and other tabs stay untouched.
    if (base === '/missing-css/' && /^assets\/chapter-.*\.css$/.test(item.fileName)) continue
    files.set(base + item.fileName, item.type === 'chunk' ? item.code : item.source)
  }
}

export async function createReaderServer() {
  const engine = read('../../packages/micro-app2/lib/index.esm.js')
  const files = new Map([
    ['/', read('index.html')], ['/reader/', read('reader.html')], ['/style.css', read('style.css')],
    ['/missing-css/', read('missing-css.html')],
    ['/engine.js', engine], ['/empty.html', '<!doctype html><html><head></head><body></body></html>'],
  ])
  await bundle(files, '/host/', { host: 'host.jsx' })
  await bundle(files, '/reader/', { vue: 'vue.js', react: 'react.jsx', bootstrap: 'bootstrap.js' })
  await bundle(files, '/missing-css/', { vue: 'vue.js', bootstrap: 'bootstrap.js' })
  const server = createServer((request, response) => {
    const path = request.url.split('?')[0]
    const send = (status, contentType, content) => {
      response.writeHead(status, {
        'Content-Type': contentType + '; charset=utf-8',
        'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
      })
      response.end(request.method === 'HEAD' ? undefined : content)
    }
    if (!['GET', 'HEAD'].includes(request.method)) return send(405, 'text/plain', 'GET or HEAD only')
    if (!files.has(path)) return send(404, 'text/plain', 'Unknown lab path')
    send(200, path.endsWith('/') ? mime['.html'] : mime[extname(path)], files.get(path))
  })
  const versions = {
    vite: vite.version, react: pc('react/package.json').version, vue: docs('vue/package.json').version,
    engineSha256: createHash('sha256').update(engine).digest('hex'),
  }
  return { server, versions }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { server, versions } = await createReaderServer()
  server.listen(4320, '127.0.0.1', () => {
    console.log('阅读器实验  http://127.0.0.1:4320/  ·  Ctrl+C 停止')
    console.log(versions)
  })
}
