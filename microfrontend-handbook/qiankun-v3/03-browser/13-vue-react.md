# C13 Vue 和 React 如何使用浏览器提供的能力

[七篇目录](../README.md)　/　C 篇　浏览器和前端基础　/　4 节

让两个框架各画一张 A 栏的批注卡。卡片的标题在阅读器中，真正的按钮却放在旁边一个单独的托盘中。我们同时给标题所在的 article、按钮和托盘登记点击处理。看上去一样的组件结构，为什么一边会调用 article 回调，另一边却不会？

<a id="c13-1"></a>

## C13.1 创建与销毁根

先修　[C8.3 写入与迁移](08-dom-tree.md#c8-3)　·　[C9.4 移出容器的交互](09-events-and-focus.md#c9-4)

先从浏览器能理解的动作往回推。它接收的是 createElement、插入、文本修改、监听登记。框架需要保留一份自己的组件和渲染记录，把下一次状态变化翻译成这些动作。

Vue 3 的 `createApp` 先创建应用上下文。`mount(root)` 把根组件与实际容器关联起来，渲染器依次建立组件实例、计算虚拟节点并调用宿主操作创建和插入元素。初次同步渲染后就可以找到普通按钮。响应式更新常常合并到后面的刷新中，修改了页码并不保证紧接着读 DOM 就得到 8，等待刷新可用 `nextTick`。

React 的 `createRoot(root)` 先让 React 管理容器。`root.render(tree)` 提交渲染请求。渲染阶段计算需要的结果，提交阶段才把变化落实到真实 DOM。渲染阶段可能重做，不能在组件函数每次运行时都向全局装一份监听。下面为了在同一段实验中立即触发一次点击，明确用 flushSync 包住初次提交。

两者取得文档的时刻也值得区分。Vue 的浏览器运行时会在模块初始化时保存可用的 document，具体节点操作随后使用。React DOM 的许多创建操作可以从根容器的 ownerDocument 取文档。若库在宿主预先求值，之后才把组件放进 A，库缓存的对象未必等于 A 此时看到的 document。跨文档移动还可能使最终节点的所属文档发生改变。要同时看初始化时机和最终位置。

<a id="c13-2"></a>

## C13.2 事件实现

先修　[C13.1 创建与销毁根](#c13-1)

让 A 翻到第 8 页时，按钮需要新的删除函数。Vue 的常见元素事件会在元素上保存一个稳定入口。第一次给按钮绑定的是入口本身，以后只要更新内部指向的函数即可。可以先用浏览器复现这个思路。

```js
{
  const b = document.createElement('button')
  const seen = []
  function invoke(event) { invoke.current(event) }
  invoke.current = () => seen.push(7)
  b.addEventListener('click', invoke)
  b.click()
  invoke.current = () => seen.push(8)
  b.click()
  b.removeEventListener('click', invoke)
  b.click()
  console.log(seen) // [7, 8]
}
```

实际还要处理选项、回调数组和派发过程中才挂上的函数。组件自己 emit 一个事件又属于组件间通信，不会因此创建一个真实按钮点击。

现代 React DOM 的许多事件在根容器上委托接收。原生事件到达容器后，框架从目标 DOM 找到对应的组件记录，取得已提交的属性，沿组件关系收集要调用的回调，再分发合成事件。更新属性就能替换下一次要调用的函数。两个并排的 root 有各自管理的树，不能把整个页面都视作同一条组件传播路线。对于渲染到另一个位置的 Portal，目标容器也是原生事件入口之一。

<a id="c13-3"></a>

## C13.3 弹层

先修　[C13.2 事件实现](#c13-2)　·　[C11.3 布局和绘制](11-css-layout-and-runtime.md#c11-3)

把第一段保存成测试项目的 `render.js`，末尾导出 render。例子使用 Vue 3 和 React 19，不需要 JSX。下面的 log 由调用者传入。

```js
import { createApp, h, Teleport } from 'vue'
import { createElement as el } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal, flushSync } from 'react-dom'

function render(kind, root, target, page, log) {
  const fire = value => () => log.push(value)
  const label = '批注 ' + page
  if (kind === 'Vue') {
    const app = createApp({
      render: () => h('article', { onClick: fire('组件') }, [
        h(Teleport, { to: target }, [
          h('button', { onClick: fire('按钮') }, label)
        ])
      ])
    })
    app.mount(root)
    return () => app.unmount()
  }
  const app = createRoot(root)
  const button = el('button', { onClick: fire('按钮') }, label)
  flushSync(() => app.render(
    el('article', { onClick: fire('组件') }, createPortal(button, target))
  ))
  return () => app.unmount()
}

export { render }
```

在空页面的入口模块调用。先登记托盘监听是为了固定同一节点上两个冒泡监听的先后次序。

```js
import { render } from './render.js'
for (const kind of ['Vue','React']) {
  const root = document.createElement('div')
  const tray = document.createElement('aside')
  document.body.append(root, tray)
  const log = []
  root.addEventListener('click', () => log.push('根'))
  tray.addEventListener('click', () => log.push('托盘'))
  const dispose = render(kind, root, tray, 7, log)
  tray.querySelector('button').click()
  console.log(kind, log.join('/'))
  dispose()
  console.log(tray.childElementCount)
  root.remove()
  tray.remove()
}
```

```text
组件关系         阅读器 → article → Teleport 或 Portal → 按钮
真实 DOM         body ┬ root → article
                      └ tray → 按钮
原生冒泡         按钮 → tray → body → html → document → window
```

Vue 3.5.40 的点击记录为 `按钮/托盘`。按钮的元素监听直接响应，真实的 article 不在路径中。React DOM 19.2.7 的记录为 `托盘/按钮/组件`。托盘先前登记的原生监听先响应，随后 React 从该容器收到事件，沿组件关系调用两个函数。两边都没有“根”这一项。把托盘监听放到 render 之后，注册次序改变，React 那一行也可能改序。

样式继承按按钮的实际位置计算。传给组件的页码可以来自 A，字体和变量却来自 tray。若目标位于另一个可访问的文档，再核对 `button.ownerDocument`、该文档的样式表及 activeElement。主文档的键盘委托不会自动覆盖它。

用相反的变体再验一次。让目标等于原来的 article 的一个真实后代，或直接去掉 Teleport 和 Portal，把按钮留在 article 内。此时 Vue 的 article 会进入原生路径，也能出现“组件”。因此判断一段日志的第一步是把两个真实的父节点链画出来。看到“组件”两个字，还不能确定它究竟是一个原生监听调用，还是框架根据组件树重新分发的结果。

<a id="c13-4"></a>

## C13.4 组件生命周期

先修　[C13.3 弹层](#c13-3)　·　[C4.4 引用为什么还活着](04-execution-and-tasks.md#c4-4)

这次两个 dispose 都让托盘剩余元素数变成 0。框架仍持有外部子树的记录，所以正常卸载能清除它。仅删 root 的 HTML 没有通知组件系统执行这套过程。

再区分三种计数。加载一个模块一次，可以在 A、B 分别创建两个根，任一根又可以多次创建或替换子组件。A 的某个列表被 Vue KeepAlive 暂存时，停用不等于实例卸载。需要暂停的订阅在 deactivated 处理，activated 时恢复，最终销毁时仍要清理。React effect 在依赖变化时先清理上一次，再执行新 setup，退出时还要清理。开发期 Strict Mode 在相应配置下会额外演练 setup、cleanup 和再次 setup，这不足以说明应用入口被下载了两次。

### 本章验收

用一张图叠加组件树、真实 DOM 树和事件路径，解释两个框架的弹层及退出差异。

图中的真实祖先没有 article，所以 Vue 的元素监听无法靠原生冒泡到达它。React 的 Portal 保留组件父级，能通过合成事件触发该回调。两个框架都应通过各自的根卸载，随后查托盘子节点数、独立登记的全局监听和焦点。不要把托盘清空当成全局订阅已注销的证明。

---

[← C12 哪些操作由浏览器替页面执行](12-navigation-and-io.md)　·　[七篇目录](../README.md)　·　[C14 构建器和前端路由器改变了什么 →](14-bundlers-and-routers.md)
