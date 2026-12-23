# F6 qiankun 的文档视图到底改变了什么

[七篇目录](../README.md)　/　F 篇　qiankun 3 的设计与实现原理　/　4 节

在左右两栏各加载一次同名的 reader。左栏 A 能找到自己的阅读根，右栏 B 的页面也显示正常。但 B 点击批注时，内容跑进 A。换掉组件库仍然复现。先排除一个看似合理的推论，既然 `document.body` 已经是自己的栏，`document.querySelector` 就一定只查这一栏吗？

<a id="f6-1"></a>

## F6.1 文档读写

先修　[F3.2 资源顺序](03-html-entry.md#f3-2)　·　[E5.2 事件和弹层](../05-build/05-dom-and-css.md#e5-2)

先把“阅读根”和“弹出目标”分开。入口在每栏都创建一个带 data-book 的 div 和一个 aside。挂载时用传入的 container 找阅读根，同时让沙箱里的代码回答八个是非题。在宿主另外比较两份 document 的身份。

复现实验用 qiankun 3.1.0 的标准沙箱、Classic 入口，宿主提供 C13 的 `render.js`。在本地 HTTP 项目的页面依次放三个空 section，ID 为 left、right、third。宿主模块执行下面的代码。测试 fetch 返回固定入口与脚本，排除网络差异。Vue 和 React 在宿主加载，沙箱选择实际节点，再交给框架绘制。这样可以单独验证目标、点击与销毁，不能据此推断框架在子应用里自行加载时所有全局访问都一样。

<details>
<summary>展开完整双开实验，查看入口代码和宿主的测量位置</summary>

```js
import { render } from './render.js'
import { loadMicroApp } from 'qiankun'
const html = '<head></head><div data-book></div><aside></aside><script src="./ui.js" entry></script>'
const js = `
  let cleanup, head, firstDoc
  window.reader = {
    async bootstrap() {},
    async mount({ container, mode, page }) {
      head ??= document.head
      firstDoc ??= document
      const root = container.querySelector('[data-book]')
      const target = mode === 'local' ? document.body.querySelector('aside') : window.dock
      const node = document.createElement('i')
      cleanup = window.draw(root, target, page, document, [
        document.body === container,
        document.querySelector('body') === container,
        document.querySelector('[data-book]') === root,
        document.getElementById('left') === container,
        node.ownerDocument === document,
        document === firstDoc, document.head === head, head.isConnected
      ])
    },
    async unmount() { cleanup() }
  }
`
async function pair(kind) {
  const dock = document.querySelector('#third')
  const events = []
  const native = MutationObserver.prototype.observe
  const snap = () => events.push(['补丁',
    Object.hasOwn(document.querySelector('#left'), 'appendChild'),
    Object.hasOwn(document.querySelector('#right'), 'appendChild'),
    MutationObserver.prototype.observe !== native])
  let docA
  function draw(root, target, page, view, checks) {
    docA ??= view
    events.push(['文档', page, docA === view, root.ownerDocument === document])
    snap()
    const log = []
    const ctrl = new AbortController()
    const pane = root.parentElement
    pane.addEventListener('click', () => log.push('栏'), { signal: ctrl.signal })
    const dispose = render(kind, root, target, page, log)
    const b = target.querySelector('button')
    b.focus()
    b.click()
    events.push([page, checks.map(Number).join(''), log.join('/'),
      document.activeElement === b, pane.contains(b)])
    return () => {
      ctrl.abort()
      dispose()
      events.push(['卸载', page, b.isConnected])
    }
  }
  const open = (id, page, mode) => loadMicroApp({
    name: 'reader', entry: new URL('/' + kind + '/', location.href).href,
    container: document.getElementById(id), props: { page, mode }
  }, {
    sandbox: { globals: { draw, dock } },
    fetch: async u => new Response(String(u).endsWith('ui.js') ? js : html)
  })
  const a = open('left', 7, 'local')
  await a.mountPromise
  const b = open('right', 42, 'outside')
  await b.mountPromise
  await b.unmount()
  snap()
  await b.mount()
  await b.unmount()
  await a.unmount()
  snap()
  await b.unload()
  await a.unload()
  snap()
  return events
}
for (const kind of ['Vue', 'React']) console.log(kind, await pair(kind))
```

</details>

两套框架给出的八位记录相同，1 表示相等或条件为真。B 的重挂是对原来的句柄先 unmount 再 mount。

| 位 | 在微应用中判断 | A 首挂 | B 首挂 | B 重挂 |
| --- | --- | --- | --- | --- |
| 1 | document.body 是当前容器 | 1 | 1 | 1 |
| 2 | 查询 body 得到当前容器 | 1 | 1 | 1 |
| 3 | 查询 [data-book] 得到自己的阅读根 | 1 | 0 | 0 |
| 4 | 按 ID 找 left 得到当前容器 | 1 | 0 | 0 |
| 5 | 新节点的 ownerDocument 是此时看到的 document | 0 | 0 | 0 |
| 6 | document 仍是本实例第一次保存的对象 | 1 | 1 | 1 |
| 7 | head 仍是本实例第一次保存的节点 | 1 | 1 | 0 |
| 8 | 当初保存的 head 仍然连接 | 1 | 1 | 0 |

第 3 位可以做一个反证。把宿主里第三栏移到最前，再先给它放一个 data-book。普通查询将先遇到宿主的那个元素，连原来正确的 A 也会失手。第 4 位则刻意查询一个不属于 B 的 ID，可以再将判断改为 `document.getElementById('left') !== null` 确认它在 B 里也能找到。

宿主记录的“文档”一行表明 A、B 拿到不同的视图，真实根的 ownerDocument 都是宿主 document。`document.head` 指向栏内的 qiankun-head。`document.querySelector('head')` 也有相应处理。不宜把这两个特殊选择器的行为推及所有查询。

<a id="f6-2"></a>

## F6.2 动态插入

先修　[F6.1 文档读写](#f6-1)

再做一次不依赖框架的插入。将下列代码放在 B 的 mount 中，观察实际父节点和片段。

```js
const fragment = document.createDocumentFragment()
const style = document.createElement('style')
const mark = document.createElement('i')
fragment.append(style, mark)
document.head.appendChild(fragment)
console.log(fragment.childNodes.length, style.parentNode === document.head,
  mark.parentNode === document.head)
document.body.insertBefore(mark, null)
console.log(mark.parentNode === container)
document.head.removeChild(style)
```

在连接状态下应先看到 `0 true true`，再看到 true。两种节点最后都到了指定位置，但空 style 后续可能被转换和重挂，普通 i 不需要这种能力。脚本要考虑下载和执行，link 要根据 rel 判断是样式、预加载提示还是其他链接。片段需要保留子节点次序，已经处理过的入口资源还应避免二次执行。

把 mark 改成真正的 style，再从 A 的 head 移到 B，后续写入的规则归谁，需要看最后经过哪个挂载点，不能单看最初创建时的 document。G9 将用不同名的两栏做这次对照。

<a id="f6-3"></a>

## F6.3 共享补丁

先修　[F6.2 动态插入](#f6-2)

在每次挂载和退出时，snap 记录 A、B 容器是否有自己的 appendChild，以及浏览器的 observe 方法是否与启动前不同。Chrome 159 实测如下。

```text
阶段          A 自有方法   B 自有方法   observe 已改变
A 挂好            是           否           是
B 挂好            是           是           是
B 退出            是           否           是
A、B 都退出       否           否           否
```

容器上的方法可以跟着每栏独立撤回。共享的原型方法必须等最后一位使用者退出。可以用引用计数表达这种约束。观察器兼容处理解决的是浏览器是否接受传入的文档对象。已经订阅真实文档的观察器有自己的生命周期，撤回 prototype 上的函数不会让浏览器逐个调用 disconnect。

可以在 draw 的开头插入一组验证。让 B 订阅自己手中的文档，紧接着在书架托盘中添加一个 b。动作用宿主函数完成，订阅目标由 B 传入。用 takeRecords 同步取走这次变更，避免与随后渲染按钮产生的变更混在一起。

```js
if (page === 42) {
  const observer = new MutationObserver(() => {})
  observer.observe(view, { childList: true, subtree: true })
  const hostMark = dock.appendChild(document.createElement('b'))
  events.push(['观察', view.querySelector('[data-book]').closest('section').id,
    view.getElementById('left')?.id,
    observer.takeRecords().some(record => record.target === dock)])
  observer.disconnect()
  hostMark.remove()
}
```

B 首挂和重挂得到的都是 `观察、left、left、true`。前两个 left 补足了八位表中的反向判断。B 的普通查询和按 ID 查询确实能取到 A 中或 A 自身的元素。最后一个 true 更容易被忽略，观察目标即使写成视图，也会收到第三个容器的变更。若产品只需要观察 B 内的批注数量，用 B 的实际阅读根作为目标，更容易限制范围。

<a id="f6-4"></a>

## F6.4 浮层实测

先修　[F6.3 共享补丁](#f6-3)　·　[C13.3 弹层](../03-browser/13-vue-react.md#c13-3)

第一轮 A 使用栏内的 aside，B 刻意使用书架提供的第三个托盘。按钮在点击前主动 focus。以下每个“栏”都是宿主在对应 section 装的原生冒泡监听。

| 目标 | Vue Teleport | React Portal | 所在栏包含按钮 | 聚焦成功 |
| --- | --- | --- | --- | --- |
| A 内部 | 按钮/栏 | 按钮/组件/栏 | 是 | 是 |
| B 外部 | 按钮 | 按钮/组件 | 否 | 是 |
| B 外部重挂 | 按钮 | 按钮/组件 | 否 | 是 |

B 走外部托盘时，原生事件不会经过 B。React 保留了组件父子关系，所以仍有“组件”。每次卸载主动调用框架的清理函数，返回的按钮连接状态均为 false。若仅清空 B，外部托盘并不在清空范围内。

最后再读第 6 至 8 位。B 重挂时 document 仍能解析当前的 head，旧引用已经断开。将这个 head 保存在模块顶层的样式库，第二次写入就可能用错目标。要重取挂载点，或明确通知库切换目标。

### 本章验收

在 A、B 两个挂载点记录每种查询和写入实际到达的节点，区分不同代理和同一底层文档。

A 首挂为 `11110111`，B 首挂为 `11000111`，B 重挂为 `11000100`。修正串栏先把查找起点换成当前 container，随后按产品需要选择栏内或外部托盘。若点击日志里没有“栏”，应先看按钮的实际祖先，再决定是否确实缺少事件监听。

---

[← F5 qiankun 如何保留原生模块又分开应用状态](05-esm.md)　·　[七篇目录](../README.md)　·　[F7 qiankun 的样式隔离能约束哪些规则 →](07-css.md)
