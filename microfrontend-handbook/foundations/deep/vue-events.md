# Vue 事件深读 · Teleport 移走按钮，监听留在哪里

[回到 Vue 渲染](vue.md) · [对照 React](react-events.md) · [MicroApp](../../microapp/13-event-listeners.md) · [qiankun](../../qiankun-v3/06-qiankun/08-effects-and-limits.md) · [实测](../../framework-comparison/09-event-lab.md)

用 Vue 3.5.17 做三次非常相近的操作。把按钮回调从 F1 改成 F2，删掉按钮的 onClick，直接卸载整棵树。三次都能让旧界面不再按原来的方式响应，但只有第二次在本轮按钮上观察到了明确的 `removeEventListener`。

## 1. 开始前，把三种“监听”分开

| 写法 | 谁保存回调 | 怎样找到它 |
| --- | --- | --- |
| `<button @click="open">` | 渲染器把包装函数注册到这枚元素 | 从 [patchProp](https://github.com/vuejs/core/blob/v3.5.17/packages/runtime-dom/src/patchProp.ts#L25-L46) 进入 patchEvent |
| 父组件接收子组件的 `emit('open')` | 组件 VNode 的 props | [emit](https://github.com/vuejs/core/blob/v3.5.17/packages/runtime-core/src/componentEmits.ts#L111-L125) 找到实例属性，再按[事件名与 Once](https://github.com/vuejs/core/blob/v3.5.17/packages/runtime-core/src/componentEmits.ts#L189-L227)处理 |
| `onMounted` 内手写 `window.addEventListener` | 真实 EventTarget，可能另有引擎登记表 | 查应用 onUnmounted、沙盒窗口包装和最终真实接收者 |

组件 emit 不会像原生 DOM 事件那样自动逐级冒泡。还要留意未声明事件时监听作为属性落到子组件根元素的情况。调试时先看触发代码是 `dispatchEvent`、直接点击，还是调用了 emit。下文除评论插件外都测试原生 DOM 监听。

## 2. 逐行拆解 patchEvent

从 [events.ts 的 patchEvent](https://github.com/vuejs/core/blob/v3.5.17/packages/runtime-dom/src/modules/events.ts#L33-L64) 阅读。每枚元素有一份以框架私有键保存的 invoker 集合，索引用原始属性名。invoker 是一个保持引用的函数，业务回调放在它的 value 上。

```mermaid
flowchart LR
  OLD["元素与原始属性名"] --> HAS{"有旧 invoker？"}
  HAS -->|有，且新回调存在| V["只改 invoker.value"]
  HAS -->|有，但属性移除| R["按原名还原事件与选项，移除 invoker"]
  HAS -->|无，且有新回调| C["创建 invoker，注册到元素"]
  C --> FIRE["浏览器点击"]
  V --> FIRE
  FIRE --> CALL["读取当前 value 并调用"]
```

以同一枚按钮的更新为例。下列是模拟关系，省略数组、时间检查、异常处理和开发模式校验。

```js
function attach(button, callback) {
  const invoke = event => invoke.value(event)
  invoke.value = callback
  button.addEventListener('click', invoke)
  return {
    replace(next) { invoke.value = next },
    remove() { button.removeEventListener('click', invoke) }
  }
}
```

这也解释了为何把业务函数 F1 直接传给原生 removeEventListener 不能可靠地拆掉模板监听。浏览器保存的是 invoke。保持模板声明式更新，让渲染器按原属性名找到它。

### once 需要再看一层

[parseName](https://github.com/vuejs/core/blob/v3.5.17/packages/runtime-dom/src/modules/events.ts#L66-L83)从结尾拆出 Once、Passive、Capture，传给原生登记。`onClickOnce` 首次点击后，浏览器已经消费了注册。若元素仍在，属性名没有变，框架保存的 invoker 仍然存在。

| 同一按钮的第二次渲染 | 更新期间按钮方法调用 | 第一次 / 第二次 |
| --- | --- | --- |
| vue，把 onClick 的 F1 换成 F2 | 增 0 删 0 | F1 / F2 |
| vueoff，从 props 移除 onClick | 增 0 删 1 | F1 / 未调用 |
| vueonce，保持 onClickOnce 只换业务函数 | 增 0 删 0 | F1 / 未调用 |

三条沙盒路径的结果一致。只改 value 不会重新安装已经消费的一次性监听。需要让另一次业务操作再接收一次时，应明确重新订阅的时机。与[MicroApp 复挂时重建全局监听](../../microapp/13-event-listeners.md)对照，两者在不同对象上维护状态，故障方向甚至可以相反。

## 3. 某个父级按钮第一次收不到，第二次却收得到

[createInvoker](https://github.com/vuejs/core/blob/v3.5.17/packages/runtime-dom/src/modules/events.ts#L86-L125)给包装函数记录 attached 时间。第一次由 Vue 处理这个事件对象时，写入 `event._vts`。后面的 Vue 包装器若发现这个时间早于或等于自己的绑定时间，会提前返回。由此避免处理本轮冒泡中刚新增的监听。

用手写 render 缩短到同一调用栈，排除模板批处理和异步调度的影响。

```js
let added = false
function childClick() {
  log('button')
  if (!added) {
    added = true
    draw()
  }
}
function draw() {
  const props = added ? { onClick: () => log('added') } : {}
  render(h('section', props, [h('button', { onClick: childClick }, '添加')]), root)
}
draw()
```

- 第一次点击。宿主捕获 → 按钮 → 宿主冒泡。子处理器同步 patch 父 section，后续宿主冒泡仍在，排除了“全局阻止冒泡”的解释。
- 间隔一个任务后再点击。宿主捕获 → 按钮 → 新父监听 → 宿主冒泡。

这是第 52 轮 vueguard 组。可以在 invoker 入口看本次事件对象、`_vts` 与 `attached`。时间戳是这版框架内部实现细节，应用不应自行改写。若 onClick 是数组，[patchStopImmediatePropagation](https://github.com/vuejs/core/blob/v3.5.17/packages/runtime-dom/src/modules/events.ts#L138-L154)会对同一批业务函数额外处理立即停止。它与仅阻止祖先传播的 stopPropagation 应分开判断。

## 4. Teleport 改变了浏览器的传播路径

宿主 main 有捕获和冒泡监听。应用入口的 #view 和 #layer 是兄弟节点，section 由 Vue 渲染到 #view。把 button 移到 #layer，其他事件保持不变。

```js
h('section', { onClickCapture: before, onClick: after }, [
  h(Teleport, { to: layerElement }, [
    h('button', { onClick: pick }, '打开')
  ])
])
```

| 场景 | 实测 click 顺序 |
| --- | --- |
| vueplain，button 直接在 section 内 | 宿主捕获 → 父捕获 → 按钮 → 父冒泡 → 宿主冒泡 |
| vue，Teleport 到 #layer | 宿主捕获 → 按钮 → 宿主冒泡 |
| vuestop，在按钮中阻止传播 | 宿主捕获 → 按钮 |
| 对照 React Portal | 宿主捕获 → 父捕获 → 按钮 → 父冒泡 → 宿主冒泡 |

[Teleport 解析目标](https://github.com/vuejs/core/blob/v3.5.17/packages/runtime-core/src/components/Teleport.ts#L132-L159)后，button 的原生祖先不再包含 section。Vue 组件关系没有改变，section 上登记的是元素监听。React 此处还会按[自己的组件路径派发](react-events.md)。若要给弹层实现外部点击关闭，应把弹层物理根加入“内部”的判定。只做 `section.contains(event.target)` 会把自己的弹窗判到外面。

## 5. 卸载之后保留旧节点，能点出什么

[组件卸载](https://github.com/vuejs/core/blob/v3.5.17/packages/runtime-core/src/renderer.ts#L2266-L2324)会停止组件作用域、标记调度任务、递归卸载子树、排队卸载钩子。[普通元素删除](https://github.com/vuejs/core/blob/v3.5.17/packages/runtime-core/src/renderer.ts#L2153-L2198)和 [Teleport 删除](https://github.com/vuejs/core/blob/v3.5.17/packages/runtime-core/src/components/Teleport.ts#L296-L336)则涉及真实 DOM 和锚点。删除整棵树时，未必为每个旧属性专门生成一次 `nextValue = null` 的更新。

第 52 轮 vue/Teleport 使用底层 `render(null, container)`。宿主特意保留旧按钮引用，确认 `isConnected === false` 后直接调用它的 click。随后再销毁框架实例，点同一个对象。

| 观察点 | MicroApp with | MicroApp iframe | qiankun |
| --- | --- | --- | --- |
| 卸载渲染树后 | 仍到 F2 | 仍到 F2 | 仍到 F2 |
| 完整退出后 | 仍到 F2 | 本次无回调 | 仍到 F2 |
| 调试接口查询旧 button 的 click | 1 | 1 | 1 |
| 改为 vueoff，先把 prop 删掉再卸载 | 无回调且无该注册 | 同左 | 同左 |

这里用代码主动派发，模拟宿主缓存、SDK 或旧任务继续操作旧节点的情形。若没有外部持有者，节点与监听形成环也不能单独证明泄漏。处理办法应优先释放外部缓存和回调，避免为所有普通模板按钮另建一个永久强引用清单。

## 6. 评论插件，监听都删了为什么还有旧回调

[评论组件真实代码](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/comment-widget/src/components/CommentWidget.vue#L725-L741)在 mounted 注册 scroll、resize、click，另起一个 100ms 的初始检查。unmounted 配对移除三条监听。定时器有独立的句柄和结束时机。

实验把这两段生命周期代码放进 Vue 3.5.17 的真实 setup，替换三个业务处理函数为计数器。组件 `app.mount` 后立即 `app.unmount`，沙盒继续运行，等 150ms 再取数。with、iframe、qiankun 三组都在组件退出后各执行了一次 handleScroll 与 handleDrawerScroll。对照组仅保存并取消句柄，两项都是零。计数说明执行到函数入口，真实业务中的 ref 和模式判断还可能阻止进一步修改。

```js
let initialCheck
onMounted(() => {
  window.addEventListener('scroll', handleScroll)
  window.addEventListener('resize', handleScroll)
  window.addEventListener('click', closeMoreMenu)
  initialCheck = setTimeout(() => {
    handleScroll()
    handleDrawerScroll()
  }, 100)
})
onUnmounted(() => {
  clearTimeout(initialCheck)
  window.removeEventListener('scroll', handleScroll)
  window.removeEventListener('resize', handleScroll)
  window.removeEventListener('click', closeMoreMenu)
})
```

这是[组件生命周期清理](https://vuejs.org/api/composition-api-lifecycle.html#onunmounted)可以解决的问题。若组件进入 Vue KeepAlive 的停用状态，或者整个 MicroApp 只隐藏而没有退出，先决定资源是继续运行、暂停并重建，还是永久停止。不要把三个时机都寄托在一个卸载钩子上。

[回到事件与副作用的完整对照](../../framework-comparison/08-events-effects.md)
