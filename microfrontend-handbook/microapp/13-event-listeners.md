# 13 一次点击，谁登记、谁收到、谁能移除

[MicroApp 专题目录](README.md) · [上一篇 · CSS 与回收](12-css-lifecycle.md) · [下一篇 · 观察器与异步归属](14-async-effects.md) · [共同实验](../framework-comparison/09-event-lab.md)

同一页挂小说主题 A 和评论插件 B。A 展开搜索历史，B 打开更多菜单。用户点 B 的按钮，A 的关闭函数也执行了。关掉 B 再打开，某个本应只执行一次的函数又响了一次。先分别查清两件事。

1. 点 B 为什么能到达 A 注册监听的目标？
2. 哪个对象保存了那条监听，谁让它再次生效？

这里读的是[本地 micro-app2](07-版本基线.md) 的 with 和 iframe 两条路径。本文的“宿主 document”指页面的原生 Document，“子 document”指 iframe 窗口自己的文档，“代理 document”指 with 构造的 Proxy。可见 DOM 的物理位置见[专题 11](11-dom-ownership.md)。本篇的 13 是专题序号，启动篇仍在[主课 13](13.md)。

## 1. 先画事件的路，再决定哪里设断点

假设 B 的按钮在普通 DOM 树里，原生 click 可冒泡，没有中途停止传播。此处先省略 Shadow DOM 和独立可见 iframe。

```mermaid
flowchart LR
    W["宿主 Window"] --> D["宿主 Document"]
    D --> H["html 与 body"]
    H --> B["B 的容器"]
    B --> T["按钮"]
    T -. "冒泡" .-> B
    B -.-> H
    H -.-> D
    D -.-> W
    A["A 调 document.addEventListener"] -. "普通 click 注册" .-> D
```

A 与 B 是兄弟，A 的容器不在这条路径上。A 登记在宿主 document 的监听却能接到 B 的点击。**应用内查询能把 A、B 分开，浏览器仍按物理节点路径传播事件。** 因此用 `document.getElementById` 找到本应用的搜索框，然后用 `contains(event.target)` 判断外部点击，可能恰好把 B 内部的按钮识别成 A 的外部区域。是否应该关闭 A 是交互约定。

实际排查可在子应用里临时登记同一普通函数。把值在回调里取完，不要只把 Event 对象留给控制台稍后展开。

```js
function watchClick(doc, root) {
  function observe(event) {
    const path = event.composedPath()
    console.table([{
      phase: event.eventPhase,
      target: event.target?.nodeName,
      current: event.currentTarget?.nodeName,
      thisIsCurrent: this === event.currentTarget,
      thisIsDoc: this === doc,
      currentIsDoc: event.currentTarget === doc,
      pathHasRoot: path.includes(root),
      trusted: event.isTrusted
    }])
  }
  doc.addEventListener('click', observe, true)
  return () => doc.removeEventListener('click', observe, true)
}
```

`target` 是本次观察位置可见的目标，`currentTarget` 是派发时正在调用监听的对象，普通函数的 `this` 还会受 bind 影响。箭头函数已经捕获外部 this，用它看不出绑定差异。DOM 的[事件派发算法](https://dom.spec.whatwg.org/#concept-event-dispatch)在结束后会清理当前目标与路径。若浮层在另一个根里，还要把浮层根放进判断。只用应用主根做 contains 会漏掉[外置弹层](../framework-comparison/06-dom-css.md)。

## 2. 相同的 addEventListener，实际走四条路径

从 [with 窗口装配](../../packages/micro-app2/src/sandbox/with/window.ts#L37-L45)、[with 文档](../../packages/micro-app2/src/sandbox/with/document.ts#L222-L236)、[iframe 窗口](../../packages/micro-app2/src/sandbox/iframe/window.ts#L35-L43)和 [iframe 文档](../../packages/micro-app2/src/sandbox/iframe/document.ts#L45-L54)进入。每个沙盒有自己的记录，浏览器实际接收登记的对象可能共享。

| 子应用写法 | with 选中的目标 | iframe 选中的目标 |
| --- | --- | --- |
| `window.addEventListener('resize', f)` | 宿主 Window | 宿主 Window |
| `window.addEventListener('message', f)` | 宿主 Window | 子 Window |
| `window.addEventListener('popstate', f)` | 有容器时选应用根 | 子 Window |
| `document.addEventListener('click', f)` | 宿主 Document，登记原函数 | 宿主 Document，函数先绑定调用时的 document |
| `document.addEventListener('DOMContentLoaded', f)` | 宿主 Document | 正常由子 document 调用时选子 Document |
| `node.addEventListener('click', f)` | 实际 node | 实际 node |

这里的“应用根”是 [getRootContainer](../../packages/micro-app2/src/libs/utils.ts#L550-L552) 的结果。传入 ShadowRoot 时取 host。事件名单与 `on…` 属性名单在[不同常量](../../packages/micro-app2/src/constants.ts#L103-L153)里。表中选项限定为 addEventListener，`mounted` 和 `unmount` 还要看后面的格式化逻辑。

### 逐行跟一次 document 的 click

**with。** [登记函数](../../packages/micro-app2/src/sandbox/with/document.ts#L103-L128)取闭包内的 Map，按 type 把原 listener 放入 Set，把 options 写在 listener 上，最后以 rawDocument 为接收者调原生方法。正常未绑定普通函数收到的 this 与 currentTarget 都是宿主 Document。拿它们和应用手里的代理做严格相等判断，结果可能出乎意料。

**iframe。** [文档补丁](../../packages/micro-app2/src/sandbox/iframe/document.ts#L317-L352)装在子窗口的 Document.prototype。普通函数先生成 `listener.bind(this)`，缓存到原函数的 `__MICRO_APP_BOUND_FUNCTION__`。框架 Set 存原函数，原生注册用绑定后的函数。`click` 不在子文档专属名单里，所以浏览器在宿主 Document 上派发，回调 this 却可以是子 document。带 `handleEvent` 的对象走另一分支，不会经过此处的函数 bind。

**元素。** 真实节点有自己的 EventTarget 监听表。with、iframe 的四份窗口和文档记录都没有为任意 node 逐一建表。普通节点跟着整棵树退出且外界没保留引用时，有机会被回收。遇到宿主提供的长期节点、外置浮层根、复用的旧根，必须单独查对应的 remove。上轮 [effects 与 clean 对照](../framework-comparison/07-dom-css-lab.md)展示了这种差异。

### 属性写入也要另查

- `document.onclick = f` 有[with 特判](../../packages/micro-app2/src/sandbox/with/document.ts#L177-L217)和 [iframe 特判](../../packages/micro-app2/src/sandbox/iframe/document.ts#L354-L399)。它们把该应用之前的 click 回调移除，再以监听的形式登记本次回调，并有专用快照字段。iframe 的 getter 读到的可能是绑定后的函数。with 还允许外部注入 customProxyDocumentProps 覆盖内置规则。
- `window.onresize = f` 若命中[with 的属性转发](../../packages/micro-app2/src/sandbox/with/window.ts#L52-L74)或 [iframe 的属性转发](../../packages/micro-app2/src/sandbox/iframe/window.ts#L120-L140)，实际写入宿主的单一属性。后一次写可以覆盖前一次。iframe 的 setter 还可能先绑定子窗口。事件 Map 的 release 没有替这次属性赋值恢复旧值。
- 特别注意 `message`。iframe 的 `addEventListener('message', f)` 在子窗口，`onmessage` 却不在其同名属性排除表中。检查属性能否转发、调用者究竟向哪一个窗口发送，再诊断“监听只收到一半”。

## 3. 一个 mounted，四种含义

先分开 `window.mount`、`window.onmount`、`window.addEventListener('mounted', …)` 和宿主在自定义元素上的 `mounted`。在 UMD 首次挂载且未提前退出的常见路径里，沿 [UMD 钩子识别](../../packages/micro-app2/src/create_app.ts#L315-L350) → [等待 mount 结果](../../packages/micro-app2/src/create_app.ts#L373-L394) → [完成挂载](../../packages/micro-app2/src/create_app.ts#L399-L433) 读。

| 顺序 | 调用或派发 | 谁接收 |
| --- | --- | --- |
| 1 | 识别成对的 mount、unmount 并调用 mount | 子应用导出的函数，返回值可以参与等待 |
| 2 | 完成阶段设置 MOUNTED，调用 onmount | 子应用的全局钩子 |
| 3 | 先发 statechange，再发格式化后的 mounted | 子应用事件通道 |
| 4 | 调用宿主全局生命周期，再向应用根派发原名 mounted | 宿主配置和根节点监听 |

第 3 步的名字容易误读。[formatEventType](../../packages/micro-app2/src/libs/utils.ts#L755-L765)只给 mounted、unmount 加应用名后缀。[发送端](../../packages/micro-app2/src/interact/lifecycles_event.ts#L72-L88)在两种沙盒下都执行它。以 alpha 为例，具体追踪以下四个动作。

1. with 的[注册和移除](../../packages/micro-app2/src/sandbox/with/window.ts#L249-L280)先把原名改为 `mounted-alpha`。再进 [getEventTarget](../../packages/micro-app2/src/sandbox/with/window.ts#L227-L240) 时，带后缀的名字已不在专属名单，因此走宿主 Window。框架发送的格式化事件也落在这里。
2. iframe 的[窗口补丁](../../packages/micro-app2/src/sandbox/iframe/window.ts#L224-L262)按收到的字面类型判断。应用用 `mounted` 注册时选择子窗口，框架发送的 `mounted-alpha` 则走宿主窗口。按这条调用链推演，两端的目标和类型都不相同。对 `unmount` 也要做相同检查。
3. `statechange` 不改名。它是很好的对照。要收到首次 MOUNTING 还需抢在[入口执行前的那次派发](../../packages/micro-app2/src/create_app.ts#L298-L315)完成登记，首次 mount 内登记只能观察之后的变化。
4. 宿主根节点上的[生命周期事件](../../packages/micro-app2/src/interact/lifecycles_event.ts#L37-L70)另建 CustomEvent，名字仍为 mounted。收到这个事件只能说明宿主一侧的派发成功。

手写 `window.dispatchEvent(new Event('mounted'))` 不会替你走同一套发送端格式化，不能拿它代替框架真实挂载测试。用两条生命周期钩子、一组窗口监听和宿主根监听同时记顺序。应用名后缀属于内部实现，业务不能据此拼接一套长期使用的监听协议。

路由还有单独的转发。宿主[监听 popstate](../../packages/micro-app2/src/sandbox/router/event.ts#L39-L89)，过滤隐藏、预渲染和仅宿主事件，再按路由条件调度更新。[子应用派发](../../packages/micro-app2/src/sandbox/router/event.ts#L134-L166)新建 PopStateEvent，with 还会显式调用 onpopstate。发现同一导航有两次处理时，先核对业务是否同时使用属性和 addEventListener。

**浏览器验证。** [hooks 与 owner 组](../framework-comparison/09-event-lab.md)里，with 的应用回调依次记录 `statechange → mounted-alpha → statechange → unmount-alpha`，iframe 只记录两次 statechange。两个宿主都在外层 main 的捕获阶段收到 mounted。卸载前[元素可能先被移出 main](../../packages/micro-app2/src/micro_app.ts#L115-L141)，因此缺少祖先捕获记录不能证明框架未向元素派发 unmount。普通文档事件在两条路径的原生 currentTarget 都是宿主 Document，只有 iframe 的回调 this 等于子应用手中的 document。

## 4. 一份浏览器登记，两份框架记录

[DOM 添加算法](https://dom.spec.whatwg.org/#add-an-event-listener)以目标上的 type、callback 和 capture 判重。[移除算法](https://dom.spec.whatwg.org/#dom-eventtarget-removeeventlistener)也要按这三项匹配。once、passive、signal 会改变行为，但不能让同一目标上的同一组键并存第二份登记。

MicroApp 在窗口和文档补丁中各保存两张表。以 [with Window](../../packages/micro-app2/src/sandbox/with/window.ts#L211-L225) 为例。

```text
本轮登记     eventListenerMap     type → Set<原 listener>
下次复挂     sstEventListenerMap  type → Set<原 listener>
选项         listener.__MICRO_APP_MARK_OPTIONS__
绑定缓存     listener.__MICRO_APP_BOUND_FUNCTION__    仅 iframe 文档函数分支
```

**缺的是每一次登记自己的信息。** 在同一个回调上写属性，另一个事件、另一个目标甚至另一个应用都可能覆盖这个值。按不同故障分开走一遍。

### 4.1 回调相同，选项却有两份

```js
function report(e) { console.log(e.type) }
window.addEventListener('regular52', report, false)
window.addEventListener('only52', report, { once: true })
```

先不派发，执行一次 UMD 普通卸载和复挂。业务第二次 mount 不再登记，再把每种事件各发两次。

1. 浏览器第一轮看到两个类型，按各自选项登记。两份 Set 都指向 report，最后一次写入使 report 身上的选项变为 `{ once: true }`。
2. 普通卸载触发[窗口快照](../../packages/micro-app2/src/sandbox/with/window.ts#L327-L359)，复制的是 listener 引用。另一个沙盒的[记录和恢复](../../packages/micro-app2/src/sandbox/iframe/window.ts#L280-L312)也使用相同结构。
3. 复挂先恢复记录，[再调用业务 mount](../../packages/micro-app2/src/create_app.ts#L345-L350)。两次 add 都从同一个回调读取最后保存的选项。[replay 实测](../framework-comparison/09-event-lab.md)两条路径均只收到 regular52 一次、only52 一次。普通监听也变成了单次监听。

如果换成同一类型、同一函数，分别登记 true 和 false，原生允许两条，框架 Set 只保留一项。显式删除时框架先删 Set 项，再把传入的选项交给原生。仅删除其中一种捕获标志时，另一条可能还在浏览器上，却从框架记录中消失。批量 release 还省略了 capture，见 [with 文档](../../packages/micro-app2/src/sandbox/with/document.ts#L177-L194) 与 [iframe 文档](../../packages/micro-app2/src/sandbox/iframe/document.ts#L444-L463)。[专题 10 的 capture、once 实测](10-iframe-realm.md)解释了为什么一次卸载后仍会响，以及已触发的 once 怎样从快照回来。

### 4.2 不同应用，恰好用了同一个函数

让宿主提供一个**同一引用**的普通函数。A 先注册，B 后注册，均监听普通窗口事件和普通文档事件，捕获标志为 false。宿主在两处各派发一次，终止 B 后再派发一次。

| [shared 组](../framework-comparison/09-event-lab.md) | A、B 同时在场 | 文档回调 this | B 退出后 A 还在，分别再派一次 |
| --- | --- | --- | --- |
| with | 窗口 1 次，文档 1 次 | 宿主 document | 都为 0 |
| iframe | 窗口 1 次，文档 1 次 | A 的子 document | 都为 0 |

with 的 A、B 把同一原函数交给相同的宿主目标。原生只保留一份，B 的退出逻辑把这唯一一份删除。iframe 的窗口路径同理。更容易漏掉的是 iframe 文档的[绑定缓存](../../packages/micro-app2/src/sandbox/iframe/document.ts#L321-L348)。A 在原函数上留下绑定到 A 的函数，B 注册时直接复用它。B 的应用实例和 A 独立，原函数这个对象却相同。

把这个实验拆成两组对照，避免同时改变函数身份和清理方式。

- `shared` 里业务退出时显式移除，`implicit` 改成只依赖沙盒批量释放。两条路径都出现上表的现象。仅给每个应用补上 remove，无法让同一个原生登记分成两份。
- `unique` 保留显式移除，只让各自的业务闭包不同。双开时每个目标都收到两次，关闭 B 后各收到 A 的一次。

不要从这组数字推导每种共享 SDK 都必然有问题。先在真实工程中比较 `a.cb === b.cb`、原生目标是否相同、回调是否经过 bind，以及究竟谁拥有订阅。

### 4.3 浏览器自己消耗了监听，框架知道吗

| 输入 | 先看浏览器 | 再看框架 |
| --- | --- | --- |
| once 第一次触发，回调里重订自身 | [调用前移除旧 once](https://dom.spec.whatwg.org/#concept-event-listener-inner-invoke)，新注册可供下一次派发 | 旧 Set 项仍可能存在，不能用 Set.has 直接拒绝新注册 |
| 带 signal 的监听已 abort | 原生移除，复用同一已取消的 signal 时不会生效 | Set 可以仍持有原回调。若用户改用正常选项登记，必须还能成功 |
| 冻结的函数 | 普通原生注册无需增加函数属性 | 框架写入选项或绑定缓存时可能抛 TypeError，异常发生点可能早于真正登记 |
| `{ handleEvent() {} }` | 按对象身份跟踪，以对象为接收者调用方法 | 不应每次取出方法再生成新的函数来做移除 |

[options 对照](../framework-comparison/09-event-lab.md)在两条窗口路径都记录到 abort 后改用空选项的回调一次、once 回调里重订后连续两次派发各执行一次、监听对象正常执行、冻结函数注册抛 TypeError。测试没有让已经 abort 的 signal 重新生效。冻结函数这条还应检查异常后的内部 Set，登记与元数据更新失败也要有一致性。

## 5. 用实际主题定位“搜索历史关了还在响”

[小说头部函数](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/components/header/header.tsx#L76-L88)写在 React 函数组件内，每次渲染都可能重新生成。[对应 Effect](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/components/header/header.tsx#L110-L116)在显示时 add，在隐藏时 remove。把三次渲染的函数标成 F₁、F₂、F₃，问题就能直接画出来。

| 渲染 | 调用 | document 上由这段代码留下的函数 |
| --- | --- | --- |
| 展开 | add F₁ | F₁ |
| 收起 | remove F₂ | F₁ |
| 再展开 | add F₃ | F₁、F₃ |

[novel / novelfix 实验](../framework-comparison/09-event-lab.md)保留输入框与历史面板两个节点，按阶段点击输入框，并用计数函数替代 focus。两条 MicroApp 路径原样本均为 **1 → 1 → 2**。在注册的那次 Effect 里返回清理函数，变为 **1 → 0 → 1**。真实界面收起时可能已经移除面板，原函数会提前返回。看不到弹窗变化也可能仍在分发。实验测的是这段登记与释放逻辑。

```js
// React 组件片段。完整项目按实际依赖维护 handleOutside 的闭包。
useEffect(() => {
  if (!open) return
  document.addEventListener('click', handleOutside)
  return () => document.removeEventListener('click', handleOutside)
}, [open, handleOutside])
```

[React 的清理时序](https://react.dev/reference/react/useEffect)保证依赖变化时先清上一轮，再用本轮的值建立 Effect。即使函数变了，旧清理闭包仍拿着旧引用。[小说滚动 Hook](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/utils/hooks.ts#L179-L201)已有类似写法，它同时保存了 app 与 scroll。

Vue 项目也有手写注册。[播客播放器](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/components/player.vue#L405-L416)监听 inMobile，每次切换到对应模式就在 appElement 上新建一次匿名 touchend 或 mouseup 回调。追踪这种问题要在切换前后分别检查根节点身份与注册数。视图绑定、手动注册和沙盒记录有各自的生命周期。上述播客部分为静态检查，本轮没有运行整套播放器。

## 6. 如果接手维护，先把回归条件写下来

1. **保留每条注册的真实身份。** 保存注册时的原生 target、格式化类型、原始回调、实际安装的回调和规范化的 capture。按登记记录保存 once、passive、signal。不要往业务回调本身塞选项，避免多目标和冻结对象问题。
2. **分清去重的范围。** 同一应用内部按原生规则去重。不同应用共享同一函数时先约定是各自订阅还是共享单份。前者可能需要独立包装，后者要在最后一个使用者退出时再移除。包装还要保留普通函数 this、对象 handleEvent 语义和显式 remove。
3. **记录实际发生的状态转换。** once 进入回调前标记已消费，signal 已取消时不重放，原生登记失败时回滚。自动移除、显式移除和临时隐藏分开处理。临时隐藏后只恢复仍然有效的记录。
4. **把监听范围限制在自己能证明的地方。** React、Vue 可以直接操作根、Portal 容器和宿主文档。框架不能凭当前有一个应用在执行就接管同一文档上所有宿主监听。用同名复挂、并排双开、两种退出顺序、宿主仍可操作四类场景验收。

以上是维护建议，本地实现没有因此改变。下一篇追踪更晚发生的情况，旧函数已经开始执行，或者根本没登记过事件，却仍能向新一轮界面写入。

[下一篇 · MutationObserver、定时器与迟到回调](14-async-effects.md)
