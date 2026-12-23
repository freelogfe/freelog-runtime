# 14 MutationObserver、异步归属与资源回收

[MicroApp 专题目录](README.md) · [上一篇 · 事件登记](13-event-listeners.md) · [第 52 轮实测](../framework-comparison/09-event-lab.md)

A 第一次打开，给宿主侧边栏注册观察器并启动异步请求。A 退出。宿主复用原槽位再次打开同名应用，旧任务刚好返回。打开 DevTools 后看到一个节点带着正确的应用名 alpha，也在当前 alpha 容器里。它仍然可能是**上一次打开留下的旧提交**。

这一篇继续读本地 MicroApp 两条沙盒路径。读入口脚本怎样装载请回到[主课 14](14.md)。这里按可独立验证的时间点拆开问题。

| 判断 | 要取的证据 | 常见误判 |
| --- | --- | --- |
| 哪个文档或者窗口提供 API | API 的实际来源，以及传入的目标对象 | 看代码写在 iframe 里就认为 API 一定由 iframe 持有 |
| 回调属于哪次挂载 | 创建时记录的实例与挂载序号、调用时是否仍有效 | 只看回调执行时的应用名 |
| 修改最终落在哪里 | 保存的节点、调用时查到的节点、真实父节点 | 当前容器里出现了新节点，就认为写入来自新实例 |
| 框架退出时能释放什么 | 登记位置、退出分支、是否保存还原材料 | 看到 unmount 回调就结束观察 |

## 1. MutationObserver 有三条独立的引用

一个观察器至少涉及构造器、观察目标、回调闭包。用同一个构造器观察两个节点，也不代表它们在同一棵树上。只看 `instanceof` 很难判断 [iframe 的构造器转发和实例判断补丁](../../packages/micro-app2/src/sandbox/iframe/window.ts#L49-L102)发生了什么。

- **with** 在 [Window 的 get](../../packages/micro-app2/src/sandbox/with/window.ts#L90-L103)中先查沙盒对象和保留键，普通未覆盖的构造器来自宿主。函数绑定工具会[区别构造函数与需要绑定的原生方法](../../packages/micro-app2/src/sandbox/bind_function.ts#L15-L39)。`document` 本身则是[包住真实文档的 Proxy](../../packages/micro-app2/src/sandbox/with/document.ts#L222-L236)。JS 层能读节点属性，不能据此推断平台接口一定接受这个代理当作 Node。
- **iframe** 先查[显式名单与正则](../../packages/micro-app2/src/sandbox/iframe/special_key.ts#L1-L21)。ResizeObserver、IntersectionObserver 在显式名单内。MutationObserver、requestAnimationFrame 和 cancelAnimationFrame 匹配相应后缀，命中且父窗口存在该属性时，走宿主侧映射。子 document 仍然是子窗口自己的 Document，`body` 等属性又[转向宿主页面](../../packages/micro-app2/src/sandbox/iframe/document.ts#L294-L306)。观察 document 与观察某个可见元素会得到不同结果。

### 选择目标，观察同一次修改

在应用的首次 mount 里执行下面的探针。第一个目标是子应用代码拿到的 document，第二个目标是宿主传入、始终连接的普通兄弟元素。每次由宿主在同一任务中切换两次 `data-lab` 属性，待观察器交付后再进入下一阶段。

```js
function observeTargets(external, report) {
  const observers = []
  for (const [label, node] of [['doc', document], ['outside', external]]) {
    const observer = new MutationObserver(records => report(label, records.length))
    try {
      observer.observe(node, {
        attributes: true,
        attributeFilter: ['data-lab'],
        subtree: true
      })
      observers.push(observer)
    } catch (error) {
      report(label, error.name)
    }
  }
  return () => observers.forEach(observer => observer.disconnect())
}
```

[observer 实验](../framework-comparison/09-event-lab.md)给出两种不同的失败信号。with 调 `observe(document, …)` 抛 TypeError，失败发生在登记时。iframe 的同一调用没有抛错，却看不到宿主兄弟节点的变化。两条路径直接观察真实兄弟节点都能收到两条记录。若故障是“观察器没触发”，先查注册是否成功，再查目标在哪棵树、修改发生在哪棵树。

| 直接观察宿主兄弟元素 | 首次活动 | UMD 普通卸载后 | 复挂后不重复注册 | 从活动状态彻底销毁后 |
| --- | ---: | ---: | ---: | ---: |
| with，无业务清理 | 2 | 2 | 2 | 2 |
| iframe，无业务清理 | 2 | 2 | 2 | 0 |
| 两条路径，普通卸载时 disconnect | 2 | 0 | 0 | 0 |

数字是本轮送达的 MutationRecord 数。2 表示一次回调里有两项变化。iframe 最后一格表示本次没有业务可见的回调，不代表框架逐一找到了观察器并调用 disconnect。对照组在第二次 mount 故意不重建。实际业务若仍需观察，恢复时必须重新选择当前目标并注册。

另做两项交叉检查。

1. [observeinside](../framework-comparison/09-event-lab.md) 把第二个目标换成应用内真实的 `#view`，只修改一次。两边的直接观察器都拿到 1 条记录，iframe 的 document 观察器仍未收到。UMD 复挂后 view 身份相同，直接观察器又收到 1 条。卸载间隙宿主在槽位里找不到 view，没有对旧节点执行写入。不能用这个空档证明观察器暂停了。
2. 完整销毁后，在上表的普通交付检查以外，再改变一次外部元素，立刻经实验保留的观察器引用调用 `takeRecords()`。with 返回 `[1]`，因为 doc 登记失败，只有第二个观察器。iframe 返回 `[0, 1]`，依次是子 document 与外部元素。**外部目标仍在产生记录。** 实验特意保留了观察器，不能拿它来测自然垃圾回收。

### 观察器队列与已经开始执行的任务分开处理

[DOM 规范](https://dom.spec.whatwg.org/#mutation-observers)描述了记录排队和微任务通知过程。已经产生的记录不会因为回调尚未执行就自动失效。以下动作都在一次同步修改之后、交付之前执行。

| [pending 组](../framework-comparison/09-event-lab.md) | 同步拿到多少条 | 之后由回调收到多少条 |
| --- | ---: | ---: |
| 直接 disconnect | 未取 | 0 |
| 先 takeRecords 再 disconnect | 1 | 0 |
| 继续观察，等待交付 | 未取 | 1 |

[disconnect](https://developer.mozilla.org/en-US/docs/Web/API/MutationObserver/disconnect)会丢弃尚未交付的记录。若卸载前要保存最终进度，需要决定是否处理 `takeRecords()` 的返回值。若回调里已经发出请求，disconnect 不会追到请求完成后的 Promise 回调。先停止后续观察，再单独禁止已发任务向退出的界面提交。

引擎自己的 [scopedCSS](../../packages/micro-app2/src/sandbox/scoped_css.ts#L493-L517)有一个针对空 style 的观察器，回调里自行 disconnect。该实现只负责这一枚 style。[退出时逐项释放的范围](../../packages/micro-app2/src/sandbox/with/index.ts#L343-L360)要另查，不能因为引擎也用了 MutationObserver 就认为所有业务观察器都已纳入清理。

## 2. 一段 Promise 跨过了哪种边界

闭包可以记住当时拿到的对象，浏览器允许后续任务再次调用这个闭包。MicroApp 还维护一份临时应用名。把这两件事混在一起，容易得出“await 之后沙盒全部失效”或者“只要函数最初在 A 里定义，所有后续写入都归 A”的相反结论。

### 两个临时值，一份显式标记

1. with 读取 [window 的代理属性](../../packages/micro-app2/src/sandbox/with/window.ts#L90-L103)或 [document 的属性](../../packages/micro-app2/src/sandbox/with/document.ts#L222-L235)时会触发 `throttleDeferForSetAppName`。它更新[模块内的 currentAppName](../../packages/micro-app2/src/libs/utils.ts#L447-L464) 并通过 [defer](../../packages/micro-app2/src/libs/utils.ts#L238-L245) 排一个 Promise 微任务清空。相同名字不重复排队，清空时也没有重新确认前一个写入者。
2. iframe 读取 body、head 等特殊属性可以设置[另一份 iframeCurrentAppName](../../packages/micro-app2/src/libs/utils.ts#L466-L483)。哪些地方取它要逐个读。[普通宿主节点的 markElement](../../packages/micro-app2/src/source/patch.ts#L650-L675)使用 currentAppName，[部分查询](../../packages/micro-app2/src/source/patch.ts#L453-L498)会优先取 iframe 的值。两份字段不可互换。
3. 通过 [with 的 createElement](../../packages/micro-app2/src/sandbox/with/document.ts#L80-L95) 或 [iframe 的 createElement](../../packages/micro-app2/src/sandbox/iframe/document.ts#L85-L102) 创建节点时，函数自己就持有 appName。[插入逻辑](../../packages/micro-app2/src/source/patch.ts#L323-L359)优先采用既有标记，再考虑当前应用名。等待一个微任务并不会把函数闭包和已标记的节点一起清空。

特别注意排队顺序。A 读取代理后排入清空任务 M₁，再排入业务回调 P。当前同步调用还未结束时 B 读取代理，又排入清空任务 M₂。若 P 在执行时没有再次读取代理，M₁ 已经可能清空 B 留下的值。若 P 调用了子 document 的创建方法，新节点仍可获得创建方法闭包中的名字。这是源码时序推演。断点或日志里额外读一次 `window` 的属性，也可能改变待观察的状态。

### 在同一次回调里造三个节点

[context 组](../framework-comparison/09-event-lab.md)先把子应用 document 存进局部变量 d。同一次回调的内部顺序固定，宿主先造一个节点，子应用再造一个，宿主最后再造一个。记下三者各自的 `__MICRO_APP_NAME__`。下表的横线表示读取时没有应用标记。

| 回调的位置 | with，宿主前 / 应用内 / 宿主后 | iframe，宿主前 / 应用内 / 宿主后 |
| --- | --- | --- |
| 首次同步调用 | alpha / alpha / alpha | — / alpha / — |
| 已排队的 Promise.then | — / alpha / alpha | — / alpha / — |
| 紧随前一项排队的 queueMicrotask | alpha / alpha / alpha | — / alpha / — |
| 上述调用之后排队的观察器通知 | alpha / alpha / alpha | — / alpha / — |
| 定时任务与动画帧分别取样 | — / alpha / alpha | — / alpha / — |

要读懂第 2、3 行，先看**谁排在谁前面**。同步阶段安排的清空任务先执行。Promise 回调里读取 `d.createElement` 又设置了一次临时名字，随后安排的清空微任务会排在此前已经排队的 queueMicrotask 和观察器通知之后。后两者就可能看到残留的 alpha。只改排队顺序，回调前的宿主读数也可能改变。这个结果无法证明所有 queueMicrotask 都继承上下文，或 Promise.then 一定不会继承。

再看 [cross 双应用实验](../framework-comparison/09-event-lab.md)。宿主在同一个 Promise 回调中按 A → B → A 的顺序调用各自的节点工厂，每两次之间穿插宿主创建。宿主函数无条件使用自己的 document.createElement，表里记录每个新节点上的名字。

| 路径 | 宿主最初 | A 后宿主 | B 后宿主 | 再次 A 后宿主 | 等该轮清空任务后 |
| --- | --- | --- | --- | --- | --- |
| with | — | alpha | beta | alpha | — |
| iframe | — | — | — | — | — |

两条路径中，三个应用节点都分别得到 alpha、beta、alpha。差异发生在夹在中间的宿主操作。若宿主提供回调专门为自己创建节点，要把这个调用边界加入测试。引擎在[派发宿主生命周期](../../packages/micro-app2/src/interact/lifecycles_event.ts#L47-L69)和[子应用向宿主派发数据](../../packages/micro-app2/src/interact/index.ts#L231-L250)前主动 removeDomScope，就能从这里理解用意。

## 3. 让旧 Promise 在同名新应用中兑现

[async / late / guard](../framework-comparison/09-event-lab.md)用一个可手动放行的宿主 Promise，避免把网速与任务归属混在一起。第一次 mount 保存外层槽位、内部 view、一个已标记的节点和 `window.addEventListener`。等宿主明确确认第二次挂载完成，再让第一个 Promise 继续。

```mermaid
sequenceDiagram
    participant H as 宿主
    participant A as 第一次挂载
    participant B as 第二次挂载
    H->>A: 开始任务，保存旧 view 与外槽
    H->>A: 退出
    H->>B: 同名、同槽位再次打开
    H->>A: 放行旧 Promise
    A->>H: 通过外槽重新查询 view
    H-->>A: 当前连接的 view
    A->>B: 若未检查有效性，旧节点被追加进来
```

| 只改变退出策略 | 旧 view === 当前 view | 第一次任务能否提交 | 后续窗口订阅 |
| --- | --- | --- | --- |
| late，UMD 普通卸载后复挂 | 是 | 两条路径都把节点写进重新显示的界面 | 两条路径都能响应，下一次从活动态完整销毁后不再响应 |
| async，完整销毁再新建 | 否 | 两条路径的旧 view 已断开，重新查询却都能写进当前 view | with 旧监听仍响应，iframe 旧监听没有业务输出 |
| guard，完整销毁且先撤销提交资格 | 未比较，回调在查询前返回 | 都没有提交 | 两条路径都没有走到注册步骤 |

这里重新查找用的是**应用持有的宿主外槽引用**。旧任务能够执行、能够找到新根、能够提交写入是三件事。这组实验没有证明旧沙盒的任意全局 API 在销毁后都继续可用。guard 组在查找之前就返回，避免把新页面是否存在当作旧任务继续执行的条件。

为什么完整销毁还能留下新登记？[with 的 addEventListener](../../packages/micro-app2/src/sandbox/with/window.ts#L249-L263)闭包保存旧事件表。release 已经跑过一次，但登记入口本身没有检查当前实例是否仍有效。旧回调既尝试调用事先取出的 saved，又在兑现时重新读取 window.addEventListener。两次都写到旧闭包管理的资源上。第二个沙盒清理自己的事件表，无法替第一代收拾这两条新增记录。完整销毁重建组在第二代也退出后，两条路径的宿主窗口仍都能查到 saved52、fresh52 各一份登记。iframe 回调未产生业务输出，登记却仍存在。

**挂载序号比应用名更细，还要比沙盒对象更细。** UMD 可以复用同一个沙盒，甚至原样搬回内部节点。只判断 `old.isConnected`、`name === currentName` 或 `old === next` 都不能识别第一行的过期任务。若产品需要跨挂载续办，必须由仍在运行的所有者接手并重新核验当前用户、授权和目标。普通页面请求默认随发起它的那次挂载失效。

## 4. 何时暂停，何时销毁

### 先跟一遍退出路径

1. 在[公开 unmountApp](../../packages/micro-app2/src/micro_app.ts#L80-L138)看状态。对于活动应用，移除元素会进入[断开分支](../../packages/micro-app2/src/micro_app_element.ts#L130-L140)。已隐藏和已经卸载的应用走不同入口。
2. 进入[真正的卸载](../../packages/micro-app2/src/create_app.ts#L453-L473)后先设 UNMOUNT，再调用业务 unmount，返回值作为参数传给 handleUnmounted。看到组件退出函数开始执行时，沙盒还没 stop。
3. [handleUnmounted](../../packages/micro-app2/src/create_app.ts#L484-L525)先给子应用发状态与卸载事件，调用 onunmount，然后才等待可识别的 Promise。判定使用 [toTypeString](../../packages/micro-app2/src/libs/utils.ts#L85-L88)。如果业务启动异步清理却没有返回对应 Promise，引擎没有等待它的依据。返回的 Promise 拒绝时会记录并继续收尾。同步抛出则在调用方 catch，不能直接套用这个拒绝分支。
4. [最终清理](../../packages/micro-app2/src/create_app.ts#L534-L599)会按条件转存 UMD 节点、stop、通知宿主、清空容器引用，完整销毁还要从应用表中删除该名字。iframe 的[移除动作](../../packages/micro-app2/src/sandbox/iframe/index.ts#L146-L159)安排在 defer 中。该微任务并不等待任意外部请求。

这也解释了为什么应在 unmount 开始时先使旧回调失效。若等到卸载动画或请求完成才改标记，前面仍有一段能把旧结果写进界面的时间。

### 四种状态对应的动作

| 路径 | 窗口、文档、数据订阅 | with 定时器 | iframe 执行环境 |
| --- | --- | --- | --- |
| 已加载的 KeepAlive 隐藏 | 记录再释放，显示时恢复 | 保留 | 保留 |
| UMD 普通卸载 | 记录再释放，业务再次 mount 前恢复 | 保留 | 保留 |
| 普通非 UMD 卸载 | 重置快照并释放 | 清理受管定时器 | 安排删除 |
| 活动态直接完整销毁 | 重置快照并释放 | 清理受管定时器 | 安排删除 |

表中“释放”表示源码调用了对应方法，实际是否匹配原生登记要回看[上一章](13-event-listeners.md)。对照 [with stop](../../packages/micro-app2/src/sandbox/with/index.ts#L189-L239)、[with 的清理条件](../../packages/micro-app2/src/sandbox/with/index.ts#L343-L360)、[iframe stop](../../packages/micro-app2/src/sandbox/iframe/index.ts#L208-L248) 和 [iframe 的释放范围](../../packages/micro-app2/src/sandbox/iframe/index.ts#L327-L359)。

**隐藏与复挂必须用不同的信号确认。** [renderApp](../../packages/micro-app2/src/micro_app.ts#L223-L267)将一般参数原样交给 setAttribute。[KeepAlive 分支](../../packages/micro-app2/src/micro_app_element.ts#L514-L519)读取 `keep-alive`，配置时要用带连字符的键。已加载页面的[隐藏流程](../../packages/micro-app2/src/create_app.ts#L601-L644)先发 afterhidden，接着才搬出节点、记录并释放部分全局作用。[显示时](../../packages/micro-app2/src/create_app.ts#L647-L698)先指定新容器并恢复记录，再发 beforeshow，最后搬回节点并发 aftershow。要读布局至少等节点重新接回，不能仅等 beforeshow。

[hidden 组](../framework-comparison/09-event-lab.md)保留原 micro-app 元素并重新连接它，两个沙盒都得到 `afterhidden → aftershow → unmount`，内部 view 严格相等。隐藏期间修改两次宿主侧边栏，两个应用观察器都收到了 2 条记录。若测试里只看第二次挂载后节点相等，就与上面的 UMD 复挂无法区分。

### 还有一种“销毁”，入口已经不同

先做 UMD 普通卸载，再调用 `unmountApp(name, { destroy: true })`。如果此时已经是普通已卸载状态，且没有预渲染，[公开入口](../../packages/micro-app2/src/micro_app.ts#L83-L96)直接调用 [actionsForCompletelyDestroy](../../packages/micro-app2/src/create_app.ts#L594-L599)。这里删除 iframe、内联脚本记录和应用表项，并未再走一次 with 的 `windowEffect.release(true)`。因此不应把“普通卸载 → **复挂** → 活动态完整销毁”的测量结论套给这个分支。可专门保留一个观察用的 interval 计数器比较两条路径。该项按源码推演。

## 5. 每种资源都有自己的清理条件

### 计时器与帧回调

with 的 [setInterval 与 setTimeout](../../packages/micro-app2/src/sandbox/with/window.ts#L282-L310)把任务交给宿主，分别用 Map 保存 id 对应的 handler、timeout、args。[release](../../packages/micro-app2/src/sandbox/with/window.ts#L349-L373)只在 clearTimer 为真时遍历两张表。record 与 rebuild 恢复的是事件，没有把存活的 interval 重新启动。因此普通卸载期间观察到的计数增长可能来自同一个周期任务。

- 一次性 timeout 到点执行时，包装函数直接交出的原 handler 不负责从框架 timeoutIdMap 删除条目。不能用“回调已经执行过”认定 Map 也已清空。要核对当前使用者是否还持有这张表。
- [浏览器的定时器规范](https://html.spec.whatwg.org/multipage/timers-and-user-prompts.html#timers)中两个 clear 方法共用底层 ID 表。with 自己却按方法名称分别删 Map。交叉 clear 时浏览器可以停止任务，而框架侧的另一张表仍留记录。
- iframe 的 windowEffect 没有上述两张计时表。隐藏与 UMD 复挂时执行窗口仍在。动画帧 API 又有前面的宿主映射。不能用一个 interval 的结果推断所有 API 都被取消。

[计时器对照](../framework-comparison/09-event-lab.md)同时调用 `window.setInterval` 与裸名 `setInterval`，分别在活动、普通卸载后、同一 UMD 再挂、活动态销毁后比较计数是否增长。两条沙盒路径两种写法都得到 **增长、增长、增长、不再增长**。这是有限观测窗口内的行为，未证明浏览器堆中已没有旧闭包。

[评论插件](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/comment-widget/src/components/CommentWidget.vue#L725-L741)在 onMounted 里同时登记三个窗口监听与 100ms 初始布局检查。onUnmounted 移除了三条监听，却没有保存计时器 ID。[comment / commentfix 对照](../framework-comparison/09-event-lab.md)只关闭 Vue 组件，保留微应用运行。两条 MicroApp 路径原片段中的两次布局检查都晚于组件关闭才执行。保存并清理 timer 后均为零。实验使用计数函数替代布局读取，没有断言真实插件在回调里一定抛错。

### 请求、数据中心与平台回调

| 资源 | 本地代码能确认的动作 | 应继续查什么 |
| --- | --- | --- |
| fetch、XHR | with 在[请求包装](../../packages/micro-app2/src/sandbox/request.ts#L20-L57)中补全路径并清临时 DOM 作用域。iframe 可通过 [base](../../packages/micro-app2/src/sandbox/iframe/index.ts#L416-L430)影响地址解析 | 发起者是否保存 AbortController 或 XHR，响应返回时本轮是否仍有效 |
| EventSource | with 的[专用集合](../../packages/micro-app2/src/sandbox/request.ts#L81-L123)按应用名保存实例，close 删除记录，默认普通退出或活动态销毁有[显式清理](../../packages/micro-app2/src/sandbox/with/index.ts#L213-L226) | 这条分支不包含所有网络连接。普通 UMD 复挂保留期间是否需要继续收消息 |
| MicroApp 数据订阅 | [快照与恢复](../../packages/micro-app2/src/interact/index.ts#L278-L320)区分全局与应用内监听。全局回调上还写有[应用名与自动触发标记](../../packages/micro-app2/src/interact/index.ts#L33-L41) | 共享回调会不会覆盖属性。清订阅与清缓存数据是不同操作 |
| Freelog 登录通知 | [onUserChange](../../packages/freelog-runtime-core/src/bridge/eventOn.ts#L15-L23)将函数加入运行时数组。宿主[窗口初始化](../../packages/freelog-runtime-core/src/bridge/eventOn.ts#L49-L63)是另一层常驻监听 | 先分清宿主何时检测到用户变化、订阅如何消费，再看回调是否仍能写当前页面。不能在某个插件退出时顺手关掉宿主公共监听 |

最后一行只追踪源码责任。当前 [notifyUserChange](../../packages/freelog-runtime-core/src/bridge/eventOn.ts#L35-L47)还有待处理登录的分支，处理用户变化后也有清空数组的逻辑。MicroApp 清理自己的窗口和事件中心记录，无法据此推断这个外部数组状态。本轮没有修改或调用真实登录流程。

## 6. 三次完整销毁，比一次空白页面更能说明问题

[cycles 组](../framework-comparison/09-event-lab.md)每轮重新加载同名应用，在窗口以 capture 为 true 注册监听，同时观察同一个宿主元素。完整销毁后，宿主派发一次窗口事件、修改一次目标属性。连续做三轮。freed 组只增加业务卸载时的精确 remove 与 disconnect。

| 组别 | 每轮销毁后收到的窗口回调数 | 每轮销毁后观察器业务回调数 | 第三轮后宿主同类型捕获登记 |
| --- | --- | --- | ---: |
| with，依赖框架 | 1 → 2 → 3 | 1 → 2 → 3 | 3 |
| iframe，依赖框架 | 0 → 0 → 0 | 0 → 0 → 0 | 3 |
| with、iframe，主动清理 | 0 → 0 → 0 | 0 → 0 → 0 | 0 |

这三列需要不同的工具。前两列来自用户代码的执行记录，最后一列通过浏览器调试接口查看宿主 Window 的真实监听。已能确认登记残留、with 累计执行和显式释放后的行为变化。要继续证明长期内存增长，还需撤掉保存实例的调试引用，在固定工作负载和回收条件下比较堆快照，查找从长期存在的 Window、DOM、SDK 回调集合到旧组件的持有路径。

### 一个按挂载释放的最小示例

下面的教学例子把资源绑定到一次挂载。`changes` 是实际需要观察的元素，`pending` 是已经存在的业务 Promise。宿主上注册的函数和对应的清理动作放在同一闭包内。

```js
function connectPanel({ changes, pending, redraw, commit, reportError }) {
  let alive = true
  const refresh = () => {
    if (alive) redraw()
  }
  const observer = new MutationObserver(refresh)
  observer.observe(changes, { childList: true })
  window.addEventListener('resize', refresh, true)
  const timer = window.setTimeout(refresh, 100)

  pending.then(value => {
    if (alive) commit(value)
  }).catch(error => {
    if (alive) reportError(error)
  })

  return function dispose() {
    if (!alive) return
    alive = false
    window.removeEventListener('resize', refresh, true)
    window.clearTimeout(timer)
    observer.disconnect()
  }
}
```

每次挂载都调用一次 `connectPanel`，退出时执行该轮的 `dispose`。旧 Promise 完成后依然可以进入自己的回调，但它读到的 `alive` 不会因为下一次挂载变回 true。若业务需要真正取消请求，应同时使用请求接口支持的取消能力。

这里假设 `redraw` 只更新观察范围外的内容。若它也增删 `changes` 的直接子节点，要先判断是否确实需要更新，避免绘制反复触发观察器。

这个例子不改 Promise 的排队顺序，也不把所有隐藏都视为销毁。需要背景播放的主题可以把播放器移交给寿命更长的拥有者，隐藏态停止依赖布局的观察与绘制，重新显示时用当前根恢复。清理前先决定是组件、这次挂载、整个沙盒，还是宿主会继续持有资源。

[回到 MicroApp 专题](README.md) · [核对浏览器记录](../framework-comparison/09-event-lab.md) · [下一篇 · 异步执行上下文](15-async-context.md)
