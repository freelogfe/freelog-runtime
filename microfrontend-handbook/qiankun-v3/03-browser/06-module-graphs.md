# C6 模块形成环时，谁先运行

[七篇目录](../README.md)　/　C 篇　浏览器和前端基础　/　4 节

两个版本的阅读器有完全相同的静态依赖。入口导入批注，批注又从入口导入页码。一版运行正常，另一版抛出 “Cannot access … before initialization”。先别急着拆环。图只回答文件的依赖关系，变量什么时候被读取还要沿求值时间线再算一遍。

<a id="c6-1"></a>

## C6.1 图与遍历

先修　[C5.4 求值与读取](05-module-records.md#c5-4)

先把图画大一点。以下箭头从使用者指向依赖。main 源码先写目录导入，再写工具栏导入。两个模块都需要 store。点击后才通过 import() 加载 notes。

```text
main ──→ toc   ──→ store
   └──→ tools ──→ store
store ──→ toc
main  ··点击··→ notes ──→ store
```

沿第一条边深入，先进入 main、toc、store。store 指回尚未处理完的 toc，这条边称为回边。若“读取某个模块”总要先等其全部依赖都读完再登记自己，那么 toc 等 store，store 又开始读取另一个 toc，递归永远没有终点。

最小的遍历器可以把“已经发现”和“已处理完”分开。下面假设声明关系已经整理成表，不涉及网络。

```js
const edges = {
  main: ['toc', 'tools'], toc: ['store'], tools: ['store'],
  store: ['toc'], notes: ['store']
}
const state = new Map()
function visit(id) {
  if (state.has(id)) return console.log(id, state.get(id))
  state.set(id, '处理中')
  for (const child of edges[id]) visit(child)
  state.set(id, '已完成')
}
visit('main')
visit('notes')
```

先遇到 `toc 处理中`，然后两次 `store 已完成`。第一次是环，后两次是共享。遍历器遇到回边就停止展开，但仍须保留那条引用。它只是帮助我们收集文件，不能替浏览器决定哪一行表达式可以先读。

<a id="c6-2"></a>

## C6.2 环内初始化

先修　[C6.1 图与遍历](#c6-1)

用两个真正的模块观察。每次实验都在新页面从 a.js 开始，用 `<script type="module" src="./a.js"></script>` 启动。

```js
// a.js
import { note } from './b.js'
export function chapter() { return '第一章' }
export var last
export let page = 7
export const size = 16
last = 6
console.log(note())
```

```js
// b.js
import { chapter, last, page, size } from './a.js'
console.log(chapter(), last)
export function note() { return [page, size] }
```

先完成整张图的链接。需要建立的绑定已经存在，但状态不同。随后从 a 开始求值，执行 a 的普通语句前先看它依赖的 b。b 再遇到正在求值中的 a，浏览器识别回边，不会递归重跑 a。

| 时刻 | chapter | last | page | size |
| --- | --- | --- | --- | --- |
| 链接结束 | 已有函数 | undefined | 未初始化 | 未初始化 |
| b 开始运行 | 可调用 | 读取为 undefined | 此时读取会报错 | 此时读取会报错 |
| a 运行到最后一行 | 函数仍可用 | 6 | 7 | 16 |

b 先打印 `第一章 undefined`，定义 note 时还没有读取 page。返回 a 后依次初始化两个词法绑定并赋值 last，最后调用 note 才读到 `[7, 16]`。

现在只把 b 的最后一行改成 `const saved = [page, size]` 和 `export function note() { return saved }`。第一次取 page 移到了 b 的正文，正好在 a 执行声明之前，抛出 ReferenceError。如果把 chapter 的函数体改成 `return page`，尽管函数本身已能调用，进入函数仍会因相同的早读失败。

<a id="c6-3"></a>

## C6.3 异步模块

先修　[C6.2 环内初始化](#c6-2)　·　[C5.5 动态导入与复用](05-module-records.md#c5-5)

另建三个模块。保持原来的 a、b 文件不受影响。

```js
// config.js
console.log('取设置')
export const page = await Promise.resolve(7)
console.log('设置完成')
```

```js
// reader.js
import { page } from './config.js'
console.log('打开', page)
```

```js
// host.js
const ready = import('./reader.js')
console.log('可继续处理别的事')
await ready
console.log('阅读器就绪')
```

从 host 开始，先看到“可继续处理别的事”，然后是“取设置”“设置完成”“打开 7”“阅读器就绪”。config 在顶层 await 处暂停，等待它的 reader 正文也要延后。host 可以选择何时等待动态导入结果。并行就绪的独立分支不必都等 config。

再考虑 `a.js` 的正文写 `await import('./b.js')`，b 的正文又写 `await import('./a.js')`。两边都要求对方完成求值才肯结束，可能一直没有结果。普通静态环能借已有绑定先行，不能因此保证任意异步等待环都能完成。单独一个未决 Promise 也不会自动抛出“循环依赖”错误。

排错要记录故障发生在何时。取不到文件、响应 MIME 不适合作模块，先查加载。语法错误要查解析。缺少指定导出发生在链接。已经跑了日志再早读或顶层等待被拒绝，属于求值失败。调用 import() 都可能看到 Promise 拒绝，但只在最后一个 catch 里打日志会丢掉阶段信息。

<a id="c6-4"></a>

## C6.4 地址与发布

先修　[C6.3 异步模块](#c6-3)

把 `a.js` 变成临时脚本地址又引入另一种循环。`new Blob([text])` 创建时字节已经确定，拿到 `URL.createObjectURL(blob)` 后不能回填原 Blob 的内容。若生成 a 的文本需要 b 的最终地址，生成 b 又需要 a 的最终地址，就连第一份 Blob 都无从写起。这发生在浏览器运行 a 的第一行之前，与暂时性死区无关。

还要考虑脚本中的相对路径。普通 `https://books.example/read/a.js` 可以把 `./b.js` 换算成同目录文件。浏览器对 Blob 模块提供的 `import.meta.url` 是 Blob 地址，没有原始部署目录可供这种相对解析。下例在允许 Blob 模块的页面中可观察这个差异。

```js
const u = URL.createObjectURL(new Blob(
  ['export default import.meta.url'], { type: 'text/javascript' }
))
try {
  console.log((await import(u)).default === u)
  try { new URL('./b.js', u) } catch (e) { console.log(e.name) }
} finally { URL.revokeObjectURL(u) }
```

先得到 true，再得到 TypeError。可以先在文本中给尚未知晓的目标留下裸说明符，等地址都生成，再用文档的 import map 把名字映射到地址。必须赶在依赖它的导入被解析之前。允许追加映射的浏览器也会保留已经使用或登记的映射，后追加同名项不能可靠地替换旧目标。

### 本章验收

对于 a、b 静态互引，把读取保留在 note 中并由 a 完成初始化后调用，能得到 7。提前到 b 正文会遇到暂时性死区。两边改成顶层等待对方的动态导入，问题变成相互等待求值完成。若程序连临时地址都生成不出来，则是更早的发布阶段缺少可用地址。

---

[← C5 ESM 的导入到底绑定到了什么](05-module-records.md)　·　[七篇目录](../README.md)　·　[C7 HTML 字节怎样变成可以执行的页面 →](07-html-and-assets.md)
