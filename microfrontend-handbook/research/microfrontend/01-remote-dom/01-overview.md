# 让 Vue 和 React 在 Worker 里运行，谁来画出页面

[专题目录](README.md) · [手册首页](../../../README.md) · [源码路径](02-remote-dom-protocol.md) · [项目接入](03-framework-integration.md) · [性能与兼容性](04-performance.md) · [复现实验](05-component-lab.md)

**宿主不必提供一整套业务组件。** 可以在 Worker 内运行普通 Vue 和 React，由主线程把节点变更直接应用到 Shadow Root。我们在两套页面上实测了这条路径，也找到了它无法透明保留的行为。想先看能否照常开发，直接读[原生 DOM 镜像](06-native-dom.md)。

这个专题独立于手册主线。先从[双项目实验](07-ui-runtime.validation.md)了解如何保留现有开发方式，再用[第四轮 P0 组件实测](../02-layout-measurement/01-layout-bridge.validation.md)检查浮层、表头和虚拟列表。针对[跨源隔离与统一登录窗口](../02-layout-measurement/01-layout-bridge.md)的冲突，第五轮验证了[无需跨源隔离的同步中继](../02-layout-measurement/02-layout-relay.md)，并给出[登录、资源和延迟数据](../02-layout-measurement/02-layout-relay.validation.md)。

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

1. **按钮只更新一个数字，为什么可能发出多条记录？** 从[源码追踪](02-remote-dom-protocol.md)看远端事件、变更记录、接收器和宿主提交。
2. **有一份现成的 Vue 或 React 项目，改哪些文件？** 读[工程接入](03-framework-integration.md)，按构建、组件、路由、样式、退出逐项迁移。
3. **值得为性能迁移吗？** 先看[三种路径的同机对照](04-performance.md)。批处理能改善跨线程开销，直接渲染也必须作为对照。
4. **想亲手复核？** 按[实验说明](05-component-lab.md)重建最小样本，分别撤掉 Vue 的 shallowRef、批处理和 Worker 编译插件。
