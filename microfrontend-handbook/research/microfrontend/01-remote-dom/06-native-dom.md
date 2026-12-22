# 普通 Vue 和 React 能否直接把 DOM 写入另一个线程

[专题入口](README.md) · [可复现实验](06-native-dom.validation.md) · [受控插件](08-controlled-plugins.md) · [自由主题](09-free-themes.md)

后续已用相同思路验证两份可独立运行的前端项目，见[Vue + Element Plus 与 React + Ant Design](07-ui-runtime.validation.md)。本页保留基础实验，便于先理解代理节点与真实 DOM 的差别。

**可以让开发者照常写原生标签。** 本次把同一份 Vue SFC 和 React TSX 放入 Worker，用一个通用的节点接收器在 Shadow Root 内创建 HTML 和 SVG。宿主无需再为每个标签实现 Vue 或 React 组件。框架仍会在 Worker 内计算差异。

能同步的范围取决于一个具体问题。开发者这行代码执行完之前，需要浏览器立刻告诉他什么？写文字可以排队，读取此刻的排版尺寸、阻止刚发生的默认动作，则需要真实页面参与。

## 1. 三种“提供组件”经常被混为一谈

| 谁提供什么 | 在这个实验里是谁负责 | 是否要逐个实现 |
| --- | --- | --- |
| ChapterList、BookCard 等业务组件 | 主题或插件作者使用普通 SFC 或 JSX | 宿主无需知道它们的名字 |
| button、input、svg 等原生节点 | 主线程调用浏览器节点 API | 用通用指令和能力表。表单、命名空间等特殊语义需要单独适配 |
| 支付确认、文件授权、选区工具栏等功能 | 可以由平台提供服务或主线程控件 | 只为确实要求权限或同步操作的功能设计 |

Shopify 的 [kitchen-sink](https://github.com/Shopify/remote-dom/tree/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink) 选择自定义元素和组件表，方便平台掌握交互与视觉。[上一份实验](05-component-lab.md)沿用了这个选择。这里移除宿主 React 视图树，直接消费原生节点变更。

```mermaid
flowchart LR
  subgraph W["Worker"]
    A["普通 SFC / JSX"] --> B["Vue runtime-dom / ReactDOM"]
    B --> C["代理 DOM 与本地事件系统"]
  end
  subgraph H["页面"]
    D["校验并执行有序变更"] --> E["Shadow Root 内的真实 DOM"]
    E --> F["同步决策与事件采样"]
  end
  C -->|"批次、节点 ID、变更"| D
  F -->|"目标 ID、值、按键、版本"| C
  E -.->|"异步尺寸或焦点回执"| C
```

Shadow Root 下再放一个独占的 div。样式表、浮层区和诊断信息放在 div 外面，否则宿主插入一个额外节点，远端的第 0 个孩子就会指错。两边持有不同的节点对象，通过 ID 对应。浏览器[无法结构化克隆 DOM 节点和函数](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Structured_clone_algorithm)。

## 2. 从代码追到传输层

以 `<button><span>0</span></button>` 为例。业务代码在按钮上监听点击，手指落在 span 上。

1. Vue 或 React 在代理文档中建立普通节点。[Shopify 的 Worker 钩子](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/polyfill/hooks.ts#L22-L73)监听插入、删除、文本、设置属性、删除属性。普通标签的 className 可通过 setAttribute 进入这条链路。
2. 插入已连接的根时，[序列化函数](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/elements/internals.ts#L249-L288)输出节点 ID、类型、localName、成员和子树。可以把整个按钮一次插入。后续文本修改按节点 ID 下发，某些框架路径会删除并重新插入文本。
3. [DOMRemoteReceiver](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/receivers/DOMRemoteReceiver.ts#L332-L393) 已经能用 document.createElement 直接建立真实标签。[1.12.1 变更说明](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/CHANGELOG.md#L3-L12)将它列为弃用。本研究保留它做对照，另写一个极小的原生接收器验证替代路径。弃用说明没有给出“禁止镜像”的结论。
4. 普通元素的 [addEventListener](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/polyfill/source/EventTarget.ts) 注册在代理树中。上述五个钩子没有把所有原生监听自动变成远端回调。旧接收器即使得到事件回调，也会[过滤非当前元素目标并只传 detail](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/receivers/DOMRemoteReceiver.ts#L677-L704)。span 里面的点击无法靠这个规则透明还原。
5. 实验在真实挂载区内捕获一次事件，取 composedPath 的第一个节点，取回它的 ID。Worker 在对应 span 派发一次带 bubbles 的代理事件，沿代理树传播，Vue 注册的监听和 React 的根委托分别接住这次点击。逐层向 Worker 发送同一个点击会造成重复调用。

一次交互的示意记录如下。实际 ID 由每个会话生成。

```text
主线程收到   [0, "~", {id:"4", type:1, element:"button", children:[…]}, 0]
用户点击     目标是按钮内的 span，ID 为 "5"
Worker 收到  {type:"click", id:"5"}
Vue / React  找到按钮上的处理函数，count 从 0 变为 1
主线程收到   [2, "6", "1"]，或同等效果的一对删除、插入记录
```

这里没有 postMessage 一段可执行 JS，也无需把 Virtual DOM、Fiber 或组件实例交给宿主。原生接收器仍要负责所有跨线程写入的权限、顺序和对象生命周期。[AMP WorkerDOM 的兼容清单](https://github.com/ampproject/worker-dom/blob/main/web_compat_table.md)也值得对读，它尝试模拟的浏览器接口比这份实验丰富。

## 3. 七组对照说明什么

2026-12-16，Windows 上的 Headless Chromium 128、136、153。Vue 3.5.44 与 React 18.3.1 各跑七种配置，同一份业务组件均未引入平台控件。每个版本均通过 14 组预期断言，**断言包含故意保留的失败行为**。实验入口和源码见[复现讲义](06-native-dom.validation.md)。

| 模式 | 相比上一组的改变 | 点击内层 span | 文本框初值 | 输入 abc 后旁边的状态文字，Vue / React | 复选框最终状态 | 内联红色 | 真 SVG |
| --- | --- | --- | --- | --- | --- | --- | --- |
| plain | 只同步节点和属性 | 无反应 | 空 | start / start | 勾选 | 无 | 否 |
| bridge | 增加真实事件采样与 Worker 派发 | 计数 1 | 空 | abc / start | 勾选 | 无 | 否 |
| intent | 主线程预先取消该复选框点击 | 计数 1 | 空 | abc / start | 未勾选 | 无 | 否 |
| extended | 补输入环境、value 和 color | 计数 1 | start | abc / abc | 未勾选 | 有 | 否 |
| native | 换自写原生接收器，补命名空间 | 计数 1 | start | abc / abc | 未勾选 | 有 | 是 |
| shadow | 同一组件直接挂真实 DOM，筛选交给 Worker | 计数 1 | start | abc / abc | 未勾选 | 有 | 是 |
| frame | 同一组件在独立来源的 iframe 内运行 | 计数 1 | start | abc / abc | 未勾选 | 有 | 是 |

最后两行是独立基线。镜像的前四组用上游弃用接收器做对照。所有能更新计数的组都能通过 class 使按钮上边框从规则定义的 2px 切换为 7px。普通页面和 iframe 的回调可以取得真实的 getBoundingClientRect 方法，Worker 内运行的回调读到 undefined。这里检查了方法是否存在，未验证测量数值。

### 3.1 为什么输入框肉眼正常，React 状态却没更新

在 bridge 组，真实输入框已经显示 abc，旁边由 React 状态渲染的 p 还是 start。对照输入框的 value、代理值和业务状态，才能发现这次丢失。

- Vue 的 [vModelText](https://github.com/vuejs/core/blob/v3.5.44/packages/runtime-dom/src/directives/vModel.ts) 会在输入事件中读取元素的 value。实验在派发前恢复值，所以简单文本可以更新。但初始化时框架对代理节点的 value 赋值仍需要显式通知宿主。
- React 的 [ChangeEventPlugin](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/events/plugins/ChangeEventPlugin.js) 要根据环境和 input 类型选择路径。[inputValueTracking](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/client/inputValueTracking.js) 还会区分框架写入和用户编辑。
- 在扩展组，加载 ReactDOM 前准备输入事件能力和 type。在 Worker 元素上实现 value 访问器。框架写入经过 setter，同步给真实节点。用户输入通过底层值更新，再触发 input。若两种方向都走 React 包装过的 setter，框架可能以为新值自己已经写过。

分别撤掉输入事件能力、type 读取、用户编辑与框架写入的区分，三次 React 的状态文字都重新停在 start。这个适配仅覆盖测试的文本框。复合输入、格式化回写、光标和撤销需要额外设计，详见[插件中的输入责任](08-controlled-plugins.md)。

### 3.2 为什么 class 能工作，style.color 和 SVG 会失真

`className` 在 [Element](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/polyfill/source/Element.ts) 内反射为 class 属性。`el.style.color = 'red'` 修改另一个对象，[React polyfill](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/react/source/polyfill.ts#L23-L63) 只提供部分接口，并没有把这次写入变成真实 CSS。实验拦截这一项颜色写入，输出受限的样式值。实际项目还要定义 cssText、setProperty、清除旧样式、CSS 变量与优先级。

SVG 的失败更隐蔽。元素名和层级都对，查询也能找到 circle。上游序列化结构没有传 namespaceURI，宿主使用 createElement，得到的节点不属于 SVG。native 组把命名空间补入插入记录，按类型使用 [createElementNS](https://developer.mozilla.org/en-US/docs/Web/API/Document/createElementNS)，检查真实 circle instanceof SVGElement 通过。还要扩展 MathML、foreignObject 和带命名空间的属性时，需要分别传输元素及属性的命名空间。

### 3.3 为什么取消事件是时间问题

```mermaid
sequenceDiagram
  participant H as 真实复选框
  participant M as 主线程监听器
  participant W as Worker
  H->>M: 产生可取消的 click
  M->>W: postMessage 发送点击快照
  M-->>H: 同步监听返回，未取消
  H->>H: 保留勾选状态，继续触发 input
  W->>W: 在代理 click 上 preventDefault
  W-->>M: 回执显示 defaultPrevented 为 true
```

bridge 组两套框架的处理函数都执行一次，代理事件报告已取消，真实框仍被勾选。intent 组把**该复选框需要阻止默认行为**这个决定提前交给主线程，真实框保持未勾选。实验预先知道这条规则，没有自动分析回调。

[postMessage](https://developer.mozilla.org/en-US/docs/Web/API/Worker/postMessage)安排另一项任务。真实点击只参考自己事件的取消状态，不能用稍后回包修改已完成的派发。条件取消依赖 Worker 独有状态时，选择把决策所需的最小状态预先同步、将交互放在主线程，或在可精确重建行为的场景先拦截后执行。重新派发一个事件不会恢复原始用户手势。弹窗、全屏等动作也应考虑[瞬时用户激活的超时与消耗](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/User_activation)。

## 4. 为什么再补一些 API 仍然无法保证透明接入

```js
panel.classList.add('expanded')
const width = panel.getBoundingClientRect().width
tooltip.style.left = width + 'px'
```

第一句可以排队。第二句依赖真实字体、容器宽度、媒体查询和刚才的写入。Worker 的代理树中没有页面布局结果。最后一句马上消费同步返回值，擅自让第二句返回 Promise 会破坏调用者。

| 路线 | 可得到什么 | 代价 |
| --- | --- | --- |
| 缓存上次尺寸 | 同步读取，适合允许滞后的估算 | 本轮刚写入的样式尚未计入 |
| 批量异步测量 | 宿主应用到指定版本后一次读取，返回版本与尺寸 | 使用方需要异步调用。滚动位置与元素尺寸需要各自监听 |
| 把定位逻辑放回页面 | 浮层、拖动、焦点能在当前事件或布局周期处理 | 这部分逻辑需要页面侧执行 |
| 共享内存并阻塞 Worker | 在满足跨源隔离等条件时可以协调部分同步查询 | [Atomics.wait](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Atomics/wait) 不能阻塞浏览器主线程。每次读取都可能等待页面布局，循环依赖还会造成停顿 |

共享缓冲区也不能让两个线程共享 DOM 对象，更不能让主线程同步等待 Worker 决定原事件。对照 [SharedArrayBuffer 的使用条件](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer)。加入更多 polyfill 可以扩大接口覆盖，无法自行改变浏览器的线程归属。

## 5. 省掉一次宿主框架渲染之后的性能

Chromium 153，按上述同一页面，在功能断言完成后继续点 85 次，去掉前 5 次。每次从程序调用 span.click() 计时，直到 MutationObserver 观察到预期计数文本才发下一次。每组 80 个有效样本，按从小到大第 40、76 项报告中位数与 P95。

| 方式 | Vue 中位数 / P95 | React 中位数 / P95 |
| --- | --- | --- |
| native 原生镜像 | 0.1 / 0.2 ms | 0.2 / 0.3 ms |
| shadow 主线程组件 | 0.0 / 0.1 ms | 0.1 / 0.2 ms |
| frame 帧内组件 | 0.0 / 0.1 ms | 0.1 / 0.1 ms |

[本轮样本](06-native-dom.validation.md)的计时粒度约 0.1 ms。0.0 表示未跨过下个计时刻度。跨源帧在帧内计时，未计入父子消息。筛选 Worker 在计数测试前已完成工作。这个测试只说明小规模链路可以跑通，不适合按小数点后的差异给框架排序。与[前一轮的 200 个文本更新](04-performance.md)的操作数量、框架路径和传输方式均不同，不能相减推算去掉 React 宿主节省多少。

下一轮性能验收应分开测冷启动、首次真实交互、输入期间的长任务、列表重排、滚动、积压与内存。最坏情况是每次跨线程读尺寸之后立刻写样式，再读下一次。应先减少这种往返，再评估二进制编码。

## 6. 结论如何落到架构

- **允许普通标签，接受一套可描述的浏览器能力范围**，采用[受控插件设计](08-controlled-plugins.md)。通用原生节点是默认路径，复杂控件或服务按需添加。
- **要求第三方 UI 库、编辑器、CSS 和路由尽量照常运行**，采用[自由主题设计](09-free-themes.md)。按信任边界选择页面内的真实 DOM 或独立来源文档。
- 同一个产品可以同时拥有两条路径。决定依据是每份程序的权限和浏览器依赖。一个复杂插件也可以需要独立文档，一个简单主题也可能满足原生镜像的限制。
