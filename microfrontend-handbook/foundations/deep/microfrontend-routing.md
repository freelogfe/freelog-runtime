# 从零推导微前端路由，一次后退应该退到哪里

[基础第 06 课](../06.md) · [MicroApp](../../microapp/17-routing.md) · [qiankun 3](../../qiankun-v3/07-source/02-single-spa.md) · [最后对比](../../framework-comparison/14-routing.md)

读者在书架打开一本小说，又在分享插件里点了“更多 → 海报”。现在按一次浏览器后退。产品希望回书架。要在插件里退回“更多”，应该按插件自己的返回键。播放器仍然可以继续播放。

先别选框架。**给两个返回键各画一条路线**。

```text
地址栏与主题     /v0.5/home ──打开作品──▶ /v0.5/detail?id=7#p2
                  ◀───────── 浏览器后退 ──────────┘

分享插件         首页 ──▶ 更多 ──▶ 海报
                           ◀─ 面板返回 ─┘

播放器插件       播放队列 ──▶ 音质设置
```

如果用户把详情地址发给朋友，对方应该能看到作品 7 的详情。朋友没有你的海报弹窗，也无需恢复你的音质面板。由此得到第一条分工，**可分享的导航归公开地址，临时交互归对应实例**。哪些操作值得分享是产品决定。本课选用上面的约定。

## 1. 先造一个会出错的单页应用

在自己的本地 HTTP 测试站空白页上试验。准备一个 button 和一个 output。下面用同源路径演示，不要在业务标签页里运行。

```html
<button>打开作品 7</button>
<output></output>
<script>
  const out = document.querySelector('output')
  function paint() {
    out.textContent = location.pathname + location.search + location.hash
  }
  window.addEventListener('popstate', paint)
  paint()
  document.querySelector('button').onclick = () => {
    history.pushState({ book: 7 }, '', '/v0.5/detail?id=7#p2')
  }
</script>
```

点击后，地址栏变了，文字没变。按后退，再按前进，文字反而正确。为什么？

浏览器把本次同文档写入与以后遍历历史分开处理。调用方刚刚决定了要去哪里，所以 `pushState` 和 `replaceState` 不会为这次调用自动发 `popstate`。而读者按后退时，原来的调用方不一定还在，浏览器需要通知页面。修补第一版，只要在上面 `pushState` 成功后调用 `paint()`。别在 `paint` 中再 push，否则后退的动作会产生新分支。

| 输入 | 当前条目 | 原生事件与视图责任 |
| --- | --- | --- |
| `pushState(s, '', url)` | 常规同文档导航创建新条目，之前的前进分支失效 | 写入方通知订阅者。即使改变片段，也不会因此发 hashchange |
| `replaceState(s, '', url)` | 替换当前条目的地址和 state | 写入方通知。它不会撤回上一次 push 产生的历史位置 |
| `history.back()`、浏览器前进 | 请求遍历已有条目，发起与完成分开 | 在同文档实验中，从 popstate 重新取当前地址。若片段也变了，还可能收到 hashchange |
| `location.hash = 'panel'` | 片段真的改变时可形成新的同文档历史位置 | 观察 hashchange，避免和 popstate 重复渲染 |
| 普通链接、刷新或地址栏直达 | 可能发起新文档请求 | 站点返回入口，应用启动时主动读取 URL，不等第一次 popstate |

对照 [HTML 的 History 接口](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-history-interface)、[pushState](https://developer.mozilla.org/en-US/docs/Web/API/History/pushState) 和 [popstate](https://developer.mozilla.org/en-US/docs/Web/API/Window/popstate_event)。框架可以额外派发事件，稍后在 qiankun 中会见到一次 push 先收到 POP 的真实例子。

## 2. 给历史加一个游标，立刻解释两个怪现象

先只考虑同文档条目。每项记录至少有一个地址、一份关联状态。用方括号标出当前位置。

```text
刚进入首页                       [H]
打开详情                       H [D]
面板通过同地址 push 写状态     H  D [D₁]    三项中后两项的 URL 完全相同
把面板状态改成 2               H  D [D₂]    replace 改的是同一项
第一次后退                     H [D] D₂     看起来地址没有变
第二次后退                    [H] D  D₂
前进一次                       H [D] D₂
打开另一本书                   H  D [E]     原来的 D₂ 不再可前进到达
```

这就是“按两次才返回”和“明明长度没变，前进却坏了”的原因。最后一次 push 前后可都是三项。[history.length](https://developer.mozilla.org/en-US/docs/Web/API/History/length) 给的是数量，无法揭示当前游标，也没有为应用提供枚举整条传统 History 栈的接口。

在本轮 `browser-plain` 中，Chromium 调试协议读出的绝对索引依次为 `1,2,3,3,2,1,2,3,3`。最后的 3 是再按前进，已无下一项。索引 0 是实验标签的起始空页，不能拿 1 当成所有用户的首项。

**试着证明插件不占历史。** 先在主题打开 D，再退到 H。此时再进插件的两级页面，然后按浏览器前进。只有还能到 D，才过了这道测试。单看插件打开前后的地址栏会漏掉刚才的错误。

## 3. iframe 能否自动给插件另一条历史

上一组沙盒课程已经证明两个窗口可以有不同的 Array。现在创建一个同源 iframe，等它的第一份文档稳定后，**只调用子窗口的原生 history**。

```js
// 在本地 HTTP 夹具中执行，/blank 返回一份空 HTML。用模块脚本运行。
const frame = document.createElement('iframe')
await new Promise(resolve => {
  frame.onload = resolve
  frame.src = '/blank'
  document.body.appendChild(frame)
})
const child = frame.contentWindow
child.history.pushState({ panel: 1 }, '', '/inside')
console.log(location.pathname, child.location.pathname)
```

`browser-frame` 从宿主 `/v0.5/home` 开始。子页面从 `/blank` 变为 `/inside`，顶层地址没变。按一次浏览器后退，子页回 `/blank`，再前进又到 `/inside`。顶层索引是 `1 → 2 → 1 → 2`，父窗口这几步没有收到自己的 popstate。

浏览器要让一个后退按钮管理整张页面的历史，所以嵌套文档的导航也能参与顶层遍历。这个模型在 [HTML 的历史遍历算法](https://html.spec.whatwg.org/multipage/browsing-the-web.html#apply-the-history-step)中比数组复杂得多。课堂上把它简化成一条时间线，足以解释这次读数。**有独立的 JS 环境，仍需具体检查谁在写哪条历史、谁在接收事件。** MicroApp 的 iframe 又加了方法补丁，不能把原生 iframe 的读数直接套过去。

## 4. 把路由器拆成三个可以单独替换的部分

```mermaid
flowchart LR
  I["点击、代码请求或历史遍历"] --> A["导航适配器<br/>读位置、提交、监听"]
  A --> B["匹配器<br/>路径变成路由记录与参数"]
  B --> C["组件树<br/>显示作品和面板"]
  C --> I
  A --> D["主题使用浏览器历史"]
  A --> E["插件使用实例内存"]
```

以 `/v0.5/detail?id=7#p2` 为例，宿主先确定运行时挂载前缀 `/v0.5`。主题的适配器把余下部分交给路由器，匹配器按 `/detail` 选详情组件。组件读 `id=7` 加载作品。片段 `#p2` 可以表示定位点。**换成内存适配器后，匹配器仍会得到路径，组件也仍能读参数。** 所以一次有针对性的改造可以只换历史来源。

先做一个最小适配器。下面这两段和第 6 节的例子可以放入同一个新的页面脚本。只实现同源、绝对站内路径和同步通知，保留普通字符串，不实现重复导航判定、状态克隆、嵌套匹配或异步守卫。

```js
function memoryHistory56(first = '/') {
  let entries = [first]
  let i = 0
  const listeners = new Set()
  const read = () => entries[i]
  function emit(action) {
    for (const notify of [...listeners]) notify(read(), action)
  }
  return {
    read,
    push(path) {
      entries = entries.slice(0, i + 1)
      entries.push(path)
      i++
      emit('PUSH')
    },
    replace(path) {
      entries[i] = path
      emit('REPLACE')
    },
    go(delta) {
      const target = i + delta
      if (!Number.isInteger(delta) || !delta || target < 0 || target >= entries.length) return false
      i = target
      emit('POP')
      return true
    },
    listen(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    }
  }
}
const share = memoryHistory56()
const player = memoryHistory56('/queue')
share.push('/more')
share.push('/poster')
share.go(-1)
share.push('/copy')
console.log(share.go(1), share.read(), player.read()) // false /copy /queue
```

`entries` 放在工厂函数内，才有“一次挂载一份”。两个实例即使用同一个模块，也能各自返回。越界时明确返回 false，是否关闭面板交给界面决定。如果越界就顺手调一次 `window.history.back()`，刚才的隔离就消失了。

## 5. 给主题接上浏览器，并让刷新成立

下面的第二个适配器独占一条公开路径。为了不碰现成路由器，这段只在自己负责历史的教学页中运行。若主题已经使用 React Router 或 Vue Router，让它自己的 History 实现完成这些操作。

```js
function browserHistory56(base = '/v0.5') {
  const listeners = new Set()
  const belongs = p => p === base || p.startsWith(base + '/')
  function read() {
    if (!belongs(location.pathname)) return null
    return (location.pathname.slice(base.length) || '/') + location.search + location.hash
  }
  function emit(action) {
    for (const fn of [...listeners]) fn(read(), action)
  }
  function commit(path, replace) {
    if (!path.startsWith('/') || path.startsWith('//')) throw Error('只接受站内路径')
    const url = new URL(base + path, location.origin)
    if (url.origin !== location.origin || !belongs(url.pathname)) throw Error('越出主题路径')
    if (replace) history.replaceState(history.state, '', url)
    else history.pushState(null, '', url)
    emit(replace ? 'REPLACE' : 'PUSH')
  }
  const onPop = () => emit('POP')
  addEventListener('popstate', onPop)
  return {
    read,
    push: path => commit(path, false),
    replace: path => commit(path, true),
    go: delta => history.go(delta),
    listen(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    destroy() { removeEventListener('popstate', onPop); listeners.clear() }
  }
}
```

一个容易遗漏的细节是 `/v0.50` 并不属于 `/v0.5`，所以要按路径段判断前缀。教学页的 state 只归它自己。生产中不能把框架的 `key`、`position` 或整个旧条目原封不动扩散到新页，也不能丢掉需要保存的宿主状态。先规定谁有权写，再规定字段结构。

### 浏览器刷新时，哪一段程序先执行

1. 用户直接粘贴 `https://node.example/v0.5/detail?id=7#p2`。
2. 服务器收到 `GET /v0.5/detail?id=7`。片段没有随 HTTP 请求发出。
3. 对这个文档导航，服务端在原 URL 返回正确版本的宿主 HTML。若返回 404，页面路由器没有机会运行。若 302 到首页，原目标可能已经丢失。
4. 入口以正确的静态资源地址加载脚本。主题读取当前 URL 并移除一次部署前缀。没有旧 state 的冷打开也要能匹配详情。
5. 主题得到作品及定位点。授权和内容可用性是另一次判断，地址能匹配不代表能阅读。

同一个 `/v0.5` 可能恰好同时出现在这三处，请分别核对。

| 名称 | 负责的行为 | 写错之后 |
| --- | --- | --- |
| 构建工具的静态资源 base | JS、CSS、图片和动态分块从哪里取 | HTML 正常，分块 404 或返回 text/html |
| 宿主的文档回退规则 | 浏览器直达哪些路径时返回应用入口 | 客户端能点开，刷新 404 |
| 路由器的 basename / base | 从哪段路径开始匹配，以及生成链接时写回什么 | 应用启动就重定向首页，或下一次链接丢失版本 |

另见 [Vue Router 的 HTML5 模式与服务端示例](https://router.vuejs.org/guide/essentials/history-mode.html)。回退范围要避开资源、接口和真实的文件错误。

## 6. 把两个适配器接到同一段渲染逻辑

在上面两个函数所在页追加下面一段。从 `/v0.5/home` 启动，刷新也由同一份 HTML 承接。

```js
function display(label, adapter) {
  const line = document.body.appendChild(document.createElement('p'))
  const draw = (path, action) => {
    line.textContent = [label, action, path ?? '已离开挂载范围'].join(' · ')
  }
  const off = adapter.listen(draw)
  draw(adapter.read(), 'INIT')
  return () => { off(); line.remove() }
}
const theme = browserHistory56()
const stopTheme = display('主题', theme)
const stopShare = display('分享', share)
theme.push('/detail?id=7#p2')
share.push('/poster')
share.go(-1)  // 插件回 /copy，主题仍在作品 7
// 此时手动按浏览器后退，主题回 /home，插件仍在 /copy。
// 退出时执行 stopShare()、stopTheme()、theme.destroy()，并释放实例引用。
```

两个适配器发出的通知外形相似，时序却不同。内存版本在 `go` 返回前就改了本地游标。浏览器遍历是异步的，调用后立即读 location 可能仍是旧页。不要写成 `history.back(); paint()`。把读取和渲染放到对应回调中。

## 7. 怎样接回 Vue 和 React

- Vue Router 4 的 [createMemoryHistory](https://router.vuejs.org/api/functions/creatememoryhistory) 初始没有普通浏览器 URL 可用。每次插件挂载新建 history、router，明确第一次 push 到哪里。等待初始导航完成再报告就绪。命令走该 router，读取走 currentRoute。
- React Router 5 使用 [history 4 的浏览器实现](https://github.com/remix-run/history/blob/v4.10.1/modules/createBrowserHistory.js)时，Router 订阅 history 变化并由 React 提交视图。插件可以给同样的 Router 传独立的 createMemoryHistory。采用更新 API 的项目参见 [MemoryRouter](https://reactrouter.com/api/declarative-routers/MemoryRouter)，不要把两个主版本的示例混用。
- 现成主题中还可能直接读 location、用 a 标签、手写 popstate 计数或调用宿主 SDK。先用真实按钮检查这些入口。把 createWebHistory 换成内存只覆盖经过该路由器的操作。

## 8. 最后加导航守卫，为什么无法只靠一个回调

从列表点详情时，应用先知道意图，能先等授权或确认，再提交一次。用户按浏览器后退时，传统 popstate 到达时目标条目已经成为当前条目。阻止冒泡无法把浏览器游标挪回去。

```text
应用主动导航     点击 → 路由器确认 → 核对意图仍有效 → 提交地址 → 切换视图
浏览器历史遍历   游标改变 → 事件到达 → 匹配与确认 → 接受，或由掌握索引的路由器补偿
```

例如正在等待作品 7 的授权时，读者先去作品 8。记录实例代次和最后一次意图编号，7 的结果晚到时不得再提交地址。若已经离开整个文档，旧 Promise 也不能用来恢复新文档。需要跨页续办时，要让新实例能从公开目标与受控的续办信息重新开始。

**留给源码课的题。** 如果一个框架声称“支持路由隔离”，它是否同时给每个插件提供了局部地址、独立游标、独立状态和只通知自己的机制？用“写入一次、退后一次、刷新一次、换序挂载一次”来找证据。

[下一篇 · MicroApp 的五种路由模式](../../microapp/17-routing.md) · [接着读 qiankun 3 的调度](../../qiankun-v3/07-source/02-single-spa.md) · [双框架对照](../../framework-comparison/14-routing.md) · [复核浏览器实验](../../framework-comparison/15-routing-lab.md)

如果插件已经发布，无法换用内存路由，接着读[从零实现插件的 History 和 Location](virtual-history.md)。
