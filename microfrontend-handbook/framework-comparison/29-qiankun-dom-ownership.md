# 29　qiankun 3 的 DOM 所有权与事件隔离

[上一章 · 浏览器原生导航](28-qiankun-native-navigation.md) · [运行实验](../../experiments/qiankun-freelog/README.md) · [打开专辑页](http://127.0.0.1:17420/albums/42)

在专辑页打开两份「单曲分享」。第一份里面再打开「同步歌词」。按下歌词浮层里的一个键，有三件事应该同时成立。

1. 歌词能响应按键。两份分享插件都不应把它当成自己的快捷键。
2. 浮层里的「制作信息」仍能打开歌词插件的 `/credits`，浏览器地址保留 `/albums/42`。
3. 关闭歌词后，即使外面还保留着旧按钮的引用，旧实例也不能再响应本次实验托管的监听。

上一章已经给每个插件分了一份 History。现在从插件里一颗普通按钮出发，看看它为什么仍可能找到真实窗口。

## 1. 先设计所有权，再决定在哪里拦截

### 1.1 一个按钮有四种不同的归属

假设运行时 A 加载 Vue 主题 B。B 同时加载 React 插件 C₁、C₂。C₁ 加载 Vue 插件 D。C₁ 与 C₂ 的作品、版本和入口完全相同，各自拥有独立的应用实例。D 的浮层挂到了主题容器外。

```text
组件关系                                浏览器中真实的节点关系

A                                      document
└─ B                                   └─ body
   ├─ C₁                                  ├─ 主题容器 B
   │  └─ D                               │  ├─ 插槽 C₁
   │     └─ 传送到外面的按钮               │  │  └─ 插槽 D
   └─ C₂                                  │  └─ 插槽 C₂
                                          └─ 浮层区
                                             ├─ C₁ 的出口
                                             ├─ D 的出口 → 按钮
                                             └─ C₂ 的出口
```

| 要解决的问题 | 可靠的依据 | 容易犯的错 |
| --- | --- | --- |
| 这颗按钮属于哪个浏览器文档？ | 浏览器维护的节点文档 | 把应用容器想成另一个 Document |
| 这次点击应该投递给哪个插件？ | 事件经过的最近一个已登记的根 | 在整个主题上调用 `contains`。祖先和后代会同时命中 |
| React 或 Vue 应该通知哪个组件？ | 框架自己的组件树和事件实现 | 运行时手工补发一次父级点击，可能重复执行购买 |
| 卸载谁时应注销这条监听？ | 监听注册时绑定的实例和生命周期 | 等卸载时才查节点所在位置。届时节点可能已被删除或移动 |

这四个答案可以同时成立。浏览器文档是 A 的，交互和监听归 D，C₁ 是 D 的应用父级，却未必在事件路径上。**同一个实例可以有多个 DOM 根，同一个 DOM 根同一时刻只能登记给一个实例。**

### 1.2 为什么代理 document 以后还能找回宿主

先在普通页面做最小实验。用真实的 `document.createElement` 创建按钮，再用代理改掉 `defaultView` 的读数。

```js
const localWindow = { name: 'lyrics' }
const view = new Proxy(document, {
  get(target, key) {
    if (key === 'defaultView') return localWindow
    const value = Reflect.get(target, key, target)
    return typeof value === 'function' ? value.bind(target) : value
  },
})
const button = view.createElement('button')
view.defaultView === localWindow                 // true
button.ownerDocument === document                // true
button.ownerDocument.defaultView === window      // true
```

代理只在读取 `view` 时运行。真正创建按钮的是浏览器。按钮内部保存了它的节点文档，后面的属性读取经过 `Node.prototype.ownerDocument`，没有再次经过 `view`。即使先把按钮移到另一个 div，浏览器仍然在同一份文档里。

[DOM 标准](https://dom.spec.whatwg.org/#concept-node-document)定义了节点文档。[ownerDocument](https://developer.mozilla.org/en-US/docs/Web/API/Node/ownerDocument) 返回这一关联，Document 自身的返回值为 null。[defaultView](https://developer.mozilla.org/en-US/docs/Web/API/Document/defaultView) 返回文档所关联的窗口，也可能为 null。一个 div、ShadowRoot 或应用名都不会自动产生新窗口。

这说明为什么第 27 章只改 `window.history` 会漏掉 React Router，以及为什么补完 `document.defaultView`，仍有组件库会拿着按钮去宿主注册监听。

### 1.3 三种实现路线分别解决什么

| 方案 | 能保留什么 | 代价与边界 |
| --- | --- | --- |
| 只代理 document、限制挂载点 | 原生节点、原生事件、低接入成本 | 从真实节点回读文档时会绕过代理 |
| 给真实节点补上文档视图，引入多个实例根 | 框架继续操作真实 DOM，原生默认动作和框架委托都能保留 | 原型改动同页可见。真实文档、浏览器内部算法与 JS 读数可能不同 |
| 独立 iframe | 浏览器天然区分文档、窗口和事件路径 | 需要另行设计跨窗口浮层、路由和通信。同源 iframe 仍可直接访问父页 |

这里研究第二条路线。直接给每颗节点套一个 Proxy 会引入新的问题。框架用节点对象做 Map 的键，浏览器事件给出的仍是真实节点，许多 Web IDL 接口还要求真实接收者。让同一个按钮在不同 API 中保持同一个对象，比模拟一整套 DOM 接口更可控。

## 2. 怎样给动态节点找主人

### 2.1 不能依赖“刚才运行了哪个应用”

```js
// C₁ 和 C₂ 在同一个任务中先后执行这段逻辑
const make = document.createElement
await Promise.resolve()
const box = make('div')
box.innerHTML = '<b>歌词</b>'
const label = box.firstChild
const view = label.ownerDocument.defaultView
```

等到 C₁ 恢复执行时，C₂ 也许已经创建过一批 DOM。共享的 `currentApp` 可能指向 C₂。`MutationObserver` 也不够用。这里读取 `label` 时，观察回调还没有机会运行，而且 `box` 甚至没有插入页面。

宿主保留两张 WeakMap。第一张记住**哪些根正在为哪个实例服务**。第二张记住**哪个实例的工厂创建了节点**。读取时优先查根，节点离线时才使用创建记录。工厂包装函数闭包锁定实例，所以提前解构、Promise 恢复、两个同名插件交错创建都不需要修改任务队列。

```text
读取 node.ownerDocument
  先调用原生 getter，真实文档不是当前页面就使用原值
  从节点向上找，经过可见的 ShadowRoot 时继续找 host
    碰到已登记的根 → 使用最近的实例
    沿途记下最近的工厂标记
  若没有根
    离线节点且创建者仍存活 → 使用工厂标记
    其余情况 → 使用原生值
```

例如，`innerHTML` 生成的 `b` 没有经过 JS 的 `createElement`。只要它还在 `box` 里，就能从父节点找到创建者。深克隆时给克隆根登记一次，后代沿父链继承。文档片段插入时会被浏览器展开，所以插入后的节点还要能从实际父链重新找到根。

| 同一节点的连续操作 | 读取到的文档视图 |
| --- | --- |
| C₁ 创建，尚未插入 | C₁ |
| 插入 C₁ 的浮层 | C₁ |
| 同一调用栈内移到 C₂ 的浮层 | C₂ |
| 从 C₂ 移除，C₁ 仍存活 | C₁ |
| 创建者最终销毁，节点仍被测试代码保留且离线 | 回到真实文档 |

注意，移动节点只改变位置。已经由 C₁ 注册的回调仍然属于 C₁，不能把一个闭包自动变成 C₂ 的业务代码。这个实验对迁移后身份做了断言，没有尝试把 React 组件在两个实例之间热迁移。

### 2.2 一个实例为什么需要两个根

常见的挂载策略有两种，分别用真实框架验证。

| 应用写法 | 宿主策略 | 能否越过原容器的裁剪 |
| --- | --- | --- |
| `createPortal(children, document.body)` 或 `<Teleport to="body">` | 沿用 qiankun 已经提供的应用容器 | 仍受其祖先布局影响 |
| `getElementById('overlay-root')` 或 `<Teleport to="#overlay-root">` | 先找实例内已有目标。没有同名目标时返回这一实例位于主题外的独立出口 | 可以避开原容器的 overflow 和局部层叠上下文，仍在同一页面 |

为什么不把所有 `document.body` 都换成外部浮层区？业务还可能测量 body、调用 `contains`、向 body 插入脚本或者使用它作为应用根。单凭 `appendChild(div)` 无法判断它是弹窗、下载辅助节点还是整个应用。这里保持普通 body 的语义，同时让已经使用命名出口的应用能够解析目标。宿主没有批量搬运现有节点。

外部出口沿用该实例的 `data-name`，供 qiankun 的样式作用域识别。**出口是一个选择器映射**，不会在真实页面生成多份同名 id。依赖 `#overlay-root` 作为真实 CSS 选择器、依赖祖先 class 或继承变量的样式仍需单独核对。宿主实验的浮层使用自己的样式，未验证所有组件库的主题继承。

第 28 章的默认导航也必须绑定到两个根。否则点击外部浮层的链接不会经过原容器，`/credits` 会被浏览器当作主题页面打开。两个根共用一份插件导航会话。根主题 B 也登记 DOM 根和监听，但不创建插件 History，不接管它的默认导航。

## 3. 同一次点击，为什么 React 的父级收到，Vue 的父级收不到

先让两个框架渲染相同形状的组件。外层 div 监听点击，里面的按钮被挂到 div 外面。两段代码都没有阻止冒泡。

```jsx
// React
<div onClick={countParent}>
  {createPortal(<button onClick={countChild}>点击</button>, target)}
</div>
```

```vue
<!-- Vue -->
<div @click="countParent">
  <Teleport to="#overlay-root">
    <button @click="countChild">点击</button>
  </Teleport>
</div>
```

### 3.1 浏览器只派发一次真实事件

浏览器在派发开始时确定事件路径。对图中的外部按钮，捕获阶段沿 Window、Document、body、浮层区、对应出口到达按钮。冒泡阶段沿物理路径返回。原组件里的 div 不在这条路径上。可以在捕获阶段读取 [composedPath()](https://developer.mozilla.org/en-US/docs/Web/API/Event/composedPath) 亲自核对。闭合 Shadow DOM 会隐藏部分路径，调用者能看到的内容也受所在位置影响。

运行时使用路径里**从目标向外第一个登记根**。D 内部的按钮可能同时经过 D、C₁、B，只能选 D。浮层按钮路径里甚至没有 C₁ 和 B，D 的外部出口仍能被识别。事件回调可能同步删除按钮，优先读取派发路径能避免事后只看 `parentNode` 的错误。

### 3.2 React 会沿组件树继续分发

挂载 Portal 时，React DOM 在 Portal 容器建立委托。浏览器事件到达该容器后，React 能从实际目标找到对应的 Fiber，沿逻辑父链收集处理器。虽然外层 div 不在物理路径里，它的 React `onClick` 仍会被调用。[React 的 createPortal 文档](https://react.dev/reference/react-dom/createPortal)明确说明这种传播行为。

挂在原 div 上的原生 `addEventListener('click', ...)` 不会因此收到浮层的原生点击。同样写着 click，注册入口决定了走哪一套分发机制。

### 3.3 Vue 保留组件关系，普通元素使用原生事件

Teleport 保留组件上下文、依赖注入和组件关系，渲染器把真实按钮插入目标容器。Vue 在普通元素上通过事件调用器绑定原生监听。外层 div 的 `@click` 依靠浏览器冒泡，按钮移走后这条路径就不存在。组件显式 `emit` 又属于另一套机制。[Vue Teleport 文档](https://vuejs.org/guide/built-ins/teleport)说明了逻辑关系与实际挂载位置的区别。

因此实验中每个按钮点击一次，正确的结果是 React 子级 1、父级 1，Vue 子级 1、父级 0。运行时只筛选监听的接收者，保留原事件、默认动作和框架执行顺序。统一补发事件会造成 React 重复响应。在容器一律阻断冒泡又会影响文档监听和其他委托。

## 4. 事件隔离为什么还需要一套生命周期

### 4.1 过滤投递和移除监听解决两个问题

设两份插件都调用了 `document.addEventListener('click', fn, { once: true })`。宿主把每份回调包装起来，挂到同一个真实文档。C₂ 先点击，C₁ 的包装函数直接返回。若把 `once: true` 原样传给浏览器，C₁ 的订阅已经被消费，等用户真正点击 C₁ 时将毫无反应。

因此处理顺序必须是先确定是否属于本实例，再决定是否注销，最后调用用户函数。注销先于调用，才能抵御回调中再次同步派发同类事件。

```js
function wrapped(event) {
  if (!accepts(event, owner)) return
  if (once) removeCurrentRegistration()
  if (typeof callback === 'function') callback.call(view, event)
  else callback.handleEvent(event)
}
```

同一个函数既可注册在捕获阶段，也可注册在冒泡阶段。运行时按目标、原回调、事件名和 capture 建立映射。删除时必须找回传给浏览器的包装函数，且只删除指定阶段。原始对象监听器保留自身的 `handleEvent` 接收者。调用者的 signal 与实例 signal 通过 [AbortSignal.any](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/any_static) 合并，任一方撤销都生效。参照 [监听注册](https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/addEventListener) 和 [删除匹配规则](https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/removeEventListener)。

### 4.2 什么应该隔离，什么应该广播

| 来源 | 这次选择的规则 | 直接后果 |
| --- | --- | --- |
| 由实例节点发出的 click、keydown 等 | 只投递给最近根对应的受管监听 | 嵌套父插件和同名兄弟都收不到 |
| 落在宿主普通节点上的点击 | 没有对应根，插件受管监听不接收 | 依赖全页 outside click 的组件可能无法自动关闭 |
| 文档 selectionchange | 尝试用选区焦点节点或 activeElement 找归属 | 选区已清空、跨容器选择仍有歧义 |
| 直接发给 Window、Document 的无节点事件 | 普通全局通知广播给活跃实例 | resize 和本实验的 fl-check 仍能传到多份插件 |
| 插件 popstate、hashchange | 延续第 27 章的独立 EventTarget | 不会把某个插件的后退变成其他插件的后退 |
| 宿主在真实 Document 上安装的监听 | 仍然走浏览器原始路径 | 可以观察插件事件，也证明了共享文档的边界 |

这是一种产品策略。若需要跨插件点击关闭弹窗，宿主可以只通知当前顶层浮层“外部点击发生了”，避免把其他插件的输入目标、键值和完整事件转发过去。拖拽离开容器时还要考虑指针捕获。上述两种产品行为没有纳入本轮实现。

### 4.3 为什么 React 卸载后还可能报 revoked proxy

React DOM 给根元素和 Portal 容器绑定委托，同时会沿 `root.ownerDocument` 找到文档，登记 `selectionchange`。文档的寿命通常长于插件。旧版实验刷新插件后，只要选区变化，旧处理器仍有机会读取已撤销的窗口代理。只删除卡片 DOM 不能消除这条引用。

```text
真实 Document → 原生监听 → 包装函数 → 旧框架闭包 → 旧隔间
保留的旧节点 → 节点监听 → 插件回调
```

解决第一条需要文档视图和监听管理一起工作。解决第二条还需要托管节点上的注册。WeakMap 可以避免登记表主动强持有节点，但真实文档仍活着时，浏览器对回调的引用不会因为 WeakMap 自动消失。

| 阶段 | 宿主处理 |
| --- | --- |
| bootstrap | 建立独立文档视图，登记可用容器，装入稳定的工厂与事件入口。模块顶层捕获的方法也绑定本实例 |
| mount | 重新确认容器和 document，登记外部出口。插件的两个根都绑定默认导航 |
| 关闭子树 | 从最深的后代开始。先让实验组件卸载，再交给应用自身的 unmount |
| mount 阶段的 Free | 解除默认动作，abort 当前一轮监听，移除出口和根登记 |
| 最终 dispose | 丢弃视图、属性和工厂缓存，最后一个实例离开时按引用计数恢复原型。若入口已被别人改写，避免覆盖后来的补丁 |

运行时优先使用框架自身的卸载，让 React、Vue 正常清理组件和 effect。AbortController 补上实验故意遗漏的注册。这里测的是卸载销毁再新建，不能由此推断保留旧框架内部标记的所有 KeepAlive 重挂都能自动恢复监听。

## 5. 用两个现有 Vite 项目复现

### 5.1 实验做了什么，哪些代码保持不变

环境为 qiankun 3.1.0、Vite 8.4.6、React 19.3.1、Vue 3.5.48，浏览器为本机 Chromium 系 Chrome 159.0.8154.113。使用 [本地依赖树](../../experiments/qiankun-freelog/server/fixture.ts)，不需要登录或读取付费资源。

原应用没有同时提供这两种传送组件。宿主在展开实验面板时，才加载用工作区同版本框架打包的独立 ESM，通过当前插件的 `compartment.evaluateModuleScript` 在相同隔间创建附加组件根。这样 React DOM 与 Vue runtime-dom 初始化时捕获的是被测文档。直接在宿主初始化框架再把按钮塞进插件，会测到宿主自己的运行环境。

附加根和原卡片共享隔间、文档视图与路由，使用各自的框架副本。断言也会检查原项目实际渲染的 article 和真实路由。实验没有将 Portal 或 Teleport 插进原业务组件树，也没有修改两份子项目、qiankun 源码或现网运行时。原项目自身的复杂弹窗库、混用多个框架版本的情况仍需另外验证。

### 5.2 手动观察

1. 在 [实验工程](../../experiments/qiankun-freelog/README.md)运行 `npm run dev`。打开 [专辑 42](http://127.0.0.1:17420/albums/42)，保持本地模拟模式。
2. 在单曲分享卡片里加载同步歌词，点击主题的「＋ 再挂载首个插件」。展开两份 React 卡片和歌词里的「DOM 与事件」。浮层显示实例编号，可以区分同一份作品。
3. 在 Vue 浮层点「点击」。对应面板的按钮加一、组件父级保持零，另外两份 React 的计数不变。再点一份 React 浮层，它自己的按钮和父级都加一。让按钮持有焦点，按字母 K 验证键盘计数。
4. 分别点 React 的「版本信息」与 Vue 的「制作信息」。观察卡片路径变为 `/version`、`/credits`，另一个分享插件保持 `/`。浏览器仍在 `/albums/42`。
5. 折叠面板只隐藏实验浮层。真正验证销毁需要卸载同步歌词，再次加载后实例编号变化。切换账号会回收整棵树。

### 5.3 关闭扩展后比较什么

[对照脚本](../../experiments/qiankun-freelog/test/dom-ownership.js)在单独的 Vite 页面把宿主的所有权模块替换为透传实现。保留 qiankun、原生导航处理和 `document.defaultView` 视图。这个对照用于定位新增机制的贡献，不能直接当成未安装任何扩展的 qiankun 基准。

| 检查 | 关闭所有权扩展 | 开启后 |
| --- | --- | --- |
| `document.defaultView === window` | 成立 | 成立 |
| `document.body === document.querySelector('body')` | 成立 | 成立 |
| 八个样本的 document 和 window 身份同时正确 | React、Vue 都是 0/8 | 两份 React 和一份 Vue 各 8/8 |
| 浮层按钮回读文档 | 真实宿主文档 | 所属实例的文档视图 |
| Vue 的 body 按钮点击 | React 文档监听也增加 1 | 只增加 Vue 自己的计数 |
| 请求命名出口 | 样本找不到出口，回落到应用 body | 三个外部出口互相独立 |

八个样本依次为挂载点、异步创建的 div、其 innerHTML 子节点、DocumentFragment、文本、SVG、深克隆的后代、importNode 的结果。每个都要同时满足 `node.ownerDocument === document` 和 `node.ownerDocument.defaultView === window`。这是八个具体样本，并不代表所有 DOM API。

自动测试额外对隐藏的 body 按钮调用一次 `click()`，同一实例还用 Playwright 真实点击一次外部按钮。所以自动测试中的组件计数是手动单击示例的两倍。

| 一轮操作后 | React C₁ | Vue D | React C₂ |
| --- | --- | --- | --- |
| 按钮回调 | 2 | 2 | 2 |
| 逻辑父级的点击处理器 | 2 | 0 | 2 |
| 文档捕获监听 | 2 | 2 | 2 |
| once 对象监听 | 1 | 1 | 1 |
| 已提前 abort 的监听 | 0 | 0 | 0 |
| window 键盘监听、新 document.onkeydown、被替换的旧处理器 | 1 / 1 / 0 | 1 / 1 / 0 | 1 / 1 / 0 |

主题 B 的文档监听只收到了主题自己的「再挂载」点击。宿主 A 直接在真实 Document 监听三次外部按钮点击，三次都能观察到。这两条断言一起验证了插件间事件分发与浏览器原生传播的区别。

### 5.4 用保留下来的旧节点检验回收

每个面板故意留下三条 `fl-check` 监听，分别在 document、window 和动态节点上。测试单独保留旧面板，逐轮主动发事件，并检查最终传给原生 EventTarget 的 signal。三元组为累计回调次数。

| 时刻 | C₁ | D 旧实例 | C₂ | 底层 signal |
| --- | --- | --- | --- | --- |
| 首轮派发 | 1 / 1 / 1 | 1 / 1 / 1 | 1 / 1 / 1 | 9 条有效 |
| 只销毁 D，向原目标再发 | 2 / 2 / 2 | 1 / 1 / 1 | 2 / 2 / 2 | 仅 D 的 3 条中止 |
| 新 D 打开并可点击，随后切换账号，向旧目标再发 | 2 / 2 / 2 | 1 / 1 / 1 | 2 / 2 / 2 | 包括新 D 在内，12 条全部中止 |

两轮会话之间还会检查 Node 上的文档 getter、cloneNode、添加和删除监听入口是否恢复，并向真实文档触发 selectionchange。没有遗留实验按钮，也没有触发旧代理异常。**这组测试证明被观察的订阅已失效，不能证明整个 JS 堆已经回收。** 测试本身就刻意保留了旧对象。

可在实验工程运行以下命令。浏览器测试使用临时端口，读数由断言核对。

| 命令 | 覆盖范围 |
| --- | --- |
| `npm run test:vite` | Vite 对照、开发和预览宿主、两个子项目独立访问 |
| `npm run e2e` | 独立网关、两种浮层、嵌套、主题路由、媒体和授权回归 |
| `npm run test:api` | qiankun API 教学页面的挂载、卸载、重建和故障处理 |

## 6. 最后回到源码，按因果链排查

### 6.1 qiankun 已经提供哪些机制

以下链接固定在本地 qiankun 源码对应的 `0a4121c`。实际浏览器执行实验工程安装的 npm 3.1.0。排查版本差异时先核对锁文件和实际安装包。

| 问题 | 对应代码与读法 |
| --- | --- |
| 为什么 body 本来就能定位？ | [动态插入补丁](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L193-L240)处理 body 和 head。沿 [getContainerBodyElement](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L38-L47) 看返回值，得到当前容器 |
| 为什么 createElement 返回的仍是真实节点？ | 同一补丁把调用转发给真实 Document，其他方法也有接收者绑定。这里并没有创建新的 Document。动态脚本、样式的处理与普通节点回读窗口要分别检查 |
| 为什么没有直接替换 window 的方法？ | [windowListener](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts)在挂载期登记和释放窗口监听。宿主用稳定访问器接收它的新委托，避免 ESM 初始化时缓存的函数永久停留在旧阶段 |
| 为什么外部出口沿用 data-name？ | [容器与作用域](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/container.ts)根据应用名构造样式根。物理挂载点移出原容器后，匹配条件也需要重新检查 |

框架代码可以在实验工程安装依赖后就地核对。React 侧从 `node_modules/react-dom/cjs/react-dom-client.development.js` 的 `listenToAllSupportedEvents` 追到 `dispatchEventForPluginEventSystem`，先看 selectionchange 的特殊分支，再看 Portal 容器。Vue 侧在 `@vue/runtime-core` 搜 `resolveTarget`、`TeleportImpl`，在 `@vue/runtime-dom` 搜 `patchEvent`，把目标选择和元素事件绑定分开看。

### 6.2 Freelog 实验宿主补了哪几步

1. [run.ts](../../experiments/qiankun-freelog/host/src/run.ts) 为每次加载分配实例名。B 走 native，C 及更深插件各自拥有路由会话。重复挂载同一份资源也不会复用实例身份。
2. [isolation.ts](../../experiments/qiankun-freelog/host/src/navigation/isolation.ts) 在 qiankun 已有 document 上叠加实例视图。这里区分原生主题、局部路由、文档属性处理器和窗口委托。
3. [ownership.ts](../../experiments/qiankun-freelog/host/src/dom/ownership.ts) 中 `ownerOf` 决定读到哪份文档，`accepts` 决定事件投给谁，`listen` 记录原回调和撤销条件。检查串扰时先分清是查询拿错节点，还是回调投递给了错误实例。
4. [defaults.ts](../../experiments/qiankun-freelog/host/src/navigation/defaults.ts) 继续处理链接和表单。命名出口与原根各绑定一次，不能指望外部浮层经过内部根。
5. [Vite 配置](../../experiments/qiankun-freelog/host/vite.config.ts)与[实验面板](../../experiments/qiankun-freelog/host/src/dom/demo.ts)把[React Portal](../../experiments/qiankun-freelog/host/src/dom/probes/react.ts)、[Vue Teleport](../../experiments/qiankun-freelog/host/src/dom/probes/vue.ts)和[相同的一组监听](../../experiments/qiankun-freelog/host/src/dom/probes/common.ts)放入被测隔间。它们只用于本地样本。

## 7. 可以通用到什么程度

**可以由宿主统一承担的部分**包括实例登记、真实节点的常用文档读数、两种浮层的入口、受管监听的过滤和销毁、默认导航与应用生命周期的联动。已有项目若使用本次覆盖的调用方式，可以保持源码不变。

以下限制决定了这套实验不能直接当作生产安全沙盒。

- **同一页仍然只有一份真实文档。** 连接到页面的普通节点通过 [getRootNode()](https://developer.mozilla.org/en-US/docs/Web/API/Node/getRootNode) 仍能拿到真实文档。原生事件的 currentTarget、view、宿主预先保存的 getter 也没有全面虚拟化。不能据此运行不可信插件或保护付费正文。
- **节点的视图对同页调用者可见。** 宿主读取插件节点的 ownerDocument 也会看到插件视图。实验临时修改同一 Realm 的 Node 原型，无法仅凭 getter 判断调用者身份。宿主自身在插件节点上注册的监听也可能被算到插件名下。多份宿主独立打补丁、被冻结的原型、热更新同时换模块都要另测。
- **查询覆盖有限。** 实例化处理集中在 querySelector 和 getElementById。querySelectorAll、集合 API、activeElement、documentElement、全局 id 引用、模板独立文档、跨文档 adoptNode、封闭 Shadow DOM 都不能按这个结果类推。离开原父树的解析器产物若没有创建标记，也可能失去归属。
- **事件的注册入口决定回收范围。** 覆盖实例 document 和 window 的 add/remove、document 的常见 on 属性以及经过受管 Node 方法的监听。直接调用提前保存的原生方法、元素的 onclick、裸宿主对象、第三方 SDK 内部注册、Observer 和计时器没有全部接管。销毁不会取消已运行的 JS。
- **存在性能和体验成本。** 按祖先链查找随深度增长。全局监听即使最终被过滤也进入了包装函数。本轮只做了 Chrome 的功能验证，没有做多浏览器、输入法、焦点陷阱、滚屏锁、连续拖拽或高频事件帧耗时测试。
- **权限要求更高时要换隔离边界。** 对可信应用，可按能力逐项采用这套策略。对需要防止读取宿主数据的第三方代码，应在独立的受限制来源运行，通过明确授权的消息接口与宿主交互。改变 JS 属性读数无法替代浏览器的来源边界。
