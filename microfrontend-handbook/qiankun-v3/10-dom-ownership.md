# 10 一个 Toast 为什么会删错节点？从 document 追到插入点

[qiankun 目录](README.md) · [上一篇 · ESM 模块图](09-module-graph.md) · [下一篇 · CSS 与回收](11-css-lifecycle.md)

假设两个应用 A、B 在同一页并排挂载。A 刚提示“已加入书架”，B 也要显示“已订阅”。B 抛出 `NotFoundError`，异常却发生在 **B 创建自己的提示框之前**。只跟踪 `createElement`，断点永远不会命中。

本章沿本地 qiankun 3.1.0 的默认 DOM 插件追踪。主框架通过 `loadMicroApp` 启用沙盒，使用两个普通 HTML 容器、完整的入口 head，未替换默认转换器。[第 05 章](05-dom-css.md)的选择器和开关是起点。下文区分源码推演和[第 51 轮受控复现](../framework-comparison/07-dom-css-lab.md)，没有启动完整主题。

## 1. 把两份真实代码放在同一条时间线上

[小说主题的 showToast](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/components/toast/toast.tsx#L3-L20) 与 [展品分享插件的 showToast](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【1】share-widget/src/utils/common.ts#L1-L17) 采用相同顺序。[播客主题](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/utils/common.js#L123-L139)也有相同写法，可用于交叉阅读。下方省略了消息填写和旧计时器处理。

```js
const previous = document.getElementById('toast-wrapper')
if (previous) document.body.removeChild(previous)

const toast = document.createElement('div')
toast.id = 'toast-wrapper'
document.body.appendChild(toast)
setTimeout(() => document.body.removeChild(toast), 2000)
```

假设宿主没有同 ID 的元素，A 的提示尚在。把两个应用里的 `document` 分别标作 `DA`、`DB`，真实页面文档标作 `D`。各有一个代理，代理背后仍是同一份文档。

| 步骤 | JavaScript 读到什么 | 浏览器实际处理什么 |
| --- | --- | --- |
| ① A 查旧提示 | `DA.getElementById(...)` | 在 D 中未找到 |
| ② A 插入 | `DA.body.appendChild(nodeA)` | `nodeA.parentNode === containerA` |
| ③ B 查旧提示 | `DB.getElementById(...)` | 在 D 中找到了 nodeA |
| ④ B 删除 | `DB.body.removeChild(nodeA)` | 接收者为 containerB，nodeA 的父级为 containerA |
| ⑤ B 显示 | 前一行若未捕获异常 | B 创建 div 的代码还没执行 |

[原生删除算法](https://dom.spec.whatwg.org/#concept-node-pre-remove)要求父节点相同。qiankun 的 [removeChild 包装](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L444-L475)对普通 div 立即转给原生。因此 `containerB.contains(nodeA)` 为 false 只能帮助诊断，直接换成 `nodeA.remove()` 反而会成功删掉 A 的提示。

[q-toast 与 q-local](../framework-comparison/07-dom-css-lab.md) 分别运行小说与展品分享的函数片段。原始查找路径让 A 正常显示，B 捕获 `NotFoundError`。对照组把查找、插入和删除统一限制在各自容器，两份提示分别落到 A、B，退出 B 后仍保留 A。

这里甚至不需要同时存在两个相同 ID 的节点。**全局查找和局部删除使用了两个不同的范围。** 单实例也有另一条失败路径。应用提前退出，框架清空容器，两秒后的闭包仍然拿着旧节点。此时要查计时器是否取消、代理是否已经撤销、旧节点是否仍有父级。

## 2. 第一个断点放在 document 被安装的地方

```mermaid
flowchart TD
  A["loadApp 初始化真实容器"] --> B["createSandbox 传入容器 getter"]
  B --> C["dynamicAppend.bootstrap"]
  C --> D["patchDocument 取得当前容器"]
  D --> E["给容器和 qiankun-head 安装实例方法"]
  D --> F["提供可撤销的 document 代理"]
  F --> G["读 body 或精确查询 body → 当前容器"]
  F --> H["读 head → 重新定位并按需补丁"]
  F --> I["getElementById 等方法 → 真实 Document"]
  E --> J["拦截受管资源，普通节点原生插入"]
```

1. [主框架](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L239-L271)把 `container: () => microAppDOMContainer` 与 `provisionContainerHead: false` 交给沙盒。[沙盒装配](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L355-L375)在入口脚本执行前运行 bootstrap 插件。此时就要能处理入口脚本动态注入的样式，不能等业务 mount 才安装。
2. [patchDocument](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L339-L369)用 `containerOwners` 避免同一 Compartment 首次挂载时在同一容器重复安装。`documentView ??= createDocumentView(...)` 让同一代复用代理，再以 `defineUnshadowableGlobals` 提供给脚本。容器由 getter 延迟解析。
3. [createDocumentView](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L172-L246)包装 `createElement` 和 `querySelector`。调用时用真实 Document 作为接收者，保留参数个数。`querySelector` 会先检查参数是否精确等于小写字符串 `'head'` 或 `'body'`。其他选择器传给底层函数。
4. [get/set 两侧](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L246-L336)配对处理上述两个方法的应用级覆盖，缓存 `raw → wrapper`，恢复旧包装时通过 `wrapperToRaw` 反查。其他函数走 `rebindTarget2Fn`，普通属性写入默认落在真实目标上。比如直接设置 `document.title` 就需要宿主与应用协商恢复。

可以在子应用的 `mount({ container })` 里放一个探针。把同样的表达式粘到宿主控制台，只会测到宿主自己的 document。

```js
const node = document.createElement('div')
const actual = node.ownerDocument
console.table({
  bodyIsContainer: document.body === container,
  exactBody: document.querySelector('body') === container,
  allBodyIsHost: document.querySelectorAll('body')[0] === actual.body,
  viewIsOwnerDocument: document === actual,
  queryStable: document.querySelector === document.querySelector,
  ownInsertBefore: Object.hasOwn(container, 'insertBefore')
})
```

在普通 main 容器、补丁已安装、原生方法未被其他脚本覆盖的前提下，沿上述 getter 预计依次得到 `true、true、true、false、true、true`。`ownerDocument` 来自浏览器创建的真实节点。共享组件若在宿主初始化时已经保存了 D，调用来自 B 也不会把这个闭包里的 D 更换为 DB。

[q-owner](../framework-comparison/07-dom-css-lab.md) 额外对照了退出结果。通过应用 body 同步插入和等待一次 Promise 后插入的节点都在 A 中。通过 `ownerDocument.body` 和 `querySelectorAll('body')[0]` 插入的两个节点都在宿主 BODY，终止 A 后依然连接。只改变取得父节点的方式就改变了清理范围。

### 缓存 document 和缓存 head 有什么区别

[流式装载器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/index.ts#L196-L216)把入口 head 改成 `qiankun-head`。它是容器中的实际元素。`body` 直接返回容器，[两个映射函数](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L38-L44)中的类型断言不会把 main 变成 HTMLBodyElement。

当流式写入 head 和第一个内联脚本落在同一批次，脚本可能先于 MutationObserver 回调读取 head。此时有两条补丁路径。

- [主动读取](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L177-L195)每次查当前容器中的 head，确认该容器仍归当前 Compartment，立即调用 `activeHeadPatchers`。没有 head 时抛 `container-head-missing`，不会借用宿主 head。
- [提前安装与观察](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L407-L430)看到已有 head 就直接处理，否则观察子树。一旦找到 head 就断开。`patchedHeads` 集合避免重复覆盖应用已经包装过的方法。后续替换 head 时，再次读取 getter 才有机会为新节点安装。

复挂时，留着代理再读 `savedDocument.head` 可以得到新的插入点。`const savedHead = document.head` 固定的是当时的元素。复挂后要核对 `savedHead === document.head`、`savedHead.isConnected` 和 `Object.hasOwn(savedHead, 'appendChild')`。旧 head 已解除补丁时，继续往里面写只会修改一棵离线树。[保留代理和更换 head 的测试](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/__tests__/head-patching.test.ts#L122-L190)覆盖了这两种身份的区别。

## 3. 动态节点的三种归属

把“这是谁的节点”改成三个可以直接查证的问题。

| 问题 | 证据 | 例子 |
| --- | --- | --- |
| 谁创建了它，用哪个文档？ | `node.ownerDocument`、调用栈 | A 与 B 的 div 可以指向同一 D |
| 谁承载它，清空哪棵树会带走它？ | `parentNode`、`container.contains(node)`、`isConnected` | 弹层在 A 容器内，或在真实 body 下面 |
| 它经过了谁的资源转换，谁会在复挂时恢复它？ | 插入接收者、`elementConfigs`、`dynamicStyleSheetElements` | A 创建的 style 交给 B 的受管 head 首次插入，采用 B 的配置 |

[共享状态](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L82-L134)挂在同一 Window 的 `Symbol.for('qiankun.dynamicAppend.sharedState')` 下。分别打包的两份框架代码可以共用原型补丁计数和节点元数据。三个 WeakMap 各有不同的键。

- `sandboxConfigs` 从 Compartment 找控制配置，内含资源转换器、动态样式数组等。
- `containerOwners` 从容器找当前 Compartment，防止旧 getter 给后继应用重新装补丁。
- `elementConfigs` 从受管插入点、资源元素或经样式路径解析的元素找配置。普通 div 经过 `appendChild` 时没有统一的“应用名标签”。

WeakMap 的键是弱引用，配置内的样式数组仍会强引用记录下来的节点。需要单独验证数组何时删除条目。

### 一个 style 从 A 交给 B

```js
// createInA 返回未插入过的 style，headB 是 B 通过代理取得的 head
const tag = createInA()
tag.textContent = '.badge { padding: 11px }'
headB.appendChild(tag)
```

沿 [appendChildInSandbox](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L236-L285) 依次停三次。第一次看 `this === headB`，第二次看 `getSandboxConfig(this).appName`，第三次看 `previousConfig`。未插入过的元素没有创建者印记，首次落到 B 就按 B 处理。定时器、异步函数、共享工厂都可走这条路径，关键输入是调用时的接收者。

如果标签先在 A 生效再移动到 B，出现的是另一种情况。[变更归属](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L275-L284)先更新元素配置，[成功插入后](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L343-L370)再结清 A 的旧记录、写入 B 的位置。**记录跟着 B 走，不保证现有样式文本自动恢复到原始内容。** A 的文本若已含 A 的 `@scope`，交给 B 再处理时可能得到外层 B、内层 A 的嵌套作用域。先看实际 `textContent`，再查命中。验证重归属时要把“首次交给 B”和“从 A 移到 B”分成两组。

[q-factory 与 q-move](../framework-comparison/07-dom-css-lab.md) 将这两个问题拆开验证。宿主创建、应用首次插入的样式只命中 A。从 A 移到 B 的另一张表则得到 `@scope ([data-name="beta"])` 包住 `@scope ([data-name="alpha"])`。两个容器是兄弟，移动后两边都失去这条样式。B 终止、A 同代复挂也没有把它重新带回 A。

## 4. 哪些 DOM 调用真的进入了管线

[实例方法安装处](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L372-L451)将 `appendChild`、`insertBefore`、`removeChild` 放在当前容器和虚拟 head 上。它没有改写所有 Node 的这三个原型方法。下面均假设 `head` 是有效的受管插入点，style 在插入前已写好文本。

| 调用 | 动态资源处理 | 原因 |
| --- | --- | --- |
| `head.appendChild(style)`、`head.insertBefore(style, ref)` | 进入 | 接收者带配置，标签命中 |
| `head.appendChild(div)` | 原生插入 | 普通节点不进资源分支 |
| `head.append(style)`、`head.replaceChildren(style)` | 不走上述实例方法 | 另一个 Web API，内部插入算法无需调用 JS 的 `appendChild` 属性 |
| `head.appendChild(fragment)`，直接子级含 style | 拆开后逐个处理 | 先检查 children，再遍历 childNodes，文本和注释也保留顺序 |
| `fragment → div → style`，没有直接资源子级 | 不递归转换 | 包装层 div 原生插入，其后代不再单独分发 |
| `anchor.insertAdjacentElement('afterend', style)` | anchor 的父级为受管插入点时进入 | 原型补丁换算成父级的 `insertBefore` |
| `inner.appendChild(style)`，inner 为容器内部普通节点 | 本次插入不进入 | 后续修改文本、调用 CSSOM 另有补丁，见[第 11 章](11-css-lifecycle.md) |

**为什么 Vite 的第二个 style 需要独立补丁？** [insertAdjacentElement](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L541-L585)对 `beforebegin/afterend` 取父级，对 `afterbegin/beforeend` 取当前元素。只有目标拥有自己的 `insertBefore` 且带配置时才转发。`afterend` 的后继可能是 null，所以额外传入当前元素作定位锚点。[Vite 顺序插入回归测试](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/__tests__/insert-adjacent-element.test.ts#L45-L88)可以与该函数一起读。

**为什么静态资源不会被处理两次？** [入口流水线](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L341-L364)返回已带[原生直通标记](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/nativePassthrough.ts#L17-L27)的节点。动态补丁用未加标记的转换器，保证动态节点再次移动时还能被记录。[Fragment 和标签分支](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L246-L273)都检查标记。取消区分会使流式入口的资源在插入时重复转换，或者使动态资源移动时丢失记录。

**为什么还要区分标签？**

1. [link 与 style](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L286-L326)中，含 stylesheet 关系的 link 与 style 记录用于复挂。preload 等提示仍需 URL 处理，但不进入样式恢复数组。
2. [动态 script](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L373-L428)对有 src、无 async 属性且非 module 的脚本准备顺序队列。转换后若尚无 src，才安排等待。动态脚本不作为样式重放。
3. [离线目标](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L327-L341)有特殊处理。补丁仍在、插入点已经脱离文档时，无定位锚点的动态样式可能落到真实 `document[target]`。有仍在该插入点的锚点时保留在原处。脚本判断的是实际 `refChild`，因此对最后一个子节点做 `afterend` 时脚本与样式结果可以不同。普通 div 无此回退。[对应测试](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/__tests__/insert-adjacent-element.test.ts#L138-L180)明确区分这三条路径。

这里的离线回退有前提。宿主先删除容器、业务仍在执行，与正常 unmount 已拆除实例方法，观察到的结果可能相反。

## 5. Portal、Teleport 和滚动锁分开验收

[React Portal](https://react.dev/reference/react-dom/createPortal)接受明确的目标节点。通过 React 树传播的事件与原生 DOM 祖先路径可以不同。[Vue Teleport](https://vuejs.org/guide/built-ins/teleport)接受 CSS 选择器或真实节点。先确定谁解析目标，再判断挂载结果。

| 写法或环境 | 需要核对的调用 | 预期物理位置 |
| --- | --- | --- |
| `createPortal(panel, document.body)` | 第二个参数在应用脚本中从代理读取 | 当前容器 |
| `<Teleport to="body">` | 渲染器若用当前代理 `querySelector('body')` | 当前容器 |
| Vue 运行库由宿主提前初始化 | 渲染器若捕获 D 并用 D 查 body | 真实 body |
| 组件从触发按钮取得 `ownerDocument.body` | 从真实节点返回 D | 真实 body |
| 传入当前挂载独有的 `overlayRoot` 元素 | 查 `container.contains(overlayRoot)` | 该节点的真实位置，不再依赖选择器归属 |

上表是按调用位置的推演，不代表所有组件库对 Teleport、Modal 或 Dropdown 都使用相同路径。要记录最终的父节点和原生 `event.composedPath()`。单看一个 React 点击回调执行了，无法判定 DOM 归属。

[漫画阅读器](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【2】comic-theme/src/components/reader-header.vue#L33-L43)的两个 Teleport 都写 `to="#modal"`，[App.vue](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【2】comic-theme/src/App.vue#L1-L9)提供同名目标。[q-vue 与 q-target](../framework-comparison/07-dom-css-lab.md) 在两个容器内分别准备同 ID 的目标，用 Vue 渲染最小按钮。字符串选择器让两个按钮都落在 A，换成 `outer.querySelector('#modal')` 得到的元素后，A 与 B 的按钮分别进入自己的目标。测试保留了真实 Teleport 的目标解析，省去了用户面板的业务逻辑。

[小说提示的样式](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/components/toast/toast.scss#L1-L15)使用 fixed 居中。若应用容器或祖先带 transform，固定定位可能相对该祖先计算，[定位参照物](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/position#fixed_positioning)随之改变。可以用两组容器切换 `transform: none` 与 `transform: translateZ(0)`，同时比较 `toast.getBoundingClientRect()` 和 `container.getBoundingClientRect()`。再单独切换祖先的裁切、滚动及层叠上下文。提高 z-index 对参照物偏移无效。

[浮层实验](../framework-comparison/07-dom-css-lab.md)将 A 设为 160 × 120，带 `transform: translateZ(0)` 和 `overflow: hidden`。在 x=200、y=20 处，React Portal 按钮即使层级设为 2147483647 也没有被 `elementFromPoint` 选中。把目标改成容器内专用 div 仍未命中。去掉变换与裁切后命中。前两组仍能通过 `button.click()` 触发 React 回调，可见脚本触发不能替代坐标验收。

同组的 `dialog.showModal()` 和 `showPopover()` 保留了 A 内的物理父节点，却能在该坐标命中。这两种 API 将展示放进浏览器[顶层](https://developer.mozilla.org/en-US/docs/Glossary/Top_layer)。模态对话框还需独立验证页面其余区域的交互限制，不能直接拿来替换所有非模态菜单。

[小说头部](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/components/header/header.tsx#L97-L116)和[阅读设置](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/screens/reader/reader.tsx#L395-L398)都会改 `document.body.style.overflowY`。[入口样式](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/index.scss#L3-L19)却让 `#root` 自己滚动。在这个沙盒中，写入目标、滚动节点和页面的 `document.scrollingElement` 可能是三个对象。弹层打开后逐个检查 scrollTop 的变化，再检查最后一个弹层关闭时是否恢复原值。两个弹层各自写 `hidden / auto` 会产生提前解锁的风险。

## 6. 把应用的清理责任写成一个小函数

下例是对照实现，按一次挂载创建，供任意 UI 框架调用。入口提供一个当前实例专用的弹层根。节点通过引用保存，不需要跨应用查询固定 ID。

```js
function mountToast(overlayRoot) {
  let current
  let timer
  let closed = false

  function clear() {
    clearTimeout(timer)
    if (current?.parentNode === overlayRoot) current.remove()
    current = undefined
  }

  return {
    show(message) {
      if (closed) return
      clear()
      const el = overlayRoot.ownerDocument.createElement('div')
      el.className = 'toast-wrapper'
      el.textContent = message
      overlayRoot.appendChild(el)
      current = el
      timer = setTimeout(() => {
        if (current === el) clear()
      }, 2000)
    },
    dispose() {
      closed = true
      clear()
    }
  }
}
```

在应用 unmount 中调用 `dispose()`。使用外部浮层根时，额外解除根的占用、恢复焦点并释放滚动锁。由宿主分配外部根还需要配套样式范围，否则节点虽然可见，原容器里的样式未必能覆盖它。

为什么不能只依赖框架清理？[默认插件](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/index.ts#L11-L60)中，普通挂载期的 [interval 补丁](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/interval.ts#L6-L29)只跟踪经过包装的间隔计时器，[windowListener](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L75-L108)跟踪的是沙盒窗口方法。`setTimeout`、`document.addEventListener`、业务自己的 `MutationObserver` 需另行配对。框架[补丁 observe 和 compareDocumentPosition](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L485-L537)用于把 Document 参数转到原生对象，并不持有所有业务观察器供日后断开。

[q-effects 与 q-clean](../framework-comparison/07-dom-css-lab.md) 保留同一个宿主兄弟节点，用三项观测验证清理。没有业务释放时，终止后容器仍有 `overflow-y: hidden`，外部节点的回调累计执行次数从 1 变 2，迟到的 Promise 还插入了一个节点。退出时恢复旧值、按相同 capture 参数移除监听并禁止已退出的回调提交，计数保持 1，未再插入节点。

还有一种监听由渲染库登记。[React 18.3.1 的七组对照](../framework-comparison/06-dom-css.md)找到一个更晚的触发条件。即使去掉 Portal，完整 unload 后再向宿主文档派发 selectionchange，旧监听仍可能读到已撤销的全局代理。普通 unmount 在同一条件下没有报错。

**最后一组断点**　关闭应用时，先看业务 unmount 是否清除了旧计时器和 document 监听，再看 [unpatch](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L452-L482)是否删除仍属于自身的包装，最后看 [clearContainer](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L660-L665)实际移除了哪些子节点。该循环既不会遍历真实 body 查找外部弹层，也不会清掉容器自身的内联 overflow。复挂后再打开一次提示，两个实例都要能独立显示、更新、消失。

[继续 · 为什么删掉的样式在第二次打开时又出现了](11-css-lifecycle.md)
