# F5 qiankun 如何保留原生模块又分开应用状态

[七篇目录](../README.md)　/　F 篇　qiankun 3 的设计与实现原理　/　5 节

若把经典脚本里的 `++page` 直接搬到 Vite 模块，两栏还会得到 8 和 43 吗？另一个问题也很实在。两栏第一次打开“批注”，模块顶层的计数器会各从 0 开始吗？这两个问题分别由**名字绑定**和**模块身份**决定，两层必须独立验证。

<a id="f5-1"></a>

## F5.1 接管模块

先修　[F4.1 全局视图、执行环境和代理各做什么](04-classic.md#f4-1)　·　[E4.4 交付生命周期](../05-build/04-script-runners.md#e4-4)　·　[F4.2 生成脚本](04-classic.md#f4-2)

浏览器看到 `<script type="module" src="./m.js" entry>`，原本会自己去取 m.js。若让这件事自然发生，随后框架再执行改写版，用户可能看到两次初始化，其中一次直接作用在宿主上。

开启沙盒后，qiankun 3.1.0 先把外链节点接到一个没有浏览上下文的文档。浏览器会把节点标成已经启动，又因脚本执行被禁用而提前结束。框架再把同一个节点领回原文档，真实 src 仍可供诊断。节点身份也被记进弱集合，避免框架重复处理。内联模块则先取走正文再清空节点。

HTML 中的模块登记为文档任务。每个实例有自己的引擎，按加载凭据准备运行时模块，向业务模块提供本栏视图、地址解析、动态导入和标志订阅。框架为应用的 JS 文件生成新的执行地址，最终用原生 `import()` 进入。浏览器仍负责链接、求值和返回命名空间，框架从导出中取得生命周期。原始 URL 继续用于找依赖、定位资源和标记源码。

<a id="f5-2"></a>

## F5.2 名字策略

先修　[F5.1 接管模块](#f5-1)　·　[D3.4 时序风险](../04-techniques/03-esm-bindings.md#d3-4)

还用 A、B 两个空容器，在新测试页的宿主模块运行。m、s、p 分别表示入口、阅读状态和批注。让同一函数连续读显式成员、普通裸名和特殊开关。

```js
import { loadMicroApp } from 'qiankun'

window.page = 90
const files = {
  '/r/': '<head></head><script type="module" src="./m.js" entry></script>',
  '/r/m.js': `
    import { next } from './s.js'
    window.next = next
    window.notes = () => import('./p.js')
    window.peek = () => [window.page, page, __NOTES__]
    export async function bootstrap() {}
    export async function mount() {}
    export async function unmount() {}
  `,
  '/r/s.js': `
    window.page = window.initial
    export const next = () => ++window.page
    export const read = () => window.page
  `,
  '/r/p.js': `
    export { read } from './s.js'
    export let count = 0
    export function add() { return ++count }
  `
}
async function open(id, initial) {
  let v
  const h = loadMicroApp(
    { name: 'reader', entry: new URL('/r/', location.href).href,
      container: document.getElementById(id) },
    {
      sandbox: { globals: { initial } },
      fetch: async u => new Response(files[new URL(u).pathname])
    },
    { beforeMount: async (_, global) => { v = global } }
  )
  await h.mountPromise
  return { h, v }
}
const A = await open('A', 7)
const B = await open('B', 42)
A.v.next()
A.v.__NOTES__ = true
console.log(...A.v.peek(), ...B.v.peek())
const p = await A.v.notes()
p.add()
console.log(p === await A.v.notes(), p.read(), p.count)
console.log(p === await B.v.notes(), (await B.v.notes()).count)
```

Chrome 159 中第一行是 `8 90 true 42 90 undefined`。拆开 A 对应的前三项。

| 表达式 | 为这一处生成的环境 | 为什么是这个值 |
| --- | --- | --- |
| window.page | 模块初始化时由视图解构出局部常量 window | 固定的是代理引用。每次调用 peek 仍要向它读取 page，所以是 8 |
| page | 这个自定义名字既不在浏览器候选集中，也没由宿主显式注入 | 模块向外找到宿主的 page，读出 90。若去掉宿主定义，这里会抛 ReferenceError |
| `__NOTES__` | 生成局部 let，并登记从本实例视图重新取值的函数 | 入口已求值完，A 写入开关时通知订阅者，于是读出 true。B 没有收到这次通知 |

现在能回答开头的问题。把两栏的 next 都改成 `++page`，在当前条件下 A、B 会依次把**宿主**的可写属性改成 91 和 92。模块严格模式能拒绝给无法解析的名字赋值，这里恰好能解析成功。

再推三个容易忽略的结果。

1. 宿主若把 page 放进 globals，普通候选会成为初始化时解构的 const。读取有了本地值，`++page` 却试图重新赋值给常量。保存一个函数也类似，后面替换视图属性，不会改掉模块早先拿到的函数引用。
2. 模块若自己声明 `const window = fake`，再注入同名声明会发生早期语法错误。框架会先排除导入别名，再对可疑的顶层重名做探测并缩减注入集合。innerWidth 等需要随时反映布局的值默认不按常量注入。
3. 在循环依赖中，函数声明可先于模块正文被另一个模块调用。它此时若要读新注入的 `const window`，可能撞上尚未初始化的绑定。浏览器仍执行原生规则，但程序多了一个有初始化时刻的局部名字。

<a id="f5-3"></a>

## F5.3 建图和发布

先修　[F5.2 名字策略](#f5-2)　·　[D4.5 清理与兼容](../04-techniques/04-esm-linker.md#d4-5)

后两行输出 `true 8 1` 和 `false 0`。先画出 A 的执行地址，aM 等是每次创建的 Blob URL 的简写。

```text
A   aM → aS      点击 aM → aP → aS
B   bM → bS      点击 bM → bP → bS
```

先发布没有依赖的 S，再把 M 的静态导入改指本栏的 S。点批注时才根据原始 m.js 地址解析 ./p.js，继续复用本栏的记录表。因此 P 转导出的 read 回到了同一个 S。两次点 A 得到同一个命名空间，也保留第一次写入的 count。即使网络层复用了 P 的响应字节，B 仍用新地址求值。

若给 S 加一个静态依赖 N，N 又导入 S，就无法先给双方都生成最终地址。先在 N 中留下本实例专用的合成名字，制作 aN，再让 S 直连 aN，制作 aS。最后注册“合成名字 → aS”。这样两条边都保留。静态带类型导入也使用映射，目标为原资源 URL，浏览器按原属性加载。它没有普通 JS 那样的专属 Blob 身份。

[3.0 发布说明](https://www.qiankunjs.com/zh-CN/blog/qiankun-3.0)把动态追加多份 import map 列为兼容前提。本地 3.1.0 的发布流程只在待发布图含环或需静态类型映射时调用这项探测。因而首屏成功，点击引入环的分块后才失败，是有可能的。关闭 sandbox 会放弃这套隔离处理。

探测在单独文档中先追加一份映射并导入模块，再追加第二份并核对执行标记。无法完成这两轮导入可报 `esm-unsupported`，探测环境受到策略阻止或超时则需检查 `esm-capability-check-failed`。Firefox 的版本也要区分，[Firefox 162 发布记录](https://developer.mozilla.org/en-US/docs/Mozilla/Firefox/Releases/162)已列出多映射合并支持。本文实测的是 Chrome 159，目标浏览器仍需在实际 CSP 下跑带环用例。

<a id="f5-4"></a>

## F5.4 开发与生产

先修　[F5.3 建图和发布](#f5-3)　·　[C14.2 Vite 开发与构建](../03-browser/14-bundlers-and-routers.md#c14-2)

开发服务器经常再给模块加上 `/@vite/client` 依赖。若直接运行完整客户端，会启动另一套热更新连接和模块替换流程。框架提供替身，保留插入和删除样式的操作，让开发态的 CSS 继续通过文档视图进入应用。热更新上下文的关键操作为空，修改后需要重载。看到样式正常不能推断 HMR 正常。

一次实际 Vite 生产构建的阅读器入口是 `/reader/assets/index-BZUHvYI8.js`，它先从 `./index-CaKhLnoB.js` 静态导入，再按生命周期的名字导出。真正的 Vue 实现位于后者，点击批注才请求同目录的 `notes-CZUvqV7z.js`。第一条边来自静态 import，第二条来自动态 import。若入口写成 `export { mount } from './main.js'`，也必须为这个转导出建立静态边。

生产 CSS 还可能由独立 link 和预加载逻辑引入。构建时的 base 决定产物里已经写死的公共前缀，模块内重建的 `import.meta.url` 负责恢复原文件基准。框架无法靠替换模块 URL 自动纠正一条错误的绝对 CSS 地址。

<a id="f5-5"></a>

## F5.5 释放与边界

先修　[F5.4 开发与生产](#f5-4)

接着运行。故意留住 p，看清它能否继续使用。

```js
await A.h.unmount()
await A.h.unload()
console.log(p.add())
try { p.read() } catch (e) { console.log(e.name) }
const fresh = await open('A', 7)
console.log((await fresh.v.notes()).count)
await fresh.h.unmount()
await fresh.h.unload()
await B.h.unmount()
await B.h.unload()
```

结果是 `2`、`TypeError`、`0`。暂时卸载期间，实例留在缓存里时图仍可复用。完整释放会注销实例、清订阅、释放映射登记并撤销 Blob 地址。浏览器已经合并的 import map 没有对应的逐条撤销操作，同名重复登记也不能用来覆盖旧目标，新实例要有全新的名字。

p.add 只修改旧模块内部的 count，宿主手上仍有 p 就能继续调用。p.read 要经过已经撤销的 window 代理，因而失败。重新打开的 A 生成了另一张图，计数器从 0 起步。

### 本章验收

给真实产物标上实例前缀。A 的薄入口必须指向 A 的实现分块，A 的实现点击后必须进入 A 的批注分块。B 的两条边都要重新连接。可用 `p === await A.v.notes()` 为真、与 B 比较为假来核对模块身份。再用 `A.v.peek()` 的前两项 8 和 90 核对名字解析。即使模块身份完全分开，裸名仍可能指向宿主。

---

[← F4 qiankun 如何实现经典脚本沙盒](04-classic.md)　·　[七篇目录](../README.md)　·　[F6 qiankun 的文档视图到底改变了什么 →](06-dom.md)
