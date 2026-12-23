# 让插件继续使用浏览器路由，怎样为它造一份自己的历史

[上一课 · 主题与插件为何需要两条返回路径](microfrontend-routing.md) · [下一课 · 守卫怎样撤回一次历史遍历](router-guards.md) · [MicroApp](../../microapp/18-virtual-history.md) · [qiankun 3](../../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3)

如果入口使用原生 import，继续读[从一条导入推导模块环境](native-esm.md)。

上一课可以修改插件，直接给路由器传内存历史。这一课把源码收起来。你收到两个构建好的包，一个在启动时调用 `createWebHistory()`，另一个调用 `createBrowserHistory()`。主题正在显示首页，用户刚从作品 77 退回来。**让插件自己走两页、后退、前进，甚至拒绝一次后退，然后按浏览器前进，仍应打开作品 77。**

先从一个错觉开始。假设拦住插件的 push，把路径存进变量，地址栏就不动了。现在插件调用 `history.go(-1)`，它究竟应该回到哪个 URL，拿到哪份 state，又由谁收到通知？只保存当前字符串，三个问题都答不出来。

## 1. 反向设计，路由库需要一台什么样的浏览器

先观察一段第三方代码。它在模块初始化阶段就保存对象，以后不再向全局查找它们。

```js
function attachRouter(w) {
  const h = w.history
  const l = w.location
  let page = l.pathname + l.search + l.hash
  function changed() { page = l.pathname + l.search + l.hash }
  w.addEventListener('popstate', changed)
  return {
    open(to) {
      h.pushState({ from: page }, '', to)
      changed()
    },
    back() { h.go(-1) },
    read() { return [page, l.href, h.state] },
    stop() { w.removeEventListener('popstate', changed) }
  }
}
```

尝试逐一拿掉条件。

| 拿掉什么 | 哪一行最先露出问题 |
| --- | --- |
| 只代理写入，仍读真实 location | open 刚写完，changed 又把主题路径读回来 |
| 切页时换一个新 location 对象 | 闭包里的 l 永远看旧页 |
| 只代理 back，保留原来的 go | 本例直接走 go(-1)，宿主后退 |
| 保存 URL，忽略 state | 同一地址不同位置的回退丢了 key 或 position，守卫无法算出补偿距离 |
| 把 popstate 发给真实宿主 | 同页其他应用也会响应。插件还可能收到宿主的后退，误判为内部导航 |
| 在 mount 之后才替换对象 | 模块顶层已经保存旧引用，是否会重新读取取决于路由库 |

于是每一代插件至少需要四样东西。**独立条目与游标、稳定的读取对象、本地事件目标、把这三者交到正确脚本手里的执行入口。** 最后一项正是两个微前端框架的分歧。

## 2. 先手写一个能跑的最小模型

把上段及下方两段依次放进同一个 HTML 页面里的模块脚本。模型只演示同源同文档导航，使用固定的教学域名，不发网络请求。它不会替换当前页面的全局对象。

```js
function makeWindow57(initial) {
  const origin = 'https://node.example'
  const bus = new EventTarget()
  const items = [{ href: new URL(initial, origin).href, state: null }]
  let i = 0
  let active = true
  const here = () => new URL(items[i].href)
  const ensure = () => {
    if (!active) throw new DOMException('已退出', 'InvalidStateError')
  }

  function commit(push, state, input) {
    ensure()
    const u = input == null || input === '' ? here() : new URL(input, here())
    if (u.origin !== origin || u.protocol !== 'https:') {
      throw new DOMException('超出本地路由范围', 'SecurityError')
    }
    // 验证和复制先完成。若复制失败，原有前进项不能被提前删除。
    const item = { href: u.href, state: structuredClone(state) }
    if (push) {
      items.splice(i + 1)
      items.push(item)
      i++
    } else {
      items[i] = item
    }
  }

  function go(delta) {
    ensure()
    // 教学范围只接受非零整数。go(0) 的刷新策略单独决定。
    if (!Number.isInteger(delta) || delta === 0) return
    setTimeout(() => {
      if (!active) return
      const next = i + delta
      if (next < 0 || next >= items.length) return
      const oldURL = here()
      i = next
      const newURL = here()
      bus.dispatchEvent(new PopStateEvent('popstate', { state: items[i].state }))
      if (active && oldURL.hash !== newURL.hash) {
        bus.dispatchEvent(new HashChangeEvent('hashchange', {
          oldURL: oldURL.href, newURL: newURL.href
        }))
      }
    }, 0)
  }

  const history = {
    get length() { return items.length },
    get state() { return items[i].state },
    pushState(s, title, url) { commit(true, s, url) },
    replaceState(s, title, url) { commit(false, s, url) },
    go, back() { go(-1) }, forward() { go(1) }
  }
  const location = {
    get href() { return here().href },
    get pathname() { return here().pathname },
    get search() { return here().search },
    get hash() { return here().hash }
  }
  return {
    history, location,
    addEventListener: bus.addEventListener.bind(bus),
    removeEventListener: bus.removeEventListener.bind(bus),
    stop() { active = false }
  }
}
```

### 让两个插件同时使用它

```js
const left = makeWindow57('/book/home')
const right = makeWindow57('/queue')
const a = attachRouter(left)
const b = attachRouter(right)
const original = left.location
a.open('detail?id=7#p2')
a.open('share')
b.open('/lyrics')
const restored = new Promise(resolve =>
  left.addEventListener('popstate', resolve, { once: true })
)
a.back()
console.log(a.read()[0])                        // /book/share
const event = await restored
console.log(a.read()[0], event.state.from)      // /book/detail?id=7#p2  /book/home
console.log(original === left.location)         // true
console.log(b.read()[0], left.history.length)   // /lyrics  3
a.stop()
left.stop()
b.stop()
right.stop()
```

这里有三个值得停下来的时刻。

1. `a.open('share')` 以插件自己的 `/book/detail?id=7#p2` 为基准算出 `/book/share`。如果以主题地址或 JS 文件目录为基准，路径会变。
2. `a.back()` 返回时，游标还没动。真正执行遍历时先移动，再通知。监听器在回调里同时读 location、history.state 和 event.state，三者来自同一目标项。
3. 注册恢复通知使用 once，读取完成后不靠猜一个延迟值。原型用 timer 演示另一个任务，浏览器本身使用[专门的历史遍历机制](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-history-interface)，并不保证与 timer 同一顺序。

典型错误是把 `go` 写成同步递归，或用 `Promise.resolve().then(...)` 代替下一任务。拒绝 POP 的守卫可能在当前返回链结束前又触发另一个 POP，路由器用于忽略补偿事件的标记还没有准备好。另见 [go 的异步完成方式](https://developer.mozilla.org/en-US/docs/Web/API/History/go)与[任务队列课程](async-execution.md)。

## 3. 再加一层，为什么保留 location 这一个对象很重要

想象 Vue 在 A 页执行过 `const { history, location } = window`，后来它通过旧引用给新页算 URL。应当稳定的是这两个对象身份，变化的是它们背后的当前条目。组件可能同时比较：

```text
window.history                history                 已缓存的 h
window.location               location                已缓存的 l
self.location                 globalThis.location     document.location
document.defaultView          node.ownerDocument      原生方法读出的根
```

前两行通常能在受控执行入口里对齐。后两行涉及不同对象和文档，需逐个测。一个真实 DOM 节点完全可以属于宿主。在浏览器的 Location 上直接改写属性还可能受不可配置的属性描述符限制。因此原型为普通脚本构造可控视图，另测真实文档的剩余路径。

### 写入需要分成三类

| 操作 | 原型策略 | 需要保留的直觉 |
| --- | --- | --- |
| pushState、replaceState | 校验同源、按插件当前地址解析相对路径、复制状态后同步提交 | 立即能读新值，不自动通知 POP，不因 URL 含 # 就合成 hashchange |
| back、forward、go(非零) | 投递局部任务，越界不动，移动后发局部事件 | 不借用浏览器的真实游标。事件里读取目标项 |
| 修改 hash、assign、replace、reload、go(0) | 主实验对同文档片段做局部处理。整文档意图只记请求，留给宿主策略 | 真实页面导航还牵涉文档重建、卸载、网络和权限，不能把它悄悄解释成普通 push |

[hashchange 的触发规则](https://developer.mozilla.org/en-US/docs/Web/API/Window/hashchange_event)与 [popstate](https://developer.mozilla.org/en-US/docs/Web/API/Window/popstate_event)是两份契约。本轮的合同测试先用 history 只改片段，随后回退，再直接写 hash。前一项没有通知，后两项各观察到一次局部 popstate 与 hashchange。原型使用合成事件，isTrusted 为 false。快速连续片段变更、滚动定位、浏览器原生事件目标与完整任务源顺序均未承诺等价。

状态也不能只用 JSON 序列化。实验把 `{seq:1}` 交给 push 后立刻改成 99，历史仍读 1。传入函数复制失败，跨源目标被拒绝，失败前的历史保持不变。原型用 structuredClone 模拟写入，未复刻浏览器持久化、大小限额、调用限频、跨 Realm 原型与每次恢复时的反序列化身份。

## 4. 守卫为什么不能直接写在虚拟 history 前面

```mermaid
sequenceDiagram
  participant U as 插件返回按钮
  participant H as 局部历史
  participant R as 既有路由器
  participant V as 视图
  U->>H: go(-1)
  Note over H: 当前 C，目标 B
  H->>H: 在下一任务移动到 B
  H->>R: popstate(B.state)
  R->>R: 等待是否允许离开 C
  Note over H,V: 地址是 B，视图仍然是 C
  alt 放行
    R->>V: 确认 B，提交组件
  else 拒绝
    R->>H: 请求移回 C 或重新写 C
    Note over H: 遵守调用者实际发出的命令
  end
```

把这个问答和普通 push 对照。普通 push 被拒绝时，路由库常常尚未调用底层写入。虚拟栈甚至不知道用户曾经点击过按钮。POP 被拒绝时，游标已经走过一次。虚拟层若自作主张先回滚，路由库可能再补偿一次。

另一个更难的问题。插件从 A 主动打开 C 与“刚从 C 退到 A，守卫拒绝，再 push C”可能产生相同的底层调用。单靠方法名和路径，不能可靠推断第二个 C 属于补偿。若为了保住旧分支一律把相同地址的 push 改成 go，又会破坏主动 push 和同址不同 state 的语义。下一篇用三套路由库的真实行为解释这种差异。

## 5. 为什么应用卸载也属于路由协议

设音乐面板的实例名一直叫 player。第一次打开后它保存了 history，随后关闭并立刻重开。若实现为 `registry.get('player').push(...)`，第一次打开时的旧异步请求就可能写进第二次的栈。

更稳妥的实现按**本次求值和挂载代次**交付对象，关闭时先标记失效，再取消排队的遍历、释放本地事件引用，最后销毁应用。旧对象不能通过复用名称重新获得写权限。保活是另一种产品语义，需要明确保存哪一代的游标和未决确认。把旧闭包和新代码指向同一个重新激活的对象，会失去区分它们的证据。

主实验在已到第二层时排队 go，立即退休，再同名打开。旧引用写入得到 InvalidStateError，新代从自己的起点开始。这是本次内核选择的行为。它没有自动停止应用自己持有的 Promise、外部 SDK 或所有浏览器副作用。

## 6. 接下来用什么标准看两套框架

把每一层机制都对应到一个可以失败的实验。

1. **对象**。裸名、window、启动时缓存的引用、文档别名是否一致？
2. **写入**。地址变化后能立即读到吗？前进分支只在本地被截断吗？
3. **事件**。插件 A 后退，B 与主题是否静默？宿主真实前进时，插件是否仍停留在本地？
4. **守卫**。能否看见“等待中”的中间状态，拒绝之后还剩哪些条目？
5. **销毁**。已撤销的旧 history、已排队的 go、刚重开的同名应用是否仍互相影响？
6. **边界**。原生 ESM、原生链接、其他文档与 SDK 是否绕开入口？不能覆盖时由谁决定如何降级？

[下一课 · 三套路由库如何补偿](router-guards.md) · [MicroApp 具体实现](../../microapp/18-virtual-history.md) · [插件历史设计](../../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3) · [实验与结论](../../framework-comparison/16-virtual-history.md)
