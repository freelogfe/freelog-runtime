# 跨文档移动浮层，焦点、事件和组件归谁管

[专题入口](README.md) · [上一轮双窗口设计](04-viewport.md) · [双项目实测与复现](05-document-migration.validation.md)

**建议把跨文档迁移限制在确实要越界的浮层。** 主题占满内容区时，尽量让页面和浮层留在同一文档。小插件需要越界时，可以由运行时移动真实节点、衔接焦点、处理有限的查找与委托、回收旧实例。两个项目的菜单都保留了自己的键盘逻辑，开发者无需调整组件参数。

代价是一个无法消除的事实。**同一个节点只能处在一棵实际的文档树里。** 可以让部分调用继续工作，不能承诺任意脚本、表单、选择器和辅助技术都像单窗口一样。下面按一次打开、一次按键、一次卸载来推导。

## 1. 先认清三个窗口

```text
宿主窗口 H    127.0.0.1     管布局和点击范围
└─ 插件外层 S  localhost     铺满内容区，承接越界面板
   ├─ 插件内层 A  localhost   360 × 96，运行原项目、按钮、路由
   └─ 迁出的浮层根 R          保留框架创建的真实节点
```

A、S 使用相同协议、主机和端口，属于同一插件信任域。H 与它们跨站，只处理槽位、浮层矩形和模态状态。实际跨文档操作在 A 和 S 之间发生。宿主无需读取插件 DOM。若 A 和 S 不同源，或 iframe 沙盒令其中一个来源不透明，这条通路无法直接使用。

1. A 收到点击或键盘打开意图，记录真实触发器。只监听 `pointerdown` 会漏掉回车打开菜单。
2. 框架照常渲染。S 观察 A 的变更，在渲染帧中识别候选根，先记住焦点和原位置，再用 `S.body.appendChild(root)` 移动整棵子树。
3. S 维护根集合、位置与样式。H 只放开对应的命中区域。A 的视口、路由和业务状态仍归 A。
4. 键盘、鼠标从真实获得焦点或命中的节点开始传播。组件库继续决定哪些键有效、选择哪项、何时提交。
5. 关闭只处理本次交互。路由卸载清理失去所有者的根。整份文档刷新时再撤销该文档的全部登记。

原型的 `stage.js → roots/adopt/place` 沿用[视口实验](04-viewport.validation.md)的定位与样式策略。它按定位方式、层级、大小与模态标志推断浮层，可能把悬浮工具栏误判为面板，也可能漏掉自定义容器。后文验证的是这些候选根被找到之后的行为。

## 2. 移动之前，哪些东西可以保住

用 Popover 中的普通输入框做最小复现。在 A 内创建时存下引用，在 S 中读取移动结果。

```js
const field = appDoc.querySelector('#panel input')
const savedDocument = field.ownerDocument
const savedWindow = savedDocument.defaultView
stageDoc.body.appendChild(panel)

field === stageDoc.getElementById('draft')                  // true
field.ownerDocument === stageDoc                            // true
savedDocument === appDoc                                    // true
field.getRootNode() === stageDoc                            // true
field instanceof savedWindow.HTMLInputElement               // true
field instanceof stageDoc.defaultView.HTMLInputElement      // false，本轮两版 Chromium
```

示意代码假定面板已创建并且输入框已设置 ID。正式探针在 ID 尚未出现时就通过 `#panel input` 保存对象，避免迁移后才取引用造成误判。

| 需要回答的问题 | 取证位置 | 决定了什么 |
| --- | --- | --- |
| 还是原来的输入框吗 | 保存引用，比较 `===` | 原对象、节点监听器与引用仍可用 |
| 此刻由谁排版和聚焦 | `ownerDocument`、`getRootNode()`、`defaultView` | 移动后是 S，宽度读到 1185 |
| 该用哪个构造器检查 | 对比两个窗口的 `HTMLInputElement` | 创建对象的环境与当前文档可能不同 |
| 原先缓存的文档会跟着换吗 | 比较 `savedDocument` | 闭包仍可能访问 A，旧监听也仍登记在 A |
| 自定义元素会收到什么 | 记录生命周期参数 | 本轮看到连接、断开、收养、再次连接 |

跨文档插入会触发 DOM 的[节点收养算法](https://dom.spec.whatwg.org/#concept-node-adopt)。[adoptNode](https://developer.mozilla.org/en-US/docs/Web/API/Document/adoptNode) 可以显式执行收养，依然需要插入目标树。自定义元素可通过 [adoptedCallback](https://developer.mozilla.org/en-US/docs/Web/API/Web_components/Using_custom_elements) 观察变化。断开回调运行时，探针读到的归属已经是 S。

**不要伪造 `ownerDocument`。** 假设让它返回 A，浏览器仍在 S 中布局和分派事件。依赖当前 `defaultView` 的代码会得到另一套尺寸，原生 `contains`、表单关联与实际父节点也不会一起改变。跨窗口的通用代码应区分创建环境、当前文档、逻辑所属实例三种信息。

## 3. 从 Vue Dropdown 追到第一笔错误读数

最容易误判的场面是 Beta 已经高亮，按回车却没有提交。此时需要同时记录真实焦点、组件读到的焦点和页面结果。

| 时间点 | 仅移动节点 | 只补焦点读取 |
| --- | --- | --- |
| 点击展开后 | S 的 DIV 获焦，A 原生返回 BODY | S 的 menu 获焦，A 的适配读数为 menu |
| 第一次 ↓ | 真实焦点仍在 DIV | Alpha |
| 第二次 ↓ | 真实焦点仍在 DIV | Beta |
| Enter | 仍展开，结果为空 | 提交 Beta，关闭后还需解决焦点归还 |

沿着 Element Plus 2.14.0 看两个判断。

1. [focus-trap 启动逻辑](https://github.com/element-plus/element-plus/blob/2.14.0/packages/components/focus-trap/src/focus-trap.vue#L219-L257) 会尝试聚焦指定元素，随后读 `document.activeElement`，根据读数决定是否回退到容器。
2. [roving-focus-group 的 focusFirst](https://github.com/element-plus/element-plus/blob/2.14.0/packages/components/roving-focus-group/src/utils.ts#L54-L62) 比较移动前后的活动元素。只要读数不变，就可能继续尝试下一个候选项。

如果实际焦点已进入 S，而这两处一直读 A 的 BODY，组件库得到的反馈就错了。在展开稳定后才修读数，之前选中的容器仍是 DIV。仅补文档事件同样无效。两种撤除对照都保留在实测中。

### 运行时怎样修

应用入口执行前，只在当前应用的 Document 实例上安装读取逻辑。外层读取必须调用原生 getter，避免在适配逻辑里自我递归。

```js
function readActiveForApp() {
  const target = nativeActive.call(stageDoc)
  if (currentDocument() === appDoc && belongsToMovedRoot(target)) {
    return target
  }
  return nativeActive.call(appDoc)
}
```

迁移前保存根内的实际焦点，插入后尝试用 `focus({preventScroll:true})` 恢复。组件库第一次比较时就能看到自己的节点。原生 [activeElement](https://developer.mozilla.org/en-US/docs/Web/API/Document/activeElement) 与 `hasFocus()` 仍各自遵循文档边界。实验中 A 原生为 BODY、`hasFocus()` 为 false，同时适配读数为外层输入框。这三个值要分栏观察。

### 关闭与 Tab 循环分开处理

- 非模态面板记录打开锚点和最后一键。键盘关闭时，仅在焦点已经落空、原触发器仍连接、窗口仍活跃且最后一键不是 Tab 时尝试归还。避免把主动切到别处的用户拉回。
- 模态 Drawer 显示时，S 给 A 的 iframe 加 `inert`。先让组件处理 Tab，未被处理的边界按键才由 S 循环到另一端。撤销模态时解除 `inert` 并尝试聚焦仍存在的触发器。H 另管宿主命中范围。
- 原型按单个活动面板做判断。多层模态、嵌套菜单、正 tabindex、单选组、Shadow DOM、禁用 fieldset 和焦点哨兵需要更完整的顺序模型。实测中 React 即使没有逃出抽屉，经过的节点仍有差异。

## 4. React 菜单为什么还需要补查找

点击 Ant Design Dropdown 后，单窗口和双窗口都把焦点留在触发按钮上。运行时擅自把第一项设为焦点会改变原项目的默认行为。为了单独验证菜单内部逻辑，测试先将焦点放到 Alpha，再按 `End → Home → ↓ → Enter`。

[rc-menu 9.14.1 的 refreshElements](https://github.com/react-component/menu/blob/v9.14.1/src/hooks/useAccessibility.ts#L174-L195) 按键集合生成 `data-menu-id`，从全局 document 查询元素。[按键处理](https://github.com/react-component/menu/blob/v9.14.1/src/hooks/useAccessibility.ts#L220-L261) 再建立活动项与候选元素的关系。焦点读对了，元素表仍然可能是空的。本轮只修焦点时，React 最终提交 Alpha。

运行时实验采用两步查找。

1. 用 A 的原生方法查本地，有结果就返回，本地同名节点优先。
2. 只在当前文档仍有效、查询形态符合限制时查询 S。候选节点必须位于当前实例登记的已连接根下。否则返回空。

`linked` 允许 ID 与特定菜单属性的精确匹配。`general` 将属性名放宽为普通 `data-*` 的简单等值选择器，另用 `data-study-key` 验证。两组都让组件自己完成 Gamma → Alpha → Beta。运行时无需解释按键含义，也无需知道菜单项内容。

**查找范围必须有限。** 原型先取 S 的第一个匹配再验归属，同名冲突可能漏查。`querySelectorAll`、`body.contains`、依赖祖先结构的复合选择器、原生 ID 引用及调用原型方法的代码仍能观察到分离。对任意选择器做两次查询再拼起来，也没有统一的跨文档树序。

## 5. 保留一次真实事件，怎样补文档委托

[Vue Teleport](https://vuejs.org/guide/built-ins/teleport) 和 [React Portal](https://react.dev/reference/react-dom/createPortal) 让框架中的父子关系可以与物理 DOM 不同。React 合成事件可以沿 React 树传播。框架状态正常更新，依然不能证明原文档的原生监听器收到了点击。

```text
迁移前    A.window → A.document → A.body → 浮层根 → 输入框
迁移后    S.window → S.document → S.body → 浮层根 → 输入框
                         ↑
             运行时把已登记的部分回调接到这里
```

`runtime.js` 只代理 A 的 Document 实例。注册时同时装配 A 和 S 的监听，保留捕获标志。S 上的包装函数先校验当前文档与 [composedPath()](https://developer.mozilla.org/en-US/docs/Web/API/Event/composedPath) 中的已登记根，再直接传入这次原生 Event。没有再次调用 `click()`，也没有在 A 重新 `dispatchEvent`。

| 语义 | 原型处理 |
| --- | --- |
| 同一函数重复注册 | 按事件名、监听对象、capture 去重，捕获与冒泡分别保存 |
| once | 通过归属检查后，先拆两边再执行，避免重入 |
| remove 与 AbortSignal | 显式移除及中止都撤销两边，已中止的注册直接忽略 |
| 函数与对象监听 | 函数以 A 的文档作为 this，对象调用自身 handleEvent |
| passive | 透传到实际注册位置，未单独验证滚轮或触摸的取消策略 |
| 阻止传播与取消默认行为 | 使用原事件，按实际捕获和冒泡阶段生效 |

插件函数中的 `this` 可以指向 A，但事件的 [currentTarget](https://developer.mozilla.org/en-US/docs/Web/API/Event/currentTarget) 在外层委托期间仍为 S 的文档。原生路径没有 A。A 的 body、window、绕过实例方法的监听和桥接前注册的回调不会自动补齐。不同库交错注册、阻止立即传播、重入及外部点击也没有跨文档总顺序保证。

实验只覆盖 click、pointerdown、mousedown、mouseup、keydown、keyup、input、change、focusin、focusout 这十类登记。一个事件类型被代理，不代表全部语义都已验证。不要把宿主键盘、全局点击或其他插件的输入无条件广播给 A。

## 6. 最容易漏掉的故障发生在卸载以后

| 情况 | 容易犯的错 | 应核对的状态 |
| --- | --- | --- |
| 临时关闭，组件还在 | 看到隐藏就销毁缓存容器 | 焦点归还、宿主裁剪解除，允许同一实例复用 |
| 同一文档内切换路由 | 只删内层节点，留下外层模态和空壳 | 老根断开、占位移除、遮罩解除，新面板身份改变 |
| 内层文档刷新 | 继续复用旧文档监听和根 | 旧登记清零，旧回调不再触发，新文档单独登记 |

`stage.js` 为每个迁出的根保留原位置注释和触发器引用。每次检查根是否断开、归属是否改变、原位置是否消失。对共享容器，只有来源已断开且容器没有元素子节点时才清掉空壳。组件主动移除真实根时同步注销记录。React 这条路径中，[rc-portal 的清理逻辑](https://github.com/react-component/portal/blob/v1.1.2/src/useDom.tsx#L52-L57) 会查询实际父节点，本轮路由对照已能移除 Drawer。Vue 的上一轮方案会留下旧面板。

整页更换时，A 在 [pagehide](https://developer.mozilla.org/en-US/docs/Web/API/Window/pagehide_event) 中先清理成对监听并还原实例属性，再通知 S 释放旧根、样式副本、观察器、锚点、模态与宿主命中状态。S 的 iframe load 另做文档身份检查。旧回调进入 S 时也要核对当前 Document，不能只比对 iframe 的 WindowProxy。

这一层仍有明确边界。load 兜底能清 S 的状态，不能证明丢失 pagehide 时旧包装函数都已拆除。遇到页面缓存恢复要区分暂停与重新接入。共享容器、保活路由、多个并发面板、异步退出动画不能只用锚点消失来判断销毁。此次没有证明这些情形或内存完全回收。

## 7. 在 Freelog 里如何取舍

1. **先保留单文档。** 主题或空间足够的插件直接使用真实窗口，无需改写查询或事件方法。
2. **确有越界需求时再启用。** 由平台在插件自己的同源双窗口内管理候选根、焦点与生命周期。验证通过的页面可以沿用原项目。跨站宿主继续只管可见区域。
3. **遇到强依赖真实文档树的组件就保留原位置。** 例如要求表单归属、跨节点 ARIA 引用、复杂选择器或完整委托路径一致的组件。接受局部裁剪或调整容器空间，避免静默改变组件行为。
4. **上线前的门槛。** 除本轮回归外，还需验证多实例隔离、模态栈、辅助技术、真机输入、页面缓存往返、监听与样式的长期留存。登录与资源通路维持现状，本轮未接入生产环境。

下一篇用[逐项撤除对照](05-document-migration.validation.md)区分恢复了哪些交互、哪些读数依然不同，并列出复现命令。
