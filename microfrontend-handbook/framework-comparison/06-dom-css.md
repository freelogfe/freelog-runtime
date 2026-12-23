# 06 同一个弹窗，为什么能点却没样式，有样式却点不到？

[对照目录](README.md) · [JavaScript 沙盒](04-js-semantics.md) · [实验记录与复跑](07-dom-css-lab.md)

把一个 React 18 的按钮 Portal 到 `document.body`。A 是宽 160px 的主题区域，按钮从 x = 190px 开始。给按钮设置 `z-index: 2147483647`，再加一条只有主题样式命中时才有的 CSS 变量。

| 同一段 createPortal | 按钮实际父节点 | 应用样式 | 在 (200, 20) 点到按钮 | 直接执行 button.click() |
| --- | --- | --- | --- | --- |
| MicroApp with | micro-app-body | 有 | 否 | 子、父都响应 |
| MicroApp iframe | 宿主 body | 无 | 是 | 子、父都响应 |
| qiankun 3.1.0，开启样式隔离 | A 的 main | 有 | 否 | 子、父都响应 |

**同一个弹窗同时有几种归属。** React 决定哪些组件收到事件，DOM 树决定哪些祖先能裁切，样式表决定哪些选择器能命中，卸载逻辑决定最后谁来删除它。成功执行一次点击回调，证明不了另外三件事。

本章限定于[本地 MicroApp](../microapp/07-版本基线.md)与 [qiankun 3.1.0](../qiankun-v3/README.md)。下文的 qiankun 默认指本实验显式打开 `sandbox.styleIsolation` 的组。框架本身默认关闭，另有三组默认配置对照。除单列 Shadow DOM 外，三条路径都把界面接入宿主文档。所有数字来自[第 51 轮](07-dom-css-lab.md)。完整项目未上线运行。

## 1. 先读插入动作，别从框架名字猜落点

```mermaid
flowchart TD
  A["谁创建了节点？"] --> B["取到哪个目标？"]
  B --> C{"实际调用的方法"}
  C --> D["MicroApp 先查节点标记和当前应用"]
  C --> E["qiankun 先看接收者和资源类型"]
  D --> F["原节点、替代节点或原生插入"]
  E --> F
  F --> G["原生父节点、祖先和所在树"]
  G --> H["计算样式与坐标命中"]
  G --> I["移除、卸载、复挂后再查"]
```

### 三个只改一个条件的对照

1. **应用创建，应用追加。** 自己 `document.createElement('div')`，再 `document.body.appendChild(div)`。三个样本的节点都在 A 内。MicroApp 两条路径读取 `parentNode` 都看到 BODY，读取 `parentElement` 才看到 micro-app-body。qiankun 的 body 本身就是 main。
2. **改由宿主创建。** 宿主等挂载结束后，在自己的任务中创建普通节点和已经带文本的 style，再调用子应用留下的函数，向它事先保存的 body、head 追加。MicroApp 两条路径都落到真正的 body、head，样式命中宿主，销毁后两节点都还连接。qiankun 两节点落到 A 的 main、qiankun-head，样式只命中 A，销毁后都断开。这里刻意避开同步求值期可能保留的当前应用名。
3. **改由 B 移动 A 的 style。** B 执行 `head.appendChild(aStyle)`。MicroApp 继续按 A 的标记把它送往 A 的 head。qiankun 把它放进 B 的 head，CSSOM 却显示外层 beta、内层 alpha 两重 `@scope`。在并排的兄弟容器里，没有节点同时满足两层条件。A、B 都丢了这条样式。退出 B 再复挂 A，旧记录也没把它放回。

这三次分别改变了创建者、接收者和输入资源的处理历史。若调试面板只显示一个 `owner = beta` 字段，第三次的故障就解释不清。

| 观察点 | MicroApp with / iframe | qiankun 3 |
| --- | --- | --- |
| 输入身份 | [节点原有标记优先于当前应用名](../../packages/micro-app2/src/source/patch.ts#L323-L359)，两者缺失可原生直通 | [创建阶段不登记应用](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L289-L307)，看实际插入点 |
| 普通弹窗 | [head、body 等特殊父节点映射](../../packages/micro-app2/src/source/patch.ts#L232-L260)，普通业务父节点往往留在原地 | [document 视图](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L309-L335)返回专用容器。普通 div 不走资源转换 |
| style、link、script | [handleNewNode](../../packages/micro-app2/src/source/patch.ts#L66-L140)可用新对象替代原节点 | [资源接管](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L239-L285)结合目标、标签和直通标记，移动时重新登记 |
| 完整推演 | [标记和父节点](../microapp/11-dom-ownership.md) · [CSS 与回收](../microapp/12-css-lifecycle.md) | [接收者与弹层](../qiankun-v3/06-qiankun/06-dom.md) · [转换与重放](../qiankun-v3/06-qiankun/07-css.md) |

`ownerDocument` 也会被包装。实验在引擎启动前，先从宿主保存原生 getter。用它读取已插入的普通节点，三条路径都得到宿主 document。iframe 里的脚本直接读同一个节点的 `ownerDocument`，却看见子 document。原生父节点和公开属性应当分列记录。

```js
// 在自有测试页、启动框架前保存。调用时传入调试目标及其预期容器。
const parentOf = Object.getOwnPropertyDescriptor(Node.prototype, 'parentNode').get
const documentOf = Object.getOwnPropertyDescriptor(Node.prototype, 'ownerDocument').get
function inspect(node, container) {
  return {
    exposed: node.parentNode?.nodeName,
    physical: parentOf.call(node)?.nodeName,
    nativeDocument: documentOf.call(node) === document,
    inside: container.contains(node),
    connected: node.isConnected
  }
}
```

ShadowRoot 中的节点还要核对 `node.getRootNode()` 与 `shadowRoot.contains(node)`。宿主树普通查询找不到它，单凭这一点不能判断节点已经断开。

## 2. 三个业务案例，三种故障

### 2.1 小说与分享插件，两条 Toast 为什么只出现一条

A 使用[小说原函数](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/components/toast/toast.tsx#L3-L20)，B 使用[分享插件原函数](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【1】share-widget/src/utils/common.ts#L1-L17)。第二条在首条两秒计时结束前进入。函数先查旧提示，再尝试删除，然后创建新提示。

```js
const old = document.getElementById('toast-wrapper')
if (old) document.body.removeChild(old)
// 之后才创建并追加本次提示
```

- MicroApp 的两组在各自范围里查找。A、B 同时可见。终止 B 后只留 A。
- qiankun 的 B 从全局文档找到 A 的旧提示，但 B 的 `document.body` 是 B 容器。根据 [DOM 删除算法](https://dom.spec.whatwg.org/#concept-node-pre-remove)，子节点的父节点必须是当前接收者。B 抛出 `NotFoundError`，尚未创建自己的提示。A 仍在。

**第一次修正只解决了查错实例。** 把查找、追加、延迟移除都写到外部传入的 main/aside。三条路径都可以同时显示提示。但在 MicroApp 下，main、aside 是宿主保留的槽位，框架销毁的是里面的应用树。两条外置提示在终止后立即检查仍可见。不能据此断言它们永远存在。

**第二次让根随本次界面退出。** 改到入口里各自的 `#view` 元素，仍从容器内获取引用。三条路径都能同时显示，关 B 留 A，关 A 后为零。生产代码还要清定时器，给节点保留直接引用。直接保存多少个节点与其生命周期有关，全局 ID 无法区分并排打开的两个实例。

### 2.2 漫画的 Teleport，事件到了 B，按钮却在 A

[漫画 App.vue](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【2】comic-theme/src/App.vue#L1-L10)提供 `#modal`，[阅读器头部](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【2】comic-theme/src/components/reader-header.vue#L33-L43)使用 `to="#modal"`。实验保留这一目标约定，用 Vue 3.5.17 的真实 Teleport 渲染两个精简按钮，两个容器内各有一个目标。重复 ID 是特意保留的冲突条件。

[Vue 的 resolveTarget](https://github.com/vuejs/core/blob/v3.5.17/packages/runtime-core/src/components/Teleport.ts#L42-L74)遇到字符串就走渲染器查询，传入元素则直接使用。MicroApp 两条路径的 A、B 各有一个按钮。qiankun 两个都在 A，点击写着 beta 的按钮时仍回调 B，卸载 B 也会从 A 中删掉这个按钮。**组件所有者正确，目标定位错误。**

把 `to` 换成当前实例内部准备好的 Element 后，三条路径都正确分开。若目标是在同一组件这一轮渲染时创建，先确认 ref 已经可用，或依照 [Vue Teleport 的挂载时序](https://vuejs.org/guide/built-ins/teleport)设计。不要在根还没挂好时做一次全局查询并永久缓存。

### 2.3 React Portal，按钮为什么突然到了真实 body

[React 创建元素](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/client/ReactDOMComponent.js#L377-L433)会取[目标容器的 ownerDocument](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/client/ReactDOMComponent.js#L260-L266)。在本次 `createRoot + flushSync` 实验里，应用手写的 `document.createElement` 和 React 通过目标文档创建元素，得到的标记并不总是相同。

1. MicroApp iframe 把 [body 访问转到宿主](../../packages/micro-app2/src/sandbox/iframe/document.ts#L294-L306)。此处记录的是 iframe 的临时应用名。宿主的 [markElement](../../packages/micro-app2/src/source/patch.ts#L650-L674)读取另一份当前名，[两个值分开存放](../../packages/micro-app2/src/libs/utils.ts#L448-L484)。Portal 按钮实测没有 `__MICRO_APP_NAME__`，最后在宿主 BODY。手写创建的普通节点则有归属并进入 micro-app-body。
2. with 路径本次按钮有 alpha 标记。qiankun 的目标容器本身就位于 A。这两种按钮仍在被裁切的祖先之下。
3. 三组都改为明确传入各自 `#modal` 元素后，全部落回 A，全部命中主题样式，也全部在指定坐标被裁切。由此能把目标定位和可见性分开定位。换 React 版本、异步提交、宿主共享 React 实例时，需要重新验证。

[React 事件按组件树传播](https://react.dev/reference/react-dom/createPortal)。实验先执行浏览器坐标输入，再调用 `button.click()`。只有第一步要求命中按钮。两步都看子回调再看父回调，避免把逻辑事件成功误判为实际可点击。

## 3. 把弹窗放进正确的树之后，怎样越过裁切

实验的外层 main 同时有 `transform: translateZ(0)` 和 `overflow: hidden`。前者可以改变固定定位后代的包含块并建立层叠上下文，后者裁掉溢出部分。提高后代的 `z-index` 不能关闭裁切。参见 [CSS 变换](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/transform) 和 [overflow](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/overflow)。

| 保持按钮位置，改变一种方案 | 样式是否命中 | 坐标输入 | 设计代价 |
| --- | --- | --- | --- |
| React 明确传入 A 内的目标 | 三组都命中 | 三组都失败 | 归属明确，但保留了裁切祖先 |
| React 仍用 body，去掉上述两项布局约束 | iframe 样本依旧没有主题样式 | 三组都成功 | 移除了滚动和变换约束，实际产品未必允许 |
| 在应用内创建原生 dialog 并 showModal | 三组都命中 | 三组都成功 | 进入顶层，所在文档其余区域变为惰性 |
| 应用内的原生 popover，调用 showPopover | 三组都命中 | 三组都成功 | 非模态，仍需考虑外部点击、焦点、定位及关闭时机 |

后两组是**替换展示机制的原生控件对照**，没有给现成组件库自动改造弹层。两组的实际父节点都仍在 A 里。dialog 组关闭后焦点回到原触发按钮。此处 iframe 是 MicroApp 的执行环境，显示树在宿主文档。独立可见的跨站 iframe 中的顶层仍属于该文档，不能把这一结论外推到跨站窗口。参见 [showModal](https://developer.mozilla.org/en-US/docs/Web/API/HTMLDialogElement/showModal) 和 [Popover 顶层](https://developer.mozilla.org/en-US/docs/Web/API/Popover_API/Using)。

**对 Freelog 的实际取舍。** 插件内下拉菜单优先保留非模态交互，允许改组件时可以验证原生 popover。会禁用整个文档的模态框要由宿主明确仲裁。若组件库只接受一个容器，宿主可在裁切区外分配实例独占的浮层根，连同样式、焦点、滚动锁、卸载入口一起交付。仅把容器挪到 body，应用内前缀或 `@scope` 无法自动跟过去。

## 4. 为什么换一种写 CSS 的方式，隔离结果就变了

先用同一个选择器，给每种插入路径写不同的自定义属性。应用内必须有值，否则可能只是规则没生效。再看宿主的同类元素。下表的“外溢”表示宿主也读到了这条标记。

| 写法 | MicroApp 两条路径 | qiankun 开隔离 | 最先看哪里 |
| --- | --- | --- | --- |
| head.appendChild、insertBefore、Fragment 直子 | 限定在应用 | 限定在应用 | 常规动态资源入口 |
| head.append、replaceChild | 限定在应用 | 外溢 | 哪些方法被包装，插入前是否已有文本 |
| innerHTML 创建 style，或 Fragment 包一层已有 style 的 div | 外溢 | 外溢 | 标记普通元素不等于递归转换每张表 |
| 先插入空 style，再填一次普通文本 | 限定在应用 | 限定在应用 | 一次观察还是 setter 补丁 |
| 等第一轮转换完成后再写 textContent | 外溢 | 限定在应用 | MicroApp 的观察器已经断开 |
| data-styled 空表填文本、sheet.insertRule | 外溢 | 限定在应用 | 组件库专用分支与 CSSOM 补丁 |

`head.append` 和 `appendChild` 对普通节点看起来相似，在 qiankun 此版本的[受管方法](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L372-L469)上并不等价。还有一个常见反例：先把空表插到普通 div 下面，再写文本，qiankun 可以由[样式 setter](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L651-L695)发现它的归属。这个结果不能证明该表也在复挂清单里。

### 向外、向内、向下，三个方向分别测

- **应用向宿主。** MicroApp 对普通选择器加前缀，但 `:root` 的变量和 `html body .probe51` 仍影响外部。qiankun 开启隔离时这些样本都没有外溢，代价是本例连应用内部也没取得来自 `:root`、`html body`、`body` 三项的值。需要把设计变量放在真实可命中的应用根。
- **宿主向应用。** 宿主 `.probe51` 的左边框 7px 在三个常规路径都存在。MicroApp 改用 Shadow DOM 后，边框变成 0，来自宿主的继承变量还在。这个开关另外触发了本地 ShadowRoot 查询错误，见[实验 07](07-dom-css-lab.md)。
- **父主题向子插件。** 把不同名的 B 挂到 A 内，A 对探针设左内边距 17px，B 设右内边距 21px。三条路径读取 B 都是 17 / 21。padding 默认不继承，这一组排除了“只是继承颜色”的解释。MicroApp 的后代选择器覆盖子树，qiankun 生成的作用域没有给嵌套应用设置 [`to(...)` 截止边界](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@scope)。兄弟容器使用不同名字，只解决了[上轮兄弟串色](03-browser-lab.md)，这一轮补上了嵌套证据。

## 5. 删除后又出现，和第一次没删掉，是两类故障

| 操作 | MicroApp 立即 / 普通复挂 | qiankun 立即 / 同代复挂 |
| --- | --- | --- |
| 对动态 link 调原对象的 remove() | 仍生效 / 仍生效 | 消失 / 重新出现 |
| 对动态 style 调 remove() | 消失 / 消失 | 消失 / 重新出现 |
| 对上述标签调原来的 head.removeChild(node) | 消失 / 消失 | 消失 / 消失 |
| 空表只调用 insertRule，不删除 | 生效 / 规则丢失 | 生效 / 规则保留 |
| 先有文本，再 insertRule，不删除 | 都生效 / 仅剩文本 | 都生效 / 仅剩文本 |

两条机制恰好把故障分到了不同的时间点。MicroApp 动态 link 进入[替代节点映射](../../packages/micro-app2/src/source/patch.ts#L50-L106)，业务手里的 link 首次就不在树里。qiankun 的原对象首次连接，`remove()` 也确实断开了它，但[受管 removeChild](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L445-L480)才同步注销用于复挂的记录。两边都要测“这次还在不在”和“下次会不会回来”。

另外，文本和 CSSOM 是两份可变状态。`style.textContent` 不包含后续 `insertRule` 的变更。qiankun 有[纯 CSSOM 特判](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L54-L93)，混合表的非空文本让它不走这项保存逻辑。验证 CSS-in-JS 要同时保留文本、`sheet.cssRules` 和命中节点的计算值。

## 6. 界面清空后，React 的监听为什么还能报错

这一项从一次点击后的偶发异常开始。拆掉点击和弹窗，改成只挂一个 React 根和普通按钮。先派发一次 `selectionchange`，执行 React 根卸载与框架终止，再从宿主 document 派发同名事件。不需要等待真实用户选择文字，就能确定哪一步开始异常。

```mermaid
sequenceDiagram
  participant R as React 根
  participant D as 宿主 document
  participant Q as qiankun
  R->>D: 登记 selectionchange
  Q->>R: 应用 unmount，执行 root.unmount
  Q->>Q: unload，撤销本代全局代理
  D->>R: 宿主再次派发 selectionchange
  R->>Q: 无对应实例，读取旧 window 的属性
  Q-->>R: TypeError，代理已撤销
```

1. [React 18.3.1 的事件注册](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/events/DOMPluginEventSystem.js#L386-L412)对 `selectionchange` 特殊处理，登记到 root 的 ownerDocument。这里使用真实宿主文档。应用根自己的节点清空后，宿主文档还在。
2. [ChangeEventPlugin](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/events/plugins/ChangeEventPlugin.js#L278-L299)在没有目标实例时使用 window。实验中的报错栈回到生产构建里读取 `nodeName` 的位置。此时访问旧全局视图会碰到 [Membrane.dispose](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L388-L398) 撤销的 Proxy。
3. 同一页面只调用 qiankun 句柄 `unmount()` 时，文档监听还在，派发没报错。改为 `unload()` 就报错。去掉 Portal 仍报错。去掉 React 不报错。最后一组只移除实验记录到的那一个文档监听，错误消失。具体七组见[验证表](07-dom-css-lab.md)。

**这个对照不授权全局删除 React 的事件。** 宿主和多个应用可能共享同一份 ReactDOM，监听及其去重标记要一起考虑。实验采用独立打包、隔离页面、单个 React 实例。若运行时统一处理，先证明监听归属，明确哪些使用者仍存活，复测卸载后重建和宿主选择文字。只把报错用 try/catch 包起来，文档仍留着旧回调。

### 还要清哪些副作用

另一个样本把真实宿主兄弟元素交给应用，同时修改滚动锁、注册捕获监听、等待一个由宿主控制的 Promise。等完全退出才放行。三种路径都还能往兄弟元素插入节点。iframe 退出后旧监听没有再增加计数，但浏览器调试接口仍能查到那条注册。**未响应与已移除必须各有证据。**

对业务自有资源，可将释放动作绑定到这一轮挂载。下例仅演示外部接收者、异步提交和滚动锁的职责，`acquireScrollLock` 是宿主提供的接口示意。

```js
function bindPanel({ sibling, pending, panel, onSignal, acquireScrollLock }) {
  let active = true
  const unlock = acquireScrollLock()
  sibling.addEventListener('signal', onSignal, true)
  pending.then(() => {
    if (active) sibling.appendChild(panel)
  }).catch(error => {
    if (active) console.error(error)
  })
  return () => {
    if (!active) return
    active = false
    sibling.removeEventListener('signal', onSignal, true)
    panel.remove()
    unlock()
  }
}
```

每次挂载创建新闭包，旧 Promise 无法借下一轮的 active 状态重新提交。多个弹窗共用 body 时，滚动锁要按所有者计数，最后一个关闭才恢复原值。这个示例阻止迟到提交，底层请求是否可取消要另看请求 API。

## 7. 维护时先下哪个断点

| 用户看到的症状 | 第一项证据 | 最小对照 |
| --- | --- | --- |
| 同时开两个插件，第二个报错或面板出现在第一个里 | 查到的节点、接收者、原生父节点 | 把字符串目标改成实例内 Element |
| 只能靠代码触发按钮 | elementFromPoint、坐标输入和裁切祖先 | 先在同一位置去掉变换与裁切，再比较原生顶层 |
| 能点但没样式 | 实际父节点、最终规则、计算值 | 手写创建对照真实 Portal，宿主创建对照应用创建 |
| 首开正常，再开多一套样式或少一条规则 | CSSOM 和删除入口 | remove 对照 removeChild，纯 CSSOM 对照混合表 |
| 退出后操作其他页面报错 | 外部节点或 document 的监听与首次报错栈 | 普通卸载对照完整终止，去掉 Portal 后再测 |
| 怀疑内存泄漏 | 重复循环后的对象数量与堆引用路径 | 本轮查到了行为残留和注册残留，未测可达堆的长期增长 |

对 Freelog 最直接的落点是把每个实例的业务根、浮层根、样式范围和释放动作一起交给挂载流程。嵌套插件与外置浮层要各自规定边界。运行时可统一提供这些能力，主题和插件仍要决定控件应不应该模态、允许谁滚动、什么时候关闭。本轮没有改变生产实现。

[下一篇 · 逐项复核 75 个实验](07-dom-css-lab.md)
