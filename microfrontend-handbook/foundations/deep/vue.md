# Vue 深读 · 顺着一次读取找到订阅者和清理者

[返回 04 · 阅读器从赋值到 DOM 提交](../04.md) · [元素事件、Teleport 与卸载](vue-events.md)

桌面上留两份材料。一份是[阅读器适配器](../../reader-lab/vue.js)，使用 `shallowRef` 和手写 `h`。另一份是[编译器样本](../../evidence/toolchain-inspection.json)，有真实 SFC 产物。遇到现场问题时按现象查对应段落。

| 现象 | 要找的证据 |
| --- | --- |
| 模板里的变量在产物中变成了 `.value` | [编译器交给 renderer 的信息](#compile) |
| 值已经变了，组件没动 | [ref、Proxy、Dep 与 Link](#dependency) |
| 回调和 DOM 的先后顺序不稳定 | [调度队列与 watcher](#scheduler) |
| 调整书签顺序后，编辑状态跑到了别行 | [key 和最长递增子序列](#keys) |
| 页面消失后依然收到消息 | [scope、异步注册和缓存](#lifetime) |
| 注入、弹层或响应式对象跨应用后失效 | [逻辑树、物理位置与模块副本](#ownership) |

### 先确认检查的是哪份 Vue

| 材料 | 能推出什么 |
| --- | --- |
| [阅读器构建](../../reader-lab/serve.mjs) 和[运行记录](../../reader-lab/results.json) | 从 `docs-new` 解析 Vue 3.5.44 的浏览器 ESM runtime。下文内部结构以此版本为准 |
| [Vue CLI 子应用](../../../packages/micro-app2/dev/children/vue3/package.json) 和 [yarn.lock](../../../packages/micro-app2/dev/children/vue3/yarn.lock) | 声明 `^3.2.37`，该锁固定的运行时为 3.2.37。锁内还有其他编译器版本记录 |
| [Vite 示例](../../../packages/micro-app2/dev/main-vite/package.json) 和[独立的锁文件](../../../packages/micro-app2/dev/main-vite/pnpm-lock.yaml) | 声明 `^3.4.21`，该项目锁在 3.4.21 |

这些材料分别说明依赖选择、锁定值和一次实际运行。判断线上插件时，还要找文件服务实际返回的入口与构建信息。

<a id="compile"></a>

## 模板和手写渲染函数在哪里相遇

在 SFC 中，`<script setup>` 建立变量，模板消费变量。跟踪 [compileTemplate](https://github.com/vuejs/core/blob/v3.5.44/packages/compiler-sfc/src/compileTemplate.ts) 和 [baseCompile](https://github.com/vuejs/core/blob/v3.5.44/packages/compiler-core/src/compile.ts) 时，可以用计数按钮固定输入。

1. 解析模板生成 AST，区分按钮、点击指令和插值。
2. 转换阶段结合脚本绑定信息。样本中 `count` 的绑定类型为 `setup-ref`，因此内联渲染函数能直接生成 `count.value`。
3. 生成阶段写出 helper 导入、点击函数和创建 VNode 的调用。`1 /* TEXT */` 表示这处文本是动态的。若单独编译模板，变量也可能经渲染上下文读取，具体形式取决于编译输入。
4. 浏览器执行渲染函数后才有 VNode。helper 从模块导入，之后替换 `window.Vue` 不能重连已经完成的 ESM 绑定。

[浏览器入口](https://github.com/vuejs/core/blob/v3.5.44/packages/runtime-dom/src/index.ts) 负责提供 DOM 操作，[应用 API](https://github.com/vuejs/core/blob/v3.5.44/packages/runtime-core/src/apiCreateApp.ts) 管理应用上下文，[renderer](https://github.com/vuejs/core/blob/v3.5.44/packages/runtime-core/src/renderer.ts) 负责比较描述并调用宿主操作。查首次挂载时，沿这条调用链即可定位几个关键对象。

```text
app.mount(container)
  → 创建带 appContext 的根 VNode
  → render → patch → processComponent → mountComponent
  → setupComponent              建立实例和 setup 返回的渲染逻辑
  → setupRenderEffect          给组件安装渲染任务和 scheduler
  → renderComponentRoot        得到 instance.subTree
  → patch(null, subTree, ...)  调用浏览器端创建和插入操作
```

后续更新会以旧的 `instance.subTree` 为比较起点。阅读器和模板样本都能走这条路径。区别在于模板编译器能预先提供动态标记，而普通手写 `h` 依赖更通用的比较逻辑。

<a id="dependency"></a>

## 查错对象，调度器就永远等不到更新

先问“上次渲染实际读了哪一层”。下表假定输入是一个普通对象。

| 输入 | 组件执行的读取 | 能通知这次订阅者的动作 |
| --- | --- | --- |
| `shallowRef({ title: '海上的灯' })` | `page.value.title` 中的 `.value` | 用一个新对象替换 `page.value` |
| `reactive({ title: '海上的灯' })` | Proxy 上的 `page.title` | 通过代理更改这个属性 |
| 在渲染外把普通字符串 `const title = page.title` 取出 | 渲染时只读局部字符串 | 单独更改 `page.title` 无法更新这个已取出的原始值 |

Vue 3.5.44 的 [ref 实现](https://github.com/vuejs/core/blob/v3.5.44/packages/reactivity/src/ref.ts) 给 ref 保存自己的依赖对象。代理属性走 [baseHandlers](https://github.com/vuejs/core/blob/v3.5.44/packages/reactivity/src/baseHandlers.ts) 与 [dep.ts](https://github.com/vuejs/core/blob/v3.5.44/packages/reactivity/src/dep.ts) 中的 `targetMap`。后者先按原始对象，再按属性键找到 `Dep`。

`Dep` 需要知道“改变时要通知谁”，订阅者也要知道“下次执行后哪些旧依赖应该移除”。`Link` 把这两侧连起来，带有版本和链表信息。只画一个 `Set<effect>` 能表示通知方向，却解释不了订阅者怎样清理失效分支。

```js
const page = reactive({ expanded: false, title: '夜航', note: '靠岸前减速' })
const label = computed(() => page.expanded ? page.note : page.title)
```

设组件会读取 `label.value`，每次改变分支后都让它重新计算。第一次用到了 `expanded` 和 `title`。改为展开后，下一次计算用到 `expanded` 和 `note`。旧的 `title` 依赖可以移除。之后只改 `title`，不应仅因这个计算值而更新界面。若组件另一处还直接读取 `title`，它仍有独立理由重渲染。

在 [effect.ts](https://github.com/vuejs/core/blob/v3.5.44/packages/reactivity/src/effect.ts) 中跟踪 `ReactiveEffect.run` 周围对 `activeSub` 的设置与恢复，再看依赖准备和清理。用这一过程区分“根本没走 getter”“走了 getter 但没有活动订阅者”“已经换分支”。

<a id="scheduler"></a>

## 为什么同一轮里几个回调看到不同的 DOM

在 [scheduler.ts](https://github.com/vuejs/core/blob/v3.5.44/packages/runtime-core/src/scheduler.ts) 中观察 `queueJob`、`queueFlush`、`flushJobs` 和 `nextTick`。设组件已显示 0，同步执行 `count.value = 1`、`count.value = 2`。只考虑这个组件的普通更新。

| 观察点 | 对这个输入的预测 |
| --- | --- |
| `flush: 'sync'` 的简单 watcher | 每次触发即可执行，可能两次都读到尚未更新的 DOM |
| 默认 pre watcher | 通常在所属组件本次 DOM 更新前执行，合并后能看到状态 2 |
| `flush: 'post'` 的 watcher | 在所属组件更新后检查 DOM，适合依赖更新结果的读取 |
| 写完后 `await nextTick()` | 等待当前 Vue flush。没有排队工作时，等待它也不会生成新工作 |

[基础浏览器记录](../../evidence/foundations-browser.json) 验证了这个计数示例的赋值与 DOM 差异。[独立 scope 记录](../../evidence/vue-examples.json) 中监听值为 `[0, 2]`，停止后再赋 3 没有追加。两份记录都没有逐一实测表中所有 watcher 模式。

<a id="keys"></a>

## 为什么把第 2 行换到第 1 行会带走错误的输入值

旧书签顺序 `[A,B,C,D]`，新顺序 `[B,A,D,C]`。设四项组件类型相同，key 是书签 ID。跟踪 [patchKeyedChildren](https://github.com/vuejs/core/blob/v3.5.44/packages/runtime-core/src/renderer.ts)。

1. 头尾都没有可直接对齐的项。为新区间建立 `key → 新下标` 表。
2. 遍历旧项，找到它在新区间的位置。按**新顺序**记下旧下标加一，得到 `[2,1,4,3]`。0 留给没有旧节点的新项。
3. 存在逆序，需要移动。`getSequence` 能确定一条长度为 2 的最长递增子序列，例如旧位置值 `[1,3]`，对应 A、C。这两项可以保持相对顺序。
4. 从尾部向前，以右邻节点为插入锚点，将 D 移到 C 前，再将 B 移到 A 前。只移动两项，仍由原组件持有各自的编辑状态。

若使用数组下标作 key，渲染器看到的位置键始终是 `0,1,2,3`。文本能换成新书签，输入框内部状态却可能继续跟着旧位置。排查时同时记录 key、业务 ID 和组件实例。

<a id="lifetime"></a>

## 页面看不见了，谁还持有回调

[unmountComponent](https://github.com/vuejs/core/blob/v3.5.44/packages/runtime-core/src/renderer.ts) 会执行卸载前逻辑，停止组件的 [effectScope](https://github.com/vuejs/core/blob/v3.5.44/packages/reactivity/src/effectScope.ts)，使渲染工作失效，卸载子树并安排退出钩子。逐项问一遍工作是在哪里登记的。

| 注册位置 | 退出动作 |
| --- | --- |
| 同步 setup 中归组件 scope 所有的 watch / watchEffect | 正式卸载组件，检查 scope 是否停止 |
| `effectScope(true)` 内的独立任务 | 保存 scope，由拥有者显式 `stop()` |
| 宿主 `Set`、原生窗口、定时器、播放器连接 | 保存取消函数或资源句柄，分别注销、停止和关闭 |
| 普通定时回调中才创建的 watcher | 退出前清理定时器，若 watcher 已创建则调用其 stop 句柄，还要防止迟到注册 |
| 已发出的业务请求 | 支持取消时传 signal，提交结果前再核对请求代次和实例有效性 |

普通定时器回调与编译过的 `<script setup>` 顶层 await 有区别。后者可经 [withAsyncContext](https://github.com/vuejs/core/blob/v3.5.44/packages/runtime-core/src/apiSetupHelpers.ts) 保存并恢复组件上下文。检查实际产物后再判断归属。`onWatcherCleanup` 有版本和同步注册限制，旧项目可对照 [watcher 自带的清理参数](https://vuejs.org/guide/essentials/watchers.html)。

**隐藏与替换也有不同后果。** `display:none` 只影响可见性。[KeepAlive](https://github.com/vuejs/core/blob/v3.5.44/packages/runtime-core/src/components/KeepAlive.ts) 停用会保留实例并移动节点，可用激活和停用钩子安排暂停。宿主把整个应用拿走缓存时，组件树可能没有经历这两个钩子，需要另传可见性。开发期 [HMR](https://github.com/vuejs/core/blob/v3.5.44/packages/runtime-core/src/hmr.ts) 还分替换渲染函数的 `rerender` 和处理组件定义变化的 `reload`。正式重挂应重新 `createApp`。

<a id="ownership"></a>

## 为什么一个插件能读到上下文，却失去了样式

同一份 Vue 可以创建多个应用上下文。`provide/inject` 沿[逻辑组件关系](https://github.com/vuejs/core/blob/v3.5.44/packages/runtime-core/src/apiInject.ts)查找。[Teleport](https://github.com/vuejs/core/blob/v3.5.44/packages/runtime-core/src/components/Teleport.ts) 把真实节点放到别处，组件仍属原来的树。检查一份批注时，先看谁渲染它，再看它实际位于哪个容器。

- 宿主的 `#B .note` 规则遇到 `#notes` 下的批注可能失效，继承样式和原生事件路径也跟随最终祖先。
- SFC 的 [scoped 样式](https://vuejs.org/api/sfc-css-features.html) 通过标识和选择器配合实现。节点仍带标识，祖先条件却可能失效。分别检查标识和选择器。
- 若接管已有服务端 HTML，需对齐容器、初始数据和 Teleport 输出位置。普通客户端挂载会接管容器，不能替代 [hydration](https://github.com/vuejs/core/blob/v3.5.44/packages/runtime-core/src/hydration.ts)。

<details>
<summary>迁移练习 · A 创建的代理在 B 中通过 isReactive 检查，为什么 B 没有更新？</summary>

假设 A、B 各自打包一份 Vue。B 执行 watcher 时设置的是自己模块里的 `activeSub`。读到 A 创建的代理时，getter 回到 A 的跟踪逻辑，那里未必有 B 的活动订阅者。能识别标记无法证明连上了这条依赖。

先用 A 的 watcher 读取 A 的对象作为对照，再比较 B 的 watcher。若只有后者失败，检查构建副本和执行环境。如果只需交换业务值，可传普通快照，通过带取消句柄的订阅让各应用更新自己的状态。这个双副本实验属于诊断设计，现有阅读器记录没有执行它。

</details>

[版本和源码依据](../../research/vue-evidence.md) · [返回组件时间线](../04.md)
