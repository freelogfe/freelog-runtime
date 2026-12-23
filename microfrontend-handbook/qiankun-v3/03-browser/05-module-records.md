# C5 ESM 的导入到底绑定到了什么

[七篇目录](../README.md)　/　C 篇　浏览器和前端基础　/　5 节

宿主为了给两栏分配独立实例，已经刻意导入两个不同地址，`main.js?left` 和 `main.js?right`。日志证明入口也确实各跑了一次。为什么 B 设置第 42 页以后，A 点击下一页会从 42 翻到 43？要找到共享的那一个对象，先弄清 import 究竟创建了什么。

<a id="c5-1"></a>

## C5.1 脚本和模块两种语法目标

先修　[C2.3 名字查找](02-bindings.md#c2-3)　·　[C4.1 脚本编译入口](04-execution-and-tasks.md#c4-1)　·　[B2.4 程序入口与代码身份](../02-isolation/02-javascript-surface.md#b2-4)

在新的 HTML 中并排运行下面两段脚本。

```html
<script>
  var bookCount = 1
  console.log(this === window, window.bookCount)
</script>
<script type="module">
  var bookCount = 2
  console.log(this, window.bookCount, bookCount)
</script>
```

依次打印 `true 1` 和 `undefined 1 2`。第一段按 Script 解析，在全局环境执行。第二段按 Module 解析，模块环境保存自己的 bookCount，顶层 this 为 undefined。模块代码总是严格模式。它仍然能沿外层环境找到 window，所以窗口上原有的 1 没有消失。

同一段字符放进不同位置，可能连语法都过不了。静态 `import { page } from './store.js'` 和 `export` 属于模块顶层的声明。把文件粘进普通函数体，浏览器就在解析阶段拒绝它。在模块里套 with 也会因严格语法报错。动态 `import('./store.js')` 是表达式，普通脚本也能调用，却不会让加载的模块继承调用者的局部变量。

因此看到 Vite 项目，先打开实际入口 HTML，再看每段交付脚本的类型。Vite 可以输出原生模块，也能为库生成其他格式。编辑器里写过 import 不能证明浏览器一定会看到原生 import。

<a id="c5-2"></a>

## C5.2 解析与模块身份

先修　[C5.1 脚本和模块两种语法目标](#c5-1)

假设地址栏是 `https://books.example/read/`。在入口模块里，说明符是 import 后面的字符串，引用者是写出这条 import 的模块。浏览器先结合引用者地址解析说明符，再按适用的导入映射规则得到目标。试算下面三个结果。

```js
const root = 'https://books.example/read/'
for (const entry of ['main.js?left', 'main.js?right', 'notes.js']) {
  console.log(new URL('./store.js', root + entry).href)
}
```

三次都是 `https://books.example/read/store.js`。相对文件名替换了引用者路径的最后一段，不会复制引用者的查询参数。没有映射时，`'reader-store'` 这种裸说明符不能像相对路径一样直接换算。若先在页面注册 `{"imports":{"reader-store":"./store.js"}}` 的 import map，裸名也能指向同一 URL。

把三种复用机制分开画。

```text
HTTP 缓存             已有响应能否满足另一次网络请求
浏览器的模块映射表     在这个环境里，解析后的 URL 与模块类型对应哪次模块加载
JS 模块记录           依赖和导出关系、模块环境、链接和求值进度
```

第二行是 HTML 的 module map，与用户写的 import map 不同。前者记住加载身份和结果，后者参与说明符解析。在同一个文档环境、普通 JS 模块且加载成功的条件下，落到同一键的请求可以共享同一个模块脚本及其记录。禁用 HTTP 缓存不会要求已经运行的文档重建这份记录。

<a id="c5-3"></a>

## C5.3 链接

先修　[C5.2 解析与模块身份](#c5-2)

在同一目录准备四个文件，接下来用独立的宿主页分别测试它们。通过本地 HTTP 服务访问，使用能按 JS 模块提供文件的静态服务器。

```js
// store.js
console.log('store')
export let page = 7
export const prefs = { size: 16 }
export function set(n) { page = n }
export function turn() { page++ }
export default page
```

```js
// api.js
export { page as current, set, turn, prefs, default as initial } from './store.js'
```

```js
// notes.js
import { page } from './store.js'
console.log('notes')
export function read() { return page }
```

```js
// main.js
import { current as here, turn, set } from './api.js'
console.log('main', import.meta.url)
export function mount(n) { set(n) }
export function next() { turn(); return here }
export function read() { return here }
export const open = () => import('./notes.js')
```

想象只能看到这些文件的声明，还没有跑任何一行日志。浏览器已经能知道 main 需要 api 的 current，api 又把 store 的 page 用 current 这个名字转导出。链接时解析所得的最终组合是“store 的模块记录，加上名字 page”。main 的模块环境建立一条只读的间接绑定 here，最终读取这个组合。api 无需为 current 再存一份数字。

若把 `current as here` 改成 `absent as here`，依赖关系仍能下载，链接却找不到需要的导出。用新页面只导入这一份坏入口，整个静态图在执行正文之前失败，连 store 日志也不会出现。这与正文运行到某一行才抛错不同。

<a id="c5-4"></a>

## C5.4 求值与读取

先修　[C5.3 链接](#c5-3)

准备一个单独的新页面，把以下内容放到 `<script type="module">` 中。静态依赖先求值，store 执行到 `export let page = 7` 才初始化这份数字。命名空间对象 ns 提供对导出值的访问。

```js
import * as ns from './store.js'
import initial, { page, turn } from './store.js'
const { page: copy, prefs } = ns
turn()
prefs.size++
console.log(page, ns.page, copy, initial, ns.prefs.size)
try { page = 100 } catch (e) { console.log(e.name) }
```

输出 `8 8 7 7 17`，然后 TypeError。每次读导入名 page 都经间接绑定去读导出端。读取 ns.page 同样观察当前值。解构 copy 在解构发生时只取一次数字。`export default page` 在该语句求值时计算表达式，形成独立的默认导出。把它改为 `export { page as default }`，默认名才直接指向原来的可变绑定，第四个读数会变成 8。

prefs 的解构也是取一次值，但值是对象引用，因此改内部属性可被另一边观察到。导入绑定不允许导入方替它重新赋值，这并没有冻结引用指向的对象。

<a id="c5-5"></a>

## C5.5 动态导入与复用

先修　[C5.4 求值与读取](#c5-4)　·　[C4.3 任务和微任务](04-execution-and-tasks.md#c4-3)

最后新建 `index.html`，从干净页面复现双栏。直接把下面内容放入模块脚本。

```js
const A = await import('./main.js?left')
A.mount(7)
const B = await import('./main.js?right')
B.mount(42)
const p = A.open()
const q = B.open()
const [aNotes, bNotes] = await Promise.all([p, q])
console.log(A === B, p === q, aNotes === bNotes)
console.log(A.read(), B.read(), A.next(), bNotes.read())
console.log((await A.open()) === aNotes)
```

入口 URL 不同，得到两份命名空间。两次动态导入各有自己的 Promise，等待的目标却是相同的 notes，最终得到相同命名空间。输出依次为 `false false true`、`42 42 43 43` 和 true。并发加载时，模块映射表可以记录正在进行的请求，后来的读取无需先等前者完成再决定是否复用。

两个 mount 都写入同一份 store。即使为 A、B 的界面各创建一个组件根，也不会把组件外的模块变量自动复制成两份。要在应用层解决，可以将可变状态放进每次调用都新建的工厂，并把状态显式交给批注。若必须保留现成的文件级单例，就要改变每一栏整张图的模块身份。

### 本章验收

按实际业务顺序记录，main 求值两次，api 一次，store 一次，notes 在第一次打开批注后求值一次，mount 调用两次。最后一次 A.open 没有重复求值。网络传输次数还受缓存、预加载和重定向影响，不能从上述执行次数直接得出。

---

[← C4 代码在何时、哪套环境里运行](04-execution-and-tasks.md)　·　[七篇目录](../README.md)　·　[C6 模块形成环时，谁先运行 →](06-module-graphs.md)
