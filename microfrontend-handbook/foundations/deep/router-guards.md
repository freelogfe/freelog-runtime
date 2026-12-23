# 导航守卫与历史补偿，为什么拒绝一次后退有三种结局

[先手写插件历史](virtual-history.md) · [MicroApp 接线](../../microapp/18-virtual-history.md) · [历史接入](../../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3) · [横向对照](../../framework-comparison/16-virtual-history.md) · [主实验](../../framework-comparison/17-virtual-history-lab.md)

想象一个独立的编辑插件，里面有四个地址 A、B、C、D。用户从 A 走到 D，再退到 C。C 有一份未保存的草稿。用户想一次退两步回 A，看到提示后选择“继续编辑”。

**画面停在 C，就算成功了吗？** 先把问题分成三道题。

1. 现在插件里的 `location.pathname`、路由器当前页和编辑器画面是否都指向 C？
2. 再按一次插件前进，还能不能回 D？
3. 如果原来主题停在作品 7，浏览器按后退能否回书架，完全跳过这四个面板？

第一题检验当前状态，第二题检验历史结构，第三题检验插件与主题的隔离。本课先在**没有微前端框架的普通页面**运行真实路由库，测清第一、二题的基线。第三题在[双框架主实验](../../framework-comparison/17-virtual-history-lab.md)中独立核对。基线有助于定位故障究竟来自路由库，还是来自虚拟历史。

## 1. 先手推两条时间线

看一次导航要问两个时间点。路由器何时能询问守卫？浏览器何时已经改变当前位置？

```text
应用主动请求去 B，当前在 A

用户点链接 → 路由器解析 B → 守卫拒绝
                         └→ 不提交 B，地址和当前页都在 A

从 C 请求 go(-2)，目标是 A

发起遍历 → 到达 A，更新 location 和 state → 发 popstate
            此时路由器已确认的当前页仍是 C     └→ 询问守卫
                                                   ├→ 允许，确认 A
                                                   └→ 拒绝，恢复 C
```

在传统 History API 上，第二条路径的时间顺序很重要。[popstate](https://developer.mozilla.org/en-US/docs/Web/API/Window/popstate_event) 通知页面已经到达某个历史条目。阻止冒泡不提供回到旧条目的能力。路由器想继续显示 C，就要发起另一项操作。

给条目编号，方括号表示当前所在的位置。

```text
            0   1   2   3
原来        A   B  [C]  D
先到达 A   [A]  B   C   D

方案一      A   B  [C]  D      从 A 再 go(+2)，保留旧条目
方案二      A  [C]             从 A 重新 push(C)，旧的前进分支被截断
方案三     [A]  B   C   D      没有发出补偿，路由器可能还坚持在 C
```

这三种情况在本轮基线实验中都出现过。这里的 `POP` 指路由库对历史遍历的分类，可能是后退、前进或跨多项跳转。它本身没有“减一”的含义。

### 动手确认三种结果为何不同

以下模型故意让条目带序号。即使 C 的地址相同，也能看出它是原来的 C，还是新建的 C。

```js
function denyTraversal(repair) {
  let entries = ['A#0', 'B#1', 'C#2', 'D#3']
  const committed = 2
  let at = committed - 2           // 浏览器已经到了 A
  if (repair === 'move') {
    const delta = at - committed
    at -= delta
  } else if (repair === 'push') {
    entries = entries.slice(0, at + 1)
    entries.push('C#4')
    at++
  }
  return [entries[at], entries[at + 1] ?? null, entries.length]
}
console.log(denyTraversal('move')) // ['C#2', 'D#3', 4]
console.log(denyTraversal('push')) // ['C#4', null, 2]
console.log(denyTraversal('none')) // ['A#0', 'B#1', 4]
```

真正的难点是，路由器怎样知道从 A 回到 C 要走几步？浏览器没有在 `popstate` 里直接交付一个标准的 `delta`。同一个 URL 也可以出现多次。接下来看看三套路由器各自保留了哪些证据。

## 2. 先确认 Freelog 的样例用了什么

| 样例和源码 | 路由接入 | 虚拟窗口要接住什么 |
| --- | --- | --- |
| [小说主题](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/router/index.tsx#L36-L44) 与 [历史工具](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/utils/hooks.ts#L212-L247) | React Router 5.3.4 使用 history 4.10.1 的 createBrowserHistory，业务层还会 goBack 并自己记录 pathname | 创建 history 时捕获的窗口引用、每条记录的 key、事件与读取到的路径 |
| [播客主题](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/main.js#L22-L69) | Vue 2 配 Vue Router 3.5.3，history 模式，额外记录跳转方向 | window.location、popstate、push/replace，拒绝遍历后可能再次写入 |
| [Markdown 插件](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【2】markdown-widget/src/main.ts#L13-L43) 和[分享插件](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【1】share-widget/src/main.ts#L13-L33) | 入口创建 WebHistory，卸载时销毁 history。Markdown 本机安装 4.2.4 | 当前位置、position、离开页面时保存 scroll 的写入和清理 |
| [音乐主题](https://github.com/freelogfe/freelog-sample-themes/blob/09515c222f0a7c3de2052d48319db751669ca7bd/【7】music-theme/src/router/index.ts#L74-L125) | 使用 createWebHistory，业务还通过 myPush、popstate、afterEach 自行维护数组。本轮另用本机 4.6.3 库交叉核对 | 业务记录可能提前写入，补偿事件也可能到达这类独立监听器 |

对照上述版本的 src，检索 beforeEach、beforeResolve、路由记录与组件守卫、history.block、Prompt 和 getUserConfirmation 等常用入口，未找到本课所用的草稿拒绝逻辑。**下面的拒绝、等待和竞争由实验夹具注册**。这些结果说明对应依赖有怎样的契约，不能理解为现有线上页面已经向用户弹出了这些提示。主题片段和插件接入的上一轮证据见[真实路由实验](../../framework-comparison/15-routing-lab.md)。

## 3. React Router 5 依赖谁决定一次导航

### 3.1 顺着一次拒绝去 B，找到能说“不”的对象

[React Router 5 的 Router](https://github.com/remix-run/react-router/blob/v5.3.4/packages/react-router/modules/Router.js#L20-L63)读取传入的 history.location，订阅 history.listen，把变化送进 React 状态。声明式的 [Prompt](https://github.com/remix-run/react-router/blob/v5.3.4/packages/react-router/modules/Prompt.js#L11-L39) 从上下文拿到 history.block，挂载时注册，更新和卸载时释放。真正的确认分支在 **history 4.10.1**。

在测试页用 `h` 表示这个库创建的对象，以免和原生 `window.history` 混淆。

```js
// 示例依赖 history@4.10.1。在测试夹具中注入，已有业务无需再注册一次。
import { createBrowserHistory } from 'history'
const h = createBrowserHistory()
const stopListening = h.listen((where, action) => {
  console.log(action, where.pathname)
})
const unblock = h.block((where, action) => {
  console.log('征求意见', action, where.pathname)
  return where.pathname !== '/b'
})
h.push('/b') // 当前在 /a，拒绝后不会写入 /b
unblock()
stopListening()
```

[push 实现](https://github.com/remix-run/history/blob/v4.10.1/modules/createBrowserHistory.js#L154-L195)先生成目标和 key，等确认通过才调用 `globalHistory.pushState({ key, state }, …)`，随后更新内部 key 数组并通知订阅者。被拒绝的那次调用，底层看不到需要保存的 B。也就不能靠拦截 pushState 得知用户刚拒绝保存草稿。

这里还有两个容易误测的地方。

- [创建函数一开始](https://github.com/remix-run/history/blob/v4.10.1/modules/createBrowserHistory.js#L37-L73)就保存 `window.history`。若业务在导入模块时创建 h，等 mount 再换 window.history，旧对象已经被捕获。
- [listen 和 block](https://github.com/remix-run/history/blob/v4.10.1/modules/createBrowserHistory.js#L265-L312)会影响原生监听的装卸。独立跑 history 库时要让订阅或阻塞保持有效。仅构造一个 h，再用浏览器回退，不能假设一个未监听的对象会自行刷新。

### 3.2 拒绝 POP 时，为何还需要第二个事件

设四个条目的 key 依次为 a、b、c、d。第一次进入的条目在实际浏览器里也可能没有 key。这里用 a 方便画图。

1. 成功创建条目时，库在闭包里记下 `allKeys = [a, b, c, d]`。允许从 D 退到 C 后，`h.location.key` 是 c。
2. `go(-2)` 到 A，底层的 location 和 state 已更新。库从 `event.state` 取 a，从 `window.location` 取 A 的路径。两者必须描述同一项。
3. 守卫拒绝。`revertPop` 算出已确认位置减目标位置，即 `index(c) - index(a) = 2`，设置 `forceNextPop`，调用 `go(2)`。
4. 第二次事件到达 C。`handlePop` 清掉标记并通知订阅者，这一次不再次询问同一个守卫。

核对 [handlePop 与 revertPop](https://github.com/remix-run/history/blob/v4.10.1/modules/createBrowserHistory.js#L88-L146)。底层如果自认为“补偿事件多余”而吞掉它，`forceNextPop` 可能留到下一次真正的导航。反过来，在本来不会发事件的 pushState 上补发一个 POP，也会额外触发确认。

### 3.3 为什么刷新后拒绝后退，会停在两个不同的地址

单独做一次实验。在 D 刷新，这次新建的 h 只有 `allKeys = [d]`。此时拒绝后退到 C。

| 量 | 本轮 H4-reload 的结果 |
| --- | --- |
| 当前真实 location | /c |
| 库已确认的 h.location | /d |
| 历史调用 | 只有 go(-1)，没有第二次 go |
| 原因 | 已知 d 的索引是 0，未知的 c 按该版本兜底也算 0，补偿距离变成 0 |

这解释了为什么**只恢复一串完整 URL 和 state，也未必能恢复同一个路由器**。插件重建会丢失闭包里的 allKeys。若产品希望旧插件重开后守卫依旧有效，要分别验证“保留整个路由实例”和“重建实例后只恢复当前页”。如果一定要重建完整历史，还需路由库本身能恢复相应索引，或者让接入层明确掌握路由器的恢复过程。

## 4. Vue Router 3 的拒绝分支为何多一次 push

Vue 2 播客使用 Vue Router 3 的 HTML5 history 模式。它的守卫通常通过 next 表达决定。

```js
// 夹具代码，router 是已就绪的 Vue Router 3 实例。
function blockA(router) {
  return router.beforeEach((to, from, next) => {
    if (to.path === '/a') return next(false)
    next()
  })
}
```

先预测 `router.push('/a')` 和 `router.go(-2)` 这两种意图。它们都能经过同一条拒绝分支，底层结果却不同。

| 时刻 | 当前是 C，主动 push A | 当前是 C，通过遍历到 A |
| --- | --- | --- |
| 进入守卫前读 window.location | C | A |
| 已确认的 current.fullPath | C | C |
| next(false) 之后 | 两者相同，无需恢复 | 两者不同，调用 pushState(C) |
| 最终历史 | A、B、C、D，停在 C | A、C，停在新 C |

原因可以从三个短分支推出来。

1. [HTML5History 的事件入口与 push](https://github.com/vuejs/vue-router/blob/v3.5.3/src/history/html5.js#L32-L80)都使用 transitionTo。主动 push 的浏览器写入位于确认成功的回调中。后退则先由事件入口从窗口读出目标。
2. [confirmTransition](https://github.com/vuejs/vue-router/blob/v3.5.3/src/history/base.js#L178-L243)组织离开、全局、更新、路由进入、异步组件等步骤。`next(false)` 分支会调用 `ensureURL(true)` 并报告 aborted。
3. [ensureURL](https://github.com/vuejs/vue-router/blob/v3.5.3/src/history/html5.js#L76-L81)比较地址和 current，只有不一致才修复。布尔参数 true 选择 [pushState](https://github.com/vuejs/vue-router/blob/v3.5.3/src/util/push-state.js#L25-L46)，因此从 A 重新创建 C。

本轮 V3-pop 还验证了随后 forward 无法到 D。单独测试“一步退、一步拒绝”容易漏掉这个问题，特别是 C 本来就是末项时，旧的 A、B、C 与重建后的 A、B、C 连路径序列都相同。**要观察身份与分支，至少留一个可前进的 D。**

这对通用运行时是个两难选择。底层看到的是一次正常的 pushState(C)。同一个调用也可能来自用户刚刚主动打开 C。仅从“发生在 popstate 后，地址恰好等于旧 C”推断它是补偿，会把合法的新导航错误地变成前进。如果产品要求保留旧 D，必须获得更明确的守卫结果或采用有该能力的路由适配，不能靠猜测调用顺序。

[Vue Router 3 的守卫文档](https://v3.router.vuejs.org/guide/advanced/navigation-guards.html)与[失败处理](https://v3.router.vuejs.org/guide/advanced/navigation-failures.html)讲的是应用可见的行为。要知道恢复时具体写了哪一项，还需上面的版本源码和遍历实验。

## 5. Vue Router 4 如何算出补偿距离

Markdown 插件用 4.2.4，音乐路由实验另用 4.6.3。本节都指 createWebHistory，不能把 createMemoryHistory 的内部做法直接套进来。

### 5.1 每个条目的 position 从哪里来

先假设当前只有一个条目 A 且 state 为 null。[4.2.4 初始化](https://github.com/vuejs/router/blob/v4.2.4/packages/router/src/history/html5.ts#L181-L244)从窗口拿到 history 与 location，调用 replace 给 A 写入 position、current、forward、back 等字段。第一项的 position 取 `history.length - 1`。如果宿主已经塞了一份真值状态，路由器可能跳过这一步。适配器应当在插件自己的首项上给出合理的空状态，不能直接把主题的 state 借给它。

执行一次成功的 `router.push('/b')`，在[底层 push](https://github.com/vuejs/router/blob/v4.2.4/packages/router/src/history/html5.ts#L264-L300)能看到**两次写入**。

```text
原来     [A {position:0, current:A, forward:null}]

先替换   [A {position:0, current:A, forward:B, scroll:…}]

再追加    A {position:0, current:A, forward:B, scroll:…}
         [B {position:1, current:B, back:A, forward:null}]
```

实验标签前面还有一项起始空页，因此实测 A 的 position 为 1。这里为方便计算从 0 画起。两次写入只追加一个位置，前者还会保存滚动信息。运行时不应该按“地址没变”跳过第一步，也不应把两次状态合成一次后再异步读取。

### 5.2 收到遍历后，谁在暂时使用 A，谁还认为当前是 C

以下画的是从 C 退到 A 被拒绝的短暂分离。两层 current 的含义不同。

| 时点 | 窗口 location | WebHistory 在内存中记下的位置 | 路由器 currentRoute |
| --- | --- | --- | --- |
| 发起 go(-2) 前 | C | C | C |
| 已收到 A 的 popstate，守卫未决 | A | A | C |
| 拒绝，要求 go(+2) | 仍可能是 A | A | C |
| 补偿的 popstate 到达 | C | C | C |

[4.2.4 的 popStateHandler](https://github.com/vuejs/router/blob/v4.2.4/packages/router/src/history/html5.ts#L58-L115)和 [4.6.3 的同段实现](https://github.com/vuejs/router/blob/v4.6.3/packages/router/src/history/html5.ts#L58-L114)从窗口读取新路径，从事件取 state，在旧状态还可用时计算 `delta = 目标 position - 原 position`。本例 `1 - 3 = -2`。

上层看到 aborted 失败，且 delta 有效，会调用 `routerHistory.go(-delta, false)`。如果这次导航已经被更新的请求取消，补偿可能反而破坏新目标，因此这里有独立判断。没有可用位移时还有适用于部分 POP 失败的 `go(-1, false)` 分支。具体条件可交叉读 [4.2.4 失败处理](https://github.com/vuejs/router/blob/v4.2.4/packages/router/src/router.ts#L1047-L1083) 和 [4.6.3 失败处理](https://github.com/vuejs/router/blob/v4.6.3/packages/router/src/router.ts#L852-L889)。

**第二个实参 false 应该由谁执行？** 看 [Vue Router 的 go 封装](https://github.com/vuejs/router/blob/v4.2.4/packages/router/src/history/html5.ts#L322-L330)。它先设置 pauseState，调用窗口时只传一个位移。补偿事件到达后，WebHistory 仍需更新内部位置，匹配到暂停标记后才跳过上层第二轮导航。插件自己另装的 popstate 监听仍能看到这个事件。

如果虚拟历史为了“少发一次通知”把补偿事件删掉，窗口已经回到 C，WebHistory 内部却可能仍在 A。再操作一次，才会暴露错误。要区分“内部入口收到了事件”和“上层守卫是否再次运行”。

### 5.3 页面变为隐藏时，也可能写状态

[4.2.4](https://github.com/vuejs/router/blob/v4.2.4/packages/router/src/history/html5.ts#L128-L155) 注册 beforeunload。[4.6.3](https://github.com/vuejs/router/blob/v4.6.3/packages/router/src/history/html5.ts#L127-L154) 使用 pagehide 和 visibilitychange，并在文档隐藏时检查、更新 scroll。两条路径都可能在没有第三个 URL 实参的情况下 replaceState。此处是源码观察，未在 14 个基线场景中另测真机退后台。

因此测试样例还应覆盖 `replaceState(next, '')` 保持原路径、销毁后旧监听不再写入，以及同一个插件在两个窗口中的订阅是否独立。一个只在点击链接时切换“当前插件”的实现，很难处理这类晚到的写操作。

## 6. 守卫异步等待时，旧请求能抢回页面吗

用户先点 B，等待确认时改点 C。C 成功后，再让此前的 B 获得允许。最后应该留在哪一页？

先用例子说明两种不同的异步接口。以下是实验装配代码，用来解释已有路由库需要的条件。无需把它们加入业务插件。

### history 4 的确认回调

```js
import { createBrowserHistory } from 'history'

let finishB
const h = createBrowserHistory({
  getUserConfirmation(message, done) {
    finishB = () => done(true)
  }
})
const stop = h.block(to => to.pathname === '/b' ? '仍要离开吗' : true)
h.push('/b') // 等待确认
h.push('/c') // 直接放行
finishB()    // 旧操作获准
console.log(h.location.pathname) // 本轮 H4-race 为 /b
stop()
```

[createTransitionManager](https://github.com/remix-run/history/blob/v4.10.1/modules/createTransitionManager.js#L1-L49)判断回调结果。字符串让 getUserConfirmation 接手，其余值通过 `result !== false` 决定是否放行。别把 `h.block(async () => false)` 当成异步拒绝。它返回 Promise，和布尔 false 不相等。H4-promise 实测到达 B。

H4-race 中，C 已经提交，此时旧确认回调才提交 B。底层最终依次收到 `pushState(C)`、`pushState(B)`。假如读者真的先点 C 再点 B，底层也可能收到完全相同的两次写入。两个不同意图给出了同样的输入，**只替换窗口历史无法通用地决定应当丢掉哪一次**。

### Vue 的等待与取消

Vue Router 3 的 `next` 用回调交出结果。Vue Router 4 可以直接等待 Promise 再返回。为避免测试变成猜测微任务先后，先等待第一个守卫确实进入，再发第二次请求。

```js
// 在全新 Vue Router 4 测试页中，等待首次导航完成后运行。
async function compete(router) {
  let entered, release
  const pending = new Promise(resolve => { entered = resolve })
  const off = router.beforeEach(to => {
    if (to.path !== '/b') return true
    return new Promise(resolve => {
      release = () => resolve(true)
      entered()
    })
  })
  try {
    const first = router.push('/b')
    await pending
    await router.push('/c')
    release()
    const failure = await first
    return [router.currentRoute.value.fullPath, failure?.type]
  } finally {
    off()
  }
}
// 起点 /a，有 /b 和 /c 两个有效目标。本轮结果为 ['/c', 8]。
```

[Vue Router 3 的 pending 检查](https://github.com/vuejs/vue-router/blob/v3.5.3/src/history/base.js#L191-L242)会在队列推进和最终确认时比较目标。[Vue Router 4 的 pendingLocation](https://github.com/vuejs/router/blob/v4.2.4/packages/router/src/router.ts#L560-L572)同样标识正在等待的目标，并且在 [finalizeNavigation](https://github.com/vuejs/router/blob/v4.2.4/packages/router/src/router.ts#L919-L957)正式提交前再次核对。结果如下。

| 测试 | history 4.10.1 | Vue Router 3.5.3 | Vue Router 4.2.4 与 4.6.3 |
| --- | --- | --- | --- |
| 主动 push B 被拒绝 | 当前仍是 A，未写入 B | Promise 拒绝，类型 4 | Promise 兑现，结果为类型 4 的失败对象 |
| B 先等待，C 先完成，最后允许 B | 写入顺序 C 再 B，终点 B | B 的 Promise 拒绝，类型 8，终点 C | B 的 Promise 兑现，结果为类型 8 的失败对象，终点 C |
| 从 C 跨两项回 A 被拒绝 | go(+2)，可前进到 D | push(C)，不可再前进到 D | go(+2)，可前进到 D |

4 是本次 `aborted`，8 是本次 `cancelled`。业务代码应使用对应版本的类型与判断函数，不依赖魔法数字，也不要把未预料到的异常吞成正常拒绝。Vue Router 4 的 [导航失败说明](https://router.vuejs.org/guide/advanced/navigation-failures.html)还区分了成功、重定向、重复与失败。这里没有测试所有重定向循环和重入顺序。

## 7. 从路由库倒推虚拟窗口的验收条件

| 需要底层保证的行为 | 为什么不能省略 |
| --- | --- |
| 脚本求值前就能得到本实例的 history、location，引用稳定 | React history 保存 globalHistory，Vue Router 4 初始化时也会捕获引用。后续方法读到的窗口应与初始引用一致 |
| state 与 length 来自本实例，首项按路由器预期初始化 | Vue Router 4 用 length 计算 position，history 4 读取 key。宿主字段不能误导首项判断 |
| pushState、replaceState 同步生效，不额外伪造遍历事件 | 业务库还要自己提交当前位置，额外的 POP 会引入第二次判断 |
| go 请求异步遍历，到达时 location、history.state 与 event.state 属于同一条目 | 在事件回调中才能据此计算补偿距离，补偿回来的事件也要交给入口 |
| 只给对应实例派发局部历史事件，处理同名多实例、卸载和迟到任务 | 不允许主题后退被所有插件当作本地后退，更不能让已卸载实例移动新实例的游标 |
| 记录原始调用序列与前进分支 | Vue Router 3.5.3 的重新追加和 4.x 的补偿可以显示同一个 C，却对 D 有不同结果 |

再把“独立”分成三种承诺。

1. **保护宿主**。即使插件的库自行补偿或再次 push，写入也只发生在局部历史。检查宿主 URL、state、游标、前进能力及收到的事件。
2. **保持原有行为**。同一路由器在普通页面上的现象，在虚拟历史上能复现。遇到播客这类旧版本，保留局部 push 截断分支也可能恰好符合原来的行为。
3. **改善旧行为**。若产品还要求旧确认永不覆盖新请求、重建后跨任意条目仍能拒绝、所有取消都必须保留前进分支，就需要比浏览器方法更多的信息。可以在可控的路由器工厂、确认服务或框架适配层接入。旧包把这些逻辑完全封装时，应如实标出限制。

最后一个自测题。有人提议“所有 go 都先问一次平台守卫，拒绝就停下”。试着代入 React 的 `forceNextPop` 和 Vue 的 `pauseState`。补偿请求本身也会经过 go。一旦错误地拦住它，就可能让路由库一直等待一次不会到来的恢复事件。

## 8. 如何复核本课的 14 个原生页面实验

主对照实验另计。这里没有 MicroApp、qiankun 或虚拟历史。H4 使用 history 4.10.1 的 UMD，订阅 listen 并注册 block，未挂载 React 组件。V3 使用 Vue 2.6.14 配 Vue Router 3.5.3。V42 和 V46 使用 Vue 3.3.4 配 Vue Router 4.2.4、4.6.3。Vue 只挂一份简单的参数路由和空白视图，读取路由器已确认的值，未做编辑器界面的视觉测试。

1. 回环 HTTP 服务对每个路径返回独立测试页。每例创建新标签目标，先在页面交互，再运行命令。实验器不修改路由库文件，在初始化前为 History 的 pushState、replaceState、go 添加透传日志并登记 popstate 监听。
2. 四种库分别跑 `push`、`pop`、`race` 三例。另给 H4 增加 `reload` 和 `promise`。每个场景在动作后等 120 ms 采样，采样等待只服务于本次实验。若在另一台机器上排查，先确认拒绝和补偿是否已经完成。测试页里没有网络守卫。
3. Chrome 159.0.8154.113、Edge 139.0.3405.102 各跑 14 例、121 项断言。两份记录的场景数据相同。两款浏览器都基于 Chromium。未覆盖 Safari 手势遍历、Firefox、跨文档缓存恢复与系统弹窗。
4. 实验材料中的 `app.js` 包含守卫与四套入口，`run.mjs` 负责浏览器、服务及采样，`check.cjs` 核对两份 JSON。用 Node 22 在这些文件所在的独立目录运行 `node check.cjs`。重新跑浏览器用 `node run.mjs D:/appinside/freelog-runtime`，需与上表一致的相邻主题和插件依赖目录。完整运行会写同名记录，请使用副本。

```text
阅读 H4-pop、V3-pop、V42-pop、V46-pop 的顺序

steps[2]  back       确认 C，D 仍是前进项
steps[3]  denied     对照 path、route、entries，特别看 writes 的最后两项
steps[4]  forward    看 D 是否还能到达

pops      [当时的路径, 是否可信, state.position 或 null]
guards    进入测试守卫的目标序列
changes   history.listen 或 Vue 的 afterEach 记录
results   实验器收集的主动 push 成功或失败结果
```

[回到虚拟历史原理](virtual-history.md) · [MicroApp](../../microapp/18-virtual-history.md) · [qiankun 3](../../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3) · [详细对比](../../framework-comparison/16-virtual-history.md) · [框架实验](../../framework-comparison/17-virtual-history-lab.md)
