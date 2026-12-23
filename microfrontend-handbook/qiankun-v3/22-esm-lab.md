# 22　把原生 ESM 接到刚才的沙箱

[课程目录](README.md)　/　第五篇 · 示例实现

保留上一课的 left 和 right。它们已经有自己的窗口。接下来写一个加载器，输入一份窗口和一组文件，输出两个操作。open 从入口开始加载，close 释放本表产生的临时资源。

**本课只处理无环的普通 JS 模块。** 输入来自内存中的文件表，地址与依赖解析仍走 URL 规则。故意把网络等待、失败重试和命名冲突放在模型之外，方便看清浏览器到底接到了什么。

## 先读一条导入，手算三处改动

假设 main 声明从 ./store.js 转导出 page。先把相对路径解析成原业务地址，再递归生成 store 的 Blob 地址，最后只改写转导出里那段用引号包围的来源。浏览器会把原有的导出关系接到新地址。

动态导入的时机不同。把 `import(name)` 的调用入口换成当前文件自己的 `__lazy`，保留 name 这个表达式，等用户点击时再算目标。用当前文件的业务 URL 作基准，才能让子目录中的批注找到上一级 store。

## 实验代码 C　建立地址表和模块转换器

其中 parse 来自本篇开头的导入。示例保留了 window 这个稳定引用，并假定原文没有与注入名字冲突的局部声明。

```js
function linkApp(view, files, parse) {
  const published = new Map()
  const active = new Set()
  const slot = 'book-' + crypto.randomUUID()
  const quote = JSON.stringify
  const blob = text => URL.createObjectURL(
    new Blob([text], { type: 'text/javascript' })
  )
  const base = 'https://reader.example/'
  let stopped = false

  globalThis[slot] = { view, open }
  const helper = blob('export const {view, open} = globalThis[' + quote(slot) + ']')

  function build(url) {
    if (published.has(url)) return published.get(url)
    if (active.has(url)) throw Error('本版只处理无环图')
    active.add(url)
    try {
      const text = files[new URL(url).pathname]
      if (text === undefined) throw Error('缺少文件 ' + url)
      const [refs] = parse(text)
      const edits = []
      for (const r of refs) {
        if (r.d === -1) {
          const child = build(new URL(r.n, url).href)
          edits.push([r.s - 1, r.e + 1, quote(child)])
        } else if (r.d === -2) {
          edits.push([r.s, r.e, '({url:' + quote(url) + '})'])
        } else {
          edits.push([r.ss, r.ss + 6, '__lazy'])
        }
      }
      const header = [
        'import {view as __v, open as __open} from ' + quote(helper) + ';',
        'const {window} = __v;',
        'const __lazy = name => __open(name,' + quote(url) + ');'
      ].join('\n')
      let result = text
      for (const [i, j, value] of edits.sort((a, b) => b[0] - a[0])) {
        result = result.slice(0, i) + value + result.slice(j)
      }
      const executable = blob(header + '\n' + result)
      published.set(url, executable)
      return executable
    } finally {
      active.delete(url)
    }
  }

  async function open(name, parent = base) {
    if (stopped) throw Error('已关闭')
    return import(build(new URL(name, parent).href))
  }
  function close() {
    stopped = true
    delete globalThis[slot]
    for (const url of published.values()) URL.revokeObjectURL(url)
    URL.revokeObjectURL(helper)
    published.clear()
  }
  return { open, close }
}
```

**第一次读这段程序，沿着 open → build → import 走一遍即可。** 第二遍再检查三个细节。

1. helper 把内存中的 view 和 open 交给模块。把代理序列化成字符串会丢掉原对象和行为，保存引用才能与 Classic 共用数据。临时槽位只是实验用的传递手段。
2. 词法分析器返回原文的字符位置。普通静态说明符的位置不含两边引号，所以替换范围向两侧各扩一个字符。改动从右到左执行，左侧尚未处理的坐标就不会偏移。
3. published 让同一个应用内两种写法解析到同一份模块。active 检查当前递归路径，发现回边就主动报错。下一课再把这个缺口单独解决。

## 实验代码 D　先打开批注，再翻一页

```js
const files = {
  '/main.js': `
    export { page, turn } from './store.js'
    export const notes = () => import('./panels/notes.js')
  `,
  '/store.js': `
    export let page = window.progress
    export const turn = () => { window.progress = ++page }
  `,
  '/panels/notes.js': `
    import { page } from '../store.js'
    export const read = () => page
    export const origin = import.meta.url
  `
}
const graphA = linkApp(left.view, files, parse)
const graphB = linkApp(right.view, files, parse)
const a = await graphA.open('main.js')
const b = await graphB.open('main.js')
const note = await a.notes()
a.turn()
console.log(a.page, note.read(), b.page, left.view.progress, host.progress)
console.log(note.origin)
graphA.close()
graphB.close()
left.revoke()
right.revoke()
```

第一行日志应为 `9 9 42 9 90`。上一课结束时左栏已经是 8。批注先打开，之后才翻到 9。它仍能读到新的 9，说明入口和批注共享同一份可变导出。右边的 42 表明另一个应用有自己的记录。最后的 90 说明宿主没有跟着翻页。

第二行应为 `https://reader.example/panels/notes.js`。执行地址是 Blob，业务仍能获得原始 URL。

**拆掉一项再试。** 把 published 移到 linkApp 外，第二份应用可能拿到第一份应用已发布的入口，连 window 也跟着来自 A。反过来，去掉复用判断，批注会重新生成一份 store，可能一直停在打开时的 8。两种错误的修复方向刚好相反。

---

官方对照　[ESM 沙箱实现](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/internals/esm-sandbox.md)

[上一课 · 实现 Classic 沙箱](21-classic-lab.md)　|　[下一课 · 循环与初始化 →](23-cycle-lab.md)
