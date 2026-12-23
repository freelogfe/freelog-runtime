# B5 DOM 清空以后还有哪些影响

[七篇目录](../README.md)　/　B 篇　沙盒的范围与验收标准　/　5 节

左栏按下关闭，页面上已经找不到它的按钮。五秒后，阅读进度却被改回旧值。先想想，浏览器哪里还保存着通往左栏的路？

```text
窗口监听表 ──→ 旧回调 ──→ 左栏组件
待完成的请求 ──→ 成功处理函数 ──→ 宿主提供的保存接口
已打开的连接 ──→ 消息事件 ──→ 旧账号的缓存
```

删除按钮只切断了 DOM 树的一条边。下面把其他入口整理成一份可复查的资源清单。

<a id="b5-1"></a>

## B5.1 事件与时间

先修　[B1.4 统一对照环境](01-contract.md#b1-4)

每登记一件工作，立刻写下谁持有它、怎么停止它、恢复时能否重建。先分清“取消后续触发”和“让已开始的回调失效”。

| 登记处 | 正向操作 | 释放或失效方式 | 必测反例 |
| --- | --- | --- | --- |
| 窗口、文档、节点、消息端口 | addEventListener、onxxx | 以同一目标、类型、函数和 capture 解绑，或适用的 AbortSignal | 匿名包装、同类型多回调、once、覆盖旧属性 |
| 定时器 | setTimeout、setInterval | clearTimeout、clearInterval | 已经进入回调，回调内部又注册 |
| 帧与空闲任务 | requestAnimationFrame、requestIdleCallback | 取消最近仍有效的编号 | 递归调度后还保存第一帧编号 |
| 动画 | element.animate、样式过渡 | 取消动画，管理完成和取消结果 | 退场完成时新弹层已出现 |
| 观察器 | MutationObserver、ResizeObserver、IntersectionObserver、PerformanceObserver | disconnect 或只停止指定目标 | 一个观察器同时服务两个实例 |
| 微任务与异步续体 | queueMicrotask、Promise、await 后续 | 让提交前的有效性检查失败 | 退出前已排队，退出后才执行 |

在控制台试一次。先不执行最后一行，在纸上预测日志。

```js
let active = true
const handle = setTimeout(() => console.log('timer'), 0)
Promise.resolve().then(() => {
  console.log('continuation', active)
  if (active) console.log('commit')
})
clearTimeout(handle)
active = false
```

同一任务内执行时只会看到 continuation false。Promise 的处理函数运行了，但没有提交。若下一次挂载将同一个 active 改回 true，旧回调又可能通过。A3 的独立凭证在这里仍然适用。

<a id="b5-2"></a>

## B5.2 网络与后台执行

先修　[B5.1 事件与时间](#b5-1)

一项“加载批注”可能包含请求、解码、持久化、消息和显示。每一步的停止方式都不同。

| 对象族 | 要记录的句柄 | 停止动作和剩余责任 |
| --- | --- | --- |
| fetch、XHR、流读取器 | controller、xhr、reader | abort 或 cancel，处理拒绝和迟到结果。服务端可能已处理请求 |
| WebSocket、EventSource | 连接、监听、重连计时器 | 取消重连、解绑、close。共享连接先退订本实例 |
| Worker、SharedWorker、Service Worker | 实例、port、注册与客户关系 | 私有 Worker 可终止，共享端口按使用者关闭，站点级注册不能随一栏退出就注销 |
| MessageChannel、BroadcastChannel | 两端、订阅、队列消息 | 解绑、关闭、校验来源与当前会话 |
| Blob URL、ImageBitmap、视频帧 | URL 或显式资源句柄 | 在最后一个消费者结束后 revoke 或 close，并核对在途使用者 |
| 媒体、音频、设备 | track、播放器、节点和上下文 | 暂停播放、断开节点、按所有权停止设备和关闭上下文 |

在 A、B 共用一次请求时，让 A 先关闭。若取消底层传输导致 B 也看不到结果，就把订阅者的寿命和传输的寿命混在了一起。反过来，让两个使用者都关闭，观察无人再需要的传输是否仍在后台重试。至少做这两组。

<a id="b5-3"></a>

## B5.3 地址和存储

先修　[B5.2 网络与后台执行](#b5-2)

地址和持久数据常常没有自然的“退出还原”。

- `history`、`location`、`navigation`。先记录真实 URL、state、前后按钮可到达的页面，再比较插件内部栈。恢复旧地址无法证明新历史项已经消失。
- Cookie。记录域、路径、站点、凭据与 HTTP 可读条件。宿主退出登录应按平台会话协议执行。关闭阅读器不等于用户要求登出。
- localStorage、sessionStorage、IndexedDB、Cache Storage。检查实际来源、顶层页面、存储分区与键的业务归属。给公共键增加应用名前缀只能减少误用。
- 浏览器缓存和模块映射。重复打开记录传输次数、模块求值次数和账号对应的数据。清空一个 JS Map 无法证明所有这些数据都已失效。

使用独立测试来源和唯一测试键。不要用 clear()、全站注销或清理整个数据库来演示插件退出。一次测试只恢复自己写入的内容。

<a id="b5-4"></a>

## B5.4 平台能力

先修　[B5.3 地址和存储](#b5-3)　·　[A2.4 应用间通信](../01-architecture/02-application-contract.md#a2-4)

把“获取用户、发起登录、读取已授权的章节、订阅账号变化”当成四种不同的能力。公开昵称可返回快照，登录由宿主处理，读取付费内容需要按用户和资源校验，订阅还要有停止函数。设备、剪贴板、全屏等能力还受浏览器自身权限和用户激活条件约束。

推演一次账号变化。账号甲发出读取申请，甲退出，账号乙登录，旧响应到达。即使插件名、版本、书号和节点都没换，显示甲的正文仍是错误的。让请求携带当时的会话编号，宿主在交付前核对当前编号。服务端仍需独立检查每次授权。这些手段无法追回已经交给第三方程序的明文。

写下信任前提。对受信任的合作应用，可以用约定减少误写。对不受信任的应用，需要浏览器强制的权限边界、受限消息接口、服务端授权和最小数据交付。两个场景不能共用一份“安全通过”报告。

<a id="b5-5"></a>

## B5.5 形成验收总表

先修　[B5.4 平台能力](#b5-4)　·　[B2.4 程序入口与代码身份](02-javascript-surface.md#b2-4)　·　[B3.5 重挂和残留](03-dom-surface.md#b3-5)　·　[B4.5 生命周期与浮层](04-css-surface.md#b4-5)

从哪里知道是否漏项？先按 B2 到 B5 建立规范接口族，再在目标浏览器列举真实属性，最后补上业务 SDK 和运行期动态入口。以下探针只读属性名和描述符，不调用 getter。针对本地同源测试对象使用。

```js
function inventory(obj) {
  const rows = []
  for (let p = obj, level = 0; p; p = Object.getPrototypeOf(p), level++) {
    for (const key of Reflect.ownKeys(p)) {
      const d = Object.getOwnPropertyDescriptor(p, key)
      if (!d) continue
      rows.push({ level, key: String(key), kind: 'value' in d ? typeof d.value : 'accessor' })
    }
  }
  return rows
}
console.table(inventory(document).filter(row => /query|head|body/i.test(row.key)))
```

这是某次浏览器构建里的可见表面。它枚举不到闭包、词法绑定、浏览器默认动作，也看不出方法返回了哪个内部对象。代理对象的反射本身还可能触发 trap。继续用调用轨迹补足。

| 对象和路径 | 时刻与实际接收者 | 目标 | 能推翻结论的测试 | 当前证据 |
| --- | --- | --- | --- | --- |
| A 保存的窗口回调 | mount，真实窗口或应用视图 | 仅本次挂载有效 | 同类登记两个回调，卸载后分别触发 | 待查 F8、G11 |
| A 的外链 CSS | 动态插入，真实样式表 | 不改变 B | A 关闭后才返回 | 待查 F7、G10 |
| 私有插件历史 | 点击，路由器读取的对象 | 顶层不新增记录 | 执行浏览器后退 | 待查 D10、F8 |

实际填写时增加版本、配置、所属者、共享条件、教学实现、框架实测和证据位置。把“按策略共享、透传、阻止、部分接管、未验证”分别标注。后续每篇都要用这些问题检验自己的解法。

### 本章验收

新加入一个 SDK，每次登录后开 WebSocket，并缓存一份账号信息。按表给出最少的回收验证。关闭 A 只退掉 A 的监听。关闭最后一个使用者才按协议结束连接。切换账号后旧消息不能进入新界面，旧重连不能复活，缓存读取不能返回甲的私有内容。另测一次重新登录能否正常建连，排除永久关闭造成的假通过。

---

[← B4 CSS 要隔离哪些规则及其影响](04-css-surface.md)　·　[七篇目录](../README.md)　·　[C1 浏览器给一张网页提供了哪些边界 →](../03-browser/01-browsing-context.md)
