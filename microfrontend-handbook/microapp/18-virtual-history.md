# 18 让已有插件继续调用浏览器路由，MicroApp 要接住哪些操作

[先手写虚拟历史](../foundations/deep/virtual-history.md) · [上一专题 · 五种路由模式](17-routing.md) · [qiankun 3 的接入点](../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3) · [最终对照](../framework-comparison/16-virtual-history.md)

插件作者已经写了 `createWebHistory()` 或 `createBrowserHistory()`。阅读器的分享面板从“更多”走到“海报”。这时用户点面板的返回，插件自己的未保存提示弹出。用户拒绝，海报应该还在。与此同时，浏览器前进按钮原来能去的下一本书仍要能去。

上一课让作者换用内存路由。这次增加一个约束，**保留现有路由器和调用代码。运行时能否把路由器读写的环境换掉？**

先给出可以验证的边界。对于通过可接管的 History 接口写入、从一致的 Location 读取、按本实例事件恢复的插件，可以在业务脚本执行前提供一套局部环境。对于依赖原生文档导航、真实 Location 属性、已有宿主引用的程序，只换一层 Proxy 不能承诺透明兼容。本地 `pure` 没有独立的历史游标。下面用三个入口和 23 组补充实验解释为什么。

## 1. 让旧路由库自己说出它需要的浏览器

先盖住框架源码，沿程序运行一次。设宿主有 H1、H2，当前已从 H2 退回 H1。插件打开列表 L，进入海报 P。插件独立返回至少要维持两条事实。

```text
浏览器    [H1]  H2        前进仍能去 H2
插件        L  [P]        调用插件 back 只去 L
```

只代理 `pushState` 跳过宿主写入，看上去第一条成立。现在用户点“面板返回”，由谁告诉应用上一个条目的路径、key、滚动位置和业务状态？如果只能读到 P，根本没有足够的信息回到 L。

### 一次普通的 Vue 跳转为什么会写两次

本轮 Markdown 案例使用 Vue Router 4.2.4。先看 [useHistoryStateNavigation](https://github.com/vuejs/router/blob/v4.2.4/packages/router/src/history/html5.ts)。以下保留关键状态，略去滚动字段等细节。

```text
初始    L   { current: '/list', position: 0, back: null, forward: null }
第一写  L   { current: '/list', position: 0, back: null, forward: '/poster' }
第二写  P   { current: '/poster', position: 1, back: '/list', forward: null }
```

1. 第一写为 replace，更新将离开的条目，地址可以完全没变。
2. 第二写为 push，产生下一项。路由库随后自行确认导航、提交视图。
3. 之后收到 popstate，库从 location 解析目标，再读取事件的 `state.position`，用新旧位置差推算方向和距离。

如果只按 URL 去重，第一写消失。若每次 push 都主动补发 popstate，路由库还在提交时就又接到一次遍历。若只发事件却没改 location，目标路径仍是旧页。插件接入测试要记录两次写、一次视图确认以及零次额外 POP。

### React 的回退为什么依赖 key

小说样例的 [React Router 5 入口](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/router/index.tsx#L36-L44)使用 [history 4.10.1 的 createBrowserHistory](https://github.com/remix-run/history/blob/v4.10.1/modules/createBrowserHistory.js)。它保存一个 globalHistory 引用，在每次 push 时将 `{key, state}` 交给浏览器，同时在内部维护 allKeys。用户遍历到旧页时，它从事件 state 取回 key。如果确认失败，revertPop 用两个 key 在 allKeys 中的位置计算反向的 go。

给两个 URL 相同的条目分别写入 `{key:'a'}` 和 `{key:'b'}`，它们是两个导航位置。若虚拟层把 key 丢掉，拒绝一次返回时路由器就可能算错要补偿几步。**运行时管理条目的身份，不把路由库载荷改造成自己的结构。** 自己的序号、来源和挂载代次，另存在内部条目上。

### 从这两套库反推出最小契约

| 入口 | 插件可以观察到什么 | 运行时要满足什么 |
| --- | --- | --- |
| 第一次读 location 与 history.state | 启动路径、是否已有状态 | 入口执行前确定本实例初始业务页，不能把资源目录自动当成首屏 |
| `pushState`、`replaceState` | 返回后同步读取的 URL、state、length | 原子地替换或追加。push 截断本实例的前进分支。两者不为本次调用合成 POP |
| `back`、`forward`、`go(n)` | 稍后收到的遍历通知 | 一个任务内先移动局部游标、发布位置和状态，再通知这个实例。越界不能借用宿主历史 |
| `event.state` 与 `history.state` | 同一目标的业务字段 | 保存对象、数组和可序列化原始值。`false`、`0`、空串不能一律变 null |
| `location.hash` | 改片段后的 URL 与通知 | 与 pushState 写含片段 URL 分开处理，检查重复赋值、hashchange、旧新 URL 和事件顺序 |
| 监听与卸载 | 每次订阅收到几次回调 | 保持回调、capture、once、signal、移除和实例身份。宿主遍历不能冒充局部遍历 |

## 2. 先写一台只会演示“拒绝后退”的机器

这段练习独立运行，保留两次局部遍历的先后关系。把任务放进数组，便于一行一行手动推进。只支持整数、同源路径和普通可克隆 state，不实现真实 Window、浏览器对象品牌、原生队列或完整的 Location。

```js
function localSession(start, report) {
  let rows = [{ href: new URL(start).href, data: null }]
  let index = 0
  let alive = true
  const jobs = []
  const location = {
    get href() { return rows[index].href },
    get pathname() { return new URL(this.href).pathname }
  }

  function write(replace, data, path) {
    if (!alive) return
    const old = new URL(location.href)
    const url = path == null || path === '' ? old : new URL(path, old)
    if (url.origin !== old.origin) throw new DOMException('不同源', 'SecurityError')
    const item = { href: url.href, data: structuredClone(data) }
    if (replace) rows[index] = item
    else {
      rows.splice(index + 1, rows.length, item)
      index++
    }
  }

  function go(delta) {
    if (!alive || !Number.isInteger(delta) || delta === 0) return
    jobs.push(() => {
      const target = index + delta
      if (!alive || target < 0 || target >= rows.length) return
      index = target
      report({ state: rows[index].data })
    })
  }
  const history = {
    get state() { return rows[index].data },
    get length() { return rows.length },
    pushState: (data, title, path) => write(false, data, path),
    replaceState: (data, title, path) => write(true, data, path),
    back: () => go(-1),
    forward: () => go(1),
    go
  }
  return {
    history, location,
    runOne: () => jobs.shift()?.(),
    dispose() { alive = false; jobs.length = 0 }
  }
}
```

把下面一段接在同一个脚本里。现在由一个极小的监听函数模拟“第一次退到列表时拒绝，再沿原分支恢复”。真实项目由 Vue Router 或 history 自己做判断。

```js
const log = []
const app = localSession('https://plugin.example/list', event => {
  const fromEntry = app.history.state
  log.push([app.location.pathname, event.state.position, fromEntry.position])
  if (event.state.position === 0) app.history.go(1)
})
const h = app.history
h.replaceState({ position: 0, forward: '/poster' }, '', '/list')
h.pushState({ position: 1 }, '', '/poster')
h.back()
console.log(app.location.pathname, log.length)     // /poster 0
app.runOne()
console.log(app.location.pathname, h.length)       // /list 2
app.runOne()
console.log(app.location.pathname, h.length)       // /poster 2
console.log(log)                                   // [['/list', 0, 0], ['/poster', 1, 1]]
h.back()
app.dispose()
app.runOne()
console.log(log.length)                            // 2
```

为什么保留中间的 `/list`？在已有的浏览器路由器里，**POP 是先发生了遍历，路由器随后才有机会拒绝。** 如果外层先替业务挡掉事件，路由器就没有输入来运行自己的守卫。若拒绝时外层又帮忙补偿一次，库自己也 go 一次，游标就会多走。

这个模型故意用手动任务、把 go(0) 设成空操作，且没有对 state 的每次恢复重新反序列化。原生 go(0) 涉及刷新。真正的运行时需明确插件重载契约、保证写入失败不破坏原条目，并按 [HTML 的 History 定义](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-history-interface)检查克隆、异常和对象可见性。`structuredClone` 只近似演示，不能等同浏览器的存储序列化算法。

## 3. 回到 MicroApp，从现有实现中找出缺的四个部件

### 第一处，pure 已经挡住写入，状态去了哪里

打开 [createMicroHistory](../../packages/micro-app2/src/sandbox/router/history.ts#L53-L100)。先用笔跟 `pushState({n:7}, '', '/notes/7')` 的参数。

1. 程序按子应用当前位置解析路径。
2. pure 跳过 navigateWithNativeEvent，连同传入的 setMicroState 调用一起跳过。
3. 路径变化，仍会执行 updateMicroLocation。此时传给它的是路径和位置对象，刚才的 `{n:7}` 没有作为新的局部条目保存。
4. with 的 history.state 读取 [getMicroState](../../packages/micro-app2/src/sandbox/router/core.ts#L68-L73)，数据源在宿主条目里。iframe 的 [更新时间点](../../packages/micro-app2/src/sandbox/router/location.ts#L346-L366)也把该读取结果交给保留的子窗口 replaceState。测试中都能看到新路径，却读不到 n。

再看这段逻辑如何处理同址替换。若 targetFullPath 与当前位置一样，它甚至不会进入那条位置更新分支。要兼容 Vue 先替换旧项再 push 的写法，必须把“提交状态”和“路径变了才执行的后续处理”分开。

### 第二处，遍历方法与 length 仍依赖真实浏览器

with 的 Proxy 为 push、replace 和 state 特判，其余键走宿主 history。iframe 的 [patchRouter](../../packages/micro-app2/src/sandbox/iframe/router.ts#L19-L48)把方法写到子 history，go 调到 rawHistory，未在这里覆盖的 back 和 forward 仍属于浏览器。scrollRestoration 也被转给宿主。

本轮给宿主从 H1 推到 H2，插件没有动，三种脚本读取的 length 均从 2 增至 3。插件再调用 pure push 进入笔记页，length 仍为 3。现有数字能说明浏览器里有多少项，无法推出插件自己走了几步。

### 第三处，宿主遍历还会被转成插件 POP

[with.start](../../packages/micro-app2/src/sandbox/with/index.ts#L140-L152) 与 [iframe.start](../../packages/micro-app2/src/sandbox/iframe/index.ts#L168-L188)都会注册 [addHistoryListener](../../packages/micro-app2/src/sandbox/router/event.ts#L40-L87)。pure 仍可能通过两个过滤条件。延迟任务即使没有查到目标路径，[事件分发](../../packages/micro-app2/src/sandbox/router/event.ts#L102-L123)也会继续。

在本轮 pure 测试中，宿主从 H2 退回 H1，插件停在 `/alpha/` 却收到一条 state 为 null 的合成 popstate。等插件进入 `/notes/7`，宿主前进到 H2，又收到一条合成事件。Vue 的 WebHistory 在缺状态时可能主动 replace。插件还可能把每次 POP 都当成需要重新加载数据的时机。

建议局部会话不登记这条宿主转发链路。宿主要通知面板“作品切换了”，传递有业务含义的上下文。插件是否重置内部导航由具体规则决定。

### 第四处，还有一条导航 API

[router.push / replace](../../packages/micro-app2/src/sandbox/router/api.ts#L103-L124)与脚本直接调 history 是两条路径。在 pure 下，此处仍可能更新局部地址并派发事件。继续往下，[router.go / back / forward](../../packages/micro-app2/src/sandbox/router/api.ts#L176-L181)没有应用名参数，直接使用宿主历史。Freelog 的 [freelogApp.router](../../packages/freelog-runtime-core/src/structure/freelogApp.ts#L77-L86)又暴露了这个对象。

因此同一插件的窗口 API、框架 API、平台 SDK 三个入口都需要明确归属。对插件发放绑定实例的接口，局部遍历默认交给本人。打开另一本书通过明确的主题导航请求，避免把一条没有上下文的 go(-1) 猜成插件或主题指令。

## 4. 同一份脚本，为什么替换 window.history 有时只成功一半

路由库初始化时通常会保存对象引用，甚至在模块顶层就保存。我们把操作推迟到 mount，在测试页定义一个带新 getter 的 history 属性，然后同时问三处。

```js
// 只在一次性子应用探针中运行，运行后丢弃整个页面。
const savedHistory = history
const testHistory = { length: 12, state: { n: 100 } }
const ok = Reflect.defineProperty(window, 'history', {
  configurable: true,
  get: () => testHistory
})
console.log(ok, history === testHistory,
  window.history === testHistory, savedHistory === testHistory)
```

| 入口 | 成功定义 | 随后裸 history 命中新对象 | 随后 window.history 命中新对象 | 已保存的引用跟随改变 |
| --- | --- | --- | --- | --- |
| with 经典 | 是 | 否 | 是 | 否 |
| iframe 经典 | 是 | 是 | 是 | 否 |
| iframe 原生 ESM | 是 | 是 | 是 | 否 |

在这个探针里，`document.defaultView.history` 三组也都读到新对象。请再读一次 with 那一行。**同一份入口内，两个 history 名字已经分叉。**

- [bindScope](../../packages/micro-app2/src/source/scripts.ts#L670-L685) 给 with 的内部函数传入一组 [缓存形参](../../packages/micro-app2/src/constants.ts#L67-L68)，其中就有 history 和 location。函数体以及在其中创建的闭包，裸 history 先找形参。换外面的 getter 不能重写这次传参。
- iframe 经典入口的形参是 window、self、global、location。没有 history 形参，此次裸读继续向子窗口查。已保存的引用同样留在旧对象上。
- iframe 原生模块通过 [type=module 的浏览器加载分支](../../packages/micro-app2/src/source/scripts.ts#L613-L645)运行，没有这层经典包装。它会在自己的环境里解析全局名字。

**实施顺序由此确定。** 在脚本第一次求值以前完成安装，保持对象身份稳定。不能等 Vue app.use、React 组件 mount 或应用 mounted 以后才换。动态分块若在另一个环境先行求值，还要追到它第一次获取历史对象的位置。提前安装可以解决引用捕获的时序问题，但下一节会看到原生 Location 的限制。

## 5. 同一行 location.hash，怎样悄悄删除了宿主的前进目标

这是最值得先自己复做的一组。宿主初始 H1，挂载一个 pure 插件，宿主进入 H2，再退回 H1。插件独立修改一个片段，最后从宿主发起 forward。每个格子都是一张新测试页，只改变操作入口。

```js
// 每次只选一行
location.hash = 'panel'
globalThis.location.hash = 'panel'
document.location.hash = 'panel'
```

| 写法 | with 经典 | iframe 经典 | iframe 原生 ESM |
| --- | --- | --- | --- |
| 裸 location | 代理更新，能前进 | 代理更新，能前进 | 原生子导航，丢失 H2 |
| globalThis.location | 代理更新，能前进 | 原生子导航，丢失 H2 | 原生子导航，丢失 H2 |
| document.location | 宿主出现 #panel，丢失 H2 | 原生子导航，丢失 H2 | 原生子导航，丢失 H2 |

### 先看读取，再解释写入

实验宿主和资源服务均在回环地址，使用不同端口。隐藏 iframe 的实际文档与宿主同源。子入口来自资源端。首屏观察如下。

| 观察项 | with 经典 | iframe 经典 | iframe 原生 ESM |
| --- | --- | --- | --- |
| `location` 与 `window.location` 同一对象 | 是 | 是 | 是 |
| `location` 的来源与路径 | 资源端 /alpha/ | 资源端 /alpha/ | 宿主端 /alpha/ |
| `document.location` | 宿主 H1 | 宿主端 /alpha/ | 宿主端 /alpha/ |
| `document.URL` | 宿主 H1 | 资源端 /alpha/ | 资源端 /alpha/ |
| `globalThis === window` | 是 | 否 | 是 |
| `Reflect.defineProperty(window, 'location', 新值描述符)` | false | false | false |

为什么 with 的 document 走到宿主？[代理文档的 get](../../packages/micro-app2/src/sandbox/with/document.ts#L222-L236)给 defaultView 等键单独处理，location 仍可从真实文档取到。与此同时，[with 的窗口属性](../../packages/micro-app2/src/sandbox/with/index.ts#L539-L562)把自己的 location 建为不可配置的访问器。这个定义的 setter 会写到宿主。对 `window.location = value` 还需看更早的一层，[location 位于 rawWindowScopeKeyList](../../packages/micro-app2/src/sandbox/adapter.ts#L27-L36)，因此 [Proxy 的 set](../../packages/micro-app2/src/sandbox/with/window.ts#L104-L107)直接把赋值转给宿主。`window.location.hash = value` 则先读位置对象，再写它的 hash。这里只实测了片段赋值，整对象赋值是源码分支分析。

为什么 iframe 经典的 globalThis 看起来像另一个窗口？看前一节的四个形参，其中没有 globalThis。本次裸 globalThis 在真实子窗口环境求值。经典脚本中的 window 则是 [proxyWindow](../../packages/micro-app2/src/sandbox/iframe/window.ts#L153-L191)，读取 location 会走特殊分支。[iframe 文档补丁](../../packages/micro-app2/src/sandbox/iframe/document.ts#L251-L269)还能给 URL 和 documentURI 提供代理读数。于是同一页面可以同时看到代理地址和原生地址。

原生 ESM 中，裸名和 window 都可能落在真实子窗口。浏览器 [Location 接口](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-location-interface)的相关成员有 [LegacyUnforgeable](https://webidl.spec.whatwg.org/#LegacyUnforgeable) 约束。这个子窗口上 location 为不可配置属性，原生 location.assign 是不可配置、不可写的自有属性。在测试中，history 的 getter 可以重定义，location 不能。with 里相似的失败来自 MicroApp 自己定义的属性。**相同结果不意味着同一层原因。**

### 再看真实的历史记录

```text
操作前                     顶层 [H1] H2
代理只在插件内改 hash       顶层 [H1] H2       按前进 → H2
原生 iframe 改 hash        顶层  H1 [H1]      按前进 → 仍是 H1
直接改宿主文档 hash         顶层  H1 [H1#panel] 按前进 → 仍是 H1#panel
```

第二行和第三行的顶层地址在按前进前看起来一样。所有行在子操作前后 length 都没有增加。在原生 iframe 那一行，新增子文档历史步骤正好截断了原本的前进分支。调试协议返回两个相同的顶层 URL，子窗口自己收到浏览器派发的 popstate 与 hashchange。插件此时读到 `/alpha/#panel`，框架 `router.current` 仍为 `/alpha/`。

对照经典代理路径，[hash setter](../../packages/micro-app2/src/sandbox/router/location.ts#L283-L304)在 pure 下不推宿主历史，仍执行子位置更新和合成通知。两类事件在这份测试里 isTrusted 不同，但实用的判定依据是**哪个对象被命中、谁移动了游标、前进还能到哪里**。不能只用 isTrusted 判断业务语义。

## 6. 两种沙盒可以怎样接，哪些做法仍有缺口

下面是设计提案，当前 dev 分支没有这些选项。保持公开主题的 native 或其他既有策略，给需要局部历史的插件单独创建会话。

```mermaid
flowchart TB
  H["主题与宿主的真实历史"] --> HT["原有主题路由监听"]
  A["实例 A 的 Vue 或 React 路由库"] --> W["with 窗口或 iframe 受控入口"]
  W --> S["A 的私有条目与游标"]
  S --> V["A 的 Location 与 History 视图"]
  S --> E["只在 A 内派发遍历通知"]
  E --> A
  V -. "iframe 可选，同源绝对地址" .-> M["替换子文档当前项用于镜像"]
  B["实例 B"] --> T["B 的独立会话"]
  A -. "明确请求公开导航" .-> H
```

### 先用现有 loader 验证，不必先改框架

主对照走了一条适合试验的近路。运行时给指定插件配置 `plugins.modules[panel]` 下的 loader。[usePlugins 与 processCode](../../packages/micro-app2/src/source/scripts.ts#L711-L729)先处理全局项，再处理匹配应用名的项。loader 为命中的经典脚本再包一层函数。沿着调用现场读，结构如下。

```text
MicroApp 先建立自己的脚本执行环境
    ↓ 进入 loader 生成的内层包装
从 window.microApp.getData() 获取该代 wrap57
    ↓ wrap57(window) 返回本次挂载稳定的窗口视图
把 window、self、globalThis、history、location、document 和事件方法作为近层绑定
    ↓ 原有 bundle 在这些绑定内求值
路由库第一次捕获的是本实例的对象
```

看起来有两层 window，其实是两个任务。外层保证脚本仍能取得当前 MicroApp 的数据、生命周期和资源上下文。内层让旧路由库提早捕获局部接口。动态分块也要跟踪[动态脚本执行链](../../packages/micro-app2/src/source/scripts.ts#L547-L589)，并验证每个新脚本复用该代会话。不能把会话对象本身焊死在可能跨挂载沿用的编译结果里。主实验用 Markdown 插件已有构建产物检验这一点，见[入口与分块证据](../framework-comparison/17-virtual-history-lab.md)。

额外函数包装会影响顶层声明、this、arguments 和自由变量解析。即使插件源码一行未改，也已经改变了执行环境。代码若要求保留原生模块语法，不能把带静态 import 的文本直接放入这里的函数体。

### with 的接线顺序

1. 在 [with 构造阶段](../../packages/micro-app2/src/sandbox/with/index.ts#L105-L118)创建稳定的会话对象。为局部插件选择新的实现，在 [patchRouter](../../packages/micro-app2/src/sandbox/with/index.ts#L539-L562)第一次定义属性时改 getter、setter，同时收回该实例写 location 时直接转交宿主的分支。把初始路径、作用域与 URL 解析基准一起传入。
2. 核对缓存形参、window、self、globalThis、document.defaultView。补上 document.location、URL、documentURI 的一致性。注意 document.location 可以来自宿主文档，不能直接替整份共享文档改属性。
3. 接管当前 [窗口事件目标选择](../../packages/micro-app2/src/sandbox/with/window.ts#L227-L263)。仅对局部导航隔离 popstate 和 hashchange，保留其他事件现有行为。还要覆盖 onpopstate、onhashchange，避免属性处理器漏调或重复。
4. 在 start 时跳过普通宿主恢复订阅。导航会话独立维护公开给本实例的当前值。宿主自己变化不发插件 POP。

这里有一个容易低估的细节。with 给业务函数的裸 `location` 是形参。`location.href = '/a'` 可以由传入对象的 setter 接住，`location = '/a'` 却可能只是给形参重新赋值。若要求后者也等同浏览器的导航赋值，需要重新设计绑定或做能区分作用域的源代码转换。普通字符串替换会误伤局部变量、属性名和对象字面量。

### iframe 有两条可选路线

**路线 A，提前提供稳定的 History，必要时把当前条目镜像到真实子文档。** [iframe 初始化](../../packages/micro-app2/src/sandbox/iframe/index.ts#L94-L111)在执行脚本前已经有创建补丁的位置。即使模块直接读原生 location，也能通过子文档内一次同源 replace 看到当前路径。局部条目仍由实例自己持有，不能为了镜像调用原生 push。

为了验证这一点，`iframe-mirror` 和 `esm-mirror` 做了一次底层探针。使用引擎在 [重写之前保存的替换方法](../../packages/micro-app2/src/sandbox/iframe/router.ts#L30-L36)，从测试执行窗口取得真正的 History 接收者，把目标写成与隐藏文档同源的**绝对地址**，再只向子窗口派发一次测试事件。此处是对镜像能力的独立测量，未安装完整的虚拟栈。

| 度量 | pure 直接 push | 镜像探针 |
| --- | --- | --- |
| 子窗口读到路径 | /notes/7 | /notes/7 |
| `history.state?.n` | 无值 | 7 |
| 框架 router.current | /notes/7 | /alpha/，仍是旧值 |
| 宿主能否从 H1 再前进到 H2 | 能 | 能 |
| 宿主前进后，原始插件监听是否还收到 state 为空的 POP | 是 | 是 |

镜像有三个成本。第一，原生方法必须绑定正确的真实接收者。第二，实验跨两个端口，若把资源端当成 iframe 文档源，replaceState 会失败。要先从业务 URL 中解析出路径，再按子文档自己的源组装，而且要考虑 base 标签。第三，框架 current、插件读数和事件必须从同一次提交得出。上表证明只改原生位置会留下旧 current。镜像也不会接管之后绕过代理的真实 hash 导航。

**路线 B，加载时让受控模块读取局部能力。** 若要兼容直接读写 window.location 的 ESM，需要处理整个静态和动态模块图。识别自由变量，保留局部遮蔽、模块作用域、import.meta.url、循环依赖、求值顺序和懒加载来源。只在入口注入一个局部 window，无法影响另一个浏览器单独解析的模块。本地 [原生外部模块交付](../../packages/micro-app2/src/source/scripts.ts#L621-L631)直接设置 script.src。不能假设启动时一个字符串 loader 已处理了所有原生子依赖。

这条路线还要核对 document.defaultView、元素 ownerDocument、从外部 SDK 取回的函数，以及预先保存的对象身份。即使覆盖模块图，原生链接点击、表单提交、跨文档打开和真实刷新仍需单独约定。保留下载、组合键新标签、外链和可访问性语义。不要全局阻止每一次 click。

## 7. 守卫接在哪里，为什么同一个拒绝会有三种结果

**业务自己发起 push。** Vue 或 React 路由器通常先确认，再向底层提交。守卫拒绝时，适配层可能完全看不到写入。不能在用户点链接时就提前创建条目，也不能在底层再问一遍相同的业务守卫。

**业务执行 back，路由器接到 POP 后拒绝。** 对照一次从 P 返回 L 的尝试。

| 路由库 | 判定失败后的处理 | 对局部历史的要求 |
| --- | --- | --- |
| [Vue Router 4.2.4](https://github.com/vuejs/router/blob/v4.2.4/packages/router/src/router.ts) | 根据历史通知携带的 delta，在相应分支调用 routerHistory.go(-delta, false)。其 HTML5 实现有暂停下一次监听处理的机制 | 底层仍要执行补偿遍历和通知，交给库决定跳过哪次处理。保存完整 position |
| [history 4.10.1](https://github.com/remix-run/history/blob/v4.10.1/modules/createBrowserHistory.js#L92-L137) | revertPop 按 key 查 allKeys，设置 forceNextPop，再执行 go(delta) | 原 key 必须保留。吞掉补偿 POP 会把内部标志留给下次真实操作 |
| [Vue Router 3.5.3 的守卫](https://github.com/vuejs/vue-router/blob/v3.5.3/src/history/base.js) | 在 next(false) 等分支调用 ensureURL(true)。[HTML5 实现](https://github.com/vuejs/vue-router/blob/v3.5.3/src/history/html5.js#L69-L77)发现目标不一致时可能重新 push 原页面 | 不能把所有拒绝强制翻译成 go(+1)。回到相同页面时，原局部前进分支也可能已经改变 |

这里是对应版本的源码推导。三种处理产生的写入序列不同，分章 23 项实验只测底层入口。真实路由库在运行时原型中的行为以[主实验](../framework-comparison/17-virtual-history-lab.md)实际覆盖的组合为准。

**异步守卫还在等，另一个导航又来了。** 每次局部提交记录实例身份和条目序号，排队的遍历在执行时检查会话是否仍然有效。不要在收到第一次 POP 后锁死所有 go，守卫自己可能正等待补偿事件。也不要用超时猜测某次补偿已成功。浏览器历史接口没有提供“本次是用户发起，还是上一条守卫的回滚”的通用标识。要保证跨路由库的确认语义，必须有路由器级完成信号，或限定支持的操作范围。测试可通过库的 afterEach、listen、视图和最终游标交叉观测。

## 8. 嵌套、保活与同名重建

| 操作 | 必须固定的归属 | 最容易误用的做法 |
| --- | --- | --- |
| A 创建内嵌 B | B 拥有自己的会话，父子关系用于生命周期管理。B 的第一项 back 触发本地越界策略 | 从当前全局应用名推断要退 A、B 还是宿主 |
| A、B 共用一份模块代码 | 代码可复用，每个实例获得独立对象。初始化时绑定实例身份 | 模块顶层只创建一个局部栈，然后向所有应用共享 |
| 隐藏和重显 | 如果保留路由器，也保留对应的条目与当前位置。规定隐藏时是否接收导航意图 | 重显后既从宿主恢复旧地址又重新初始化路由器 |
| 卸载后同名重建 | 先标记旧会话失效，再解除监听和待处理任务。旧 API 闭包只持有旧实例 | 回调只按 appName 去全局 Map 取最新的对象 |
| 整页离开或登录回跳 | 公开地址仍由主题恢复。若决定恢复插件，单独保存有限的续办信息并重新检查账户与授权 | 把插件整条历史或旧回调写到公开查询参数 |

[with.stop](../../packages/micro-app2/src/sandbox/with/index.ts#L194-L204)和 [iframe.stop](../../packages/micro-app2/src/sandbox/iframe/index.ts#L214-L228)都有释放监听的位置。删除监听不会取消已经排队的宏任务。现有 [事件延后分发](../../packages/micro-app2/src/sandbox/router/event.ts#L72-L106)在回调中按名字再次查路径与实例。若在新分支引入私有会话，应在排任务时捕获对应会话，并在执行前复核。不要直接沿用只保留名字的交接方式。

## 9. 复做 23 个边界实验

与[主实验室](../framework-comparison/17-virtual-history-lab.md)独立计数。Chrome 159.0.8154.113 和 Edge 139.0.3405.102 各执行 23 个场景、404 项读数断言。两套记录的 cases 逐项相同。两者均为 Chromium。使用仓库 `packages/micro-app2/lib/index.esm.js`，SHA-256 为 `e2fbbef4c38ac26a4839f9fea0f0a03832dda81e7f6b73282e851282e72f1a36`。

1. 本地回环两端口分别提供宿主页和外部脚本。每例重置测试目标的导航历史，载入新文档。应用名 alpha，入口 `/alpha/`，局部路由配置 pure，iframeSrc 指向宿主同源空文档。
2. `with-`、`iframe-`、`esm-` 各有 shape、late、pure、hash、glob、doc、relay。最后两种 iframe 另加 mirror。共 `3 × 7 + 2 = 23`。
3. shape 查对象描述符和身份。late 在代码已经捕获旧 history 后更换 getter。pure 只 push。hash、glob、doc 各只写一种片段。relay 在普通 push 后再手动发带 n=7 的子 POP。mirror 才使用原生同源 replace 来检查子文档读数。
4. 导航组从 H1 挂载，宿主 push H2，再 back。观察 H1 稳定后执行插件操作，随后尝试宿主 forward。检查 trace 的阶段、宿主位置、length 相对变化、宿主 state.p、插件快照和框架 current，另查 events、控制台及调试协议读出的 entries。脚本中的等待只为实验采样，生产中不能用它作为导航完成信号。
5. 检验失败时先比较 `location`、`window.location`、`document.location`、`document.URL` 四个入口。再查调用前后的真实历史和当前项 state。若它们都正确，最后再追具体路由库及守卫。

### 维护者可以先承诺哪一层

第一层，受控路由库只通过已接管的浏览器 History 方法读写，能最先验证前进、后退、守卫和同名销毁。第二层，补齐可控 Location、组件链接与 SDK 调用，按入口类型扩大支持。第三层，原生模块、真实文档导航和外部引用逐项列举兼容边界。路由隔离解决的是应用协作问题，不能据此声称同源第三方代码失去了操作宿主的能力。

[接着读 qiankun 3](../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3) · [对照两套框架的可行范围](../framework-comparison/16-virtual-history.md) · [核对真实案例](../framework-comparison/17-virtual-history-lab.md)

[下一篇 · MicroApp 的原生模块与动态依赖](19-native-esm.md)
