# 12 谁收到了点击，谁能删除监听？

[qiankun 目录](README.md) · [上一篇 · CSS 与回收](11-css-lifecycle.md) · [下一篇 · 观察器与异步资源](13-async-effects.md) · [第 52 轮实验](../framework-comparison/09-event-lab.md)

小说主题打开搜索历史，再收起。第一次点击只关闭一次，第二次打开后，一次外部点击却可能进入两份处理函数。关掉整个应用后，选中宿主文章的一段文字，还有机会执行旧代码。为什么窗口沙盒明明执行了清理，这两件事仍可能发生？

先给每条监听写下四个值，分别是**真实目标、事件类型、浏览器收到的回调、捕获标志**。再补两项，谁保存了原始回调，哪次挂载负责删除。后面沿本地 qiankun 3.1.0 默认插件追踪。React 和 Vue 的业务源码作为案例，标注观察结果的部分另有浏览器记录。

## 1. 先把一条业务监听从 React 事件系统里分出来

对照[小说头部的回调定义](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/components/header/header.tsx#L76-L88)与[登记位置](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/components/header/header.tsx#L110-L116)。这里有两个细节。

- `ifCloseHistoryPopup` 是函数组件内部本次渲染创建的函数。它会查询两个 ID，根据 `contains(e.target)` 决定关闭还是重新聚焦。
- Effect 在显示时 add，在隐藏时 remove。这个 Effect 没有返回清理函数。

按源码做一次身份推演。为避免 React 批处理改变过程，假设每次显示状态都已提交且相关 Effect 已经执行。

| 已提交的渲染 | 显示 | 本轮的函数对象 | 调用 | 本例保留的 click 监听 |
| --- | --- | --- | --- | --- |
| R0 | 否 | f0 | remove f0 | 无 |
| R1 | 是 | f1 | add f1 | f1 |
| R2 | 否 | f2 | remove f2 | f1 |
| R3 | 是 | f3 | add f3 | f1、f3 |
| 组件卸载 | — | — | 这段 Effect 没有 cleanup | f1、f3 |

这里没有必要引入微前端才能复现。回调里提前 return 或重复设置同一个状态，都可能让重复调用不显眼。先按函数身份计数，再看界面变化。[同一主题的滚动 Hook](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/utils/hooks.ts#L179-L201)恰好有对照。Effect 返回的函数保留了当次的 app 元素与 scroll 函数。

```js
// 只说明监听身份和关闭时机。元素引用由当前组件持有。
function useOutsideClick(open, inputRef, popupRef, close) {
  React.useEffect(() => {
    if (!open) return
    const target = popupRef.current?.ownerDocument
    if (!target) return
    const handle = event => {
      const path = event.composedPath()
      if (!path.includes(inputRef.current) && !path.includes(popupRef.current)) {
        close()
      }
    }
    target.addEventListener('click', handle)
    return () => target.removeEventListener('click', handle)
  }, [open, inputRef, popupRef, close])
}
```

这个示例假定弹层与输入框位于同一文档，且 Effect 执行时弹层 ref 已就绪。切换文档或延迟建立弹层时，要把真实目标也纳入响应式更新。`close` 每次变更会触发清理再登记，旧函数由上一轮闭包持有。[React 的 Effect 清理时序](https://react.dev/reference/react/useEffect)能保证两次操作使用同一份旧依赖。只给函数加 `useCallback` 仍要处理弹窗打开时直接卸载的分支。

[q-novel 与 q-novelfix](../framework-comparison/09-event-lab.md)保留原回调和 Effect，使用真实 React 18.3.1 在同一组件里依次提交显示、隐藏、再显示。特意在隐藏阶段仍保留两个元素，点击输入框并以 focus 调用次数统计进入原处理逻辑的次数。原段为 **1 → 1 → 2**，改为只在显示时登记并在同一轮 cleanup 删除后为 **1 → 0 → 1**。退出后原段还留下两条 document click，修正组为零。两组另有一条 selectionchange，属于另一条登记链。实验未替换主题源码，主题[依赖文件](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/package.json#L58-L61)声明 React 17，不能把实验当作完整线上页面的点击次数。

## 2. 从调用点找到真正的接收者

```mermaid
flowchart LR
  A["应用 mount 中调用"] --> B{"把监听加到哪里"}
  B --> C["代理 window 的当前 add"]
  C --> D["当前挂载的 listenerMap"]
  D --> E["安装时保存的窗口入口"]
  B --> F["document 视图"]
  F --> G["真实 document 上登记"]
  B --> H["元素或外部节点"]
  H --> I["该节点自己的监听列表"]
  B --> J["之前缓存的函数"]
  J --> K["由取值时机决定"]
```

| 代码入口 | 对照源码 | 沿默认路径走到哪里 |
| --- | --- | --- |
| `window.addEventListener` | [安装插件](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/index.ts#L13-L31) → [设置代理成员](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L75-L96) | 挂载期通过当前包装器时，先入本轮 Map，再交给窗口入口 |
| `document.addEventListener` | [document 视图的普通 get](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L289-L337) → [rebindTarget2Fn](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/utils.ts#L17-L69) | 以真正的 Document 调用原方法。没有进入窗口 Map |
| `document.body.addEventListener` | [getDocumentBodyElement](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L177-L196) → [容器上的方法补丁](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L432-L451) | 挂到传入的容器本身，插入补丁只接管部分 DOM 操作 |
| `root.ownerDocument.addEventListener` | 浏览器从实际元素取出文档 | 普通宿主元素对应宿主文档，React 事件委托会走到这条路径 |
| `someNode.addEventListener` | 元素的原生 EventTarget | 删除父级内容后，节点可能已离开树。若其他地方还持有该节点，仍可对它派发事件 |
| `const add = window.addEventListener` | [下一篇的取值时间线](13-async-effects.md) | 取到哪个函数，以后调用就从那里进入。把调用挪进 mount 不会更新旧变量 |

**关键区别在于真实目标的寿命。** 清空 main 的内容，会删掉内部按钮，但 main 本身可能被下一次挂载复用。document 和 window 的寿命又比 main 更长。对于一个只由旧按钮和回调构成、外部已不可达的环，也不能仅凭按钮上仍有监听就宣称发生了内存泄漏。

[第 51 轮](../framework-comparison/07-dom-css-lab.md)的 q-effects 把捕获监听加到宿主传入的兄弟元素。完整退出后再派发，业务累计从 1 增到 2。q-clean 保存原目标、原函数、相同 capture 进行移除，退出后登记为 0。这条路径没有经过下节的任何 Map 操作。

## 3. 逐行追踪 windowListener 的两份登记

[DOM 标准的登记与移除](https://dom.spec.whatwg.org/#concept-event-listener-add)在目标自己的监听列表中按 type、callback、capture 匹配。`once`、`passive`、`signal` 影响执行和存活方式。只改变这些选项并再次 add 同一条监听，不能指望用户代理更新原登记。

[windowListener.ts](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L7-L72)另外保存一份按 type 分组的数组。每次安装 `patch(global)` 新建一个 Map。把 `phase` 当作本轮挂载的编号，手工记一次单步调用。

```js
const options = { once: true, capture: false }
window.addEventListener('chapter', onChapter, options)
```

1. [模块求值](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L7-L8)先保存此时的窗口 add、remove 并绑定真实窗口。源码中的 raw 是当时取得的入口。若页面先装了别的包装，这里也可能拿到包装后的函数。
2. [normalizeOptions 和查重](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L16-L30)处理选项，按 `rawListener === onChapter` 和 `options.capture` 严格相等寻找旧项。找到就结束。
3. [生成代调函数](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L49-L73)。普通监听通常有 `listener === rawListener`。once 分支新建函数 w，Map 保存 `{ rawListener: onChapter, listener: w, options }`。
4. [提交到真实窗口](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L75-L87)。浏览器此刻认识的 callback 是 w。若在首次派发前手动删除，框架必须用原函数找到 w，才能正确移除。
5. [removeCacheListener](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L32-L47)找到便 splice 并返回被删除的条目。若查不到，它退回调用者传入的原函数和选项。原生 remove 只有实际身份匹配才生效。

于是有两条可能独立变化的记录。一次普通 add 成功时，两边都在。浏览器因信号中止自行移除时，框架的条目可能仍在。反过来，[同类型多个监听的遍历删除](03-sandbox.md)会让框架清空 Map，窗口却还有回调。排查时把这两栏并排写，不能仅看一边。

## 4. 给同一份源码做六个小实验

下面按 [native-options 与 q-options](../framework-comparison/09-event-lab.md)实测填写。每行用独立的事件名，避免同时触发同类型数组的删除问题。native 组不启动微前端引擎，q 组从业务 mount 读取当前 `window` 成员。

| 输入 | 原生窗口 | qiankun 代理 window | 最先检查 |
| --- | --- | --- | --- |
| 用 `{once:true}` 加，`false` 删，再派发 | 0 次 | 1 次 | capture 的实际存值和 w |
| 加 `{signal}`，abort 后用同一函数和 `{}` 再加 | 1 次 | 0 次 | 原生已移除，Map 仍去重 |
| once 回调里用相同选项再次登记自己，连续派发两次 | 2 次 | 1 次 | 谁先删除旧记录 |
| 严格普通函数加 once，读 this | 等于 currentTarget | undefined | 框架调用原函数的表达式 |
| Object.freeze 后的普通函数 | 1 次 | 1 次 | 该补丁把信息存在独立对象上 |
| `{handleEvent(e){…}}` 加 once | 1 次 | 抛 TypeError | 监听对象被当作普通函数调用 |

q-optionfix 只改调用条件做对照。登记和删除明确用同一个 capture 值，abort 后再显式 remove，回调内部用新函数重订，监听对象由函数转发给 handleEvent。结果依次为提前删除后 0 次、重订后 1 次、两个 once 共 2 次、对象处理 1 次。改读 currentTarget 也能取得实际窗口。它有意避开不一致的分支，没有修补引擎。

### 为什么明明都是非捕获，remove 仍然失败

```js
function onChapter() { /* 登记时的同一引用 */ }
window.addEventListener('chapter', onChapter, { once: true })
window.removeEventListener('chapter', onChapter, false)
```

[选项处理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L16-L30)遇到非空对象就保留原对象，第一次存的 `capture` 是 undefined。第二次传布尔值 false，转换得到 `capture: false`。浏览器会把两种输入都理解为非捕获，但框架 Map 在这一步严格比较得到不等。查不到 w，只能把 onChapter 交给原生 remove。浏览器里保存的是 w，所以下次仍会进入一次。去掉 once 可能恰好删得掉原函数，Map 却依旧没删，随后重订又会受影响。

另一个按源码可构造的反例是保存 `{capture:true}` 对象进行登记，之后将对象字段改成 false。浏览器在注册时已读取原值，框架仍持有可变对象。卸载时两边的捕获标志可能不同。这一项是源码推演，未把它算入上表。

### 为什么 once 里重订失效

```mermaid
sequenceDiagram
  participant D as 原生 Window
  participant W as once 包装 w
  participant F as 业务函数 f
  participant M as 本轮 listenerMap
  D->>D: 先删除原生 once 登记
  D->>W: 调用 w
  W->>F: 直接调用 f
  F->>M: 用相同选项重新 add
  M-->>F: 旧条目还在，跳过
  F-->>W: 返回
  W->>M: 删除旧条目
```

浏览器[派发时的调用算法](https://dom.spec.whatwg.org/#concept-event-listener-inner-invoke)先处理 once，再进入回调。框架[在业务返回后才删 Map](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L62-L67)。回调内部重订时就出现了一段不一致的窗口。若 f 抛错，包装里的下一行也不会执行。

同一行 `rawListener(event)` 同时解释了严格函数的 this 和监听对象两项异常。TypeScript 的类型断言不会在运行时替对象调用 handleEvent。普通非 once 路径没有这一层适配。[q-owner](../framework-comparison/09-event-lab.md)专门用严格普通函数检查，window 和 document 两组都是 `this === event.currentTarget`，分别等于宿主的真实窗口和真实文档，均不等于应用读到的代理对象。

### 信号、默认值与本轮释放

`signal` 进入了浏览器，但 [addCacheListener](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L49-L73)没有订阅 abort 来同步 Map。abort 后业务改用 `{}`，两次 capture 都是 undefined，重新添加会被 Map 拒绝。修补设计还要覆盖一开始已经中止的信号、失败的原生登记，以及 once 与 abort 同时发生。

还有一项需要另外验证。省略选项或传布尔值时，normalizeOptions 会填入 `passive:false`。浏览器对部分文档级触摸或滚轮事件有[默认被动行为](https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/addEventListener#using_passive_listeners)。传空对象与不传选项在这个补丁中可能产生不同效果。测试时要查真实目标、事件是否可取消和 defaultPrevented，不能用上表里的合成业务事件推断触摸滚动性能。

## 5. 两个实例各有一张 Map，为什么关掉 B，A 也不工作了

让宿主把同一个普通函数作为 props 传给 A 和 B。两边都把它加到同名窗口事件，capture 相同。先派发，再关闭 B，再派发。对 document 重复一遍。这里使用不带 once 的普通函数。

| 操作 | A 的窗口 Map | B 的窗口 Map | 真实窗口的同一登记 |
| --- | --- | --- | --- |
| A 登记 | 有 | — | 1 条 |
| B 登记并派发 | 有 | 有 | 仍 1 条，调用 1 次 |
| B 主动删除再退出 | 仍有 | 已清 | 0 条，A 收不到 |
| A 再用原函数登记，未先移除 | 可能直接去重 | — | 可能仍为 0 条 |

前三行由 [q-shared](../framework-comparison/09-event-lab.md)的响应与源码一起解释，最后一行是延伸推演。document 也会遇到原生去重，但没有窗口 Map 的最后一层拦截。q-unique 让 A、B 各持一个单独的处理函数，双开时同一事件两个处理函数都响应，关闭 B 后 A 正常，最后关闭 A 后不再响应。

q-implicit 同样共享函数，但两个应用都省去主动删除。B 退出时，windowListener 自动清理了那一条窗口登记，A 的窗口事件也不再响应。document 那条在 B 退出和全部退出后都还能调用。由此能同时观察到两种相反的失配，一处删得太早，另一处没有删。

如果两边本来就应分别响应，可以为每次订阅创建独立函数，并返回一个闭包负责匹配删除。如果产品需要每个事件只执行一次，就由宿主统一注册和分发，最后一个订阅退出再解除底层登记。一个函数引用无法同时表达两种需求。

```js
// 每个使用者都要各收到一次时，保留各自可撤销的函数身份。
function subscribe(target, type, listener, capture = false) {
  function forward(event) {
    return listener.call(this, event)
  }
  target.addEventListener(type, forward, capture)
  return () => target.removeEventListener(type, forward, capture)
}
```

这个简化版本仅接收普通函数。统一 SDK 还应明确 listener 抛错、一次消费及中止信号的处理方式。

## 6. 放回两个渲染器里读一次传播路径

[第 52 轮](../framework-comparison/09-event-lab.md)把 view 和 layer 放在同一外层容器的两个不同分支。应用在 view 内渲染带捕获与冒泡处理器的 section，却把按钮送到 layer。宿主同时在外层容器监听捕获和冒泡。`button.click()` 在这里专门用于验证派发，不检验用户能否在屏幕上点中，几何条件另见[第 51 轮](../framework-comparison/06-dom-css.md)。

| 场景 | 按钮第一次点击的调用顺序 | 卸载组件后，向保存的旧按钮再调用 click |
| --- | --- | --- |
| q-react | 宿主捕获 → section 捕获 → 按钮 → section 冒泡 → 宿主冒泡 | 业务回调没有响应 |
| q-reactstop | 宿主捕获 → section 捕获 → 按钮 | 业务回调没有响应 |
| q-vue | 宿主捕获 → 按钮 → 宿主冒泡 | 仍执行第 2 版按钮回调 |
| q-vuestop | 宿主捕获 → 按钮 | 仍执行第 2 版按钮回调 |
| q-vueoff | 同 q-vue，下一次渲染明确去掉 onClick | 旧按钮不响应 |

[ReactDOM 18.3.1 根监听](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/events/DOMPluginEventSystem.js#L365-L396)和 [Portal 容器准备](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/client/ReactDOMHostConfig.js#L1171-L1173)把事件带回 React 树。Vue 3.5.17 的 [patchEvent 与 invoker](https://github.com/vuejs/core/blob/v3.5.17/packages/runtime-dom/src/modules/events.ts#L36-L125)把原生监听装在具体元素，更新时可替换 invoker.value。Teleport 在本例中不把按钮的原生 click 重新派给另一条 DOM 分支的 section。这里讨论原生事件，Vue 组件 emit 是另一条路径。

q-reactplain 与 q-vueplain 都撤去跨位置渲染，按钮变成 section 的物理后代。两组首次顺序相同，都是宿主捕获 → section 捕获 → 按钮 → section 冒泡 → 宿主冒泡。q-vueonce 另把按钮改成一次性绑定，首次消费后即使把处理逻辑更新为第 2 版，下一次点击仍只有外层的捕获和冒泡。此处是元素上的原生 once，与前面代理窗口的 once 包装分开看。

q-vue 组的按钮在更新前后为同一对象，测试框架又刻意保留了它，元素离开文档后仍能被代码调用。这和 q-react 组保留文档监听是两种证据。后者再向真实 document 派发 selectionchange，可触发旧代理异常，见[从 React 根到代理撤销](../framework-comparison/06-dom-css.md)。应用已不可见、回调没有执行、监听已移除、对象已回收，必须分别证明。

### 为什么播客里的手写事件还要单独审

[播客依赖](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/package.json#L9-L17)使用 Vue 2。这里仅按业务源码核对，与上表 Vue 3 的受控实验分开。

- 播放器 [created](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/components/player.vue#L499-L506) 调用 [clickListener](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/components/player.vue#L594-L623)。匿名函数加在 document 上并读取 this 和 refs。隐藏时提前返回不会取消注册，重建播放器会产生新闭包。
- [移动状态 watcher](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/components/player.vue#L405-L416)根据状态给 app 元素添加匿名 touchend 或 mouseup。若同一元素经历多次切换，同类型回调也会拥有不同身份。
- [首页 activated 与 deactivated](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/views/home.vue#L160-L178)使用同一实例的 scroll 方法。这比每次新建匿名函数更容易配对，但两次都重新查 ID。若宿主替换根元素，仍要保存第一次取得的实际目标。

### 最后一个例外是路由事件

[播客入口](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/main.js#L43-L69)在定义挂载函数前就向 window 登记捕获阶段的 popstate。移植这段逻辑时，先核对求值期有没有 windowListener，再检查使用的 add 是否已经过 [single-spa 的 patchHistoryApi](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/navigation/navigation-events.ts#L128-L181)。后者另外保存部分路由回调并改变通知时序。[historyListener](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/historyListener.ts#L16-L63)又只处理特定的 g_history.listen。三个入口不要按同一条清理路径推断。

## 7. 维护这份补丁时，按什么顺序验证

1. **先对照浏览器。** 同一用例在普通窗口和包装入口运行。对每个目标记 type、函数身份、标准化 capture、once 消费、signal 状态，外加当前挂载号。
2. **让登记和删除成对。** 保留浏览器实际听到的回调。验证同类型多个监听同时退出，避免边遍历边修改同一数组。q-multi 的 4 个回调退出后仍收到 2、4，q-multifix 由应用先按自有数组逐一删除，退出后为零。
3. **单测包装产生的语义变化。** once 要能重入订阅，严格函数接收者与对象监听要符合原生语义。区分没有传 passive 与显式 false。验证已中止、主动中止、首次触发、回调抛错和手动移除。
4. **最后测跨挂载。** [释放函数](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L98-L108)恢复窗口方法，返回的是空恢复任务。q-replay 只在第一次 mount 注册，普通卸载前没有消费 once，复挂也没有收到常规或 once 回调。若业务要求恢复，需要明确由哪次挂载重建。

[下一篇 · 谁拥有 MutationObserver、定时器和迟到的 Promise](13-async-effects.md)
