# React 事件深读 · 一个 Portal 按钮怎样找到原组件的父级

[回到 React 渲染](react.md) · [对照 Vue](vue-events.md) · [MicroApp](../../microapp/13-event-listeners.md) · [qiankun](../../qiankun-v3/06-qiankun/08-effects-and-limits.md) · [实测](../../framework-comparison/09-event-lab.md)

小说阅读器有一层工具栏和一个弹出的搜索框。点击搜索框会到达工具栏的 React 回调，也会到达宿主 document 的原生监听。若搜索框在工具栏 DOM 之外，两个回调分别从哪里来？关掉搜索框，谁撤掉了哪一条？

本篇固定 React 与 ReactDOM **18.3.1**，使用生产构建、`createRoot`、普通客户端渲染。只画出本次 click 的主路径。不同根、连续事件、非委托事件、React 旧版本和 hydration 的重放不能照搬这一条链。

## 1. 先画两棵树，再猜点击顺序

```jsx
function Toolbar({ target, onPick }) {
  return (
    <section onClickCapture={before} onClick={after}>
      {createPortal(<button onClick={onPick}>搜索</button>, target)}
    </section>
  )
}
```

宿主预先创建 main。应用入口在其后代中放置并列的 #view、#layer。React 根是 #view，传入的 target 是 #layer。中间可能有框架生成的包装元素，这里省略。

```mermaid
flowchart LR
  subgraph D["浏览器实际 DOM"]
    M["main"] --> R["#view"]
    R --> S["section"]
    M --> L["#layer"]
    L --> B["button"]
  end
  subgraph F["React Fiber 的父子关系"]
    FR["HostRoot"] --> T["Toolbar"]
    T --> FS["section"]
    FS --> P["HostPortal"]
    P --> FB["button"]
  end
  FB -.-> B
  P -.-> L
```

原生事件从宿主捕获到目标，冒泡回宿主。`section` 没有出现在这次点击的物理祖先路径里。React 还保存了 button 所属的 Fiber，能沿 `return` 指针找到 section。对照 [React 的 Portal 事件约定](https://react.dev/reference/react-dom/createPortal)。

### 第一道断点，点击之前谁已经注册

| 入口 | 源码动作 | 可验证的后果 |
| --- | --- | --- |
| [createRoot](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/client/ReactDOMRoot.js#L227-L243) | 标记 React 根，准备容器的事件系统 | 只监控 window 上的 addEventListener 会漏掉根容器 |
| [preparePortalMount](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/client/ReactDOMHostConfig.js#L1171-L1174) | 也为 Portal 的目标准备监听 | #layer 不在 #view 下，点击仍可以进入 React |
| [listenToAllSupportedEvents](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/events/DOMPluginEventSystem.js#L384-L414) | 用本份 ReactDOM 的标记去重。按支持列表安装捕获与适用的冒泡监听，单独处理 selectionchange | 查看具体事件类型、监听阶段和真正的 ownerDocument |
| [注册包装器](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/events/DOMPluginEventSystem.js#L414-L480) | 把事件名、阶段标志和容器绑定到调度入口 | 外部观察到的 callback 与组件传入的 onPick 通常是不同对象 |

**DevTools 里按钮也有 click，能否据此判定 React 每个按钮都单独绑定了业务函数？** 不能。查 [trapClickOnNonInteractiveElement](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/client/ReactDOMComponent.js#L268-L282)、[处理 onClick](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/client/ReactDOMComponent.js#L590-L609) 和[为容器补 onclick](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/client/ReactDOMHostConfig.js#L494-L511)。这版为历史浏览器的冒泡行为保留了空处理函数。调试时要看回调身份与栈，不能用总条数代替业务订阅数。

### 第二道断点，事件进来后谁确定路径

1. [dispatchEvent](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/events/ReactDOMEventListener.js#L149-L194)根据原生事件定位目标、处理阻塞分支。普通客户端点击继续进入插件系统。
2. [dispatchEventForPluginEventSystem](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/events/DOMPluginEventSystem.js#L536-L637)沿 Fiber 找与本次监听容器匹配的 HostRoot 或 HostPortal。遇到另一个 Portal 时还要检查所属根，避免当前容器再派发一遍已经由 Portal 处理的路径。
3. [accumulateSinglePhaseListeners](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/events/DOMPluginEventSystem.js#L659-L716)按阶段拼出 onClickCapture 或 onClick，从目标往上收集 HostComponent 上当前的 props 回调。概念上每个待执行项保存实例、业务函数、对应 DOM。
4. [按阶段执行队列](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/events/DOMPluginEventSystem.js#L223-L262)时，捕获反向遍历、冒泡正向遍历。执行前将合成事件的 currentTarget 设为该项 DOM，执行后清空。当前回调在 section 上时，target 仍是 button。

下面是面向排错的简化流程，省略事件优先级、插件抽取和错误处理。

```js
function runPhase(itemsFromTarget, capturing, event) {
  const items = capturing ? [...itemsFromTarget].reverse() : itemsFromTarget
  let previous
  for (const item of items) {
    if (previous !== item.instance && event.isPropagationStopped()) break
    event.currentTarget = item.node
    try {
      item.listener(event)
    } finally {
      event.currentTarget = null
    }
    previous = item.instance
  }
}
```

要在 Promise 里用当前按钮，先同步读出需要的值。保存 `event.currentTarget` 的元素引用可能延长节点生命周期。只需要 ID 时就取 ID。本次行为来自派发时对 currentTarget 的赋值，与旧版合成事件池的讨论分开。

## 2. 只把按钮移出 section，改了哪一步

第 52 轮由宿主给 main 注册捕获和冒泡两个监听。应用父 section 也登记两阶段，按钮记录版本。每个场景用一个新的页面。下列顺序在 MicroApp with、iframe 与 qiankun 三组一致。

| 条件 | 第一次派发的顺序 |
| --- | --- |
| reactplain，按钮在 section 内 | 宿主捕获 → 父捕获 → 按钮 1 → 父冒泡 → 宿主冒泡 |
| react，按钮 Portal 到同级 #layer | 宿主捕获 → 父捕获 → 按钮 1 → 父冒泡 → 宿主冒泡 |
| reactstop，Portal 按钮阻止传播 | 宿主捕获 → 父捕获 → 按钮 1 |

[合成事件 stopPropagation](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/events/SyntheticEvent.js#L99-L125)同时处理底层原生事件和 React 的停止标志。它能够影响后续冒泡，无法撤回已经执行的上游捕获。宿主在文档捕获阶段就关闭弹层时，再在按钮里拦截往往已经太晚。若要实现外部点击关闭，宿主应把触发器、应用根和外置浮层根一并纳入判定，必要时读取原生事件的 composedPath。

把按钮回调改成版本 2，保持标签与 key 不变。实验里的节点引用相同，更新期间在这个按钮上观察到的 click 增删均为 0，下一次却能命中版本 2。决定业务回调的是派发时读取的 props。这个对照只观测按钮实例上的两个方法，无法排除其他入口的活动。

## 3. 销毁 React 根后为什么还看到监听

先执行 [root.unmount](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/client/ReactDOMRoot.js#L137-L164)。它把本根更新为空树并去掉容器的根标记。应用仍需按 [useEffect 的清理约定](https://react.dev/reference/react/useEffect)撤销自己登记的外部副作用。

第 52 轮有意让宿主握住 button、#view 和 #layer 三个引用。它们可能已经从文档断开。卸载 React 根后脚本直接点旧 button，全部 React 组都没有再执行业务回调。完整终止后，调试接口在旧根和实际用过的 Portal 目标上仍可读到 click 登记。两项观测并不矛盾。

- button 已脱离原委托路径。原容器留有监听，不代表点击这个离线 button 仍会经过它。
- 宿主仍持有旧引用是本实验的输入。判断内存能否回收要移除这些观测引用，并追查仍从长期对象可达的路径。
- 文档上的 selectionchange 是单独的入口。with 和 qiankun 组的宿主文档终止后各保留一条，iframe 组为零。这个计数只针对宿主 document，不能推断所有子文档的状态。

[第 51 轮的七个对照](../../framework-comparison/07-dom-css-lab.md)进一步让宿主主动派发 selectionchange。qiankun 完整终止后曾触发撤销代理错误，去掉 Portal 仍可复现。断点在 [ChangeEventPlugin](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/events/plugins/ChangeEventPlugin.js#L278-L299) 无目标 Fiber 时选择 window 的分支。对生产宿主来说，要先区分每份 ReactDOM 自己的登记和多个根共用的登记。把同一 document 的所有监听统一删除会破坏其他应用。

## 4. 小说主题实案，为什么开关一次就多一次响应

[真实头部回调](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/components/header/header.tsx#L77-L88)在函数组件体内声明。[依赖 searchHistoryShow 的 Effect](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/components/header/header.tsx#L110-L116)在显示时添加，在隐藏时从这次 render 取函数尝试移除。这个 document 监听是业务直接登记的原生事件。

| 提交 | 本轮函数 | 实际动作 | 浏览器中的业务回调 |
| --- | --- | --- | --- |
| 打开 | F1 | 添加 F1 | F1 |
| 收起 | F2 | 尝试移除 F2 | F1 |
| 再打开 | F3 | 添加 F3 | F1、F3 |

实验保留这两个源码片段，用可控 props 代替业务状态。让两个目标节点一直存在，把输入框 focus 换成计数器，每次提交后点一次输入框。三种沙盒都得到 **1 → 1 → 2**。这是处理函数进入 focus 分支的次数。真实主题若在收起时移除了目标，旧函数可能提前 return，不能直接说用户会看见两次弹窗。

对照组改为由注册这一轮返回释放闭包。下例将处理逻辑放入 Effect，闭包读取的其他响应式值改变时也要更新依赖。

```jsx
useEffect(() => {
  if (!searchHistoryShow) return
  function onDocumentClick(event) {
    const input = inputRef.current
    const history = historyRef.current
    if (!input || !history) return
    if (input.contains(event.target) || history.contains(event.target)) {
      input.focus()
    } else {
      setSearchHistoryShow(false)
    }
  }
  document.addEventListener('click', onDocumentClick)
  return () => document.removeEventListener('click', onDocumentClick)
}, [searchHistoryShow])
```

实验只改了注册和清理，仍使用原来的 ID 查询。三条路径均回到 **1 → 0 → 1**。上例额外示意实例 ref 如何避免跨应用同 ID 冲突。真实仓库也有同一轮闭包配对的例子，见[小说 useMyScroll](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/utils/hooks.ts#L179-L201)。

销毁到框架层之后，原组 qiankun 的宿主 document 仍有两条业务 click，MicroApp 两组这两条均已移除。两种 MicroApp 也无法替应用修正运行期间的重复订阅。回归应先挂着应用开关组件，再退出应用，再派发宿主事件。只跑最后一步会漏掉前两次错误。

[继续看 Vue 为什么直接持有元素监听](vue-events.md) · [全部实验条件](../../framework-comparison/09-event-lab.md)
