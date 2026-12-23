# C9 监听绑在哪里，弹层为什么收不到事件

[七篇目录](../README.md)　/　C 篇　浏览器和前端基础　/　4 节

A 的批注按钮点得开，但按 Escape 后关掉的是 B 的菜单。先把这两个动作分开。指针命中哪个元素，键盘焦点停在哪里，监听登记在哪个对象上，可能得到三个不同的答案。

<a id="c9-1"></a>

## C9.1 派发路径

先修　[C8.4 树的边界](08-dom-tree.md#c8-4)

一次普通点击通常会从外向内经过沿途的捕获监听，在目标上运行目标阶段的监听，再由内向外冒泡。`event.target` 表示当前监听看到的事件目标，`event.currentTarget` 是当前正在运行的原生监听器的登记对象。后者会随着派发位置改变。

把按钮放进开放的影子树。让我们自己派发一种名叫 note 的事件，保持 bubbles 为真，只改变能否穿过影子边界。下面数组的最后一个布尔值表示监听器看到的路径起点是否仍是按钮。

```js
{
  const host = document.createElement('section')
  document.body.append(host)
  const root = host.attachShadow({ mode: 'open' })
  const key = document.createElement('button')
  root.append(key)
  const log = []
  const see = tag => e => log.push([tag, e.eventPhase,
    e.target === host ? '外壳' : '按钮', e.composedPath()[0] === key])
  host.addEventListener('note', see('外捕获'), true)
  root.addEventListener('note', see('内捕获'), true)
  key.addEventListener('note', see('按钮'))
  root.addEventListener('note', see('内冒泡'))
  host.addEventListener('note', see('外冒泡'))
  for (const composed of [false, true]) {
    log.length = 0
    key.dispatchEvent(new Event('note', { bubbles: true, composed }))
    console.log(JSON.stringify(log))
  }
  key.focus()
  console.log(document.activeElement === host, root.activeElement === key)
  host.remove()
}
```

第一次只有内捕获、按钮、内冒泡，eventPhase 分别是 1、2、3。第二次外壳也收到了事件。在内侧监听器看来，目标仍是按钮。在外壳监听器看来，目标成了外壳，两个外壳监听均显示阶段 2。这是事件经过影子边界时的目标重定向。开放影子树允许外部从 composedPath 看到内部路径，关闭的根会隐藏部分细节。要保留现场应在回调内保存路径，派发结束后再取可能已经是空数组。

`bubbles` 决定是否沿路径冒泡，`composed` 决定能否跨过影子边界。二者都不会让 iframe 文档里的按钮点击冒泡到包含它的外层文档。子文档有自己的 Window 和完整路径。

最后把派发和默认动作分开。链接可以在点击未取消时导航。`stopPropagation()` 阻止继续沿路径传播，不能取消链接导航，在同一次监听器遍历中也不会中止本组剩余回调。后者需要 `stopImmediatePropagation()`。对允许取消的事件，非 passive 监听中调用 `preventDefault()` 才能要求取消默认动作。自己发出的 note 没有浏览器内置的关闭含义。

<a id="c9-2"></a>

## C9.2 登记与释放

先修　[C9.1 派发路径](#c9-1)

把每份监听想成保存在具体目标上的记录。去重和移除要匹配目标、类型、回调对象与 capture。把同一份函数重新注册为 passive，不会因此得到另一份可独立删除的登记，也不能靠这种写法替换原来的配置。

```js
{
  const t = new EventTarget()
  const life = new AbortController()
  let hits = 0
  const f = () => hits++
  t.addEventListener('note', f, { signal: life.signal })
  t.addEventListener('note', f, { once: true })
  t.addEventListener('note', f, { capture: true, once: true })
  const send = () => t.dispatchEvent(new Event('note'))
  send()
  console.log(hits)
  send()
  console.log(hits)
  life.abort()
  send()
  console.log(hits)
}
```

累计值为 2、3、3。第二次登记与第一份重合，第三次的 capture 不同，所以目标阶段能运行两次。once 那份执行前就被移除，下一轮只剩第一份。终止 signal 后它也退出。若第一份登记没有 signal，后来补登记相同函数时才带上 signal，那次重复登记不会替旧回调补上取消能力。

`() => f()` 每求值一次都产生新对象。若框架替业务增加包装，释放时必须找回交给浏览器的那一个包装器。仅记住业务函数名通常不够。

<a id="c9-3"></a>

## C9.3 焦点与观察

先修　[C9.2 登记与释放](#c9-2)

第一段代码最后输出两个 true。文档看到外壳拥有焦点，开放根可以继续定位到实际按钮。iframe 内部的输入框获得焦点时，外层文档通常看到 iframe 元素，内层文档才看到输入框。只有同源且可访问时才能直接逐层检查。

把打开、使用、退出连起来。打开前保存触发按钮。将弹窗插入后，把焦点移到合适的输入框或可聚焦标题。键盘 Tab 的顺序受可聚焦性、禁用、inert、tabindex 和树顺序影响。模态交互还需要限制背景参与焦点移动。关闭后优先恢复仍然连接且可聚焦的触发者，否则选一个仍然可用的上级目标。按 Escape 时先查当时的焦点，不能只查看上一次鼠标点击的节点。

| 需要知道什么 | 在哪里观察 | 通知时机和限制 |
| --- | --- | --- |
| 弹层是否插入 | 对实际父节点使用 MutationObserver，按需开启 childList 与 subtree | 记录变动，通常在微任务检查点批量投递。不能抢在同步插入之前改写 |
| 内容撑开面板 | ResizeObserver 观察面板的内容盒或边框盒 | 布局得到尺寸后、绘制前的渲染更新阶段。回调反复改尺寸可能造成循环 |
| 锚点是否离开滚动视口 | IntersectionObserver 指定目标、root、阈值 | 浏览器在渲染更新中计算交叉，异步通知。不能等价为每次滚动的精确坐标或像素可见性 |

三者各自持有登记。删除容器不会替库完成全部清理。退出时要按实际观察器调用 disconnect 或按目标取消观察，并拒绝旧实例已经排入队列的迟到结果。

<a id="c9-4"></a>

## C9.4 移出容器的交互

先修　[C9.3 焦点与观察](#c9-3)　·　[B3.4 交互与浮层](../02-isolation/03-dom-surface.md#b3-4)

A 的按钮原来在 `A → 列表 → 按钮` 中。把整块弹窗挪到书架的托盘后，原生点击从按钮向上经过托盘和书架，路径里没有 A。按钮自身的监听仍可能正常，A 根上的委托收不到。库仍可通过自己保存的组件关系调用上层处理函数，这与原生冒泡是两条路线。

若移动发生在一次事件处理途中，本次事件路径已经形成。回调里查询的 `button.parentNode` 可能与 `event.composedPath()[1]` 不同，要等下一次派发才看到新路径。跨文档弹窗则要在目标文档安排点击和键盘监听，退出时也要到对应文档撤销。

### 本章验收

沿一次点击和一次 Escape 分别画出事件路径、焦点归属和可解除的监听记录。

设按钮在宿主托盘、焦点在 A 的同源子文档输入框。点击从按钮经过托盘到宿主 Document、Window，A 的根委托不在其中。若按 Escape 前焦点仍在子文档，keydown 从输入框到子文档的 Window 为止。保存托盘点击登记和子文档键盘登记的两套精确引用，不能只在宿主 window 移除一次。

---

[← C8 创建节点、拥有节点、把节点插入页面有什么区别](08-dom-tree.md)　·　[七篇目录](../README.md)　·　[C10 一个按钮最后为什么是这个颜色 →](10-css-cascade.md)
