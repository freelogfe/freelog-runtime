# C14 构建器和前端路由器改变了什么

[七篇目录](../README.md)　/　C 篇　浏览器和前端基础　/　4 节

项目使用 Vite，能否由此断定它在部署后一定需要原生 ESM 沙盒？阅读器使用 Vue Router，能否断定它一定会改变浏览器地址？

一个问题看最后交付给浏览器的文件，一个问题看实际传给路由器的历史实现。先把源码沿生产流程走一遍。

<a id="c14-1"></a>

## C14.1 打包与模块格式

先修　[C6.4 地址与发布](06-module-graphs.md#c6-4)　·　[C7.3 执行顺序](07-html-and-assets.md#c7-3)

开发时写的是语法，交付时还要决定谁加载依赖、谁保管模块状态、谁把启动函数交给宿主。相同的源代码可以有不同结果。

```js
// src/main.js
import { page } from './store.js'
export function mount(root) { root.textContent = String(page) }
export async function notes() { return (await import('./notes.js')).read() }
```

| 浏览器拿到的文件 | 模块表由谁持有 | 宿主如何取得 mount |
| --- | --- | --- |
| type=module，保留命名导出 | 原生模块加载器 | 导入命名空间后读 mount |
| 普通脚本，IIFE 或 UMD 分支写全局库名 | 闭包或包内运行时 | 检查实际挂到哪个全局属性 |
| 带分块加载器的普通脚本 | 构建器生成的模块工厂表、已执行缓存和已加载分块表 | 看入口包装，另查后续分块的注册机制 |

为什么要找表？以常见 Webpack 输出为例，分块里可能把若干“编号与工厂函数”推入运行时管理的队列。运行时接过它们，在第一次 require 某编号时建立 exports 缓存，后续读取复用。若两栏碰到同一个注册队列或复用整套运行时，即使入口变量分开，依赖仍可能相遇。具体产物还受版本、目标和优化选项影响。

再看地址。普通脚本加载器可能用 publicPath 拼接分块名。原生模块按引用者地址解析相对说明符。假如加载器把入口改成 Blob，原先由入口地址提供的信息就要另存。先找出哪一行代码产生了最终地址，才能判断该修改的环节。

<a id="c14-2"></a>

## C14.2 Vite 开发与构建

先修　[C14.1 打包与模块格式](#c14-1)　·　[C11.1 动态样式来源](11-css-layout-and-runtime.md#c11-1)

下面是一组能自己画请求图的最小文件。让 index.html 用 `<script type="module" src="/main.js"></script>` 载入它。使用 Vite 开发服务观察，再比较构建目录。

```js
// main.js
import './reader.css'
import { current } from './store.js'
document.querySelector('button').onclick = async () => {
  const notes = await import('./notes.js')
  console.log(current(), notes.read())
}

// store.js
export const current = () => 7

// notes.js
export { current as read } from './store.js'
```

HTML 需要有一个 button，reader.css 至少写一条可见规则。打开开发者工具的 Network 面板，保留日志，先加载再点击。开发期服务器可以按请求转换源码、重写裸包名、预构建依赖、提供热更新客户端。CSS 导入可能返回负责写入 style 的 JS。不要仅看扩展名，查看 Response。修改 CSS 后看看是文档重载还是节点被更新。

构建时，打包器从入口追可达依赖，移除不可观察代码，合并若干模块，再根据动态依赖、共享和配置拆分输出。上面的常量可能被内联。若你需要两个真实的运行期读操作，就把 store 改成可变状态，给用户一个能修改它的按钮。比较产物中是否还能找到共享文件、动态边和预加载辅助代码。生产 CSS 也可能被提取为独立文件。

有个特别容易漏的故障。HTML 把 main 当成“执行就行”的入口，构建器可能移除没人使用的导出。应用单独打开一切正常，宿主却拿不到 mount。检查打包入口签名、产物的 export 列表以及 HTML 入口标记，三者要一起对上。E7 用真实构建做这项核对。对照 [Vite 功能说明](https://vite.dev/guide/features.html)，版本差异以实际响应为准。

<a id="c14-3"></a>

## C14.3 前端路由的驱动器

先修　[C14.2 Vite 开发与构建](#c14-2)　·　[C12.1 导航和历史](12-navigation-and-io.md#c12-1)　·　[C13.1 创建与销毁根](13-vue-react.md#c13-1)

路由器先决定当前位置，匹配记录，将组件提交给界面，还要响应下一次导航。驱动这个流程的位置可以有不同来源。

```js
// Vue Router 的两种选择，均假定已有 routes
const publicHistory = createWebHistory('/books/')
const privateHistory = createMemoryHistory()
const router = createRouter({ history: privateHistory, routes })
await router.push('/chapter/7')

// React Router 数据路由器
const plugin = createMemoryRouter(routesForReact, {
  initialEntries: ['/chapter/7', '/chapter/8'], initialIndex: 1
})
```

两段代码属于不同项目。浏览器模式以地址和会话历史为准。哈希模式把片段解释成路由，切换仍可能产生真实历史项。内存模式由当前路由器维护位置与索引，初始化也要有明确的第一项。对照 [React Router 内存路由接口](https://reactrouter.com/api/data-routers/createMemoryRouter)。

画出初始化时刻很重要。若模块顶层先创建一个 router 并保存，后续 mount 得到的只是已创建的对象。再传入另一个 window 或改变全局属性，已经读取的初始地址、注册在原窗口的监听、保存在闭包里的引用不一定随之改变。把路由器放入每次实例创建的函数内，再比较双开时的当前位置和退订数量。

<a id="c14-4"></a>

## C14.4 导航与异步提交

先修　[C14.3 前端路由的驱动器](#c14-3)

一次“从第 7 页去第 8 页”可能先发生意图，再经过退出检查、异步数据、重定向和确认，最后才把内容提交。不同驱动器和导航来源会改变这些步骤的相对位置。

```text
程序请求    7 ──→ 检查能否离开 ──→ 数据就绪 ──→ 确认位置 ──→ 视图更新
浏览器后退  8 ──→ 历史先到 7 ──→ 路由器得知 ──→ 守卫拒绝 ──→ 尝试恢复
```

这是两种可能的流程，具体顺序取决于路由器版本与策略。[Vue Router 导航守卫](https://router.vuejs.org/guide/advanced/navigation-guards.html)可以返回拒绝、重定向，或等待异步结果。React 数据路由的 loader、重定向和阻塞机制应按各自生命周期核对，不应把一种框架的回调名硬套给另一种。

在日志中同时记录真实 URL、驱动器位置、框架当前路由和页面标记。给两个导航不同的延迟，先发 8 再发 9，让 9 先返回。只数请求无法说明哪个结果被显示。若模块级路由器还保留旧订阅，重挂后一次返回甚至可能引发两次视图提交。

### 本章验收

画一张开发请求图和一张生产执行图。找出谁持有 page，谁创建样式节点，谁决定懒加载地址，哪个函数第一次读取位置。把“Vite + Vue”换成能验证的描述，例如“浏览器收到普通脚本，分块由包内加载器取得，路由实例在工厂内创建，应用选择内存历史”。有这四个事实才足以选择下一篇的隔离方案。

---

[← C13 Vue 和 React 如何使用浏览器提供的能力](13-vue-react.md)　·　[七篇目录](../README.md)　·　[D1 先选执行边界，再决定需要哪些拦截 →](../04-techniques/01-realm-or-cooperation.md)
