# 无跨源隔离的同步布局 · 让普通 Vue 和 React 继续同步读 DOM

[专题入口](README.md) · [上一轮共享内存](01-layout-bridge.md) · [本轮登录、资源与性能验收](02-layout-relay.validation.md)

进一步减少中继等待的做法见[读取预测与临时样式恢复](03-layout-performance.md)，对应[两个项目的性能复测](03-layout-performance.validation.md)。

**可以保留同步 getter，并让节点页面维持普通的跨源策略。** 试验在专用 Worker 内发出同步 XMLHttpRequest，让 Service Worker 直接在浏览器内构造响应。真实布局仍由页面主线程读取。两个项目使用上一轮相同的生产产物，未改组件源码。

本轮建议把它列为**可信应用的可选实验路径**。普通站点的布局成本更低。同步中继每次都要经过浏览器的请求处理流程，启动前还要确认 Service Worker 可用。没有单靠一处浏览器开关就覆盖所有主题的证据。

## 1. 为什么 postMessage 不够

想象 UI 库在同一个函数里做三件事。

```js
popup.style.left = '0px'
const left = popup.getBoundingClientRect().left
popup.style.left = computePosition(left) + 'px'
```

第二行返回之前，调用方必须拿到一个数字。若代理只发 postMessage，回包处理器要等当前 JavaScript 调用栈退出才有机会执行。把 getter 改成 Promise，第三方定位库也得跟着改。循环等待一条普通消息会挡住处理它的线程。

| 方案 | 普通同步 API | 保留应用 Worker | 取舍 |
| --- | --- | --- | --- |
| 滚动事件带快照、ResizeObserver | 可读旧值 | 是 | 可以帮表头和部分浮层，无法回答临时改样式后立刻读取的新值 |
| 共享内存与 Atomics.wait | 可以 | 是 | [上一轮](01-layout-bridge.md)中隔离策略改变了跨源开窗的句柄行为 |
| 同步 XHR 与 Service Worker | 本轮可以 | 是 | 只阻塞应用 Worker，需要浏览器支持和服务工作线程作用域 |
| 真实文档执行 UI | 可以 | UI 留在文档 | 直接使用浏览器行为。自由主题可以优先考虑[真实文档方案](../01-remote-dom/09-free-themes.md) |

思路来自 [Partytown 的同步通信设计](https://partytown.qwik.dev/how-does-partytown-work/)。本实验复用已有的 Remote DOM 代理和原生节点接收器，自己实现测量通道。没有将应用迁移到 Partytown。参考 [XHR 标准](https://xhr.spec.whatwg.org/)和 [MDN 的同步请求说明](https://developer.mozilla.org/en-US/docs/Web/API/XMLHttpRequest_API/Synchronous_and_Asynchronous_Requests)。在页面主线程上发同步 XHR 会阻塞 UI，实验只在 Dedicated Worker 中调用。

## 2. 先把作用域限制住

实验用同源回环地址，页面路径和测量目录分开。示例部署不设置 COOP 或 COEP。正式服务若要注册 Service Worker 仍需要安全上下文，通常是 HTTPS。

| 地址 | 责任 |
| --- | --- |
| `/editor?case=select` | 普通窗口或镜像宿主。主矩阵中 `navigator.serviceWorker.controller` 始终为 null |
| `/assets/*` | Vite 生产 JS、CSS 和路由分块，继续使用原有路径 |
| `/_layout/relay.js` | Service Worker 脚本，注册范围严格为 `/_layout/` |
| `/_layout/mirror.js` | 作用域内的专用应用 Worker，加载原有应用入口 |
| `POST /_layout/read` | 专用中继端点。命中的请求由 Service Worker 构造响应，正常样本中服务器接收数为零 |

一个容易搞反的细节是[注册作用域](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerContainer/register)决定谁由该 Service Worker 控制。受控 Worker 发出的其他资源请求也可能产生 fetch 事件。因此还需要在[事件处理器](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerGlobalScope/fetch_event)里严格过滤方法和完整地址。只在这一个分支调用 respondWith。其他请求交还浏览器，不克隆请求、不改凭据、不加缓存、不代发业务接口。

```js
self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'POST' || req.url !== self.registration.scope + 'read') return
  event.respondWith(read(event))
})
```

实验没有注册根作用域，没有调用 clients.claim 或 skipWaiting，不注销已有的服务工作线程。若页面已有控制器、更宽的注册范围覆盖目标目录、该目录被不同脚本占用，原型在启动应用前放弃中继。此策略仍需考虑注册竞态、版本升级和同一来源上不同业务部署的管理。**窄作用域不能当作权限隔离机制。**

## 3. 一次测量要走两条消息路径

```mermaid
sequenceDiagram
    participant W as 应用 Worker
    participant H as 节点页面
    participant S as Service Worker
    W->>H: 同一消息通道先发 DOM 写入
    W->>H: 发送随机票据、节点 ID 和读取类型
    W->>S: 同步 POST，携带窗口 ID 和票据
    Note over W: 当前调用栈在 send 内等待
    S->>H: 按窗口 ID 找到页面，传递票据与 MessagePort
    Note over H: 两条路径都到达才允许读取
    H->>H: 读取真实矩形、盒模型和部分样式
    H-->>S: 通过专属端口返回测量结果
    S-->>W: 构造 HTTP 响应，结束同步等待
    W->>W: 解析结果，同步返回给 UI 库
```

单看图很容易遗漏一个竞争条件。Worker 发给页面的变更和发给 Service Worker 的 XHR 不在同一条消息队列里。即使先调用 flush，服务工作线程的请求也可能先到。若页面一收到后者就测量，仍可能读到旧布局。

本轮用两个信号配对。

1. **写入通道**　`bridge/worker.js → sample → out.flush()` 提交写入。紧随其后在同一条 Worker 消息通道发送 `{ token, relayRead }`。页面按顺序处理前面的写入，才会看到这个票据。
2. **返回通道**　`relayRead` 为每次读取生成新票据。Worker 发出无正文同步 POST。两个自定义头只携带窗口标识和随机票据，DOM、业务表单和节点内容没有放进请求。Service Worker 通过 [Clients.get](https://developer.mozilla.org/en-US/docs/Web/API/Clients/get) 获取目标窗口，并发送本次专用 MessagePort。
3. **会合点**　`bridge/host.js → pair` 按票据合并 read 和 port。两者都到达才通过节点表读取真实 DOM，再经端口返回。先到的一方只保存状态，主线程不进入等待循环。
4. **解除等待**　`bridge/relay.js → read` 用返回内容构造 Response。Worker 同步 send 返回后立即解析 responseText。这个结果不依赖被阻塞的 Worker 执行消息回调。

这保证本实例先前经同一通道提交的变更已处理。浏览器仍可能在这期间滚动、运行动画或处理宿主代码。窗口 ID 和临时票据用于路由和关联请求，不能证明任意同源应用值得信任。

### 一个独立于框架的短测试

把[前一轮探针](01-layout-bridge.md)原样拿过来。依次写位置和宽度，每次在同一段同步 JS 里读 left 和 offsetWidth。两种无隔离方案都返回 `[31, 110] → [203, 77] → [17, 77]`，各用 3 次往返。页面及 Worker 均报告 `crossOriginIsolated === false`，Worker 里的 SharedArrayBuffer 为 undefined。

## 4. 如何减少往返

**单节点中继 relay。** 一次返回当前节点的矩形、offset、client、scroll、定位父节点 ID 以及选定计算样式。同一段同步代码重复读该节点时复用它。提交变更、发送焦点或滚动指令、清理微任务运行时失效。

**多节点预取 prefetch。** 另保留最近读过的 6 个节点 ID。本次测量顺带取回其中最多 5 个未缓存节点。已经脱离真实节点表的额外项会被跳过。依旧先刷新当前写入，才查缓存。

两个方案都存在短暂的陈旧窗口。Worker 没有写入时，主线程的环境仍可能变化。额外预取还可能触发原本不需要的样式计算。优先用单节点版本定位错误，再按实际调用轨迹判断是否需要扩读。[性能结果](02-layout-relay.validation.md)显示，预取减少了请求，也让回包体积明显增大。

## 5. 登录和资源的保护顺序

1. **先决定能否启动。** 不修改节点站点的 COOP、COEP、登录地址或 Cookie 策略。检查注册冲突。带时限等待激活并获得当前窗口标识。应用 Worker 再通过完整中继执行一次握手，成功后才加载 Vue 或 React。
2. **保留资源基址。** 新 Worker 的脚本在 `/_layout/`。未经适配时 fetch、new Request 与 XHR 的相对 URL 都会跟着脚本目录移动。实验对字符串输入按代理文档当前 URL 解析，保留请求选项和已有 Request。没有处理 HTML base、任意多入口、所有 URL 类型和第三方加载器。详见 [Worker fetch 的基址](https://developer.mozilla.org/en-US/docs/Web/API/WorkerGlobalScope/fetch)。
3. **保留模块加载权。** 代理缺少 modulepreload 能力标志会触发 Vite 的兼容预取，接着动态 import 再请求一次。实验中 link 代理把 modulepreload 视为可识别的可选提示，避免这次兼容 fetch，实际模块仍由 import 加载。这样保住了样本的路径和次数，不能保证与原生预加载有相同的并发顺序和时机。
4. **启动前才允许切换路径。** CSP 禁止注册或目录冲突时，本地可信样本直接在普通文档里载入原产物。生产上应留在现有受支持的运行路径，不应因此把不受信任的应用放进宿主主线程。
5. **启动后禁止自动重放。** 实验让服务工作线程在 650 ms 无回包时返回 504，Worker 的 XHR 另设 1,200 ms 上限，宿主清理未配对票据。失败后停用该同步通道。保留错误，不重载应用，不擅自重试支付、签约或登录。

[Service Worker 可能在空闲时终止](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerGlobalScope)。实验每次请求通过窗口 ID 重新找页面，避免将路由依赖放在 Service Worker 的长寿命内存表里。即便只用专用目录，注册本身也会持久存在。要上线还应设计升级、回滚、实例销毁、限流、响应大小和错误恢复。

**不能把零次网络落地写成永久保证。** 在本轮正常实验里，没有测量请求到达本机 HTTP 服务。若 Service Worker 控制丢失，浏览器仍可能把请求送往真实服务器，同源请求也可能携带 Cookie。实际部署需要预留无业务语义、无副作用的端点，拒绝回落请求，不记录请求凭据或票据信息。
