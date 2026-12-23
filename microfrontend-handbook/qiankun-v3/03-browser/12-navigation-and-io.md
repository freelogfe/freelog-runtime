# C12 哪些操作由浏览器替页面执行

[七篇目录](../README.md)　/　C 篇　浏览器和前端基础　/　4 节

点击“下一页”，阅读器已经显示第 8 页，浏览器地址仍是第 7 页。或者地址已经变了，页面还在等数据。这两类故障看似相反，根由相似。URL、浏览器历史、组件提交、服务端认可的身份分属不同过程。先拆开浏览器实际做的工作。

<a id="c12-1"></a>

## C12.1 导航和历史

先修　[C1.3 来源和权限](01-browsing-context.md#c1-3)　·　[C9.1 派发路径](09-events-and-focus.md#c9-1)

在本地 HTTP 测试页执行下例。它会改变测试标签页的会话历史。不要在工作页面运行。点后退前先预测日志。

```js
window.addEventListener('popstate', e =>
  console.log('pop', location.hash, e.state))
window.addEventListener('hashchange', e =>
  console.log('hash', new URL(e.newURL).hash))
history.replaceState({ page: 7 }, '', '#p7')
history.pushState({ page: 8 }, '', '#p8')
history.replaceState({ page: 9 }, '', '#p9')
console.log('now', location.hash, history.state)
```

replace 修改当前记录，push 在当前位置后创建记录并丢弃原先的前进分支。最后当前项是 p9，前一项是 p7。三个方法调用期间既没有因为 pushState 自动派发 popstate，也没有因为它的 URL 含片段就触发 hashchange。现在手动返回，浏览器遍历到 p7，才会在相应条件下派发 popstate 和片段变化通知。

```text
替换后     [7*]
推入后     [7] [8*]
再替换     [7] [9*]
后退后     [7*] [9]
新开第十页 [7] [10*]    9 的前进分支消失
```

遍历可以异步完成，不能在 history.back() 的下一行读取最终位置。history.length 也无法告诉你当前指针。一次替换不会消除先前错误增加的历史项。history.state 中的普通数据按存储规则序列化，不能塞入回调或 DOM 节点来指挥浏览器。

同文档导航可以保留现有实例。刷新、打开另一份文档或跨文档遍历还牵涉服务器能否处理真实路径。后退有机会从页面缓存恢复，pageshow 的 persisted 是排查线索。不要一律假定会重新执行启动脚本。

<a id="c12-2"></a>

## C12.2 浏览器默认动作

先修　[C12.1 导航和历史](#c12-1)

点击链接时有两层行为。先派发可以被程序观察和处理的事件，再由浏览器按链接、目标窗口、手势和默认动作决定是否导航。拦截某个路由器的 push 调用，覆盖不到用户直接提交表单、键盘激活链接或从历史菜单返回。

| 输入 | 首先确认 | 常见错误 |
| --- | --- | --- |
| 普通站内链接 | 是否主键、无修饰、同窗口、允许被接管 | 抢走 Ctrl 点击或下载 |
| 表单 | 校验、action、method、提交按钮、数据 | 把 POST 当作只更新 URL |
| 刷新与外部地址 | 是否仍在当前文档内，能否重建状态 | 依赖只存在于内存的回调 |
| 移动端返回手势 | 是否已经遍历、是否允许取消 | 在事实发生后无限 push 回去 |

Navigation API 给参与导航的代码提供 navigate 事件。canIntercept 判断能否转成应用处理的导航，cancelable 判断此时能否取消。允许拦截也未必可以阻止提交。提交前准备和提交后处理要分开，D10 会用两个慢请求画时序。浏览器规则可查 [HTML 导航与历史](https://html.spec.whatwg.org/multipage/nav-history-apis.html)。

<a id="c12-3"></a>

## C12.3 网络与并发

先修　[C12.2 浏览器默认动作](#c12-2)　·　[C4.4 引用为什么还活着](04-execution-and-tasks.md#c4-4)　·　[B5.2 网络与后台执行](../02-isolation/05-resources-and-trust.md#b5-2)

点击跳页时，网络本身也有多个完成点。fetch 返回的 Promise 成功可以只说明已经取得响应，404 也能走这个分支。再读 body 仍可能失败。若读取结束后又做异步解码，结果回来时用户可能早已翻页。

```js
function makeLoader(display) {
  let current
  async function open(url) {
    current?.abort()
    const mine = current = new AbortController()
    try {
      const response = await fetch(url, { signal: mine.signal })
      if (!response.ok) throw Error('HTTP ' + response.status)
      const data = await response.json()
      if (current === mine && !mine.signal.aborted) display(data)
    } catch (error) {
      if (current === mine && !mine.signal.aborted) throw error
    }
  }
  return { open, close() { current?.abort(); current = undefined } }
}
```

A 的 open(7) 发出，随后 open(8) 取消前一次。即使某一层自带缓存、忽略 signal，最后一次比较仍阻止旧任务提交。请再试着把比较提前到 await response.json() 之前，你会重新打开一个允许迟到提交的时间窗口。调用者还要为有效任务的异常提供界面反馈。

连接和 Worker 有各自的停止动作。关闭连接不代表业务重连已关，终止 Worker 不代表宿主已经收到的结果消息一定不会处理。消费端仍需知道哪次操作有效。

<a id="c12-4"></a>

## C12.4 持久状态

先修　[C12.3 网络与并发](#c12-3)　·　[B5.3 地址和存储](../02-isolation/05-resources-and-trust.md#b5-3)

同一份阅读进度可以出现在四个位置。各位置在刷新、重挂和账号切换后的命运不同。

| 状态 | 关联范围 | 换账号时复核 |
| --- | --- | --- |
| 模块中的变量 | 那一份已求值的模块记录 | 重挂若复用模块，旧对象是否仍在 |
| sessionStorage | 来源与顶层浏览环境等条件 | 同一标签页重新登录不自动清空 |
| localStorage、IndexedDB、Cache Storage | 存储键、来源和浏览器分区策略 | 用户、版本、授权信息是否包含在键与校验中 |
| Cookie 与服务端会话 | 域、路径、站点、请求凭据和服务端判断 | 前端显示状态与服务端结果是否一致 |

例如 H 调起统一登录，用户在另一窗口完成验证。H 恢复可见只是重新核对会话的时机。是否登录、能否访问一本书、旧批注能否交给新会话，仍需分别确认。若整页回跳，回调本身不能随 URL 回来，能恢复的是可重建的业务意图。签约等有实际后果的动作还要验证是否已经完成。

### 本章验收

给一个“后退时把未保存的批注留在当前页”需求，分别写下 URL、历史指针、组件内容和服务端保存结果。能在提交前拒绝就保持四者不动。若已经收到遍历后的通知，要说明如何恢复且不新增重复历史。只说“守卫返回 false”还缺少它发生在哪个阶段，以及路由器如何处理已经提交的浏览器动作。

---

[← C11 样式为什么晚到、错位或在重挂后消失](11-css-layout-and-runtime.md)　·　[七篇目录](../README.md)　·　[C13 Vue 和 React 如何使用浏览器提供的能力 →](13-vue-react.md)
