# 谁该等下一帧，谁不能等

[专题入口](README.md) · [上一轮的时序问题](04-commit-feedback.validation.md) · [本轮数据与复现](05-frame-scheduling.validation.md)

当鼠标越过 40% 刻度，组件的值、屏幕上的手柄和手柄旁的数字可能处在三个不同的进度。用户看到的是它们之间的距离。先把它们分开，再决定调度权交给谁。

**这轮的架构选择是让两端各自执行原生帧回调。** 桥可以控制自己的附加测量，有充分依据时可以调整提示层显示。桥没有足够信息替框架决定下一次业务状态。严格依赖浏览器窗口执行顺序的应用，应保留在 Window 中运行。

## 1. 从一次实际拖动倒推时间线

打开实验包的 `report.html`，选 React、153 主对照、原桥、第 1 轮，点击第一段的第 4 根柱子。下面是实际记录，单位为 ms，时间原点是预定拖动起点。

```text
270.9   宿主首次收到越过 40% 的鼠标位置
273.4   宿主应用变更，真实手柄 aria-valuenow 首次达到 40
287.3   采样首次看到手柄中心越线
321.2   采样首次看到 Tooltip 中心越线
```

值只慢了 2.5 ms。再过 13.9 ms 才采到手柄，提示层又晚了 33.9 ms。即使把最前面 2.5 ms 全省了，后面那段也未必消失。**最值得先解决的是手柄已到位而数字还留在原地。**

这条时间线比较同一刻度的首次穿越。这里没有把某个 React 提交强行归给某条鼠标消息。多个输入可能合成一次更新，滑块步长也会让数值提前取整。例如同轮 50% 的值比鼠标早过线 10.6 ms。负数保留在原始数据里，不把它当成预测成功。

## 2. 先把浏览器拥有的两个时钟画出来

```text
窗口     收到输入 → postMessage ──────────────────────────┐
Worker                                                   收到 → 事件 → 框架更新
窗口     应用真实 DOM ←────────── 有序记录 ←───────────────────────────┘
窗口     rAF 观察 → 样式与布局相关步骤 → 可能绘制
Worker   自己的 rAF → 定位库测量 / 写入 → 另一次提交
```

最后两行各自推进。窗口刚进入本轮渲染更新时，Worker 也可能刚开始处理同一帧的回调。此时再从窗口发送“现在开始算”的消息，会多出一次任务派发。Worker 算完还要送回变更，不能据此要求窗口在当前轮绘制前执行这条消息。

- [HTML 帧回调算法](https://html.spec.whatwg.org/multipage/imagebitmap-and-animations.html#animation-frames)给每个目标分别维护有序回调表。取出本次要执行的句柄之后才新增的回调要等后续机会。取消尚未执行的句柄也有语义。
- [窗口的 rAF](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame) 与[专用 Worker 的 rAF](https://developer.mozilla.org/en-US/docs/Web/API/DedicatedWorkerGlobalScope/requestAnimationFrame)各交给浏览器调度。帧标签与进入回调的时刻是两个量。相同标签不能保证同时开始，更不承诺能互相等到对方。
- 两端各自记录 `performance.timeOrigin + timestamp` 和 `performance.timeOrigin + performance.now()`，前者用于配对，后者记录代码真正运行的时刻。参见 [Performance.timeOrigin](https://developer.mozilla.org/en-US/docs/Web/API/Performance/timeOrigin)。相差至多 1 ms 的最近标签才入统计，另留配对数。配对减少时要警惕只剩下来得及的帧。

**不要把桥当成第三个 JavaScript 调度器。** 统一用宿主计时器代发所有帧、把应用的多个回调装进一个函数、把最后一次 move 留给下一帧或延后 Promise 都会引入新的可观察行为。

## 3. 执行顺序的两个不同承诺

### 3.1 桥能保住什么

保留已有事件入口、回调注册与取消、框架状态更新和提交路径。新逻辑不改 Promise、微任务、应用 rAF 或定时器。Worker 用自身原生 rAF 做观测，窗口的帧回调只管理宿主可选工作。两端不互等，也不会截走应用的帧回调。

沿用[原桥输入补取与提交保护](03-sync-waits.md)也有代价。坐标快照过期时会异步补取，等待期间后续输入可以积压。`resumeInput` 可在同一任务里连续派发积压事件，松手还有一次 MessageChannel 让行。保持已有路径和序号递增，仍无法保证所有输入之间都有与 Window 一样的微任务检查点。删除这些等待也有实际反例，见[松手时提交了 84](05-frame-scheduling.validation.md)。

### 3.2 即便没有桥，Window 和 Worker 也可能不同

在完全空白的页面和它创建的原生 Dedicated Worker 各跑一次下列代码。先预测 B 能否被取消。实验包 `native.mjs` 会自动回收 Worker 并记录每个时刻。

```js
const trace = []
let b
requestAnimationFrame(() => {
  trace.push('A')
  queueMicrotask(() => {
    trace.push('micro')
    cancelAnimationFrame(b)
  })
  Promise.resolve().then(() => trace.push('then'))
  requestAnimationFrame(() => console.log(trace))
})
b = requestAnimationFrame(() => trace.push('B'))
requestAnimationFrame(() => trace.push('C'))
```

| 实际执行环境 | 下一帧前的顺序 | B |
| --- | --- | --- |
| 普通 Window | A → micro → then → C | 已取消 |
| 原生 Worker | A → B → C → micro → then | 已执行 |

Chromium 153 和 136 各重复六次，12 组结果一致。此处没有 Vue、React、Shadow DOM、同步中继或运行时。这个结果仅描述所测实现。不要把它外推为所有浏览器的规范要求。

把 B 包进另一个微任务也无法完整模拟页面。A 的微任务还可继续生成微任务。强行多等一轮又会让其他任务进来，影响取消和时间戳。**要求与普通页面严格等价时，应在加载应用前选 Window 执行路径。** 可以让 Worker 做不参与业务回调顺序的独立计算。已运行一半再切线程会失去闭包、焦点和组件状态，不能当作无损恢复。

## 4. 第一层实验，桥只调度自己的测量

从实验包的 `bridge/worker.js` 搜索 `observeFrame`，再到 `bridge/host.js` 看 `hostFrame`、`optional`、`noted` 和 `afterApply`。

1. 拖动开始时观察两端的原生帧标签。Worker 在现有记录上附带最近标签和发送时间，不逐帧要求宿主确认。
2. 主线程收到记录按原路径处理，记录真实值变化。只有提交后本来会做的预测测量进入预算判断。同步 getter、必要的布局事务与变更应用继续走原路径。
3. 取窗口最近至多 9 个落在 5 至 35 ms 的间隔，中位估计周期。观测不足、没有有效标签时沿用旧路径。两端都已有观测时按较早的下一次机会估算剩余时间。
4. 本帧已花在可选反馈上的时间超过限额，或者下一次机会临近，就跳过这次反馈。Worker 如需读取，仍可同步回退。

```js
const left = Math.min(hostStamp + period, workerStamp + period) - now
const nearNext = left < Math.min(3, 0.20 * period)
const spent = usedThisFrame >= Math.min(1.5, 0.09 * period)
if (!nearNext && !spent) measureOptionalFeedback()
```

以上是判定核心，单位为 ms。实际实现另有拖动状态与冷启动检查。它只能决定是否开始一项工作，无法中断已经开始的布局计算。浏览器没有通过这两个时间戳告诉我们真实绘制截止点。试过每帧只测一次后，较早的低价值请求会挤掉更有用的测量。换成按耗时判断也没有稳定减小手柄延迟，因此保留为对照。

## 5. 第二层实验，让提示层跟着已提交的手柄

这里可以利用一个比鼠标坐标可靠得多的事实。**手柄位置已经由组件提交，提示层文本也已经是这个值，只有定位落后。** 宿主可以把这两个真实元素暂时对齐，完全保留组件对值、文案和提交的控制。

| 检查 | 通过后才继续的条件 |
| --- | --- |
| 手柄 | 主键按下命中 `role=slider` 且有 `aria-valuenow`，明确水平、未禁用，节点仍连接 |
| 提示层 | 当前应用只有一个 `role=tooltip`，文本是数值且与当前值完全一致 |
| 关联 | 手柄或其后代通过 `aria-describedby` 指向提示层，或已观测到定位事务的源节点包含提示层且测过该手柄 |
| 位置 | 之前观测到居中，或提示层中心与按下时手柄中心相差不到 1.1 px。提示层在上方，间距 0 至 30 px，横移不超过 64 px，移动后离视口左右边缘至少 10 px |
| 样式 | absolute 或 fixed，当前可见且不透明度至少 0.95，无现有独立 translate 及活动动画，无待完成的临时布局记录 |

每次窗口 rAF 先解除上次效果，读取两者中心，差值为 `(手柄左 + 手柄右 − 提示框左 − 提示框右) / 2`。用暂停的 Web Animations 效果临时平移提示框。应用自己的位置、业务数值、文本、ARIA、轨道和手柄都不改。条件失效就保持解除状态。同步测量及新一批真实写入前也先解除。松手、失焦、取消、滚动、大小变化和页面离开等路径清理效果。

这条策略没有给应用加入组件适配代码，但需要可核实的语义与几何关系。定位事务里的关联属于启发式判断。多手柄、格式化文案、竖向控件、刻意偏移、缩放祖先、可互动浮层和边缘翻转都可能破坏假设。即使没有写内联样式，宿主仍可能从命中测试、动画列表、几何读取观察到变化。**可复用的是检查和撤销机制，不能默认接管任意 Tooltip。**

## 6. 选型与下一步

| 优先级 | 运行时选择 | 理由 |
| --- | --- | --- |
| 页面脚本顺序严格一致 | 应用保留在 Window，桥外工作可放 Worker | 原生 Worker 已有可观察的取消差异 |
| 已接受 Worker 的执行语义 | 保留原桥输入与松手路径，先做被动计时 | 普通负载下去掉等待也没稳定拉近手柄 |
| 只解决已核实的数字提示层错位 | 单独评估实验组 `aligned` | 不依赖帧预算，不必改项目代码 |
| 高负载下必须紧跟手指 | 先验证真实设备和输入队列，必要时保留主线程渲染 | 临时视觉对齐不能补回未提交的业务状态 |

继续读[双项目分段数据与反例](05-frame-scheduling.validation.md)。复核时先看值是否正确，再看手柄，最后看提示层。这三个判断不能互相替代。
