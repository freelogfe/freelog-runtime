import { parse } from '/vendor/lexer.js'
import { text } from './entry.mjs'

// E4 只对样例约定的 window/self/document/page 生效。不能运行不可信脚本。
export function globals(doc, initial) {
  const local = Object.assign(Object.create(null), { document: doc, page: initial })
  const view = new Proxy(local, {
    get(target, key) {
      if (key === Symbol.unscopables) return undefined
      if (Object.hasOwn(target, key)) return target[key]
      if (key === 'getComputedStyle') return measure
      return window[key]
    }
  })
  const measure = window.getComputedStyle.bind(window)
  local.window = local.self = local.globalThis = view
  return view
}
function verify(mod) {
  if (typeof mod?.create !== 'function') throw Error('入口缺少 create')
  return mod
}

export async function classic(url, view, ctx) {
  const { body } = await text(url, ctx.signal)
  if (!ctx.valid()) throw ctx.signal.reason
  const evaluate = Function('view', 'with (view) {\n' + body + '\nreturn Reader\n}')
  return verify(evaluate.call(view, view))
}

export async function modules(start, view, ctx) {
  const graph = new Map(), mappings = Object.create(null)
  const key = '__reader_' + crypto.randomUUID().replaceAll('-', '')
  const quoted = JSON.stringify
  function file(body) {
    const blob = URL.createObjectURL(new Blob([body], { type: 'text/javascript' }))
    ctx.onClose(() => URL.revokeObjectURL(blob))
    return blob
  }
  // 先登记再向下走。遇见正在处理的节点时使用合成名称，避免等待自己。
  async function visit(url) {
    const old = graph.get(url)
    if (old) {
      if (old.blob) return old.blob
      return old.token ??= key + '/' + old.id
    }
    const record = { id: graph.size }
    graph.set(url, record)
    const { body, url: base } = await text(url, ctx.signal)
    const [imports] = parse(body)
    const edits = []
    for (const i of imports) {
      if (i.d === -2) {
        if (body.slice(i.e, i.e + 4) !== '.url') throw Error('只支持 import.meta.url')
        edits.push([i.s, i.e + 4, quoted(base)])
        continue
      }
      if (!i.n || !/^(\.\.?\/|\/)/.test(i.n) || i.a !== -1)
        throw Error('仅接受无类型的相对路径和字面量动态导入')
      const target = new URL(i.n, base)
      if (target.origin !== location.origin) throw Error('仅支持本地样例')
      const link = await visit(target.href)
      edits.push([i.s, i.e, i.d === -1 ? link : quoted(link)])
    }
    let output = body
    for (const [from, to, code] of edits.reverse())
      output = output.slice(0, from) + code + output.slice(to)
    const header = 'import { world as window, world as self, world as globalThis, doc as document } from ' + quoted(runtime) + ';\n'
    record.blob = file(header + output)
    if (record.token) mappings[record.token] = record.blob
    return record.blob
  }
  globalThis[key] = view
  ctx.onClose(() => { delete globalThis[key] })
  const runtime = file('export const world = globalThis[' + quoted(key) + '], doc = world.document')
  const main = await visit(start)
  if (!ctx.valid()) throw ctx.signal.reason
  if (Object.keys(mappings).length) {
    const tag = document.createElement('script')
    tag.type = 'importmap'
    tag.textContent = JSON.stringify({ imports: mappings })
    document.head.append(tag)
    tag.remove() // 删除节点不能注销已合并的映射
  }
  const mod = await import(main)
  return verify(mod)
}
