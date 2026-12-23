# A2 网页怎样变成可以装入和撤下的应用

[七篇目录](../README.md)　/　A 篇　微前端架构　/　4 节

把一本书的阅读页原封不动装进左右两栏。原项目在浏览器里一直正常，第二栏打开却替换了第一栏。先别动框架，看看网页启动时向浏览器借了哪些默认条件。

<a id="a2-1"></a>

## A2.1 从浏览器导航到宿主装载

先修　[A1.4 主应用、微应用与框架](01-micro-frontends.md#a1-4)

独立打开网页时，导航已经做了大量隐形工作。它取得地址，建立或切换文档，解析标签，发现脚本和样式，在关联的环境中执行代码。开发者常写下这样的启动逻辑。

```js
const root = document.querySelector('#reader')
root.textContent = '第七页'
window.addEventListener('resize', recalculate)
```

这段代码有三个假设。根在执行前已存在。整个文档里只有一个要找的根。当前页面结束时，这份监听也不再有用。把同样的 HTML 字符串放进另一个 div，以上条件都要重新审视。用 `innerHTML` 插入的脚本元素一般不会像导航解析到的脚本那样执行。即使另行执行，第二次全局查询仍可能返回第一栏。移除一栏也没有发生整页导航，窗口监听没有理由自动消失。

把原来一次完成的“打开”分成两步。先取得**可用的应用定义**，再给一次显示提供根和运行参数。加载失败时还没有界面，关闭界面后也可能保留定义。

<a id="a2-2"></a>

## A2.2 交付入口

先修　[A2.1 从浏览器导航到宿主装载](#a2-1)

宿主从一个稳定标识开始，必须找到首批字节，并知道何时能调用应用。

| 交付形式 | 一个具体输入 | 宿主要补的工作 |
| --- | --- | --- |
| HTML 入口 | `/v17/index.html` 引用带哈希的 JS 和 CSS | 还原相对地址、脚本顺序、导出识别和完成条件 |
| JS 模块入口 | `/v17/app.js` 导出工厂 | 约定导出名称，明确样式和根节点由谁提供 |
| 资源清单 | 包含版本、入口、静态 CSS、完整性信息的 JSON | 定义清单模式、版本兼容、错误处理和切换规则 |

先手算这个故障。书架文档地址为 `https://shop.example/shelf/`，请求 `/reader/current` 被重定向到 `/releases/17/index.html`。应用中存在 `src="./main.js"`。若把字符串直接搬过来，浏览器可能请求 `/shelf/main.js`，而在原页打开会请求 `/releases/17/main.js`。

```js
const url = new URL('./main.js', 'https://shop.example/releases/17/index.html')
console.log(url.pathname) // /releases/17/main.js
```

用最终响应 URL 建立基准，再处理原文的有效 `base`。嵌套引用还要换基准，例如外链 CSS 的背景图相对样式表自己解析。一次挂载固定入口对应的发布版本，否则懒加载可能把新代码接到旧接口上。

<a id="a2-3"></a>

## A2.3 生命周期契约

先修　[A2.2 交付入口](#a2-2)

把“看见脚本就执行”改成“宿主在适当时刻调用”。下面是教学协议，可以直接在浏览器空白页控制台执行。它选择一个实例同时最多服务一个挂载，关闭时显式断开业务行为。

```js
function createReader(initial) {
  let page = initial, button, emit, dead = false
  function paint() { button.textContent = '页码 ' + page }
  function next() { page++; paint(); emit(page) }
  function unmount() {
    if (!button) return
    button.removeEventListener('click', next)
    button.remove()
    button = emit = undefined
  }
  return {
    mount(root, notify) {
      if (dead || button) throw Error('实例不可挂载')
      button = document.createElement('button')
      emit = notify
      paint()
      button.addEventListener('click', next)
      root.append(button)
    },
    update(value) {
      if (!button) throw Error('尚未挂载')
      page = value
      paint()
    },
    unmount,
    dispose() { unmount(); dead = true }
  }
}
const left = document.createElement('section')
document.body.append(left)
const a = createReader(7)
a.mount(left, console.log)
left.firstChild.click()        // 8
a.unmount()
a.mount(left, console.log)
console.log(left.textContent) // 页码 8
a.dispose()
left.remove()
```

`createReader` 每调用一次才产生一份独立的 page。把 page 提到函数外面，创建第二份按钮也会共用页码。`mount` 每次取得新根，`unmount` 清掉这一次注册的东西，仍留下页码。`dispose` 宣布该实例的可用期结束。这里的初始化是同步的，实际项目可能还要等字典、用户偏好或运行时配置。宿主需要等待初始化的结果再允许挂载，且只为本实例做一次。

此例让调用方看懂契约，尚未处理 `append` 抛错后的恢复或异步重入。A3 将专门追究中途失败时谁来清理。

<a id="a2-4"></a>

## A2.4 应用间通信

先修　[A2.3 生命周期契约](#a2-3)

上例只给应用一个 `notify`。它能通知翻页，但拿不到整个宿主的实现。假设增加“跟随宿主夜间模式”，再补一个订阅接口。

```js
function makeModeSource() {
  const handlers = new Set()
  return {
    subscribe(fn) {
      handlers.add(fn)
      return () => handlers.delete(fn)
    },
    set(mode) { for (const fn of [...handlers]) fn(mode) }
  }
}
```

宿主保存 `set`，只向应用传 `subscribe`。应用每次挂载时订阅，退出时调用返回的停止函数。推演一下，如果先清空按钮、忘记退订，下一次切换主题会发生什么？宿主的集合仍能到达回调，回调又能到达已经失效的界面。这里的 `[...handlers]` 还意味着派发中途退订不一定能阻止本轮回调，涉及异步更新时要再校验当前挂载。

初始化数据可以传字符串或可克隆快照。传入对象会共享引用，应用改其内部字段可能立刻改变宿主。回调又是一种能发起动作的引用。约定消息格式、可执行动作与失效条件，远比把整个宿主对象塞进 props 容易检查。

### 本章验收

做三次故障注入，指出处理者。入口返回 404，在加载阶段失败，应保留旧视图或展示加载错误。入口执行完但没有导出约定的方法，在接口校验阶段失败，尚不能调用 mount。提供了正确方法却把第二栏的根传成第一栏，在容器分配阶段已经出错，给两个实例各配一套变量也无济于事。

最后将实验里的 `createReader(7)` 改成复用同一对象，连续调用两次 mount。第二次被拒绝，证明宿主还需要管理实例占用。

---

[← A1 什么是微前端](01-micro-frontends.md)　·　[七篇目录](../README.md)　·　[A3 同时运行多个应用需要哪些运行时模块 →](03-composition.md)
