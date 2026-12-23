# React 深读 · 一份更新怎样沿 Fiber 找到那一栏

[返回 05 · 阅读器的提交和清理](../05.md) · [事件委托、Portal 与 Effect 清理](react-events.md)

本页围绕 [React 阅读器](../../reader-lab/react.jsx) 查症状。[阅读器记录](../../reader-lab/results.json) 和[基础实验记录](../../evidence/foundations-browser.json) 使用 React 18.3.1。前者运行 Vite 构建产物，后者使用 development UMD，含 StrictMode 对照。源码路径中的 `.new.js` 是该版本源码仓库的内部实现分支名，应用应使用公开入口。

| 现象 | 查哪一段 |
| --- | --- |
| 已调用渲染，页面何时变 | [根、工作树和提交](#work) |
| 更新后状态丢失或加两次只增加 1 | [位置、Hook 和队列](#queue) |
| 远端组件出现 Hook 错误，独立应用却能运行 | [React 副本与 Context](#identity) |
| 弹层按钮触发了容器外的回调 | [事件入口与 Portal](#events) |
| 日志出现多次清理，或旧请求后来覆盖新页面 | [effect 的有效期](#effects) |
| 开发时没事，生产重开后空白 | [StrictMode、Refresh 和真正重挂](#reopen) |

<a id="work"></a>

## 在工作树中找到一次标题变化

经典 JSX 转换可以生成 `React.createElement(Reader, props)`，自动转换则可能从 `react/jsx-runtime` 导入 helper。查看 [ReactElement.js](https://github.com/facebook/react/blob/v18.3.1/packages/react/src/ReactElement.js) 时只需盯住 `type`、`key`、`props`。元素描述中的函数引用仍需由渲染器在正确的组件上下文里调用。

[ReactDOMRoot.js](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/client/ReactDOMRoot.js) 中，`createRoot(container)` 通过 `createContainer` 创建内部根，标记容器归属并安装事件入口。公开 root 保存访问内部根的能力。首次 `root.render(element)` 走 `updateContainer`。翻页时，模型保存的 setter 已经关联到组件的更新队列，不需要再次走根入口。

阅读 [ReactFiber.new.js](https://github.com/facebook/react/blob/v18.3.1/packages/react-reconciler/src/ReactFiber.new.js) 的 `createWorkInProgress`，把下面几组字段放到 B 的 `Reader` 上。

| 字段 | 用它回答的具体问题 |
| --- | --- |
| `type / key / return` | 这是原来那个父位置下的 Reader 吗？ |
| `child / sibling` | 下一步需检查哪个子节点和相邻节点？ |
| `pendingProps / memoizedProps` | 本轮输入与上次处理的输入是否相同？ |
| `memoizedState` | 函数组件上如何找到与本次调用顺序对应的 Hook 记录？ |
| Hook 的 `queue` 与 Fiber 的 `updateQueue` | 前者能找到状态更新，后者在函数组件上还承载 effect 等记录。两处队列用途不同 |
| `lanes / childLanes` | 当前节点或后代有哪些优先级的工作待处理？ |
| `flags / subtreeFlags` | 本节点和子树需要哪些提交操作？ |
| `alternate` | 已提交节点和工作中的对应节点如何复用彼此的存储？ |

假设 B 的 `h2` 当前显示“海上的灯”。更新时，current 一侧仍表示已提交结果。work-in-progress 一侧可以先算出“夜航”，并标记宿主节点要更新的文本。这两边描述的是同一轮切换的前后状态，页面上无需创建两个标题。

在 [工作循环](https://github.com/facebook/react/blob/v18.3.1/packages/react-reconciler/src/ReactFiberWorkLoop.new.js) 中，`workLoopConcurrent` 在工作单元之间检查 `shouldYield`，同步路径另有 `workLoopSync`。如果一次组件调用本身就阻塞了主线程，另一栏也会受影响。把两栏拆成两个根无法把一个长循环拆成多个线程。

### 同一提交里，哪些位置适合测量

沿 `commitRootImpl` 看 B 的任务。更新前需要的快照在 before-mutation 阶段处理，mutation 阶段写入 DOM 并处理相关旧 ref 和 layout 清理，接着当前树切换，再执行 layout 工作。此时新的 layout effect 能读提交后的节点。

`flushPassiveEffectsImpl` 等路径负责 passive 清理与建立。交互更新、layout 里触发的更新等会影响它相对浏览器绘制的时机。不能把 `useEffect` 当作严格的“像素已显示”回执。[React 18 的 effect 说明](https://18.react.dev/reference/react/useEffect)列出了这类时序差异。

外部同步 API 确实要求调用返回前更新 DOM 时，再评估 `flushSync` 的成本。它无法让尚未返回的章节、图片或字体立即可用。

<a id="queue"></a>

## 为什么改一次 key，就丢了阅读进度

在 [ReactChildFiber.new.js](https://github.com/facebook/react/blob/v18.3.1/packages/react-reconciler/src/ReactChildFiber.new.js) 找 `reconcileSingleElement`，记录旧节点的 key、组件类型和父位置。可复用时走 `useFiber` 一类路径，否则创建新项并处理旧节点。

| 操作 | 对状态的影响 |
| --- | --- |
| 同一个根内，保留位置、类型与 key，只更新章号 | 原来的局部阅读模型可以继续存在 |
| 把 key 从 `'chapter-1'` 改成 `'chapter-2'` | 刻意建立新身份，连同草稿与订阅重新初始化 |
| 每次渲染宿主组件时，在函数体里重新定义子组件函数 | 新函数引用可使组件类型变化，出现意外重建 |
| A、B 两个根都使用 `key="book"` | key 只在相应父节点的子列表内参与匹配，两个根不会因此共用状态 |

把应用名、资源 ID、组件 key 和请求代次分开写，才能判断谁需要重置。切章后原批注草稿保留，可能只是组件身份延续。想按书保留、按章清空，先明确具体哪一层需要新 key。

### 从一次函数调用还原 Hook 顺序

[ReactHooks.js](https://github.com/facebook/react/blob/v18.3.1/packages/react/src/ReactHooks.js) 的 `useState` 先调用 `resolveDispatcher`。在 [ReactFiberHooks.new.js](https://github.com/facebook/react/blob/v18.3.1/packages/react-reconciler/src/ReactFiberHooks.new.js) 中，`renderWithHooks` 设置当前工作节点并选择挂载或更新的 dispatcher。`mountWorkInProgressHook` 将记录逐个接到函数组件的 Hook 链，更新时按照调用顺序继续读。

阅读器的前三项依次保存视图快照、稳定模型和连接 effect。如果只在 `current` 为空时才调用第二个 `useState`，下一轮第三项就会占到第二项的位置。React 无法用变量名找回原来的记录。并非所有 Hook 在内部都以同样方式存储，业务代码仍需保持调用顺序稳定。

### 用队列算两次更新

```jsx
const [count, setCount] = useState(0)
function repeatedValue() {
  setCount(count + 1)
  setCount(count + 1)
}
function sequentialChange() {
  setCount(n => n + 1)
  setCount(n => n + 1)
}
```

两种情况都从 0 开始，分别独立执行。前者读取同一轮闭包的 `count = 0`，入队两个“替换为 1”，结果是 1。后者入队两次变换，按 `0 → 1 → 2` 计算。是否合并提交与如何算出结果是两个问题。

React 18 的 `createRoot` 把自动批处理扩展到更多异步来源。不同优先级的工作可以分开处理，被跳过的更新仍需保留给后续轮次。读 Hook 里的 `baseState`、`baseQueue` 时，先找被跳过的更新，再追后续如何基于当时状态重算。不要从两次 setter 调用直接推断提交次数。[React 18 发布说明](https://react.dev/blog/2022/03/29/react-v18)

<a id="identity"></a>

## 两份相同版本的 React 能否放在一起

先写出调用链中的两份引用。渲染器 A 在执行组件时设置的是 React-A 的 dispatcher。如果组件里的 `useState` 从 React-B 读取 dispatcher，B 可能没有对应渲染上下文。即使两个包在日志里都显示 `18.3.1`，仍有这种风险。

- **独立应用。** 宿主和插件各自用配套的 React 与 ReactDOM，各自创建根。它们可以同页工作。
- **交付组件。** 宿主直接渲染插件导出的组件。除了检查 Hook 调用位置和版本兼容，还应对照 renderer 和组件实际解析到的 React 模块。可参照[重复 React 的排查说明](https://react.dev/warnings/invalid-hook-call-warning)。
- **交付上下文。** 即使 React 已共享，双方还得引用同一个 Context 对象，且消费者在提供者的逻辑树下。将独立根放进 Provider 对应的 DOM 容器，不会为新根补上这条逻辑祖先关系。

跨根同步用户状态可以显式传值，或让外部 store 提供稳定快照与取消订阅函数。[useSyncExternalStore](https://18.react.dev/reference/react/useSyncExternalStore) 负责 React 侧读取的一致性。快照版本、登出后的数据清理以及谁有权订阅仍由业务系统定义。

<a id="events"></a>

## 一个 Portal 按钮为何有两条事件路径

React 17 起，大部分可委托事件的监听入口移到根容器。React 18 仍有不可委托事件和 document 上的 `selectionchange` 等例外。沿 [DOMPluginEventSystem.js](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/events/DOMPluginEventSystem.js) 先查监听装在哪里，再看 `dispatchEventForPluginEventSystem` 和 `accumulateSinglePhaseListeners` 怎样找到逻辑祖先。

假设 A 的组件返回下方片段，`overlay` 是位于 A 容器外的宿主节点。

```jsx
<section onClick={() => report('reader')}>
  {createPortal(<button onClick={() => report('note')}>批注</button>, overlay)}
</section>
```

没有额外阻止传播时，React 逻辑路径能找到 `section` 的处理器，原生事件的 DOM 祖先列表中却没有这个 `section`。上下文跟着逻辑树，祖先选择器跟着实际节点。独立 iframe 内部的原生事件也不会自行冒泡到父文档。

[基础浏览器结果](../../evidence/foundations-browser.json) 中 React 的 `parentClicks` 为 1，Vue 为 0。这是该样本中 React 合成事件与 Vue 侧原生 DOM 监听的对照。阅读器的批注本身只是文本，不能把上述按钮实验当成阅读器实测。

<a id="effects"></a>

## 收到一次 cleanup 能不能证明应用卸载了

[Hook 实现](https://github.com/facebook/react/blob/v18.3.1/packages/react-reconciler/src/ReactFiberHooks.new.js) 把 effect 的建立函数与依赖记下来，更新时用 `Object.is` 逐项比较。[提交实现](https://github.com/facebook/react/blob/v18.3.1/packages/react-reconciler/src/ReactFiberCommitWork.new.js) 中的 `commitHookEffectListUnmount` 与 `commitHookEffectListMount` 分别处理解除和建立。

如果依赖是章号，第一章进入第二章会先清理第一章的同步关系，再建立第二章的。真正退出时再清理第二章。因此要拿到根的退出调用或应用实例记录，才能解释这条清理日志属于哪次动作。

下面是**另一种数据加载方式**，用于检查依赖变化。阅读器实际在事件中发起翻页，并用请求序号防止迟到提交。

```jsx
useEffect(() => {
  if (!active) return
  let valid = true
  const controller = new AbortController()
  async function load() {
    try {
      const value = await loadChapter(chapterId, { signal: controller.signal })
      if (valid) setPage(value)
    } catch (error) {
      if (valid) setFailure(error)
    }
  }
  load()
  return () => {
    valid = false
    controller.abort()
  }
}, [active, chapterId, loadChapter])
```

每一轮都有独立的 `valid`。调用清理后，已结束的那轮即使还能收到结果，也不再提交。`abort` 用于让支持取消的工作节约资源。effect 本身同步返回清理函数，异步操作放在内部。若 `loadChapter` 每次渲染都换引用，连接也会重建，应查调用方的函数身份。仅用 CSS 隐藏容器不会改变这里的 `active`。

<a id="reopen"></a>

## 先分辨是哪一次“重新进入”

| 条件 | 怎么判断 |
| --- | --- |
| React 18 开发 StrictMode | 首次提交后可能额外执行建立、清理、再建立。跟 [commitDoubleInvokeEffectsInDEV](https://github.com/facebook/react/blob/v18.3.1/packages/react-reconciler/src/ReactFiberWorkLoop.new.js)，看稳定后的有效订阅数 |
| Fast Refresh | [Refresh runtime](https://github.com/facebook/react/blob/v18.3.1/packages/react-refresh/src/ReactFreshRuntime.js) 按组件 family 和 signature 等判断可否保留状态 |
| 用户关闭再重开 | `root.unmount()` 后旧 root 已结束。再次进入使用新 `createRoot` 和新模型，模块代码仍可被缓存 |
| 接管服务端内容 | `hydrateRoot` 需要匹配的已有 HTML、初始数据和 ID 前缀。清空容器再接管会丢掉前提 |

React 18 根选项中的 `identifierPrefix` 只协调 `useId` 的输出。手写的 DOM ID、平台实例名和回调所有权仍需另行区分。读取错误处理选项时也应查 [React 18 归档](https://18.react.dev/)，本版本有 `onRecoverableError`，后续版本新增的根错误选项不能直接当作实验前提。

<details>
<summary>迁移练习 · 日志显示 setup 五次、cleanup 三次，是不是泄漏？</summary>

先确认统计范围。若每次建立只新增一份连接、每次清理只解除那份连接，那么当前有两份。对照[基础实验](../../foundations-lab/app.mjs)中两栏根的真实存活情况，再分别卸载并检查剩余计数。只看 setup 总数无法判定泄漏。若设置模块级开关让第二次 setup 直接返回，第一次清理已注销连接，反而可能让当前实例没有订阅。

</details>

[版本和源码依据](../../research/react-evidence.md) · [返回两种适配器的完成信号](../05.md)
