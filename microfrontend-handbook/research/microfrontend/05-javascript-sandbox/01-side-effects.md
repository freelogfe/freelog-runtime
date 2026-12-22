# 插件退出后，谁还能执行 JavaScript，谁还能修改页面

[专题入口](README.md) · [上一轮 DOM 所有权](../04-iframe-integration/06-dom-ownership.md) · [双项目实验与复现](01-side-effects.validation.md)

**平台可以通用地撤销自己持有的资源和回调，不能无损冻结任意应用代码。** 这两件事在一个登录场景里就能分清。主题打开登录窗口，插件同时等登录结果。插件退出后，登录窗口应该继续工作，主题仍要收到结果，旧插件却不能再打开签约弹窗。把所有计时器清掉，或者把所有回调延到恢复时执行，都会破坏其中一项。

本轮给跨站 iframe 方案加一层资源管理实验。Vue、React、组件库和业务入口沿用上一轮。实验只在应用旁边添加对照任务，在外层模拟平台服务。生产代码没有改，应用也没有新增生命周期 API。

## 1. 先追一条会留住旧文档的引用

假设长寿命的平台服务在等待一次确认，内页把一个读写输入框的函数交给它。

```js
function subscribe(job, input, generation) {
  job.then(value => {
    if (generation !== currentGeneration) return
    input.value = value
  })
}
```

按顺序做三件事。

1. 让任务一直等待，刷新内页，确保所有旧浮层已经移除。
2. 在任务完成前收集堆快照。旧文档仍可从外层找到。
3. 完成任务。版本检查挡住了写入，闭包此时才有机会释放。

```text
活着的外层窗口
  └─ 待完成任务的 resolve
       └─ Promise → PromiseReaction → 回调闭包
                                       └─ input → 旧 Document
```

这里用输入框解释引用关系。实际探针直接捕获旧 Document，排除了选择器和浮层实现的干扰。两套项目每次刷新五代，单加版本检查仍保留 **5 份**，迟到写入却是 **0 次**。如果只看页面，一定会漏掉这个问题。未完成的 Promise 本身也不必然泄漏，关键是能否从长期存活的对象走到它。可对照 [Promise.then 的处理函数存储规则](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise/then)。

### 把平台订阅变成可以删除的一条记录

```js
// 仅用于平台拥有的一次性通知。数字由该服务单调分配，不复用。
const subscribers = new Map()
let nextId = 0

function deliver(id, result) {
  const fn = subscribers.get(id)
  subscribers.delete(id)
  fn?.(result)
}

// 单独创建处理函数，避免捕获登记函数所处的应用环境
function bindTask(task, id) {
  task.then(value => deliver(id, value))
}

function subscribe(task, fn) {
  const id = ++nextId
  subscribers.set(id, fn)
  bindTask(task, id)
  return id
}

function retire(id) {
  subscribers.delete(id)
}
```

这是实验 `studio.js` 里只会成功的等待任务的简化写法。退出时平台拿编号删记录，外层等待链只需要编号和平台自己的函数。**退出路径和完成路径都要删除订阅**。对可失败的内部任务还要在原有失败分支释放记录，按原接口传递失败。不要在用户的 Promise 上额外安装吞错处理器。若服务端持有整份选项、DOM、事件、原始 resolve 或另一份回调数组，这条链仍然可能存在。

实际的跨站桥接更适合在应用内保存业务函数，宿主只保存实例、文档代、请求编号与可序列化参数。返回消息先核对来源、发送窗口与当前代，再由本地表取函数。旧文档退出时连同本地表一起丢弃。实验的同源内外层有意传过真实闭包，方便在堆上复现风险。不要把该实验写法直接搬到跨源窗口。

## 2. 归属由谁建立资源、谁有权结束它来决定

[上一轮](../04-iframe-integration/06-dom-ownership.md)可以从节点反查浮层。一个给展品请求签约的 Promise，可能根本没有节点。反过来，渲染到了外层文档的输入框，仍属于内层的编辑会话。

```text
H  跨站宿主
├─ 登录会话、共享请求                  可服务多个实例
├─ 插件实例 P₁
│  └─ 常驻外层 S₁                     持有平台代办任务
│     ├─ 旧文档 A₁ 的订阅              刷新时删除
│     └─ 当前文档 A₂
│        ├─ 平台已知的缓存视图         失活时停止显示
│        └─ 应用自己的 JS 与原生资源    执行权留在 A₂
└─ 插件实例 P₂ 与 S₂                   名称相同也有独立身份
```

| 要回答的问题 | 平台可以依赖的证据 | 容易误判的信号 |
| --- | --- | --- |
| 属于哪个实例 | 创建窗口时分配的实例身份、已核对的消息来源 | 插件名、域名、当前有焦点的窗口 |
| 是否属于旧文档 | 每次启动重新分配的文档代 | 相同 URL、同一 iframe 元素 |
| 能否停止这项工作 | 平台创建时保存的取消能力、租用关系 | 发起调用时所在 DOM、最后一次点击 |
| 是保活还是永久退出 | 平台明确的切换、淘汰、导航与卸载 | 节点断开、没有尺寸、页面暂时隐藏 |
| 能否丢弃中间结果 | 已知可以被新值替代的完整状态 | 事件高频、来自同一个地址 |

**最小反例。** 同一个模块函数 `setInterval(refresh, 1000)` 可以刷新当前抽屉的倒计时，也可以续期整个会话。即使准确知道注册时的插件，也无法从这次调用推导出关闭抽屉时应否停止。异步续体、复用模块、跨窗口调用还会让全局的“当前插件”变量失真。按创建窗口隔离能提供默认归属，无法自动提供组件级业务意图。

## 3. 保活、退出和结果交付分开处理

| 阶段 | 应用原生执行 | 平台资源 | 平台界面 |
| --- | --- | --- | --- |
| 活跃 | 正常执行 | 按所有者登记 | 当前代可以更新 |
| 保活 | 交给浏览器和框架 | 停自己的绘制，支持协议的生产者可以协商暂停 | 仅为可替换状态保留最后一份 |
| 恢复 | 不补跑业务回调 | 恢复平台绘制，按协议继续生产 | 再验归属，提交最新快照一次 |
| 永久退出 | 同文档中的已排队任务仍可能执行 | 注销订阅，取消独占任务，归还共享份额 | 旧代永久失去提交权 |

### 3.1 同一页面里暂停

`scope.js` 的 `pause()` 把状态改为 paused，取消平台自己的下一帧动画。应用侧 `setTimeout`、微任务、网络和观察器仍照常执行。平台自己的 `commit(value)` 只记录最新展示值。恢复时先重新校验代号，再显示一次。这样可以节省重复绘制，不会节省应用所有 CPU 或流量。

举例说，实时下载进度可以只显示 86%，不必重绘之前的 81% 和 83%。扣费、签约结果、逐条通知、增量补丁和顺序相关的日志需要独立交付策略，不能套用这条规则。受控的生产者如何真正停下，见[连接与 Worker 对照](01-side-effects.validation.md)。

### 3.2 永久退出

1. **先写入已退出状态**，清掉待显示快照，阻止重入和晚到结果。不要等所有清理结束才置位。
2. 通知独占请求取消。`abort` 监听可能同步创建新资源，已退出时新登记的清理函数应立即执行。
3. 取走清理列表，倒序逐项执行。先拆事件监听，再关生产者。单项异常单独记录，继续下面各项。
4. 共享任务只撤销当前订阅。最后一个订阅者离开后，按任务类型决定是否取消底层工作。
5. 从常驻表删除回调、取消函数和原始对象。诊断只保留编号、时间、原因、计数。再次退出应无操作。

列表本身也有寿命。一次性定时器自然完成时应主动删除清理记录。长寿命请求池也应在正常完成时撤下已失效的取消函数。实验的共享请求只验证两名订阅者和短寿命作用域，未对长期空闲的订阅者做容量验证。

### 3.3 谁触发退出

平台自己卸载插件时应先主动回收，再移除 iframe。内页正常刷新时，本轮用 `pagehide` 通知外层按原 Document 回收。平台能直接控制的视图切换由测试驱动显式通知。未接入业务应用的内部路由、Vue 组件钩子或 React Fiber。

生产方案还要处理页面缓存与异常终止。`pagehide.persisted` 为真时应走可恢复路径，`pageshow` 时重新核对身份和连接。移动端可能完全收不到退出事件，宿主还要在实例卸载或新代建立时主动清旧代，远端会话另设失联过期策略。见 [MDN 的 pagehide 说明](https://developer.mozilla.org/en-US/docs/Web/API/Window/pagehide_event)与 [Chrome 页面生命周期](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)。本轮没有模拟这些平台行为。

## 4. 六类资源应该在哪一层处理

| 资源 | 保活期间可做什么 | 永久退出时可做什么 | 做不到的透明保证 |
| --- | --- | --- | --- |
| 定时器与动画帧 | 暂停平台自己的绘制循环 | 清仍有效的计时器，取消下一帧 | 补跑后仍保持原时间和任务顺序 |
| 三类观察器 | 可重算的布局暂停采样，恢复后重测 | 解除平台的观察，按需求处理待送记录 | 从最终布局还原所有中间变化 |
| Fetch | 读请求可继续，共享时按订阅分发 | 合成取消信号，覆盖等待响应与读正文两段 | 撤销远端已发生的写入 |
| WebSocket | 需服务端配合暂停生产或按游标补取 | 退订、拆监听、独占连接发起关闭 | 静默丢消息后无损恢复 |
| 专用 Worker | 有协议才暂停计算，等待确认 | 支持退出协议时先确认，必要时强制终止 | 外部任意位置暂停并原地续跑 |
| Promise 回调 | 保持原任务顺序，限制平台显示 | 删除平台订阅与强引用，拒绝旧代提交 | 从外部移除任意已登记的反应函数 |

### 4.1 为什么计时器停止后节点仍然活着

读本地 `packages/micro-app2/src/sandbox/with/window.ts` 的 `patchWindowEffect`，依次看 214–215、282–310 和 350–373 行。

1. `setTimeout` 和 `setInterval` 各有一张 Map。值里保存 handler、时间和 args，参数可直接引用 DOM。
2. 单次任务自然执行后，浏览器已经移除定时器，表里没有对应的自然完成删除动作。
3. 两个 clear 方法各删一张表。[HTML 定时器算法](https://html.spec.whatwg.org/multipage/timers-and-user-prompts.html#timers)在同一全局环境共享编号集合，`clearInterval(timeoutId)` 也会停止计时。此时浏览器与表可能各自得到不同结果。
4. `release(clearTimer)` 在开启计时器清理时才遍历并清表。需要继续看具体沙盒选择与调用点，才能估算一次真实挂载持有多久。

[单独抽取四个方法的对照](01-side-effects.validation.md)用单表保存活跃编号和类型。两种清除方法都删同一张表，函数型单次任务在调用用户函数**之前**删除登记，保留原生 ID、参数和回调 this。这样即使回调抛错也不留下登记。这是局部修复方向。不同窗口可以有相同编号，不能把所有实例的数字 ID 混用。字符串处理器、跨窗口借用、绕开代理的原生清除和沙盒快照恢复仍要另验。

### 4.2 观察器的目标、所属文档、注册者是三个概念

节点被迁移以后，观察目标仍是原对象。直接观察原输入框的 MutationObserver，在输入框被移出页面后仍能收到对它的显式修改。观察祖先的 subtree 与直接观察目标也有区别。销毁时按注册者撤销，不能只扫描当前 document。

对于 [MutationObserver](https://developer.mozilla.org/en-US/docs/Web/API/MutationObserver/disconnect)，先 disconnect 会丢未交付的变化。若业务确实要保留，应在断开前取 `takeRecords()` 并按原接口处理。对于 [ResizeObserver](https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver/disconnect) 和 [IntersectionObserver](https://developer.mozilla.org/en-US/docs/Web/API/IntersectionObserver/disconnect)，恢复后重新测量适合“当前位置”类任务。一个观察器服务多个实例时，单个目标退出应优先解除那个目标，整组退出才断开全部。

### 4.3 Fetch 有两次等待，共享请求又多一层归属

```text
网络请求 → 收到响应头 → 读取响应体 → 平台提交
   ↑            ↑             ↑          ↑
 可在等待时取消    已拿到 Response  仍可能拒绝    仍需检查代号
```

平台请求助手先保留显式 `init.signal` 或继承的 `Request.signal`，再与作用域信号用 [AbortSignal.any](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/any_static) 合并。调用方先取消时应保留其原因。`fetch()` 已成功返回不意味着 `response.text()` 一定成功，见 [AbortController.abort](https://developer.mozilla.org/en-US/docs/Web/API/AbortController/abort)。不要把任意失败改成成功或自动重试写操作。

共享请求的控制器属于请求池。A、B 共享一个请求时，各自只有退订权。A 离开后 B 的订阅继续，A 独有的可取消读请求才终止。生产请求池还须按授权身份、实际参数和资源版本隔离，完成时校验仍是同一条请求，防止旧请求删除后来的同名请求。

### 4.4 WebSocket 与 Worker 需要对端确认

收到 pause 指令前，对端可能已经发出第 41 条。实验的生产者先停产，再发 `ACK(pause, 41)`。从确认时点开始计数，恢复确认后验证序号从 42 继续。此处序号仅为示意。对于完全不支持暂停的服务，平台不能靠移除 message 监听来保证无损续传，也不应无限缓存消息。

[WebSocket.close](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket/close) 发起关闭流程，已排队发送的数据并不会由这个调用撤回。实验用服务端 close 回执复核。[Worker.terminate](https://developer.mozilla.org/en-US/docs/Web/API/Worker/terminate) 直接终止执行，不能依赖 Worker 的 finally 完成清理。需要落盘时应先走受控的 stop 和确认，再设置超时兜底。这里只测独占的 Dedicated Worker，不能据此终止其他页面正在共用的 SharedWorker 或 Service Worker。

### 4.5 为什么不接管 Promise.prototype.then

- 对同一原生 Promise 分别执行 `p.then(...)` 和 `await p`，单对象 then 探针只命中一次。[ECMAScript Await](https://tc39.es/ecma262/multipage/control-abstraction-objects.html#sec-await) 会使用内部 Promise 操作。普通 thenable 的同化路径又不同。覆盖 then 无法完整追踪这些续体。
- 从 `then` 返回另一个 Promise，会产生新的等待与错误归属。即使只额外挂一个成功处理函数，未处理拒绝事件也可能指向新链。统一附加 catch 则可能隐藏应用本应看到的 [unhandledrejection](https://developer.mozilla.org/en-US/docs/Web/API/Window/unhandledrejection_event)。
- 在暂停期截住回调，恢复后补跑，它内部的 `queueMicrotask` 也被挪到了恢复之后。[顺序实验](01-side-effects.validation.md)已经给出最小反例。

因此，应用自己的任务继续走原生调度。平台只能撤销自己提供的可退订通知，或在自己真正要显示、发消息、弹框的地方检查提交权限。已经交给应用的 Promise 仍须遵守原接口的完成、失败和取消约定，不能为了省一次过期写入就让用户的 await 永久挂起。

## 5. 回到 Freelog，先处理两条实际调用链

| 本地路径 | 现有责任 | 接入时的约束 |
| --- | --- | --- |
| `packages/freelog-runtime-core/src/structure/loginWindow.ts` 中 `watchLoginOnReturn`、`stopWatching`、`dispose` | 登录窗口有自己的回访监听和轮询清理 | 会话与发起插件分开。插件退出时解除该实例的界面订阅，保留会话结束、共享登录状态和其他订阅者的处理 |
| `packages/freelog-runtime-core/src/bridge/index.ts` 中 `addAuth`、`endEvent`、`clearEvent` | 用展品 ID 归并回调，项里有 resolve、options、widgetName | 增加内部实例、文档代与单次订阅身份。不要在卸载某一个插件时调用会清空整张表的 clearEvent |
| `packages/micro-app2/src/sandbox/with/window.ts` 中 `patchWindowEffect` | 记录沙盒计时器和监听 | 优先复核自然完成、交叉清除、清理开关和长时间保活。先确认哪条沙盒路径被实际启用 |

这里的策略有一个严格前提。**取消 UI 订阅和完成公开 Promise 是两条责任。** 如果当前接口只返回 Promise，应先查清哪些调用者仍活着、原有状态码如何返回，再调整回调表。不能把实验请求池的 `detached` 当成新的签约返回值，也不能把正常的插件关闭当成用户取消登录。

建议先在运行时内部按以下顺序验证，不新增主题或插件接口。

1. 在平台创建实例和接收桥接调用处生成身份，记录平台持有的定时器、监听、独占任务与共享订阅数量。先只计数，不保留原文档。
2. 让旧插件退出，再让另一个插件完成同展品签约和统一登录。校验原状态码、登录回调和 `onUserChange` 的次数，检查旧代没有显示新 UI。
3. 验证保活恢复、账号切换、文档连续刷新和资源正文读到一半取消。每次同时检查服务端连接、旧实例引用和新页面操作。
4. 只有平台能识别的实例、文档、受控视图才能自动触发这些动作。对任意业务组件要求彻底重置时，最强的通用边界仍是丢弃其独立执行环境，并同时回收外部代办任务。这样会失去原来的 JS 内存状态。

本轮完成的是独立实验和源码核对。生产登录、签约、资源下载的接口与行为没有改动，也未做这些生产链路的端到端验证。

继续阅读 [96 条记录，如何验证顺序、取消、连接与内存](01-side-effects.validation.md)。
