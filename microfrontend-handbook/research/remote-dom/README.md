# 让 Vue 和 React 在 Worker 里运行，谁来画出页面

[手册首页](../../README.md) · [源码路径](protocol.md) · [项目接入](integration.md) · [性能与兼容性](measurements.md) · [复现实验](lab.md)

**宿主不必提供一整套业务组件。** 可以在 Worker 内运行普通 Vue 和 React，由主线程把节点变更直接应用到 Shadow Root。我们在两套页面上实测了这条路径，也找到了它无法透明保留的行为。想先看能否照常开发，直接读[原生 DOM 镜像](native-dom.md)。

这个专题独立于手册主线。先从[双项目实验](ui-projects.md)了解如何保留现有开发方式，再用[第四轮 P0 组件实测](p0-layout.md)检查浮层、表头和虚拟列表。针对[跨源隔离与统一登录窗口](layout-bridge.md)的冲突，第五轮验证了[无需跨源隔离的同步中继](layout-relay.md)，并给出[登录、资源和延迟数据](relay-validation.md)。

| 目标 | 先读什么 | 用什么复核 |
| --- | --- | --- |
| 掌握 Shopify 组件协议 | [源码追踪](protocol.md) → [工程接入](integration.md) | [性能与失败输入](measurements.md) · [组件实验](lab.md) |
| 保留普通 HTML、SFC 和 JSX | [原生 DOM 镜像](native-dom.md) | [七组对照实验](native-lab.md) |
| 验证 Element Plus 和 Ant Design | [双项目实验](ui-projects.md) | [路由、动态样式、输入和弹窗的逐项撤除对照](ui-runtime.md) |
| 理解同步布局测量 | [14 条交互路径](p0-layout.md) | [读写顺序、滚轮、性能和开窗限制](layout-bridge.md) |
| 保持节点页面现有跨源策略 | [专用 Worker 与 Service Worker 协作](layout-relay.md) | [登录窗口、资源、故障和延迟验收](relay-validation.md) |
| 优化无隔离同步测量 | [预测下一次读取并处理临时定位](layout-performance.md) | [交互计时、失效反例与压力测试](layout-results.md) |
| 找出滚动、拖拽、动画与鼠标跟随的瓶颈 | [从输入到画面的完整路径](high-frequency.md) | [双项目逐帧对照](motion-results.md) |
| 减少 Tooltip 定位时同步等待 | [主线程布局事务](layout-transactions.md) | [滑块跟手、提示层偏差和回退对照](transaction-results.md) |
| 追踪剩余 585 次同步请求 | [三个布局时点与输入快照](sync-waits.md) | [按请求来源复算收益和额外成本](wait-results.md) |
| 让首次测量提前返回 | [主线程提交后的主动布局反馈](commit-feedback.md) | [约 150 次读取、过点延迟与执行顺序](feedback-results.md) |
| 让手柄和提示层在同一帧过点 | [主线程与 Worker 的帧协同](frame-scheduling.md) | [过点时间、松手值和原生回调差异](frame-results.md) |
| 消除跨线程输入积压 | [Window 原生渲染、独立计算与 JS 隔离](window-worker.md) | [双项目跟手体验、检索负载与执行顺序](queue-results.md) |
| 让跨站 iframe 接近普通页面 | [主题路由、动态高度、浮层与嵌套协议](iframe-integration.md) | [两版 Chromium、双项目及登录资源回归](iframe-results.md) |
| 让主题和插件各自正确处理返回 | [浏览器历史、状态快照与守卫补偿](history-routing.md) | [刷新后退、登录回跳与鉴权对照](history-results.md) |
| 让插件浮层越过槽位并保留原生操作 | [窗口扩展、命中裁剪与焦点归属](layer-boundary.md) | [五类组件、三层嵌套与悬停反例](layer-results.md) |
| 让应用保留原视口，同时把浮层放到外面 | [双窗口分工与文档边界](viewport-design.md) | [媒体查询、滚动和键盘对照](viewport-results.md) |
| 浮层换了文档，仍保留键盘、事件和卸载行为 | [DOM 迁移与事件兼容机制](document-migration.md) | [焦点轨迹、委托与组件重建](document-results.md) |
| 多插件与缓存页面共存，避免误删和泄漏 | [DOM 所有权与生命周期](ownership-design.md) | [嵌套弹窗、异步退出与堆快照](ownership-results.md) |
| 插件退出后回收后台任务，保留原生执行顺序 | [JavaScript 副作用与资源生命周期](effects-design.md) | [定时器、观察器、Fetch、WebSocket、Worker 与 Promise 实验](effects-results.md) |
| 不同应用隔离全局、原型、SDK 和模块状态 | [Proxy、Window Realm 与跨站 iframe](realm-design.md) | [双项目并行、文档换代与堆路径](realm-results.md) |
| 保留 freelogApp 调用写法和可观察行为 | [跨 Realm 通信与对象代理](bridge-design.md) · [接口分类](bridge-inventory.md) | [同步读、微任务、登录回调和对象回收](bridge-results.md) |
| 给完整应用保留独立文档，并定位原沙盒残留 | [同源独立 Window Realm 运行时](window-design.md) | [ESM、DOM、同步 API 与销毁对照](window-results.md) |
| 原样加载展品包，隔离同名文件并保留登录流程 | [同源资源网关与原生 ESM](gateway-design.md) | [分块、CSS、前端库、撤权和登录回跳](gateway-results.md) |
| 展品换版、签约、撤权与切换账号后如何恢复 | [真实授权链与实例生命周期](chain-design.md) | [开发节点观测、异步依赖与双项目回归](chain-results.md) |
| 版本固定后如何撤权、复用字节与切换加载器 | [不可变快照与服务端授权网关](snapshot-design.md) | [真实分块、通知补发、缓存与新旧共存](snapshot-results.md) |
| 把以上实验组装成可运行的内核 | [架构决策、接口与源码阅读路径](kernel-design.md) | [双项目与 micro-app2 对照、组合故障和复现](kernel-results.md) |
| 登录后继续购买，换账号后隔离数据 | [会话、授权与订单的执行顺序](session-design.md) | [并发登录、私密节点、退出换号和交易验证](session-results.md) |
| 旧主题能否沿用 freelogApp，权限怎样收回 | [SDK 兼容层设计](sdk-design.md) · [65 项清单](sdk-inventory.md) | [两套应用的调用、路由与回收对照](sdk-results.md) |
| 节点已按主题选版，新内核应承担哪些职责 | [单版本内核与同版插件挂载](migration-design.md) | [小说、音乐、播客与三款插件实测](migration-results.md) |
| 允许重写入口与 SDK，怎样完全移除 micro-app2 | [独立内核与实例生命周期](independent-design.md) | [六个源码工程与两版浏览器实测](independent-results.md) |
| 第三方应用如何隔离，哪些 SDK 能力仍可同步 | [跨站执行与信任模型](trust-design.md) | [窗口、端口与网关权限实测](trust-results.md) |
| 如何保留阅读与播放界面，又不向第三方交付原文和媒体 | [付费资源的安全交付](delivery-design.md) | [六个工程的内容隔离与撤权实测](delivery-results.md) |
| 选择平台架构 | [受控插件](plugins.md) · [自由主题](themes.md) | 以表单、SVG、同步操作、路由和凭据边界比较 |

## 1. 先分清组件方案里的三棵树

```mermaid
flowchart TB
  subgraph W["插件专属 Worker"]
    S["Vue 或 React 的组件状态"] --> V["框架节点与更新"]
    V --> E["代理 DOM 树：remote-root、ui-button、文本"]
  end
  subgraph H["浏览器主线程"]
    R["接收器保存的数据树：id、属性、children、version"] --> C["受控的宿主组件映射"]
    C --> D["Shadow Root 里的真实按钮、段落、dialog"]
  end
  E -->|"有序变更记录"| R
  D -->|"press 等事件，仅传必要字段"| S
  E -.->|"异步请求 close 等方法"| C
```

- **Worker** 执行组件逻辑和框架更新。它没有页面的真实 document。示例先安装一套最小 DOM 实现，让框架能创建和修改代理节点。
- **Remote DOM** 把代理节点的变更变成记录。接收器还原数据树，宿主决定哪些组件允许出现。跨线程通信由另一层负责。
- **Shadow DOM** 封装主线程的真实节点与样式。浏览器仍在主线程关联的页面上处理输入、布局和绘制。它不负责限制 Worker 发请求，也不会自动搬运插件 CSS。

图中的三棵树是代理 DOM、接收器数据树和真实 DOM。除此之外，Vue 有自己的 VNode，React 有自己的 Fiber。估算内存时这些对象也要计入。第二轮的原生镜像使用节点索引直接改真实 DOM，省去了此图中宿主组件的二次渲染。

## 2. 第一轮实验 · Shopify 实际做了什么

源码固定在 [Shopify/remote-dom 8d65049](https://github.com/Shopify/remote-dom/tree/8d6504993e60433e1366624852cd5b62d20d8bfd)，提交日期 2026-10-30。以下涉及源码行为的结论都针对这一快照。浏览器实验日期为 2026-12-16。

| 对照项 | Shopify kitchen-sink | 本专题对照实验 |
| --- | --- | --- |
| Worker | 示例复用一个 Worker，也有 iframe 选项 | 每个实验新建一个模块 Worker |
| 通信 | [ThreadWebWorker](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink/app/remote/worker/sandbox.ts) 引用 `@quilted/threads` | 同一 RPC 库 3.0.0，统计接收端实际收到的记录和批次 |
| 远端 | [Vue SFC](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink/app/remote/examples/App.vue) 和 [React TSX](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink/app/remote/examples/react.tsx) | 实际编译上述两个示例，另做 Vue 引用修正与 React 回调身份对照 |
| 宿主 | [Preact 组件映射](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink/app/host.tsx#L24-L52) 和 [SignalRemoteReceiver](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink/app/host/state.ts#L72-L83)，渲染在页面 main | React 18 宿主、RemoteReceiver、每个实例独享 Shadow Root |
| 样式 | 普通页面样式，弹窗示例使用文档查询 | Shadow Root 采用独立样式表，按实例查找 dialog |
| 可证明的结果 | 上游有示例及部分端到端用例 | 本地验证了弹窗往返、组件事件、文字增量、生产分块和批处理。没有验证任意工程或真实移动设备 |

源码中的 [core 1.12.1 变更说明](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/CHANGELOG.md#L3-L12) 已将 `DOMRemoteReceiver` 和用于直接挂载的 `RemoteReceiverElement` 标为弃用。下面采用数据接收器和显式组件映射。阅读仓库首页的简化示例时要留意这一版本差异。

## 3. 迁移一款完整阅读器

设页面含章节列表、阅读进度、批注编辑器和支付确认框。先按“能否等待一次异步回复”拆分，框架名称放在第二位。

| 功能 | 放在哪里 | 交互约定 |
| --- | --- | --- |
| 搜索、目录筛选、章节切换、业务状态 | Worker | 输入普通数据，输出章节 ID、状态和受控视图 |
| 章节正文 | 大段落用宿主阅读组件 | 一次给出段落块和标记范围，避免逐字传 DOM |
| 点击批注、更新计数 | Worker 声明交互，宿主发送事件 | 发送批注 ID、动作和版本，接收增量 |
| 中文输入、光标、选区、拖动 | 主线程组件 | 本地即时反馈，语义变化后通知 Worker |
| 真实路由、分享、浏览器后退 | 主线程协调 | Worker 使用内存路由，按导航 ID 请求和确认 |
| 文件授权、购买确认 | 宿主受控服务和服务端 | 以实际连接定位发起者，逐项校验操作，结果绑定请求 ID |

**评审时先挑最难移植的组件。** 一个计数器可以证明通信成功。一个支持中文输入、选区跟随和浮动工具栏的编辑器，更能说明下一份完整项目要改多少。

## 4. 按问题选择下一页

1. **按钮只更新一个数字，为什么可能发出多条记录？** 从[源码追踪](protocol.md)看远端事件、变更记录、接收器和宿主提交。
2. **有一份现成的 Vue 或 React 项目，改哪些文件？** 读[工程接入](integration.md)，按构建、组件、路由、样式、退出逐项迁移。
3. **值得为性能迁移吗？** 先看[三种路径的同机对照](measurements.md)。批处理能改善跨线程开销，直接渲染也必须作为对照。
4. **想亲手复核？** 按[实验说明](lab.md)重建最小样本，分别撤掉 Vue 的 shallowRef、批处理和 Worker 编译插件。
