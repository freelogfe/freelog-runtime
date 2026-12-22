# 主线程提交后的主动布局反馈

[专题入口](README.md) · [上轮剩余请求](03-sync-waits.validation.md) · [双项目对照与反例](04-commit-feedback.validation.md)

上轮把 585 次请求拆成四类，剩下的约 150 次主要集中在每轮定位的第一次测量。现在把问题倒过来。**既然每次拖动都会提交 DOM 变更，主线程能否在写完后立刻测好下一批数据，赶在组件读取之前送回 Worker？**

实验给出了两种答案。React 滑块的许多读取有这个时间窗口。Vue 滑块里 Popper 常常在一次微任务检查点内就读布局，主线程消息来不及被处理。判断一条路径值不值得做，先画时间线，再考虑如何压缩测量数据。

## 1. 谁提交了什么

这里的“提交”特指桥把一批来自 Worker 的节点变更应用到真实 Shadow DOM。它不等于框架完成渲染、浏览器处理完布局或用户看到新画面。把每个时点分开，就能明白为什么组件读得越早，提前反馈越难生效。

```text
Worker     更新状态 → 生成记录 v42 ────────────┐                 读取布局
                                               ↓                     ↑
主线程                                     应用 v42 → 测量 → 发出回包
Worker 消息队列                                              入队 → 执行接收器
```

一次有效命中需要同时满足四个条件。

1. **已经应用。** 测量发生在这批实际写入之后。临时样式尚未提交、滚动仍在排队时不发布。
2. **已经接收。** 调用同步 getter 之前，Worker 的接收器已经执行。仅仅在主线程调用过 `postMessage` 不够。
3. **仍然相符。** 写入版本、票号、真实读取顺序、目标 ID、字段组和内部试算计划必须一致。新的写入先让旧答案失效。
4. **外部条件仍然成立。** CSS、字体、动画、外部滚动和宿主布局都可能脱离桥的版本计数。5 ms 或 18 ms 只是实验设定的年龄预算，不能证明数据正确。

`postMessage` 向接收方调度任务。Promise 回调与 `queueMicrotask` 使用微任务队列。当前检查点可以继续执行新加入的微任务，期间未必有机会执行普通消息任务。[Worker 消息说明](https://developer.mozilla.org/en-US/docs/Web/API/Worker/postMessage) · [微任务执行规则](https://developer.mozilla.org/en-US/docs/Web/API/HTML_DOM_API/Microtask_guide) · [HTML 事件循环规范](https://html.spec.whatwg.org/multipage/webappapis.html#perform-a-microtask-checkpoint)

## 2. 从两条实际调用链理解时间差

### React + Ant Design

```text
rc-slider 处理位移
  → React 更新手柄位置和提示层文本
  → 桥发送节点变更
  → SliderTooltip 安排对齐，部分对齐经过 rAF
  → useAlign 读计算宽高 → 占位、测量、恢复、判断可见性
```

先读 `antd/es/slider/SliderTooltip.js`，再接到 `@rc-component/trigger/es/hooks/useAlign.js`。上轮的首次 `width` 读取已经能带回一整段[主线程布局事务](02-layout-transactions.md)。这次进一步把启动事务的时机移到变更落地之后。

若 Worker 下一次布局读取经过动画帧回调，消息有机会先到。还有一些对齐由其他路径触发，读得很早。不能给所有读取统一减去一帧，也不能把 Worker 的 rAF 当成主线程已经完成绘制的通知。[专用 Worker 的动画帧回调](https://developer.mozilla.org/en-US/docs/Web/API/DedicatedWorkerGlobalScope/requestAnimationFrame)

### Vue + Element Plus

```text
Slider 更新响应式值
  → 组件刷新，桥发送位置、文本等变更
  → nextTick 路径调用 updatePopper
  → Popper 的 Promise 回调调用 forceUpdate
  → 读取定位方式、几何和祖先样式
```

在 `element-plus/es/components/slider/src/composables/use-slider-button.mjs` 里沿 `resetSize`、`nextTick` 和 `updatePopper` 往下走。再打开 `@sxzz/popperjs-es/dist/index.mjs`，搜索 `forceUpdate` 与 `Promise.resolve`。一次看上去“异步”的调用，完全可能在下一条 Worker 消息执行之前读完布局。

可以做一个纸面推演。假设 Worker 发出变更后，只用 0.1 ms 就走到 getter，浏览器稍后才调度回包。将允许年龄从 5 ms 放宽到 18 ms 会有帮助吗？没有，年龄检查只能筛选已收到的结果。把 `await Promise.resolve()` 加到前面也不保证能处理消息。

## 3. 如何只在桥里实现

实验保持 Vite 构建文件不变。新增逻辑集中在实验包的 `bridge/feedback.js`、`bridge/host.js` 和 `bridge/worker.js`。主题仍然同步调用 `getComputedStyle`、`getBoundingClientRect` 和各种布局属性。

### 第一步，观察一次真实依赖

第一次仍走同步中继。桥将近期写入的操作类型、目标 ID 和属性名排列成键，值是后来实际触发的测量描述。描述包含首读字段、节点与字段分组、可选的内部事务。下一次只是知道**该测什么**，几何数据仍由浏览器重新计算。

当前启发式只在按住鼠标期间工作，识别具有外层事务的请求，或以定位样式组开头且至少包含四组读数的批次。只记录最多 32 条变更组成的输入，保留至多 12 个模式。组件类名用于统计来源，不参与反馈选择。没有复用旧坐标，也没有让应用传入一段函数在宿主运行。

### 第二步，随变更附上测量描述

```text
Worker → 宿主    records + version + { ticket, kind, batch, plan }
宿主   → Worker  ticket + version + sampledAt + values + 可选的事务读写序列
```

`host.js` 的 `afterApply` 在 `handle` 消化变更后执行。先检查版本、节点连接状态、分组上限和待提交样式。简单批次只读取请求的字段组。带事务的批次继续用 `preview`，按真实顺序试插占位、测量、恢复、清理。回包包含目标和顺序所需的数据。

这样会增加主线程工作。预测了 200 次、真正使用 100 次时，另外 100 次也可能触发布局及临时 DOM 写入。[上一轮观察器反例](03-sync-waits.validation.md)继续适用。

### 第三步，真实 getter 决定能不能用

```text
先 flush 尚未发送的变更
  → 尝试旧事务的下一步、当前输入快照、当前读窗口
  → 仍缺数据，建立与同步路径一致的完整 batch
  → 核对 ticket、version、顺序、节点和时效
     ├─ 符合 → 消费这份回包一次，填入原有分组
     └─ 过早、过期或不匹配 → 走原来的同步中继
```

对调用者来说，返回值始终是同步 DOM 结果。已经回退的票号不再等待，迟来的回包不能补写新的读窗口。新版本产生时丢弃旧票。窗口尺寸、历史导航和几何通知到达后也会让候选失效。

### 第四步，无收益时停止提前测量

如果某类写入连续 6 次没有成功消费结果，`adaptive` 对之后 32 个同类提交跳过预测，再尝试恢复。一次命中会清零连续失败计数。冷却发生在匹配的写入模式上，其他模式仍可工作。数字是可复现实验参数。

Vue 即使几乎不命中，也可以靠这条规则减少宿主的无效工作。React 则能把一部分预算留给确实用得上的提交。检查 `fb.hit` 的同时，要看 `push.calls`、`push.ms` 和 `fb.skipped`。

## 4. 能否让读得太早的组件等一下

同步 getter 内无法直接 `await` 一条普通消息。另做了一个专门用于探索上限的 `defer` 实验，在 Worker 内包装 `Promise.prototype.then`，识别以前直接触发布局读取的回调。若重复遇见这类回调并且有尚未返回的候选，先挂起回调，等回包、版本失效或 6 ms 定时器触发，再放回微任务队列。

这套方法没有编辑项目文件，却改变了 JavaScript 调度。它只观察部分显式 `then` 调用，函数文本相同也可能捕获不同闭包。它不能证明一个回调可以安全移动。定时器的 6 ms 同样不是执行上限。

```js
// 原先读取排在写入之前
const measured = Promise.resolve().then(() => box.getBoundingClientRect().width)
queueMicrotask(() => { box.className = 'new' })
```

如果推迟第一个回调，旁边这个微任务就可能先写新宽度。此时即使在真正读取时重新同步测量，也只能读到修改后的值。**版本校验可以否决旧数据，无法恢复已经改变的执行顺序。** 因此将这条路径作为反例保留，不能视作透明加速。

## 5. 宿主能否撤回已经发出的结果

假设宿主在采样后注入一条样式，把元素宽度从 130 改为 240 px，Worker 没有提交新变更。`version` 不动，年龄也可能合格。`guarded` 额外观察 Shadow Root 内的结构、属性和文本变化，发现变更时通知 Worker 作废相应票号。新版本到来前解除观察，减少自身写入造成的干扰。

撤回消息也是异步任务。它可能晚到，而且树内观察无法覆盖字体、纯动画、CSSOM 修改、树外容器和所有滚动变化。`guarded` 是针对特定外部修改的补救实验。未知宿主、跨组件样式影响复杂或要求精确即时读数时，应沿用同步路径。

## 6. 从代码到证据

| 需要回答的问题 | 实验包中的入口 |
| --- | --- |
| 为什么同一份数据不能消费两次 | `bridge/feedback.js` 的 `write / receive / take / invalidate` |
| 何时在真实树上测量 | `bridge/host.js` 的 `afterApply / project / preview` |
| 怎么保留同步回退 | `bridge/worker.js` 的 `installReadPlan / relayRead` |
| 怎么检查命中数据是否正确 | `CHECK10=audit` 触发逐项重读，`CHECK10=late` 注入延迟 |
| 如何验证顺序和宿主写入 | `guard.js` 的 `orderProbe / externalProbe`，`order.mjs` 和 `outside-style.mjs` |
| 如何检查手感 | `motion.mjs` 的真实输入与 rAF 采样，`metrics.mjs` 的 `gates` 和 `track` |

下一篇读[请求、跟手性和兼容性对照](04-commit-feedback.validation.md)。先把手柄与鼠标的距离、提示层相对手柄的偏差、回调顺序分开看，再考虑是否值得减少最后几十次阻塞。
