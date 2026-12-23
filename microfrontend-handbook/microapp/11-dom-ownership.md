# 11 动态 DOM 归属与弹窗挂载

[MicroApp 目录](README.md) · [上一篇 · iframe 与对象身份](10-iframe-realm.md) · [下一篇 · CSS 与生命周期](12-css-lifecycle.md) · [第 51 轮实测](../framework-comparison/07-dom-css-lab.md)

小说和播客各弹出一条轻提示。两份代码都写 `document.body.appendChild(div)`，都把 ID 设成 `toast-wrapper`，两秒后都调用 `document.body.removeChild(div)`。第二条会不会删掉第一条？再把提示换成会锁定滚动的弹窗，两个应用还独立吗？

先按**两个不同名称的应用、普通 DOM 容器、默认开启沙盒、未定制父节点回调**推演。这里使用本地 [micro-app2 基线](07-版本基线.md)。[第 16 课](16.md)先看一个插入结果。本篇继续追到节点创建、查询、移动、替换与删除各自用的身份。

## 1. 同一段业务代码里有三种查找

对照[小说 showToast](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/components/toast/toast.tsx#L5-L20)与[播客 showToast](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/utils/common.js#L124-L139)。以下按原函数顺序省略消息和定时器管理，只保留 DOM 操作。

```js
const old = document.getElementById('toast-wrapper')
if (old) document.body.removeChild(old)
const div = document.createElement('div')
div.id = 'toast-wrapper'
div.className = 'toast-wrapper'
document.body.appendChild(div)
setTimeout(() => document.body.removeChild(div), 2000)
```

| 操作 | 引擎先问什么 | 判断依据 |
| --- | --- | --- |
| 查询旧提示 | 从哪里开始找同名 ID？ | document 入口、选择器、当前应用和容器 |
| 创建新提示 | 节点以后交给谁处理？ | 创建入口的应用名、节点标记、是否允许标记 |
| 插入或删除 | 哪个对象要变更哪棵树？ | 节点标记、现存实例、操作方法、父节点、替代节点 |

常见错误是把三步理解成“代理给每个应用一份 body”。可以在宿主保存真实 body，分别从两个应用读 `document.body` 与它比较。两条沙盒路径都能返回这个共享元素。要看接下来调用的是查询方法、节点方法，还是直接给这个元素的属性赋值。

## 2. 宿主、with 和 iframe 各改了什么

[initGlobalEnv](../../packages/micro-app2/src/libs/global_env.ts#L56-L94) 先保存宿主的原始方法和属性描述符。两套沙盒共用 `globalEnv.activeSandbox`，第一个活动实例负责给宿主安装 [Element、Node 和 Document 补丁](../../packages/micro-app2/src/source/patch.ts#L362-L401)。这解释了一个容易漏掉的调试条件，宿主自己的操作也经过这些原型，只在条件满足时才被转交。

| 环节 | with | iframe |
| --- | --- | --- |
| 创建 div | [代理的专用函数](../../packages/micro-app2/src/sandbox/with/document.ts#L80-L95)用宿主原始方法创建，再传闭包里的 appName | [执行文档原型](../../packages/micro-app2/src/sandbox/iframe/document.ts#L85-L115)用本窗口方法创建，连文本、文档片段和注释都显式标记 |
| 读 body | [代理 get](../../packages/micro-app2/src/sandbox/with/document.ts#L222-L236)更新临时应用名，普通属性转给宿主 document | [文档属性描述符](../../packages/micro-app2/src/sandbox/iframe/document.ts#L251-L305)把 body、head 等指回宿主，同时设置 iframe 查询上下文 |
| 对 body 调 appendChild | 接收者是宿主元素，走宿主 Node 原型 | 同样直接走宿主原型。若接收者是执行窗口内的节点，另有 [iframe 元素补丁](../../packages/micro-app2/src/sandbox/iframe/element.ts#L68-L111)把普通操作再交给宿主。内部的纯 script、base 可保留原生路径 |
| 读取可见 div 的 ownerDocument | 该版本刻意保留原值。源码注释记录了改写后 React 点击重复的兼容问题 | [节点描述符](../../packages/micro-app2/src/sandbox/adapter.ts#L171-L200)和 [iframe 原型](../../packages/micro-app2/src/sandbox/iframe/element.ts#L159-L189)可让 ownerDocument、getRootNode 返回执行文档 |

### 静态树和动态节点的标记时机不同

入口 [HTMLLoader](../../packages/micro-app2/src/source/loader/html.ts#L47-L59) 将 head 和 body 转成自定义标签。[首次挂载](../../packages/micro-app2/src/create_app.ts#L305-L340)先把处理后的模板放入容器，再启动沙盒。执行入口脚本前，[with](../../packages/micro-app2/src/sandbox/with/index.ts#L597) 与 [iframe](../../packages/micro-app2/src/sandbox/iframe/index.ts#L489) 都会调用 [patchElementTree](../../packages/micro-app2/src/sandbox/adapter.ts#L114-L153)，按 childNodes 递归访问，先处理后代，再处理当前节点。

动态节点调用同一处 `updateElementInfo`。有名字、目标是节点、旧名字不同、没有 `__PURE_ELEMENT__` 且未禁止归属更新时，才写入可配置、可写的 `__MICRO_APP_NAME__`。它是 JS 上的属性，HTML 序列化不会将它变成元素 attribute。它可以被后续路径覆盖，也没有标记创建它的那次挂载。**记录调试信息时要同时留存节点引用、实例引用和应用名。**

### 为什么有时跨过一次 await 就取错节点

[with 的代理 get](../../packages/micro-app2/src/sandbox/with/document.ts#L222-L236)先设置当前应用名，再返回查询方法。宿主 [Document 补丁](../../packages/micro-app2/src/source/patch.ts#L701-L747)在**调用时**读 `getCurrentAppName()`。[两个临时变量](../../packages/micro-app2/src/libs/utils.ts#L444-L511)都由 [Promise 微任务](../../packages/micro-app2/src/libs/utils.ts#L243-L245)清空。闭包携带的应用名、节点上已有的名字和这两个临时变量寿命不同。

```js
// 放到子应用的 async mount 函数里。宿主在两个应用前放一枚同 ID 的节点。
const doc = document
const find = doc.getElementById.bind(doc)
const body = doc.body
await new Promise(resolve => setTimeout(resolve, 0))
const a = find('toast-wrapper')
const b = body.querySelector('#toast-wrapper')
const c = doc.getElementById('toast-wrapper')
```

这是定位用的推演。测试时不要在 a、b 之前访问代理窗口或执行调试日志，其他代理读取也可能重置应用名。

1. with 中，提前保存已绑定的方法只固定了接收者。执行 a 时如果临时名已清空，宿主原型分支能退回全局查询。iframe 的同名方法还持有闭包里的 appName，正常 ID 继续按应用查找。
2. b 的接收者是宿主真实 body。[Element 查询补丁](../../packages/micro-app2/src/source/patch.ts#L458-L526)先取 iframe 临时名，再取通用临时名。两个都为空就查真实 body。iframe 执行 a 时调用的 [getBindTarget](../../packages/micro-app2/src/sandbox/iframe/document.ts#L117-L137)本身会刷新 iframe 临时名，所以观察 b 时应再做一组删掉 a 的对照。
3. c 重新读代理属性。普通 ID 可以回到本应用容器。若 ID 以数字开头或包含特定字符，[校验分支](../../packages/micro-app2/src/libs/utils.ts#L528-L543)还可能让两条路径直接用原生 ID 查询。可并排测 `toast-wrapper` 与 `1-toast`，保留宿主对照节点。

[iframe 的 querySelectorAll](../../packages/micro-app2/src/sandbox/iframe/document.ts#L129-L182)先找可见容器，结果为空才可能再找执行文档，两处结果不会拼接。精确查询 `base` 禁止这次回退，以免路由库读到隐藏文档的资源基址。精确查询 `body`、`head`、`html`、`title`、`:root` 又走唯一元素分支。`document.querySelector('body .toast-wrapper')` 和先取 body 再调用元素方法经过不同判断。

## 3. 沿 appendChild 走到浏览器真正的插入点

```mermaid
flowchart TD
  A["父节点和传入节点"] --> B{"节点有可用归属，且应用有容器？"}
  B -->|否| C["在原父节点调用原始方法"]
  B -->|是| D["补资源地址并处理 style、link、script"]
  D --> E["得到实际操作对象，映射旧节点或参照节点"]
  E --> F{"实际对象是 iframe 应用的 script？"}
  F -->|是| G["执行文档的 microHead 或 microBody"]
  F -->|否| H{"父节点是宿主 head、body 或 html？"}
  H -->|是| I["应用的 micro-app-head 或 micro-app-body"]
  H -->|否| J["保持原父节点"]
  G --> K["核对参照节点，再调用原始方法"]
  I --> K
  J --> K
```

[commonElementHandler](../../packages/micro-app2/src/source/patch.ts#L324-L357) 在宿主 `appendChild` 入口对普通节点优先取已有名字，再取当前应用名。它通过 `appInstanceMap.get(name)` 查**此刻**的实例。应用已经卸载且找不到容器时，走原始方法，操作仍可能成功。同名新实例已经挂好时，则可能找到新容器。两个情况都值得给迟到的回调单独设断点。

先看 [handleNewNode](../../packages/micro-app2/src/source/patch.ts#L64-L139) 的返回值，再去 [getHijackParent](../../packages/micro-app2/src/source/patch.ts#L236-L260)。原始 link 可能变成 style，脚本也可能变成注释。决定是否送往 iframe 执行文档时，判断的是**转换后的类型**。轻提示原样通过，父节点 body 对应应用的 `micro-app-body`。如果换成宿主提供的普通 div，位置就由这个 div 决定。

### 保留了应用标记也可能改变顺序或身份

| 调用 | 源码里的细节 | 对照时要查 |
| --- | --- | --- |
| [append / prepend](../../packages/micro-app2/src/source/patch.ts#L404-L432) | 拆开多个参数，字符串转成文本，逐个调用 markElement。prepend 倒序处理 | markElement 会用当前名尝试重标。A 的旧节点交给 B 时，对比 `append(x)` 与 `appendChild(x)` |
| [insertBefore / replaceChild](../../packages/micro-app2/src/source/patch.ts#L205-L233) | 参照对象不在重定向父节点里，insertBefore 会尝试按原位置索引找替代。找不到时两者都可能退为追加 | 核对旧节点是否仍存在、实际顺序和返回值。contains 也可能只说明是后代，原生操作还要求直接父子关系 |
| [removeChild](../../packages/micro-app2/src/source/patch.ts#L383-L402) | 对有标记的旧节点先取映射。重定向父节点找不到目标时，可能在原父节点删，或直接返回目标 | 调用没报错时仍要检查原容器及替代节点的连接状态 |
| [insertAdjacentElement](../../packages/micro-app2/src/source/patch.ts#L434-L450) | 有独立处理入口，要求已有标记，处理结果若为注释就提前返回 | 记录 where，beforebegin / afterend 插在目标外侧。不要套用 appendChild 的父关系 |
| [innerHTML、cloneNode](../../packages/micro-app2/src/source/patch.ts#L626-L647) | 原生解析后只对直接元素子节点补标，深克隆只显式处理克隆根 | 嵌在 div 里的 style 未必单独调用 handleNewNode。把父层和孙层的标记、最终 CSS 规则分别记下 |

另一个常见差异来自 `DocumentFragment`。对片段执行多次受补丁管理的插入，与用原生解析一次性得到一棵树，经过的回调不同。最终把片段给 body 时，[DOM 插入算法](https://dom.spec.whatwg.org/#concept-node-insert)搬走它的子节点，片段自身不会成为它们的父元素。不要用片段的 `isConnected` 判断浮层是否出现。

## 4. 组件看见的父节点与布局使用的父节点

轻提示插到 micro-app-body 后，[with 的实例 getter](../../packages/micro-app2/src/source/patch.ts#L170-L195) 和 [iframe 的 parentNode 描述符](../../packages/micro-app2/src/sandbox/adapter.ts#L210-L237)都能在特定条件下把父节点读成宿主 body，或返回自定义 `getRootElementParentNode` 的结果。源码注释给出了 Element UI 根据 `parentNode === document.body` 判断浮层位置的兼容动机。

在宿主启动引擎前保存原生方法。下面的检查函数接收实际节点引用，避免为了定位它再次经过应用查询代理。

```js
const parentOf = Object.getOwnPropertyDescriptor(Node.prototype, 'parentNode').get
const ownerOf = Object.getOwnPropertyDescriptor(Node.prototype, 'ownerDocument').get
const rootOf = Node.prototype.getRootNode
const contains = Node.prototype.contains

function inspectOverlay(node, slot) {
  return {
    app: node.__MICRO_APP_NAME__,
    reported: node.parentNode?.nodeName,
    physical: parentOf.call(node)?.nodeName,
    hostDocument: ownerOf.call(node) === document,
    inDocumentTree: rootOf.call(node) === document,
    insideSlot: contains.call(slot, node),
    connected: node.isConnected,
  }
}
```

[第 51 轮观测](../framework-comparison/07-dom-css-lab.md)对同一插入方式得到了下表。与[第 47 轮原生 getter 对照](01-sandbox.validation.md)一起读，可以分开看三种关系。

| 宿主取得这个弹层节点后读取 | with | iframe |
| --- | --- | --- |
| `node.parentNode.nodeName` | BODY | BODY |
| `node.parentElement.nodeName` 和保存的原生父节点 getter | MICRO-APP-BODY | MICRO-APP-BODY |
| `node.ownerDocument` | 宿主文档 | 执行文档 |
| 保存的原生 ownerDocument getter | 宿主文档 | 宿主文档 |

跨文档插入时浏览器把节点收养到新父节点的文档。脱离文档后 ownerDocument 仍可能是宿主文档，`isConnected` 和真实根才回答它是否仍在页面。若 getter 读取触发上下文刷新，等下一轮任务再查宿主对照节点。

### 怎样给 Portal 和 Teleport 选挂载点

| 目标 | 可见位置和样式 | 关闭时的责任 |
| --- | --- | --- |
| 应用内部专用 div | 可继承应用变量并匹配前缀，仍受外层裁切、包含块与层叠上下文影响 | 对应组件先卸载，框架随后处置容器 |
| document.body | 带归属的普通子节点常被转回 micro-app-body，依然可能被应用祖先裁切 | 用实际节点验证增删，单独恢复 body 的共享状态 |
| 宿主传入的外部 div | 引擎通常保持该位置，应用选择器前缀可能失配 | 宿主分配独立子槽，应用卸载自己的组件，宿主回收本实例子槽 |

[Vue 阅读器](../reader-lab/vue.js#L25-L33)把批注传给[宿主提供的 notes](../reader-lab/host.jsx#L85-L86)。[Teleport](https://vuejs.org/guide/built-ins/teleport)仍由原组件管理 props 和组件事件。[React Portal](https://react.dev/reference/react-dom/createPortal)的合成事件沿 React 树传播。原生点击沿真实 DOM 路径派发，CSS 也依据实际祖先匹配。调试点击外部关闭时，同时记录原生事件的 `composedPath()` 和组件层的回调，分别找是谁判定“外部”。

**为什么手写 div 在应用内，React 按钮却能落到宿主 body？** 本轮 React 18.3.1 把 body 作为 Portal 容器，在同一次同步提交中观察到以下区别。

1. React 从[目标容器取得 ownerDocument](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/client/ReactDOMComponent.js#L244-L250)，再[通过它创建按钮](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/client/ReactDOMComponent.js#L358-L408)。共享 body 的 ownerDocument 指向宿主。这个创建入口与直接调用子应用的 `document.createElement` 已经不同。
2. 宿主 [createElement 补丁](../../packages/micro-app2/src/source/patch.ts#L654-L674)使用通用 `currentAppName` 补标。with 的操作仍能留下该名字。iframe 的 body getter 更新的是供查询使用的 `iframeCurrentAppName`，这条创建和插入路径不消费那个值。
3. [实测 portal 组](../framework-comparison/07-dom-css-lab.md)中，with 的按钮带 alpha 标记，实际进入 micro-app-body。iframe 的按钮无标记，进入宿主 BODY，应用前缀未命中。将结果外推到另一个组件库前，应核对它使用的创建文档和提交时序。

Freelog 还要区分[宿主登录异常提示的 Portal](../../packages/pc-ui/src/views/login.tsx#L27-L46)和主题发起的浮层。前者由宿主 React 树渲染。平台 [upperUI / lowerUI](../../packages/freelog-runtime-core/src/bridge/index.ts#L185-L247) 还会调整多个根的层级。先确认实际挂载点和祖先[层叠上下文](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Positioned_layout/Stacking_context)，再比较应用内的 z-index。不要靠弹窗库名称猜归属。

### 换成 ShadowRoot，为什么连 appendChild 都能报查询错误

在[前次查询实验](01-sandbox.validation.md)的基础上，第 51 轮让业务只创建按钮并向 body 追加，with 和 iframe 仍在 `CreateApp.querySelector` 抛出 `TypeError: Illegal invocation`。调用者没写选择器，引擎却需要[先找 micro-app-body](../../packages/micro-app2/src/source/patch.ts#L249-L254)。[查询实现](../../packages/micro-app2/src/create_app.ts#L803-L809)把保存的 Element 方法应用到 ShadowRoot 上，接收者类型不匹配。

对照组用 `shadowRoot.querySelector('#view')` 取得内部普通元素，直接在它上面插入另一个按钮，操作成功。这个路径跳过了 body 重定向。宿主的 7px 边框在影子树内变成 0px，继承的自定义属性仍能读到。若将来修补这一分支，需分别验证查询、动态插入、样式继承及移除，不能只断言有 ShadowRoot。

## 5. 再看开头的两个问题

名称不同、查询经过各自文档、普通 ID、目标容器都在时，第二个应用优先查询自己的容器。[第 51 轮](../framework-comparison/07-dom-css-lab.md)用小说和[分享插件](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【1】share-widget/src/utils/common.ts#L1-L17)的轻提示片段做了两个实例的对照，with 和 iframe 都能分别打开提示。开篇的播客用来交叉阅读源码。定时回调凭节点标记和映射查找删除目标。若回调晚于卸载，先检查是否还有公共补丁、同名实例是否已换代、旧节点当时的真实父节点。

锁滚动则完全不同。[小说头部](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/components/header/header.tsx#L97-L100)和[阅读器](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/screens/reader/reader.tsx#L395-L398)都直接写 `document.body.style.overflowY`。这个赋值绕开了全部插入补丁。两个写入者若同时存在，A 上锁、B 上锁、A 写回 auto，B 的弹窗仍开着，页面却可能已可滚动。这里从真实代码推演并发条件，未假定这两个界面在线上一定同时打开。

需要统一协调时，可由宿主对每个弹窗发一个独立令牌。第一个令牌保存原内联值及优先级，最后一个释放时才恢复。关闭、隐藏、路由切换和异常退出共用幂等释放逻辑。回归时还要验证 B 获得焦点后关闭 A 不会把焦点抢回 A 的触发器。这是宿主可增加的策略，现有节点标记没有这样的仲裁能力。

[下一篇 · 为什么同一个 style 第一次隔离，第二次却能影响宿主](12-css-lifecycle.md)
