# D1 先选执行边界，再决定需要哪些拦截

[七篇目录](../README.md)　/　D 篇　隔离方案及其实现原理　/　4 节

先给出四份需求。两栏页码要分开。旧插件坚持直接使用 window。第三方应用必须看不到宿主购买界面。排版计算不能阻塞主线程。这四件事能靠同一个开关解决吗？

选技术前先问**能不能改变应用取得依赖的方式，必须共享哪些对象，浏览器需要强制禁止什么**。

<a id="d1-1"></a>

## D1.1 合作式隔离

先修　[B5.5 形成验收总表](../02-isolation/05-resources-and-trust.md#b5-5)　·　[C1.3 来源和权限](../03-browser/01-browsing-context.md#c1-3)　·　[C8.4 树的边界](../03-browser/08-dom-tree.md#c8-4)

最便宜的一次隔离发生在创建状态的地方。比较下面两个模块形状。代码可以合在一个控制台环境测试。

```js
const shared = (() => {
  let page = 7
  return { read: () => page, turn: () => ++page }
})()
function createReader(start, report) {
  let page = start
  return {
    read: () => page,
    turn() { report(++page) }
  }
}
const first = shared, second = shared
first.turn()
console.log(second.read()) // 8
const a = createReader(7, n => console.log('A', n))
const b = createReader(42, n => console.log('B', n))
a.turn()
console.log(a.read(), b.read()) // 8 42
```

区别落在执行 `let page` 的次数。立即调用的函数只运行一次，两个名字指向同一对闭包。工厂每调用一次就生成新的变量环境。两份返回对象可以复用同一份模块和下载，私有状态仍然不同。

再把 report 换成能改宿主状态的任意对象。此时私有页码仍分开，权限却变大了。把参数限制为“只能报告本实例进度”的函数，让宿主在调用时复查实例和数值，可以收紧这条路径。应用仍能自行使用真实全局对象，这种方案依赖开发者配合。对自己维护的组件，这种配合往往比模拟完整浏览器便宜。

<a id="d1-2"></a>

## D1.2 独立页面

先修　[D1.1 合作式隔离](#d1-1)　·　[C1.4 共享资源](../03-browser/01-browsing-context.md#c1-4)

旧项目可能在模块顶层就缓存 document，第三方组件还会向 body 追加菜单。既然难以逐条改写访问，能否让浏览器直接给它一套页面环境？

把右栏页面作为 iframe 的 src。页面内部照常解析 HTML，拥有自己的窗口、查询根、CSS 规则树和布局视口。C1 的双窗口实验能解释为什么新文档中的原型也随之分开。现在把目标分成两类。

- 想减少同名变量和样式的意外冲突。同源 iframe 已经能给出独立初始环境，还能同步传入函数。持有 parent、宿主传入的对象或对方节点时，权限边界仍然很弱。
- 想限制不可信应用读取宿主。部署在独立且受控的来源，限制嵌入和可用能力，按需要施加 sandbox。宿主只通过受检消息提供明确业务动作。仍需检查可访问的接口、请求凭据、存储、导航、资源消耗和授权。

以一个来源固定、可以按协议和主机识别的阅读器页面为例，宿主侧只接收进度通知。以下为协议片段，frame 和 persist 由宿主提供，预期来源不从消息体读取。

```js
function connect(frame, expectedOrigin, persist) {
  const lifetime = new AbortController()
  window.addEventListener('message', event => {
    if (event.origin !== expectedOrigin || event.source !== frame.contentWindow) return
    const d = event.data
    if (d?.kind !== 'progress' || !Number.isSafeInteger(d.page)) return
    if (d.page < 1 || d.page > 10000) return
    persist(d.page)
  }, { signal: lifetime.signal })
  return () => lifetime.abort()
}
```

同一子窗口可能已经重新导航，真实协议还要绑定本次握手与当前资源，切换时注销。发送时指定准确的目标来源。若使用不透明来源的受限 iframe，不能凭字符串 null 识别可信应用。应重新设计通道建立和数据暴露范围。参见 [postMessage 的通信约束](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage)。

换来的代价是窗口边界。菜单即使 z-index 极大，也无法仅靠子页面的 CSS 画到 iframe 视口之外。让宿主代画菜单又会改变焦点管理和通信时序。

<a id="d1-3"></a>

## D1.3 独立计算

先修　[D1.2 独立页面](#d1-2)　·　[C12.3 网络与并发](../03-browser/12-navigation-and-io.md#c12-3)

考虑给十万字小说分页。计算本身很慢，渲染结果只能由页面显示。如果输入是纯文本、宽度和已测量的字形信息，可以把计算交出去，返回分页位置。

```js
// 独立空白页运行，页面的 CSP 需允许 blob Worker
const code = 'onmessage = e => postMessage([typeof document, e.data.byteLength])'
const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
const worker = new Worker(url)
worker.onmessage = event => {
  console.log(event.data)           // ["undefined", 8]
  worker.terminate()
  URL.revokeObjectURL(url)
}
const data = new ArrayBuffer(8)
worker.postMessage(data, [data])
console.log(data.byteLength)         // 0
```

普通消息中的可克隆对象会重建。这里通过转移列表移交缓冲区，发送端的原缓冲区随即脱离。Worker 拿到的是工作线程环境，无法直接查询页面上的按钮。若把依赖同步测量的 UI 框架整套搬进去，读取布局就得通过主线程回传或使用近似值。原本一个函数调用内完成的读写会被拆成消息往返。

独立计算、独立文档和限制权限是三种不同的能力。Worker 仍可能拥有网络与部分存储能力，同源 Worker 不自动成为不可信代码的授权边界。

<a id="d1-4"></a>

## D1.4 选型边界

先修　[D1.3 独立计算](#d1-3)　·　[C11.3 布局和绘制](../03-browser/11-css-layout-and-runtime.md#c11-3)

把选择写成可以复查的表。先排除不满足硬约束的技术，再比较成本。

| 方案 | 同步访问宿主对象 | DOM 与 CSS | 额外工作 |
| --- | --- | --- | --- |
| 工厂和参数 | 可以精确传入 | 按约定限定根 | 修改应用的状态创建与依赖取得方式 |
| 同页代理与代码处理 | 可以，须核对接收者 | 仍需单独处理 | 覆盖脚本入口、别名、动态节点与副作用 |
| 同源 iframe | 可直接访问 | 独立文档与视口 | 解决布局、历史、跨窗口对象和退出 |
| 独立来源并约束能力 | 通常走异步消息 | 独立文档与视口 | 明确信任、消息、授权和浮层方案 |
| Worker | 通常走消息 | 没有页面 DOM | 拆出纯计算或建立渲染协议 |

如果要求宿主保留原生 Vue 组件交互，插件可信却难以改动，下一章将尝试同页代理。若硬条件是第三方代码不能读宿主内容，同页名称改写、CSS 前缀和 Shadow DOM 都不足以单独证明这件事。先选权限边界，再谈界面兼容。

### 本章验收

对开头四份需求，首选候选依次是工厂私有状态、同页执行器或独立文档、独立来源加受限接口、Worker 计算。再给每个选择补一个否决条件。例如计算依赖逐字实时 DOM 测量时，先把测量留在窗口，单独迁移断行算法，比假设 Worker 里也有 document 更可靠。

---

[← C14 构建器和前端路由器改变了什么](../03-browser/14-bundlers-and-routers.md)　·　[七篇目录](../README.md)　·　[D2 从快照到 with 与 Proxy，怎样改变名字的去向 →](02-global-sandbox.md)
