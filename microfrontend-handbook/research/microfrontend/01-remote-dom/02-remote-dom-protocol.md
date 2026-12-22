# 源码拆解 · 按一次按钮，两个线程各做了什么

[专题首页](README.md) · [接入 Vue 与 React](03-framework-integration.md) · [实测记录](04-performance.md)

这里追踪 Shopify [kitchen-sink](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink/README.md) 的计数弹窗。目标是弄清三个动作，首次出现一个按钮、点击后更新一段文本、让远端调用真实弹窗的 `close()`。它们走三条不同的路径。

## 1. 第一个断点放在创建连接之前

| 顺序 | 源码 | 在断点上核对 |
| --- | --- | --- |
| 1 | [host.tsx](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink/app/host.tsx#L24-L52) | 主线程创建模块 Worker 和 ThreadWebWorker。组件表把 `ui-button` 映射到真实组件 |
| 2 | [host/state.ts](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink/app/host/state.ts#L50-L107) | 示例按 sandbox 和 example 的组合缓存接收器。首次选择时创建 SignalRemoteReceiver |
| 3 | [宿主发起 render](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink/app/host.tsx#L86-L96) | `imports.render(receiver.connection, api)` 跨通信边界交付连接和 API |
| 4 | [Worker 入口](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink/app/remote/worker/sandbox.ts#L1-L30) | 先加载 core 和 React 两份 polyfill，再注册远端元素。新建 remote-root、connect、追加到代理 body |
| 5 | [render.ts](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink/app/remote/render.ts#L7-L35) | 按框架动态导入，Vue 和 React 的初始化晚于环境准备 |
| 6 | [Vue 入口](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink/app/remote/examples/vue.ts#L7-L9) · [React 入口](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink/app/remote/examples/react.tsx#L16-L34) | Vue 仍调用 createApp，React 仍调用 createRoot。两者拿到的 root 都在 Worker 内 |

**为什么连接对象里能有函数？** 浏览器的[结构化克隆](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Structured_clone_algorithm)不能克隆函数和 DOM 节点。这里的 [`@quilted/threads`](https://www.npmjs.com/package/@quilted/threads/v/3.0.0) 将可调用对象转为可远程调用的引用。两个线程拥有各自的对象，跨线程调用要等待通信。把同一个对象直接交给裸 `worker.postMessage` 会改变语义，甚至触发 DataCloneError。

**为什么先装环境？** [core/polyfill](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/polyfill/polyfill.ts) 创建的 [window](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/polyfill/window.ts) 来自 [Window.setGlobal](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/polyfill/source/Window.ts#L238-L269)。它给 Worker 提供最小 DOM 接口，同时保留 Worker 自身的通信能力。框架和第三方包可能在模块求值时就捕获 document 或判断浏览器能力。若入口先静态导入业务依赖，在函数里才安装环境，首轮判断已经完成。

## 2. 挂上第一棵树，为什么可能只有一条记录

远端没有真实布局。以 `<ui-stack><ui-text>第 1 章</ui-text></ui-stack>` 为例，先创建一棵未连接的子树，再整体插入根。

1. [RemoteRootElement](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/elements/RemoteRootElement.ts) 把根 ID 设为 `~`。`connect` 会登记连接。如果这时根下已有孩子，会按根的直接子节点生成初始插入记录。
2. [internals.ts](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/elements/internals.ts#L9-L41) 用两个 WeakMap 分别记录节点到连接、节点到 ID 的映射。ID 不能独立于本次连接识别一个实例。不同 Worker 都可能生成 `0`。
3. [polyfill/hooks.ts](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/polyfill/hooks.ts#L20-L73) 在插入时查父节点的连接。组装尚未连接的子树时直接返回。插到已连接的根时，[connectRemoteNode](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/elements/internals.ts#L216-L247) 递归建立连接。
4. [serializeRemoteNode](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/elements/internals.ts#L249-L288) 生成普通数据，带上名称、属性、事件监听引用和递归子节点。子树可以装进一条插入记录，但序列化工作量仍随树的规模增长。

这是 Worker polyfill 安装的同步钩子路径。仓库还有 [RemoteMutationObserver](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/elements/RemoteMutationObserver.ts)，适用于观察已有 DOM 的另一条路径。不可给同一棵树重复安装两条同步机制。

### 四种记录足够表达哪些变化

下面的数组展示单条记录。实际 `mutate` 接收记录列表。ID 仅为示意，枚举依据 [constants.ts](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/constants.ts) 和 [types.ts](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/types.ts#L13-L135)。

| 操作 | 一条记录 | 接收端依赖 |
| --- | --- | --- |
| 新增孩子 | `[0, "~", subtree, 0]` | 先找到父节点，再递归接入子树 |
| 删除孩子 | `[1, "7", 0]` | 按父 ID 与当前位置删除，第三项是下标 |
| 更改文本 | `[2, "9", "第 2 章"]` | ID 9 必须是现有文本节点 |
| 更改成员 | `[3, "7", "press", callback, 3]` | 末位 1、2、3 分别表示 property、attribute、事件监听 |

给父节点的三个孩子标为 A、B、C，连续收到两次 `[1, "7", 0]`。正确结果只剩 C。如果按“相同记录去重”只执行一次，就会留下 B、C。这也解释了为什么不能随意跳过旧批次。需要合并时，优先在业务状态层只产出最终进度，结构变更仍应保持顺序。

## 3. 宿主为什么还要渲染一次

[createRemoteConnection](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/connection.ts#L64-L86) 按记录顺序选择处理函数。下面追本专题的 React 宿主路线，Shopify 默认示例的 Preact 路线另看 [SignalRemoteReceiver](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/signals/source/SignalRemoteReceiver.ts)。

```text
接收器 connection.mutate(records)
  → RemoteReceiver.attach / updateText / updateProperty
  → 更新索引、节点 version 与订阅者
  → RemoteRootRenderer / renderRemoteNode
  → 对应节点的组件或 RemoteTextRenderer
  → React 提交真实 DOM
  → 浏览器后续布局和绘制
```

- [RemoteReceiver](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/receivers/RemoteReceiver.ts#L145-L324) 保存可查询的数据树和父子索引。插入、删除会通知父节点，文本变化会通知文本节点。slot 变化还可能需要通知父节点重新安排孩子。
- [useRemoteReceived](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/react/source/host/hooks/remote-received.ts) 按 receiver、id 和 version 判断变化。建立订阅后立即复查，覆盖“第一次渲染到 effect 安装之间”的更新。
- [renderRemoteNode](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/react/source/host/node.tsx#L11-L44) 按类型处理。文本进入专用组件，注释返回 null，元素通过组件 Map 查找。未映射的 `div` 也会抛错。启动前做组件清单检查，宿主另给每个插件设置独立的错误边界。
- [props-for-element](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/react/source/host/hooks/props-for-element.tsx#L56-L131) 把属性、事件、slot 转成组件参数。它过滤部分保留字段。真正允许哪些组件、属性和 URL 仍由宿主决定。

**重要时序**　Worker 的 Vue nextTick 或 React layout effect 只能证明这一侧更新到了相应阶段。`mutate` 返回也不能证明宿主已经呈现。若插件要在显示后请求滚动定位，宿主应在对应组件提交后提供确认，布局测量由宿主完成。需要等待字体、图片时应单独规定就绪条件。

## 4. 把真实点击送到 Worker

```mermaid
sequenceDiagram
  participant H as 主线程真实按钮
  participant T as RPC 通道
  participant W as Worker 的 ui-button
  participant F as Vue 或 React
  participant R as 主线程接收器
  H->>T: onPress 只提交业务参数
  T->>W: 调用已注册的远端监听引用
  W->>F: 派发 press，首参数进入 detail
  F->>F: 更新 count，修改代理树
  F->>T: mutate 发送变更
  T->>R: 按序更新数据和订阅
  R->>H: 宿主在同一视图提交新计数
```

沿 [elements.ts](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink/app/remote/elements.ts#L22-L57) 查 `ui-button` 声明的 `press`。在 [RemoteElement.addEventListener](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/elements/RemoteElement.ts#L715-L769) 中，未声明为远端事件、也没有对应 property 的监听只保留在本地。已声明事件会把远端 dispatch 函数注册给宿主。

[宿主 Button](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink/app/host/components.tsx#L29-L51) 在真实点击时调用 `onPress`。回到 Worker，[getRemoteEventRecord](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/elements/RemoteElement.ts#L871-L901) 创建 RemoteEvent 并派发，首个参数进入 detail。React 组件用映射接回 `onPress`，Vue 模板监听 `@press`。

**常见误判**　把所有原生标签名都补进 Map，只解决了“能画出来”。普通 button 上注册的原生 click、React 的根事件委托和宿主的真实点击不会自动连成同一条链。输入、焦点和默认行为必须有明确的转发协议。

## 5. 调用方法为何比更新文本更难

以 `modal.close()` 为例。它不走四种变更记录。

1. [远端元素的 methods](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/elements/RemoteElement.ts#L487-L503) 定义包装方法。
2. [callRemoteElementMethod](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/elements/internals.ts#L298-L311) 通过当前对象查 ID 和连接。任一缺失就同步抛出 unconnected node。
3. 宿主 [createRemoteComponentRenderer](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/react/source/host/component.tsx#L108-L155) 通过 ref 与 receiver.implement 登记真实实现。
4. [接收器的 call](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/receivers/RemoteReceiver.ts#L157-L174) 按节点 ID 找方法。节点存在而宿主 ref 尚未登记，也会失败。
5. 真正的 [Dialog 实现](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink/app/host/components.tsx#L66-L95) 调用原生 close，再用 close 事件把结果传回。方法调用成功、弹窗关闭、远端状态归零需要三项观察。

| 看到的错误 | 最早失败位置 | 第一项检查 |
| --- | --- | --- |
| `Cannot call method close on an unconnected node` | Worker 本地查不到节点 | 对象是否被 Vue 包装，节点是否已移除 |
| `Node … does not implement the close() method` | 接收器找不到实现 | 插入是否到达，组件是否已提交，ref 是否提供允许的方法 |
| 方法调用没有返回期待的数据 | 转发层或实现 | 检查下节的 call 返回值以及异步协议 |

## 6. BatchingRemoteConnection 的边界

[源码](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/elements/connection.ts#L25-L66) 给出三个可直接核对的结论。

- 第一次 mutate 建队列并安排微任务，同步后续 append 只继续追加。保序，不压缩重复字段。上游示例直接传入 connection，使用批处理需要主动包装。
- `flush()` 把队列交给底层 mutate，未等待宿主 React 提交。
- 该版本的 `call` 直接调用底层方法，既没有先 flush，也没有 return 底层结果。需要返回值时，应保留原连接的 call，并在宿主确认目标已挂载后再发出请求。

```ts
// 只展示转发职责。宿主提交确认需要另行实现。
const queue = new BatchingRemoteConnection(connection)
const outgoing = {
  mutate: records => queue.mutate(records),
  call: async (id, method, ...args) => {
    queue.flush()
    await waitForHostImplementation(id)
    return connection.call(id, method, ...args)
  },
}
```

上面的 `waitForHostImplementation` 是建议的应用协议。按实例和节点记录已就绪状态，避免错过先到的确认。遇到超时、卸载、节点移除时应拒绝等待。计数弹窗点击关闭时真实 dialog 已存在，实验没有用这段扩展协议。

**继续阅读**　把这三条路径变成工程文件，见[完整项目接入](03-framework-integration.md)。
