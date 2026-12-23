# 03 关掉阅读器后，为什么旧回调还能翻页

[学习地图](README.md) · [上一课 · 入口与缓存](02-source-and-cache.md) · [已有浏览器记录](04-browser-lab.md) · [最后对照 qiankun 3](../framework-comparison/12-sandbox-principles.md)

阅读器停在第 7 章，音乐插件播放到第 42 秒。两个脚本各自找到了自己的 window，菜单和样式也都正确。现在把阅读器从页面拿掉，音乐继续。用户稍后回来，有两种合理期待。

- 只是去书架看一眼。回来的仍是那一页，选中的文字和滚动位置最好都在。
- 已经换书。新书也占据相同的位置，应该从新书的章节开始，旧书晚到的回调不能把它翻到第 8 章。

两次操作在 DOM 面板里看起来都像“删除一个元素，再插入一个元素”。如果你负责实现沙盒，光凭这一条信息能决定怎样清理吗？

这一课先用三个不含框架的实验，推导出**保存哪份状态、暂停哪些工作、关闭后谁仍能写入**。再把推导放回本地 MicroApp 的 with 和 iframe 模式，检查它们真正做了什么。

## 1. 先删掉 DOM，观察谁还在调用函数

在普通空白网页打开开发者工具。下面的每个原生实验都能单独运行。我们用宿主创建的 EventTarget 当作时钟，每次手动发出一个信号。阅读器翻一章，播放器前进一秒。这样不用猜定时器究竟执行了几次。

```js
{
  const bus = new EventTarget()
  function open(initial) {
    const label = document.createElement('output')
    document.body.append(label)
    let value = initial
    label.textContent = String(value)

    function advance() {
      label.textContent = String(++value)
    }
    bus.addEventListener('advance', advance)

    return {
      label,
      detach: () => label.remove(),
      stop: () => bus.removeEventListener('advance', advance)
    }
  }

  const reader = open(7)
  const player = open(42)
  const tick = () => bus.dispatchEvent(new Event('advance'))
  const inspect = () => console.log(
    reader.label.isConnected, reader.label.textContent, player.label.textContent
  )

  tick()
  inspect()           // true  "8"  "43"
  reader.detach()
  tick()
  inspect()           // false "9"  "44"
  reader.stop()
  tick()
  inspect()           // false "9"  "45"

  player.stop()
  player.detach()
}
```

第一次 detach 之后，阅读器的文本竟然从 8 变成了 9。把下面三条关系逐行划掉，就能说明原因。

```text
document.body ──子节点──→ 阅读器 label      detach 只切断这条边
宿主 bus ──监听──→ 阅读器 advance ──闭包──→ value、同一个 label
宿主 bus ──监听──→ 音乐 advance   ──闭包──→ 另一份 value、另一个 label
```

浏览器保存的是监听目标、事件类型、回调和相关选项。这个登记没有记录“属于阅读器这一屏”。[移除监听](https://dom.spec.whatwg.org/#dom-eventtarget-removeeventlistener)时必须能找回相应目标、类型、回调身份和 capture。重新写一个内容相同的箭头函数，或者用另一份 bind 的返回值，都认不出原登记。

**由此推导第一个约束**　只给应用一份代理 window 还不够。调用最终进入宿主后，需要在申请资源时记下归属，并留下能准确解除它的操作。退出阅读器时不能把整个 bus 清空，音乐还在用。

把同一个问题换成 `setInterval`，浏览器保存的是调度任务和回调。解除监听也不能取消那份计时任务，还要能找到创建它的窗口和计时器 ID。参见 [HTML 定时器算法](https://html.spec.whatwg.org/multipage/timers-and-user-prompts.html#timers)。上面的程序刻意保留 label 供观察，不能拿它证明真实应用会永久泄漏内存。

## 2. 暂停再恢复，要保留什么

上一节的 stop 解决了退出问题，却没有定义如何回来。阅读器隐藏时收到了第 8 章和第 9 章两次进度同步。若恢复时重新发送两次“翻页”，它可能从错误的起点翻两次。若恢复时直接显示最新章号，结果就与起点无关。

先选择后者。做一个保留原节点、暂停通知、恢复时补读最新状态的小模型。注意 show 中重新监听、补读、插回文档三个动作的顺序。

```js
{
  function makePanel(initial) {
    const store = new EventTarget()
    const parking = document.createElement('div')
    const node = document.createElement('output')
    let latest = initial
    let visible = false

    function sync() {
      node.textContent = String(latest)
      console.log('sync', latest, node.isConnected)
    }

    function show() {
      if (visible) return
      visible = true
      store.addEventListener('change', sync)
      sync()
      document.body.append(node)
    }

    function hide() {
      if (!visible) return
      visible = false
      store.removeEventListener('change', sync)
      parking.append(node)
    }

    function send(value) {
      latest = value
      store.dispatchEvent(new Event('change'))
    }

    return { show, hide, send, node }
  }

  const panel = makePanel(7)
  panel.show()              // sync 7 false
  const first = panel.node
  panel.hide()
  panel.send(8)
  panel.send(9)
  panel.show()              // sync 9 false
  console.log(first === panel.node, first.isConnected) // true true
  panel.send(10)            // sync 10 true
  panel.hide()
}
```

这里藏着三个不同的状态。

1. 节点停在一个未接入宿主文档的容器里。[append 已有节点](https://developer.mozilla.org/en-US/docs/Web/API/Node/appendChild)会移动那个对象。模型对比的是引用，复制一份相同 HTML 不会得到相同节点。
2. 监听在隐藏期间被移除。8 与 9 都没有触发 sync，重新登记后主动同步才读到 9。这里保存的是一个值，不能恢复每一个动作。
3. 第一次恢复的 sync 已经读到新值，但 `isConnected` 仍为 false。能改 textContent 和能测量真实布局是两件事。试把 `sync()` 移到 `append` 后面再运行，数据顺序不变，节点连接读数却变了。

**由此推导第二个约束**　恢复至少要知道哪些节点要沿用、哪些监听要重新绑定、最新状态在哪里，以及何时允许测量。保存监听快照和暂停任意 JavaScript 是不同能力。原生例子中的同步补读由我们主动编写，后面会核对真实框架是否也提供它。

## 3. 销毁后再同名打开，怎样避免旧任务写入新书

再把时钟换成一次异步读取。宿主按名字查找当前阅读器。左边的旧书关闭、右边的新书打开之后，旧书才交付所需的章节。下面的例子在两组中都让 Promise 正常完成。

```js
void (async () => {
  const slots = new Map()
  const open = (name, initial) => {
    const current = { name, value: initial }
    slots.set(name, current)
    return current
  }

  async function load(owner, guarded, ready) {
    const value = await ready
    const current = slots.get(owner.name)
    if (!current || (guarded && current !== owner)) return '过期'
    current.value = value
    return '已写入'
  }

  for (const guarded of [false, true]) {
    let release
    const ready = new Promise(resolve => { release = resolve })
    const first = open('reader', 7)
    const pending = load(first, guarded, ready)
    slots.delete('reader')
    const next = open('reader', 20)
    release(8)
    console.log(await pending, next.value)
    // 未核验对象时是 "已写入" 8，核验后是 "过期" 20
  }
})()
```

第一组的闭包记得旧对象。错误出现在恢复之后，它用名字再次查表，恰好找到了新对象。即使两代页面的全局属性完全隔离，只要都能调用那张表，结果仍会串。

第二组把“找到名为 reader 的对象”细化为“找到申请时那一个对象”。它没有修改 Promise，也没有打乱其他插件的任务顺序。若同一对象会反复挂载，每次需要独立失效的挂载还得分配自己的身份。若同一次挂载内两次换章，是否只认最后一次，则需要业务定义。

**由此推导第三个约束**　名字可以用来选通道，单独一个名字不能证明谁还有权提交。这个核验是教学设计，本地 MicroApp 并未替所有动作添加它。[旧脚本同名、改名、准时返回三组实验](04-browser-lab.md)展示了 with 模式下旧脚本确实能找到新节点的条件。

## 4. 换成真正的 MicroApp，先预测再测

先让两份应用共用一个宿主。reader 占 main，player 占 aside。两者都安装一个同类型、不同回调的普通窗口监听。关闭和重开 reader，player 全程存活。五组都使用同名同地址重开，分别跑 with 和 iframe，观察入口是否重跑、窗口视图是否相同、原来的可见节点是否回来。

### 如何复现

在已初始化的宿主保存两个容器引用和一份记录函数。子应用入口先拿到各自的 `.root`，再安装探针。以下片段简化了实验的记录接口，`report` 代表宿主提供的函数。UMD 组额外提供两个钩子，只记次数，不主动删除节点。生产应用在自己的 unmount 中删除内容，节点结果就可能不同。

```js
const label = document.querySelector('.root')
report('entry', label, window)
window.addEventListener('signal55', () => report('signal', label, window))
window.addEventListener('appstate-change', e => {
  report(e.detail.appState, label.isConnected)
})
window.microApp.addDataListener(data => {
  report('data', data.page, label.isConnected)
}, true)
```

1. 宿主用 `renderApp` 先挂 reader 再挂 player。记录首个业务节点和脚本看到的 window 引用。派发一次 `signal55`，给 reader 发送 page 为 1 的数据。
2. 调用 `unmountApp('reader')`。保活组启用 `'keep-alive': true`。完整销毁组显式传 `{ destroy: true }`。采样应用列表、首个节点的根和监听次数。
3. 离开期间再派发同一信号。分别发送 page 为 2、3 的状态，每次等分发完成。即使 reader 已经销毁，也刻意在**销毁之后**重新发送到同名通道。
4. 宿主仍用 `renderApp` 加载 reader，独立记录 mounted、aftershow 和返回的 Promise。重开后再派发信号，通过回调重新取窗口，通过当前容器查询业务节点，均与首次保存的引用做 `===` 比较。
5. 完整关闭 reader，再单独关闭 player，每步都重复派发。这样可以查出只在最后一个应用退出时才清理的公共资源。

### 读数一，分清复用了哪一层

以下为这次双应用实测。入口和宿主 mounted 都是 reader 跨两次打开的累计次数。“同一节点”指业务标签对象。“同一窗口”是脚本在两次 signal55 事件里取到的 window 引用，不能直接代替浏览器底层 Window 或 Realm 身份。

| reader 的退出策略 | 入口次数 | mounted 次数 | 同一节点 | 同一窗口，with / iframe | 重开时关键事件 |
| --- | ---: | ---: | --- | --- | --- |
| 默认应用普通卸载 | 2 | 2 | 否 | 是 / 否 | 新入口、补读 3、mounted |
| UMD 普通卸载 | 1 | 2 | 是 | 是 / 是 | 补读 3、再次 mount、mounted |
| 默认应用 KeepAlive | 1 | 1 | 是 | 是 / 是 | 补读 3、beforeshow、aftershow |
| UMD 与 KeepAlive 同时启用 | 1 | 1 | 是 | 是 / 是 | 同上，重显没有再次执行 mount |
| 活动中的默认应用直接销毁 | 2 | 2 | 否 | 否 / 否 | 新入口、补读 3、mounted |

**最能区分两种沙盒的是第一行。** with 可以沿用窗口视图而重新执行入口。iframe 的默认应用会重新创建执行窗口。两边都可以拿到新节点，三者不必一起复用。销毁组也有补读 3，是因为第 3 步重新向这个通道发送了新值，不能据此断定旧值未清。

只看阅读器容易遗漏另一种错误。五组中 player 原来的节点始终还是那个对象。第一次派发两边都收到，reader 离开期间只有 player 收到，reader 重开后两边又都收到。完整关闭 reader 后仍能单独触发 player。最后关闭 player 后两边都没有响应。这些结论只覆盖实验中的普通自定义事件，capture、once、共享函数等情况另见[监听专题](13-event-listeners.md)。

### 读数二，节点明明消失了，isConnected 却为 true

在 reader 离开后、还没重开之前，从**宿主**用提前保存的原生方法检查旧节点。这里不用 Shadow DOM。`oldLabel` 是第一次打开时的业务节点，`main` 是宿主保留的 reader 槽位。

```js
// 在启动框架前取方法引用
const rootOf = Node.prototype.getRootNode
const contains = Node.prototype.contains

// 离开后检查
const root = rootOf.call(oldLabel)
console.log(
  oldLabel.isConnected,
  root.nodeType,
  root === document,
  root.defaultView === null,
  contains.call(main, oldLabel)
)
```

| 离开后 | isConnected | 根节点种类 | 根等于宿主文档 | main 还包含这个节点 |
| --- | --- | --- | --- | --- |
| 默认普通卸载或直接销毁 | false | 元素 | 否 | 否 |
| KeepAlive，包括 UMD 保活 | false | 元素 | 否 | 否 |
| UMD 普通卸载 | **true** | **另一份 Document**，defaultView 为 null | 否 | 否 |

两套沙盒的这组读数相同。为什么全都不在页面里，连接状态却不同？

[DOM 规范的 connected](https://dom.spec.whatwg.org/#connected) 判断包含 shadow 在内的根是否为 Document。用 [DOMParser 解析 HTML](https://developer.mozilla.org/en-US/docs/Web/API/DOMParser/parseFromString) 可以得到独立文档。把节点移进这份文档的 body，节点仍有 Document 根，却不在可见窗口里。用原生 DOM 可单独复现这一点。

```js
{
  const page = new DOMParser().parseFromString('<body></body>', 'text/html')
  const label = document.createElement('output')
  document.body.append(label)
  page.body.append(label)
  console.log(label.isConnected, document.contains(label)) // true false
  console.log(label.getRootNode() === page, page.defaultView) // true null
}
```

所以要判断某次回写能否作用于**当前读者正在看的那一页**，最低限度还得确认当前持有者、当前根和包含关系。即便属于当前根，元素也可能被 CSS 隐藏，是否有可用布局还需另测。

### 读数三，恢复数据早于恢复视图

```text
KeepAlive      data(3, false) → beforeshow(false) → aftershow(true)
UMD 普通复挂   data(3, true)  → mount(true)       → mounted
```

布尔值是该回调执行时原业务节点的 isConnected。第 2 节预测的时序在 KeepAlive 上复现了。UMD 复挂时标签已经接回宿主，但业务的第二次 mount 尚未调用。若业务 mount 负责新建 Vue 或 React 组件，仍不能断言新组件的 ref 已经就绪。

还有一处会使测试程序看似卡死。KeepAlive 两组已经收到 aftershow，但这次重显调用的 `renderApp` 返回值，在收到该事件并再等待约 144 ms 后仍未兑现。其他三组都兑现为 true。测试分别监听两种事件和 Promise，不会把 aftershow 算成 mounted。第 5 节解释原因。

**实验范围**　以上是本地 `packages/micro-app2/lib/index.esm.js` 在 Chrome 159.0.8154.113 和 Edge 139.0.3405.102 的记录。两者均为 Chromium，每个场景用新文档，执行 5 种策略 × 2 种模式 × 2 款浏览器。SHA-256 为 `e2fbbef4c38ac26a4839f9fea0f0a03832dda81e7f6b73282e851282e72f1a36`。宿主保留旧引用用于身份比较。这 20 份记录与[原有 25 组实验](04-browser-lab.md)分开统计，不能用于估计垃圾回收时间。

## 5. 带着实验结果反查真实状态机

### 5.1 隐藏、卸载、销毁为什么需要分开

[常量定义](../../packages/micro-app2/src/constants.ts#L7-L40)里应用状态和保活状态分开存储。先按正常装载、资源就绪、没有预渲染的路径画图。图中“已删除”表示释放了实例表条目，源码没有名为 DESTROYED 的应用状态。

```text
普通冷启动    LOADING → BEFORE_MOUNT → MOUNTING → MOUNTED
                                                       │
       ┌───── 保活并且没有要求销毁 ──────────────────────┤
       ↓                                               ↓
MOUNTED + HIDDEN                            UNMOUNT（开始退出）
       ↓                                               ↓
同名同址重新插入                           等业务清理 → 沙盒 stop
       ↓                                      ↙                  ↘
MOUNTED + SHOW                    保留登记，可重新 mount       已删除登记
```

- **离开时选择分支**。[handleDisconnected](../../packages/micro-app2/src/micro_app_element.ts#L129-L140) 按名称取得对象。[getKeepAliveModeResult](../../packages/micro-app2/src/micro_app_element.ts#L509-L519) 检查 keep-alive 且未要求销毁。销毁的优先级更高。若资源尚未就绪，隐藏逻辑还会转入卸载，不能把正常隐藏套到所有中间状态。
- **回来时选择对象**。[handleConnected](../../packages/micro-app2/src/micro_app_element.ts#L204-L241) 遇到同名、同入口、已经隐藏的对象，走 show。已卸载且地址匹配的对象走 mount。有其他同名应用仍在工作时，不能设想两个容器都能靠同一个名字独立运转。SSR 和预取分支另有条件。
- **观察列表时选择口径**。[getActiveApps](../../packages/micro-app2/src/micro_app.ts#L38-L66) 默认纳入隐藏应用。加 `{ excludeHiddenApp: true }` 后，本次隐藏的 reader 才消失。普通卸载时它从活动列表消失，但仍在 `getAllApps()`。完整销毁后才从本次实例表删除。没有一张表负责列出所有宿主引用。

### 5.2 为什么 UMD 和 KeepAlive 同时启用，仍只 mount 一次

两者回答不同问题。UMD 解决“如果要再 mount，能不能复用已求值的函数”。KeepAlive 解决“这次离开是否需要进入 unmount”。

只看资源已就绪、首次挂载的路径。执行 [CreateApp.mount 的脚本处理段](../../packages/micro-app2/src/create_app.ts#L298-L352)时，框架先准备容器、启动沙盒，再监听钩子和执行脚本。识别到 mount 与 unmount 都为函数，才标记 UMD。只有 unmount 的默认应用也可能执行该钩子，单凭文件名或一条卸载日志不能判定 UMD。参见上游的 [UMD 模式](https://github.com/jd-opensource/micro-app/blob/v1.0.0-rc.8/docs/zh-cn/umd.md)与 [KeepAlive 说明](https://github.com/jd-opensource/micro-app/blob/v1.0.0-rc.8/docs/zh-cn/keep-alive.md)。

再沿第 4 节的三组结果分别走一次。

1. **默认普通卸载**。下次 mount 重新处理模板，再进 `execScripts`。with 的应用对象可能还带着原沙盒。iframe 默认模式在[清除选项时置空沙盒](../../packages/micro-app2/src/create_app.ts#L569-L590)，下次需要再建执行窗口。公共脚本的字节也可能被缓存，重跑入口不保证再次下载。
2. **UMD 普通卸载**。若未销毁，[actionsAfterUnmounted](../../packages/micro-app2/src/create_app.ts#L534-L566) 会先把容器内容转回 `source.html`。[模板解析和 cloneContainer](../../packages/micro-app2/src/create_app.ts#L725-L750) 解释了 isConnected 那一列。模板来自 DOMParser 的 body，deep 为 false 时实际转移原子节点。复挂时先接回节点，再重建副作用快照，最后调用已保存的 mount。
3. **KeepAlive**。[隐藏](../../packages/micro-app2/src/create_app.ts#L602-L644) 先发 afterhidden，条件满足时把节点转入临时 div，再记录和释放部分副作用。[重显](../../packages/micro-app2/src/create_app.ts#L647-L695) 先把 container 指向新容器，然后重建快照、发 beforeshow、接回原节点、发 aftershow。它根本没有再走一次应用 mount。只要是这条路径，有没有 UMD 钩子都不会在重显时再调一次。

这也解释了 `renderApp` 的等待现象。[renderApp 的 Promise](../../packages/micro-app2/src/micro_app.ts#L222-L268) 用 mounted 完成成功路径，用 error 完成失败路径。正常重显只有 aftershow。相对地，[unmountApp 的宿主监听](../../packages/micro-app2/src/micro_app.ts#L114-L130) 同时接受 unmount 和 afterhidden。写保活测试时，要在触发插入前就准备好 aftershow 的观测点。仅给等待设置超时，无法把缺失的 mounted 补出来。

### 5.3 清理和恢复究竟拆成哪几步

先看 with 的 [stop](../../packages/micro-app2/src/sandbox/with/index.ts#L189-L239) 和 iframe 的 [stop](../../packages/micro-app2/src/sandbox/iframe/index.ts#L208-L248)。它们都先检查 active，然后把 `!umdMode || destroy` 作为是否跳过记录的依据。隐藏另走 recordAndReleaseEffect，通常并不 stop 整个沙盒。

| 要处理的东西 | 与应用的关联 | 关掉 reader 时为什么不能全局清空 |
| --- | --- | --- |
| 窗口、文档监听和数据监听 | 当前沙盒的登记或快照 | player 可能也在同一个窗口上注册 |
| 定时器 | 创建它的窗口、ID 和释放策略 | 保活与 UMD 可能预期后台继续工作 |
| 可见节点与模板 | 本次 container 和 source.html | 隐藏、普通卸载、UMD 暂存使用不同目标 |
| 公共 DOM 和 history 补丁 | 两种沙盒共享的活动计数 | 最后一个使用者离开才能恢复原方法 |

with 的[全局副作用释放](../../packages/micro-app2/src/sandbox/with/index.ts#L343-L359) 把是否清计时器传给 [windowEffect.release](../../packages/micro-app2/src/sandbox/with/window.ts#L349-L374)。iframe 的[释放函数](../../packages/micro-app2/src/sandbox/iframe/index.ts#L350-L359) 没有这一参数，还要看执行窗口是否删除。不能把 with 的计时器条件复制给 iframe。已有单应用测量中，隐藏和 UMD 普通卸载期间，测试监听停止响应，计时器仍继续。有关 capture、观察器和已保存的方法，详见[副作用回收实验](14-async-effects.md)。

本轮同时比较了 `Node.prototype.appendChild` 和启动前保存的引用。只关掉 reader 时，两种模式都仍是补丁版本。等 player 也完整退出，引用才恢复。看到公共补丁还在，先确认有没有别的活动沙盒。

## 6. 监听已经移除，为什么还会收到期间的消息

如果宿主只保存监听，不保存数据，那么没有监听时发送 2 和 3，重来后只能等下一条。如果宿主另外保留“这一通道的当前状态”，回来时就可能主动用 3 初始化。这正是本次阅读器实验看到的结果。要区分两种来源。

- KeepAlive 和 UMD 保留了入口函数。离开时[保存数据监听](../../packages/micro-app2/src/interact/index.ts#L278-L300)，回来时[携带原有自动触发标记重新登记](../../packages/micro-app2/src/interact/index.ts#L307-L320)。满足缓存非空及待分发条件时，[on 当场调用回调](../../packages/micro-app2/src/interact/event_center.ts#L115-L134)，甚至发生在本次把回调加入 Set 之前。
- 默认应用重跑入口，在代码里重新执行 `addDataListener(fn, true)`。即使旧实例已经销毁，只要此后有人给同名通道发送了数据，新订阅仍可能读到它。

[旧实验](04-browser-lab.md)还记录了保活和 UMD 两种恢复顺序。这里的 away 是补读，隐藏或卸载期间的观察窗口里，数据和自定义事件回调计数均为零。

```text
KeepAlive    first → afterhidden → 暂停监听 → 收到 away → beforeshow → aftershow → back
UMD          first → unmount    → 暂停监听 → 收到 away → 第二次 mount → back
```

### 验证状态按哪个键保存

[createEventName](../../packages/micro-app2/src/interact/index.ts#L21-L24) 为每个名字构造两个方向的事件键。这里沿用原实验名 alpha。另有独立的 global 通道。

| 数据方向 | 写入 | 读取同一方向的数据 |
| --- | --- | --- |
| 宿主 → alpha | 宿主 `setData('alpha', value)` | 子应用 `getData()` 或宿主 `getData('alpha', true)` |
| alpha → 宿主 | 子应用 `dispatch(value)` | 宿主 `getData('alpha')` 或子应用 `getData(false)` |

这两个方向的默认读取参数不同。开始调试前先写出事件键，再读 [批量处理与比较](../../packages/micro-app2/src/interact/event_center.ts#L37-L101) 的 `eventList`、`tempData`、`queue` 和 `recordStep`。

### 两次发送只收到一次，回执又有几个

```js
const box = { n: 1 }
microApp.setData('alpha', { box, value: 1 }, afterA)
microApp.setData('alpha', { second: 2 }, afterB)
```

- 同一轮同步代码结束前，监听次数为 0。数据被浅合并到临时对象，通道只入队一次，回执函数分别登记。
- 延后处理时，子监听收到一次包含三个字段的数据。监听返回字符串，afterA 和 afterB 都收到对应回执。
- 下一轮只把 `box.n` 改成 9，再传原 box。已经缓存的数据读到 9，但引用未变，浅比较抑制通知，本次普通回执也没有执行。
- 再调用 `forceSetData` 后才有第二次子监听。子应用连续 dispatch 两个不同字段，宿主收到一次合并后的 datachange，两个发送回执都执行。

[上游数据通信说明](https://github.com/jd-opensource/micro-app/blob/v1.0.0-rc.8/docs/zh-cn/data.md)也描述了浅比较。若产品要求每个动作都必须到达，例如两次独立购买意图，就需要独立请求标识、处理结果和幂等逻辑。状态合并机制不能承担可靠命令队列的职责。

## 7. 页面退出了，为什么浏览器还会回到上一章

阅读器希望把第 7 章记进浏览器历史，音乐插件只想保留播放列表的位置。两边都有自己的 location 视图，不代表各有一套完全独立的前进后退记录。[原生 pushState](https://developer.mozilla.org/en-US/docs/Web/API/History/pushState) 可以在地址栏文本完全相同的情况下新增历史项。要问清楚真实历史里写了什么，以及用户后退时哪一方有资格接收变化。

实验将宿主和应用资源放到同一台机器的不同端口，便于区分代理 location 返回哪一侧的来源。iframe 执行文档仍与宿主同源。用同一份经典脚本调用下列方法。

```js
history.pushState({ page: 2 }, '', '/chapter/2?k=v')
```

[history.ts](../../packages/micro-app2/src/sandbox/router/history.ts#L53-L98) 的 `createMicroHistory` 先按照子位置解析目标。除 pure 外，再由 [core.ts](../../packages/micro-app2/src/sandbox/router/core.ts#L152-L204) 分别计算写给浏览器的 URL 和 state。最后更新子应用看到的位置。读取 `location.origin` 还要看 [location.ts](../../packages/micro-app2/src/sandbox/router/location.ts#L226-L246) 的特殊属性分支。

| 模式 | 宿主地址变化 | 宿主历史长度变化 | 子应用读到 page | 经典脚本读到的 origin |
| --- | --- | ---: | --- | --- |
| search | 查询参数里增加或更新 alpha 的编码路径 | +1 | 2 | 子入口 |
| state | 地址不变 | +1 | 2 | 子入口 |
| pure | 地址不变 | 0 | 本次未读到 | 子入口 |
| native | 直接使用目标路径 | +1 | 2 | 宿主 |
| native-scope | 直接使用目标路径 | +1 | 2 | 子入口 |

五组都能在子应用内部读到目标 pathname 和 search。**地址栏没变，也可能消耗一次用户后退。** 这在 state 组可以直接复现。native 与 native-scope 在同源演示中看起来很像，两个端口让来源差异可见。代理返回的地址不会改变脚本真实执行环境的安全来源。

### 浏览器后退时

1. [event.ts](../../packages/micro-app2/src/sandbox/router/event.ts#L39-L89) 的 `addHistoryListener` 排除隐藏、预渲染和仅供浏览器处理的事件。
2. 对两种 native 模式还要看历史条目是否有 state，以及是否有本应用的路由记录。空 state、其他应用的 state 和自己的 state 可能走不同分支。
3. `getMicroPathFromURL` 在 search 下读查询参数，其他模式优先取 `__MICRO_APP_STATE__[name].fullPath`。两种 native 模式可以回退到真实地址。
4. 框架延后调用 `updateMicroLocationWithEvent`，再向对应的窗口或代理派发事件。观察点应包括子位置和子事件次数。

[原有路由组](04-browser-lab.md)用真实浏览器后退验证四个产生宿主历史项的模式。每组都恢复初始位置，子应用各收到一次 popstate。pure 没有新增宿主项，为避免离开测试页，不调用宿主后退。另用仓库[路由实验](../labs/routing.md)覆盖双应用和不同 state 归属。

对于 KeepAlive，[隐藏](../../packages/micro-app2/src/create_app.ts#L623-L626)和[重显](../../packages/micro-app2/src/create_app.ts#L678-L686)专门处理 search 路由信息。正常卸载还会释放 popstate 监听。`keep-router-state` 控制是否保留子位置，完整销毁会取消这项保留。把监听移除不会删除用户已经走过的历史项。判断“关掉插件影响了后退”时，把**写历史的时刻**和**后退时决定通知谁的时刻**分别记录。

## 8. 再检查两个没有走完的退出流程

真实代码中“启动退出”“停止副作用”“删除实例表记录”发生在不同位置。下面回到[原有单应用实验的 pending、reject、throw、twostep 等场景](04-browser-lab.md)。它们专门检查只观察正常返回看不到的分支。子应用收到的 unmount 事件与宿主收到的 unmount 生命周期事件是两个时间点。前者在等待业务钩子返回的 Promise 之前触发，后者在停止沙盒之后触发。

### 为什么 UMD 卸载钩子同步抛错更麻烦

按 [CreateApp.unmount](../../packages/micro-app2/src/create_app.ts#L453-L525) 中的实际求值顺序阅读。下方省去参数和日志，只保留控制流。

```js
setAppState(UNMOUNT)
try {
  handleUnmounted(options, unmountHook?.(data))
} catch (error) {
  logError(error)
}
```

按 [JavaScript 实参求值规则](https://tc39.es/ecma262/#sec-argument-lists-runtime-semantics-argumentlistevaluation)，函数调用之前先求出它的实参。钩子如果直接 throw，外围 catch 记录错误，`handleUnmounted` 这一次没有进入。若它成功返回 Promise，控制权已交给 `handleUnmounted`，后者对 resolve 和 reject 都有收尾分支。

| 受控输入 | 实际观察 | 能得出的结论 |
| --- | --- | --- |
| 钩子返回暂不完成的 Promise | 120 ms 时应用已不在活动列表，公共补丁尚未恢复。放行后才向宿主发出 unmount | 状态改成 UNMOUNT 早于清理完成 |
| mount 和 unmount 各返回拒绝的 Promise | 控制台记录两次错误，两个生命周期仍触发，两个外层操作都返回 true | 需要另外收集业务初始化和清理错误 |
| unmount 同步抛错 | 先等待 120 ms，再等待 320 ms，外层仍未完成。应用登记和补丁仍在，iframe 组还留有执行窗口 | 本版这条分支未进入正常收尾，不能把活动列表为空当作释放凭证 |

计时窗口只用于识别是否仍在等待。宿主给 Promise 设置超时，无法代替 `sandBox.stop`、移除监听或归还引用。

### 为什么先卸载再补 destroy 会得到另一种结果

比较两条从活动 UMD 应用出发的路径。第一组直接带 destroy 卸载。下面是第二组，先做普通卸载，发送新数据，再补一次销毁。

```js
await microApp.unmountApp('alpha')
microApp.setData('alpha', { value: 'away' })
// 等消息中心完成本轮分发
await microApp.unmountApp('alpha', { destroy: true })
```

[unmountApp](../../packages/micro-app2/src/micro_app.ts#L80-L113) 根据调用时的状态分流。要区分已卸载与保活隐藏。已隐藏对象单独调用普通 unmountApp 可以直接返回 true，传 clearAliveState 会转为普通卸载，传 destroy 才要求完整卸载。已卸载对象又是另一个分支。

- **从活动中销毁**。正常卸载流程进入 `actionsAfterUnmounted`，向沙盒 stop 传入 destroy，也让 clearData 生效。实验中最终销毁活动 UMD 实例后，两个沙盒的计时器都停止。
- **先普通卸载**。with 的 [releaseGlobalEffect](../../packages/micro-app2/src/sandbox/with/index.ts#L343-L359) 在 UMD 且未销毁时不要求清掉定时器。[windowEffect.release](../../packages/micro-app2/src/sandbox/with/window.ts#L349-L374) 因而保留这组浏览器任务。iframe 的 UMD 也保留执行窗口，准备复用。
- **随后销毁已卸载对象**。在实验这条分支上直接调用 [actionsForCompletelyDestroy](../../packages/micro-app2/src/create_app.ts#L594-L599)，删除 iframe、登记和内联脚本信息。没有再次走完整 stop。两组实验的实例表都已清空，查询宿主发给 alpha 的数据仍能读到 away。with 组在之后 150 ms 内继续计时，iframe 组未观察到继续计时。

这是一条可以复现的**清理差异**。不能仅凭短期计数推导浏览器堆永久泄漏。对维护者而言，至少要分别验收登记、窗口、数据、定时器和后续回调。

## 9. 放回 Freelog，先查哪些地方

| 现象 | 第一个本地检查点 | 需要补的证据 |
| --- | --- | --- |
| 同一展品的两个插件互相影响 | [widget.ts](../../packages/freelog-runtime-core/src/structure/widget.ts) 生成的 widgetRenderName、seq 与容器 | 同时记录实例名、展品或依赖身份、挂载代次、最终 URL |
| 回到页面后 SDK 回调先于组件执行 | [数据监听恢复](../../packages/micro-app2/src/interact/index.ts) | 把恢复订阅、补读数据、mount、框架提交分别记时 |
| 主题更新后仍出现旧界面 | [入口和静态资源](02-source-and-cache.md) | 查实际最终请求地址、loader 次数、执行标记和当前沙盒 |
| 插件关闭后仍收到消息 | [旧脚本迟到实验](04-browser-lab.md) | 分辨活跃实例的数据、隐藏实例补读、旧请求回调，以及旧名字指到新容器的情况 |

这里给出的是故障定位顺序。本课实验没有连接线上 Freelog 服务，也没有更改运行时。对应修复应先锁定失败场景，再确认正常重挂、预加载、保活与邻居应用不受影响。

### 用三道题检查自己能不能独立排错

1. reader 退出，页面的 appendChild 仍被改写，能否据此判定 reader 泄漏？先检查 player 是否还在使用公共补丁，再看 reader 自己的监听和计时器。
2. 读到新章节时 isConnected 为 true，是否能立即定位划线？先确认节点属于当前文档和本次挂载，再核对组件提交、布局与可见性。UMD 的暂存文档是一个反例。
3. 回来后阅读器已经显示，为什么等待挂载的代码还没执行？先看收到的是 mounted 还是 aftershow。正常重显不会重新走首次挂载流程。

[继续 · 与 qiankun 3 对照沙盒原理](../framework-comparison/12-sandbox-principles.md) · [按场景复核已有实验](04-browser-lab.md) · [深入挂载身份与资源所有权](16-resource-ownership.md)
