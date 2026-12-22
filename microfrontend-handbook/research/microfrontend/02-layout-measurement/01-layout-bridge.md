# 同步布局测量 · 一次坐标读取怎样跨过 Worker

[专题首页](README.md) · [先看 14 个组件样本](01-layout-bridge.validation.md) · [上一轮异步测量](../01-remote-dom/07-ui-runtime.md) · [主题架构选择](../01-remote-dom/09-free-themes.md)

**后续实验**　如果节点页面需要保留现有开窗和资源策略，继续阅读[无跨源隔离的同步布局](02-layout-relay.md)与[双项目验收](02-layout-relay.validation.md)。

**决定是否要同步的关键，在于调用方能不能等到下一次事件。** 先看两段时序，判断两次读能否共用结果。

| 操作 | 能复用什么 |
| --- | --- |
| 读取按钮的宽度，再读取同一个按钮的高度 | 若中途无布局变化，同一份几何快照通常够用 |
| 设置浮层左对齐，读矩形，改成右对齐，再读矩形 | 第二次读取依赖第二次写入。两个矩形可能宽高相同、横坐标完全不同 |
| 用户滚动，列表回调读取当前 scrollTop | 主线程能在发送事件时附上偏移，通常可以避免一次往返 |
| 事件处理器决定取消浏览器默认滚动 | 决定必须赶在主线程事件派发结束前生效，向 Worker 发测量结果也无法回到这个时刻 |

这里的同步指调用方仍能写 `const r = el.getBoundingClientRect()`。主线程负责读取真实 DOM，Worker 在有时限的等待中取回数值。返回的是**主线程执行读取时**的结果。消息在排队时，用户、宿主脚本、动画都可能继续改变画面。

## 1. 先把框架移开

实验包的 `bridge/worker.js` 在加载应用前提供一个独立探针。元素挂到代理 body 后，在同一段同步代码中执行以下操作。没有等待下一帧。

```js
const x = document.createElement('div')
x.style.cssText = 'position:absolute;left:31px;width:110px'
document.body.appendChild(x)
const read = () => [x.getBoundingClientRect().left, x.offsetWidth]
const a = read()
x.style.left = '203px'
x.style.width = '77px'
const b = read()
x.style.left = '17px'
const c = read()
```

| 模式 | a | b | c | 同步往返 |
| --- | --- | --- | --- | ---: |
| 首读后异步请求 | 0, 0 | 0, 0 | 0, 0 | 0 |
| 滚动事件附带样本 | 0, 0 | 0, 0 | 0, 0 | 0 |
| 每次读都同步 | 31, 110 | 203, 77 | 17, 77 | 6 |
| 同一节点连续读复用 | 31, 110 | 203, 77 | 17, 77 | 3 |

这组 0 来自实验代理的缺省值。首次读取后，即便主线程已经测完，Worker 也要等当前调用栈结束才能处理普通消息回包。最后一次只改了位置，宽度仍为 77。只依赖尺寸变化通知会漏掉这种移动。参阅 [Resize Observer 规范](https://drafts.csswg.org/resize-observer/#intro)和 [DOMRect 与滚动坐标](https://developer.mozilla.org/en-US/docs/Web/API/Element/getBoundingClientRect)。

## 2. 底层怎样保留读写顺序

Shopify 的 [BatchingRemoteConnection](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/elements/connection.ts#L11-L65) 默认把写操作留到微任务再提交。若 Worker 此刻直接开始等待，待提交的写就卡在本轮 JavaScript 后面。**先 flush，再要求测量**，这个顺序比共享内存的选型更重要。

```mermaid
sequenceDiagram
    participant C as 组件库
    participant W as Worker 代理
    participant H as 页面主线程
    participant D as Shadow Root 内的 DOM
    C->>W: 改 left 和 width
    C->>W: 立即读取矩形
    W->>H: 先发已排队的变更记录
    W->>H: 同一通道继续发送节点 ID 和读取类型
    Note over W: 仅 Worker 有限等待
    H->>D: 顺序应用记录
    H->>D: 读取矩形、盒模型和选定样式
    D-->>H: 真实数值
    H-->>W: 写入共享区，原子发布状态并唤醒
    W-->>C: 同步返回数值
```

### 实验包中的四个断点

1. **`bridge/worker.js → sample`**　先检查连接状态，再调用 `out.flush()`。一个 Worker 只向自己的主线程端口发送记录和读取请求。两条消息有顺序，整段操作仍可能穿插宿主的任务。若有多条发送通道，要另加提交序号和已应用序号。
2. **`bridge/host.js → apply / snapshot`**　先把记录落到真实节点，随后查节点表。矩形保留小数，offset、client、scroll 分开读，offsetParent 通过节点 ID 返回。CSS transform 会改变视觉矩形，用矩形宽度冒充 offsetWidth 会让缩放计算出错。
3. **`bridge/host.js → measure`**　每个专用 Worker 在初始化时拿到一块 64 KiB 的共享内存。前两个 Int32 分别是状态和字节数。主线程编码快照，先写内容和长度，再用 `Atomics.store` 发布成功或错误状态，最后 `Atomics.notify`。读取出错也要唤醒。主线程不等待 Worker，不依赖下一帧。
4. **`bridge/worker.js → sync`**　发送前把状态置为等待，发送后执行 `Atomics.wait(state, 0, 0, 400)`，醒来后以 `Atomics.load` 判断结果。主线程可能先完成，此时 wait 返回 `not-equal` 也可以成功。实验中 Chromium 的 TextDecoder 拒绝直接接收共享视图，因此先复制有效字节再解码。

[Atomics.wait 的状态与限制](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Atomics/wait) · [HTML 的线程与共享内存边界](https://html.spec.whatwg.org/multipage/webappapis.html#agents-and-agent-clusters) · [Worker.postMessage](https://developer.mozilla.org/en-US/docs/Web/API/Worker/postMessage)

**超时后的处理。** 探针把主线程响应延后到 700 ms，Worker 在 400 ms 等待上限后报 `layout timeout` 并关闭这条同步读取通道。这个实例不再复用槽位。迟到的写无法污染下一次请求。该上限只用于故障验证。实际运行时还要处理实例卸载、节点失效、序号回绕、异常释放和重建。若主线程反过来等 Worker 回调，仍有互相等待的风险。

## 3. 从组件源码判断需要哪种能力

下面按本次构建真正包含的包版本列出相对路径。可以在已安装的包内搜索函数或表达式。传递依赖版本记录在实验包 `THIRD-PARTY.txt` 中。

### React · 一次对齐为什么需要两个矩形

沿 `@rc-component/trigger@2.2.2/es/hooks/useAlign.js` 第 117–226 行阅读。

1. 保存原始位置，创建占位元素，读取原始 offset，避免临时定位影响周围布局。
2. 让浮层临时贴左上角，取目标矩形及浮层矩形。
3. 临时贴右下角，再取一次浮层矩形，随后恢复原样式。
4. 结合可见区域、缩放比例和对齐方向计算最终位置。缩放为零或目标不可见时，这一轮可能提前退出。

观察 `es/Popup/index.js` 的初始隐藏坐标。1200 × 840 视口下，`-1000vw` 和 `-1000vh` 对应 -12000 和 -8400。异步组确实能在真实 DOM 中找到这些位置上的选项。只验证节点存在会把失败算成成功。实验没有硬编码两个角的坐标，也没有让主题传入专用挂载容器。

### Vue · Popper 和日期网格走的是两条路径

- Element Plus 本次解析到 `@sxzz/popperjs-es@2.11.8`。定位要从滚动祖先、定位父元素、边框、transform、overflow 与视口共同推导。页面下滚 82 像素后，即使按钮尺寸没变，它相对视口的 top 也变了。随窗口滚动主动推送目标和浮层快照，足以修正本轮部分控件。
- `element-plus@2.14.0/es/components/date-picker-panel/src/composables/use-basic-date-table.mjs` 第 160–161、223–224 行读取行、列索引。面板能显示仍可能选不中日期。代理在本地从表格行与单元格顺序派生 `rowIndex`、`cellIndex`。只验证了该日历结构，复杂嵌套表格及多个行组还需按 HTML 表格规则补齐。
- 鼠标经过、移出和外部点击依赖事件路径。实验补上真实 pointer 与 mouse 事件、relatedTarget 和部分 window 监听转接。转接到代理 document 只覆盖本轮用例，完整捕获顺序、跨根路径和可信事件语义仍有差异。

### 虚拟列表 · 为何位置正确还会滚错

`rc-virtual-list@3.14.5/es/hooks/useFrameWheel.js` 会在可消费滚轮时取消默认行为，再按帧更新偏移。Element Plus 的 `es/components/virtual-list/src/builders/build-grid.mjs` 要读写内层滚动偏移和可视区域尺寸。两者都要求主线程掌握真实输入的时机。

实验在 Worker 记录节点是否注册了直接、非被动的 wheel 监听。主线程遇到可取消的纵向滚轮，检查事件路径、overflow 为 hidden、滚动范围以及当前方向，满足条件才提前阻止默认动作，然后转发事件。外层文档可滚动，因而能区分命中内层与误滚整页。

**这是有条件的策略。** 注册监听不等于一定会取消默认动作。嵌套滚动、触控板惯性、横向滚轮、边界穿透、缩放手势、passive 和无法取消的连续事件还需要专项测试。主线程不能等 Worker 处理完事件再决定是否取消。详见 [wheel 事件](https://developer.mozilla.org/en-US/docs/Web/API/Element/wheel_event)。

## 4. 哪些读可以合并

本轮 batch 把同一元素的几何和选定样式一起取回。同一段同步代码连续读该元素时，复用这份快照。发送 DOM 变更记录、发焦点和滚动指令、进入下一次清理微任务时都清空复用表。先刷新待提交写入，再查复用表，才能通过第 1 节探针。

- **能节省**　Popper 多次读取同一个节点的矩形、边框与样式。一个布局结果回答多个属性读取。
- **不能保证**　主线程仍可独立滚动和执行动画。仅凭 Worker 没有写入，无法证明宿主布局没变。这个优化有短暂的过期窗口。
- **进一步优化**　高频数值用固定字段的二进制表示，按需求分离几何和样式。让主线程发布滚动、尺寸、字体和外部样式的变更序号。未知写入保守失效。仍需用同一批用例核对正确性和成本。

写入使布局失效后，紧跟的几何读取可能触发[强制布局](https://developer.chrome.com/docs/performance/insights/forced-reflow)。请求数、实际布局次数、主线程工作时间和输入到绘制延迟是四个不同指标。将 JavaScript 移到 Worker 仍然需要页面执行样式与布局计算。

## 5. Freelog 部署前要做的判断

| 条件 | 需要验收的行为 |
| --- | --- |
| 安全上下文与隔离 | 本地实验使用回环地址。部署使用 HTTPS，顶层文档采用 `Cross-Origin-Opener-Policy: same-origin` 和 `Cross-Origin-Embedder-Policy: require-corp`，Worker 入口也有兼容的 COEP。Permissions Policy 允许 cross-origin-isolated，页面和 Worker 两端都做能力检查 |
| 主题资源、插件包、字体、封面、媒体 | 在 require-corp 下，跨源 no-cors 响应需允许嵌入的 CORP。改用 cors 模式还要通过服务端 CORS。credentialless 对跨源 no-cors 省略凭据，涉及登录态的请求要另测 |
| 同步能力不可用 | 在加载依赖同步布局的应用前选择真实文档方案。只有通过异步验收的插件才能选择缓存模式。运行中出现故障时不能无条件重放购买或签约操作 |
| 隔离与信任 | 本轮在同一来源运行自建样本。Shadow DOM、Worker 和共享内存本身不提供第三方代码的完整授权边界。任意主题接入前还要处理资源权限、危险属性、网络能力、资源限额与销毁 |

[页面隔离条件](https://developer.mozilla.org/en-US/docs/Web/API/Window/crossOriginIsolated) · [Worker 隔离检查](https://developer.mozilla.org/en-US/docs/Web/API/WorkerGlobalScope/crossOriginIsolated) · [COEP 资源规则](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cross-Origin-Embedder-Policy)

### 一个与组件无关、却会影响上线的反例

现有 [loginWindow.ts](../../../../packages/freelog-runtime-core/src/structure/loginWindow.ts) 先打开空白页，清空 opener，再调用 location.replace。父页保留窗口引用，每 500 ms 检查关闭状态。若检查开始时已关闭，且会话查询返回未登录，可能提前走到 USER_CANCEL。共享 Cookie 处理的是登录状态，窗口引用受浏览上下文组影响。

实验包 `popup.mjs` 用两个回环端口复刻这三步。通过浏览器目标列表独立确认子窗口还存在，等待约 1.1 秒后再核对父页引用。没有请求 Freelog 服务。

| 父页 | 子页 | 浏览器中子页仍在 | 父页读到 closed |
| --- | --- | --- | --- |
| 无隔离 | 同源 | 是 | false |
| 无隔离 | 跨源 | 是 | false |
| 启用隔离 | 同源且同策略 | 是 | false |
| 启用隔离 | 跨源且无隔离 | 是 | **true** |

这只证明窗口句柄可能失效，线上登录失败与否还取决于真实响应头、可见性策略和会话返回时机。参阅 [COOP 对开窗关系的影响](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cross-Origin-Opener-Policy)。

**平台建议**　先把同步镜像放在独立实验入口。节点域全量开启前，用真实资源和统一登录完成专项验收。若需要取消判断，应以可信的完成信号、会话复核与显式取消作为依据，避免仅凭失联的窗口引用推断用户行为。现阶段可优先让重度依赖原生布局的主题继续使用真实文档。
