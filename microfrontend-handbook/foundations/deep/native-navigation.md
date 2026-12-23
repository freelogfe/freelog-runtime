# 从一个普通链接开始，谁有权决定插件的下一页

[前一课 · 原生模块和窗口引用](native-esm.md) · [MicroApp 的真实导航](../../microapp/20-native-navigation.md) · [原生导航边界](../../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3) · [架构对照](../../framework-comparison/20-native-navigation.md) · [实验室](../../framework-comparison/21-native-navigation-lab.md)

你已经给插件做了一套局部 History。按钮执行 `router.push('/detail')` 能正常切换视图。产品把按钮改成普通的 `<a href="/detail">详情</a>`，用户点完之后却发现浏览器退了两次才回到作品列表。为什么同样是去详情，之前写的几百行历史隔离代码一行也没执行？

这一课先把微前端拿掉。在浏览器里拆开四个问题。**谁发起导航，哪个文档接收，浏览器是否会提交条目，谁负责把新页面画出来。**

## 1. 先在普通页面上做一次实验

把下面的 HTML 通过本地 HTTP 服务打开。使用同一个源上的普通 HTML 路径，例如 `/index.html`。本例不依赖另一个页面。下拉框和输出都在页面里，刷新一次再比较另一种模式。

```html
<!doctype html>
<meta charset="utf-8">
<title>一次跳转的三个处理阶段</title>
<select id="mode">
  <option value="stop">取消原导航</option>
  <option value="take">接管原导航</option>
</select>
<a id="link" href="?book=59">打开作品</a>
<pre id="out"></pre>
<script type="module">
const out = document.querySelector('#out')
const mode = document.querySelector('#mode')
const log = (...v) => { out.textContent += JSON.stringify(v) + '\n' }
if (!window.navigation) {
  log('此环境没有 Navigation API')
  document.querySelector('#link').addEventListener('click', e => e.preventDefault())
} else {
  const n = window.navigation
  const read = () => [location.search, n.currentEntry?.index, history.length]
  log('起点', ...read())
  n.addEventListener('currententrychange', () => log('当前项改变', ...read()))
  n.addEventListener('navigate', e => {
    log('收到意图', e.navigationType, e.cancelable, e.canIntercept, ...read())
    if (e.sourceElement?.id !== 'link') return
    if (mode.value === 'stop' && e.cancelable) {
      e.preventDefault()
      log('取消', ...read())
    } else if (mode.value === 'take' && e.canIntercept) {
      e.intercept({ handler() { log('开始处理内容', ...read()) } })
    }
  })
}
</script>
```

第一种模式中，链接默认导航已经开始，事件给了页面一次取消机会，URL 和当前项不动。第二种模式中，浏览器继续管理这次导航，原文档可以留下来，由页面提供内容。观察 handler 里的地址和当前项编号。它们在这个处理函数开始前就可能已经改变。

把实验扩展成两张纸。第一张记录浏览器认为已经到达的地址，第二张记录你自己的组件认为正在展示的页面。只写一个空 handler，第一张纸上已有 book=59，第二张纸还没动。**文档没有重载，浏览器照样可以新增历史条目。**

## 2. 浏览器怎样从一次点击走到下一个页面

```mermaid
flowchart TB
  A["用户点链接或脚本请求导航"] --> B{"有 DOM 默认动作吗"}
  B -->|有| C["点击、校验、提交等步骤"]
  B -->|没有| D["确定目标窗口、URL 与历史处理方式"]
  C -->|应用已 preventDefault| Z["结束原默认动作，观察应用后续请求"]
  C -->|允许默认动作| D
  D --> E{"目标当前窗口收到 navigate 吗"}
  E -->|没有| F["继续浏览器自己的导航算法"]
  E -->|收到| G{"运行时如何处理"}
  G -->|取消成功| H["原导航终止，可另行发起局部动作"]
  G -->|普通 intercept| I["可选提交前阶段，通过后提交同文档导航"]
  G -->|放行| F
  I --> J["handler 更新内容或报告失败"]
  F --> K["刷新、遍历、片段处理或新文档加载"]
```

图里特意留了「没有收到」这条路。监听页面里的 navigate 不是订阅整个浏览器。普通跨文档导航要看目标浏览上下文的当前文档、发起文档与它的同源关系、导航来源和 URL 类型。初始 about:blank、非活动文档、不透明源、浏览器界面操作都有额外规则。参看 [HTML 导航算法](https://html.spec.whatwg.org/multipage/browsing-the-web.html#navigate)和[禁用导航条目及事件的条件](https://html.spec.whatwg.org/multipage/nav-history-apis.html#has-entries-and-events-disabled)。

### 把下面五种“打开作品”分开

| 发起方式 | 最早能观察什么 | 哪种拦截容易遗漏 |
| --- | --- | --- |
| 用户点真实 a | click 传播，默认动作才会选择目标 | 只改写 history 方法 |
| 组件链接先取消 click，再调用 router.push | click 最终是否被取消，路由器自己后续的提交 | 运行时在捕获阶段就另推一次，造成重复 |
| 脚本设置 location.href 或调用 assign | 当前或目标文档的导航过程 | 只监听点击与提交 |
| 脚本调用 pushState 或 replaceState | History 方法本身，还可能同步触发 navigate | 把运行时镜像写入当作新业务请求 |
| 浏览器工具栏、鼠标侧键或系统侧滑 | 平台决定的历史遍历，可能出现 navigate，之后才有 POP 等信号 | 认为一定会先有一次可取消的 click |

普通链接有 target、base、修饰键、新标签、下载、锚点和无障碍键盘触发等行为。链接由插件的函数创建，不足以证明它会在插件的子窗口中导航。先查浏览器实际采用的 Document 和目标，再看沙盒返回给业务代码的对象。框架可能改写了部分属性读取结果。

## 3. 三个容易混淆的权限

收到一个事件时，先读目标及三个不同的问题。

| 问题 | 对应信号 | 可以采取的动作 |
| --- | --- | --- |
| 原始请求还有机会停下吗 | `event.cancelable` | 在事件派发期间同步调用 preventDefault，核对 defaultPrevented |
| 当前文档能接管并完成这次导航吗 | `event.canIntercept` | 真实、仍在派发且未取消的事件才考虑 intercept，还需满足具体选项限制 |
| 原请求是否已经属于同文档导航 | `event.destination.sameDocument` | 解释最初的请求，不代表最终会不会留下这个文档 |

**跨源目的地可以出现 cancelable 为 true 而 canIntercept 为 false。** 在当前子窗口点击去另一个端口的链接时，可以有机会阻止离开，却不能把当前文档的地址直接改成那个源。反方向也可能出现。子窗口发生同文档 traverse 时可以出现 canIntercept 为 true，但不能取消那次历史遍历。

`hashChange` 区分原生片段导航与 History API 写入恰好带片段的 URL。`sourceElement` 可以帮助定位链接、提交按钮或表单，脚本导航经常没有元素。它不能证明调用者是哪个插件。`userInitiated` 表示浏览器给出的参与信息，不能用来判断设备类型、是哪种手势或有无取消资格。

判断条件见 [NavigateEvent 定义](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-navigate-event)和[事件初始化算法](https://html.spec.whatwg.org/multipage/nav-history-apis.html#inner-navigate-event-firing-algorithm)。

### 取消、接管与异步守卫的时间差

```text
取消并另行导航    收到事件 → 同步取消 → 应用路由守卫 → 允许才写入私有栈
普通接管          收到事件 → intercept → 提交地址或条目 → handler → 成功或失败
支持提交前处理    收到事件 → intercept → precommitHandler → 成功后提交 → handler
```

先 await 用户点确认再对旧事件调用 preventDefault，通常已经错过派发期。可选的 precommitHandler 需要浏览器实现、事件可拦截且可取消。即使该回调可用，允许原来的 push 提交仍会让它进入浏览器历史。仅仅检测 `typeof e.intercept === 'function'` 不能证明提交前回调一定执行。要用可观测的行为测试核对。另见 [intercept 选项](https://developer.mozilla.org/en-US/docs/Web/API/NavigateEvent/intercept)与[提交步骤](https://html.spec.whatwg.org/multipage/nav-history-apis.html#commit-a-navigate-event)。

对于 `navigation.navigate()`，调用方还拿到 committed 与 finished 两个 Promise。原导航被同步取消后，运行时经路由器另开的私有导航即便成功，也不会使原 Promise 自动成功。有人可能依赖原来的拒绝、错误事件或 AbortSignal。若再把这些对象改成假成功，就改变了程序可观察的语义。

### 提交前可以把 push 改成 replace 吗

可以在具备相应实现、事件可取消又可接管的条件下尝试。在 precommitHandler 中调用 [controller.redirect](https://html.spec.whatwg.org/multipage/nav-history-apis.html#dom-navigationprecommitcontroller-redirect)，目标仍为当前请求的 URL，选项传入 `{ history: 'replace' }`。它保留了浏览器对这次导航的管理，也改变了即将提交的条目类型。只在 push 和 replace 之间适用，不能拿来把系统返回改成插件里的 push。

想一想，如果组件根据自己的路由状态渲染，浏览器替换地址之后谁负责通知它？若先调用路由器，路由器自己写入 replaceState 会不会打断当前导航？看完 [两种提交顺序的对照](../../framework-comparison/20-native-navigation.md)再核对[五个项目的补充实验](../../framework-comparison/21-native-navigation-lab.md)。

## 4. 表单比链接多出一笔不能随意复制的操作

先手推下面这张表单。实验使用回环站接收固定数据。

```html
<form id="search" method="get" action="/detail?old=1">
  <input type="hidden" name="q" value="A B">
  <input type="hidden" name="q" value="二">
  <input required value="ok">
  <button name="send" value="go">查询</button>
  <button name="send" value="save" formmethod="post" formaction="/submit">提交</button>
</form>
```

1. 表单有默认 method 和 action，按钮可覆盖它们，连 target 和编码类型都可以变。先找实际 submitter。
2. 点击查询，正常 GET 的目标查询包含两个同名 q 和被按下的 send。不要手写 `Object.fromEntries` 再重建 URL，它会丢失重复键。使用浏览器计算出的目标。
3. 点击提交，按钮指定 POST。需要检查服务器实际收到的 method、编码、字段和次数。看到新页面不代表写入成功，地址没变也不代表没有提交。
4. `requestSubmit(button)` 走表单校验、submit 及按钮语义。`form.submit()` 直接提交，绕过交互式校验和 submit 事件，也没有那个被点击的按钮。用一个 submit 监听器覆盖不了所有入口。
5. 把 required 字段清空再 requestSubmit。若浏览器已在校验阶段阻止提交，不能把无网络请求记作运行时拦截成功。

[HTML 的表单提交算法](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#form-submission-algorithm)和 [submit() 与 requestSubmit() 的区别](https://developer.mozilla.org/en-US/docs/Web/API/HTMLFormElement/submit)给出了这条顺序。按 [NavigateEvent.formData 的定义](https://developer.mozilla.org/en-US/docs/Web/API/NavigateEvent/formData)，该属性用于 POST 表单数据。实际引擎还需核对按钮覆盖行为。不要用 formData 的真值作为唯一方法识别依据，也不要只看表单的默认 method。

### 为什么不能统一改成 fetch

原生表单导航还决定谁是目标文档，如何处理重定向、文件、凭据、内容类型和响应文档。fetch 拿到响应后不会自然生成那个文档。若原提交已经发出，再由运行时补交一次，更会产生重复写入。

对能明确声明为插件内搜索的 GET，可以讨论送交原路由器。对不能确认的请求要单独分流。把 POST 发到另一个窗口虽然可能保住公共历史，表单结果也去了另一个窗口。只有产品明确需要这种交互时才成立。涉及登录、签约与购买时，保留原有业务流程和服务端幂等约束，不用这些教学实验替代真实交易验收。

## 5. 刷新和离开页面分别销毁什么

同一个「刷新」按钮可能做完全不同的事。

| 入口 | 要检查的对象 |
| --- | --- |
| 子窗口 location.reload() | 当前子文档是否重新请求，模块是否重新求值，插件的实例编号是否变化 |
| history.go(0) | 当前调用到的是框架包装、虚拟接口还是原生历史。包装层可以选择不处理 |
| navigation.reload() | 原导航是否完成、被取消或由当前文档接管 |
| 浏览器刷新当前标签 | 页面及插件是否重建，公开 URL 能否冷启动，服务端能否返回正确入口 |
| location.replace(url) | 一次替换导航，可能创建完全不同的文档。它不会自动保留旧应用的内存栈 |

[HTML 的 reload 算法](https://html.spec.whatwg.org/multipage/browsing-the-web.html#reload)区分浏览器界面和脚本来源。即使拦到了脚本刷新，阻止它也不是完成刷新。要实测网络请求、模块初始化和画面。局部栈如果只在被销毁的 JS 堆中，自然不能承诺重建后仍保留。若要恢复，必须选择快照范围、实例键、版本和账户归属，重新校验资源授权。不要把表单正文、凭据或支付请求当作可以自动重放的导航状态。

## 6. 最后才讨论系统返回

先画两条历史。不要提前让插件调用真实的 back。

```text
公共历史      书架 S  ←  [首页 H]  →  作品 D
插件局部栈    列表 L  ←  [详情 P]
```

用户按插件里的返回按钮，目标是 L。用户按浏览器后退，浏览器可见的上一个位置是 S。想让系统返回优先消耗 P，需要宿主在能识别且能取消的公共遍历上实施额外策略。插件自己的栈没有权力让浏览器自动选择 L。

根据 [HTML 的遍历取消条件](https://html.spec.whatwg.org/multipage/nav-history-apis.html#inner-navigate-event-firing-algorithm)，traverse 的取消需要满足以下条件。

1. 目标导航上下文在顶层。
2. 目标是同一份文档中的历史条目。
3. 如果操作来自浏览器界面，还需要具备相应的[历史操作激活状态](https://html.spec.whatwg.org/multipage/interaction.html#history-action-activation)。取消会消耗这一资格。`navigator.userActivation.isActive` 不能直接替代它。

子窗口中的同文档遍历不能靠自己反复 preventDefault 拦下。跨文档遍历也不应假设能由当前页面接管。`navigation.entries()` 给出的只是当前窗口可见的一段条目，参看 [entries 定义](https://html.spec.whatwg.org/multipage/nav-history-apis.html#dom-navigation-entries)。不能用它断言整个标签页的历史完全没有改变。

**不要靠循环追加同址哨兵条目实现插件优先返回。** 这会占用公共历史，用户也可能在看似没动的页面间反复返回。事后的 popstate 补偿无法自动恢复已丢失的前进项。

[hasUAVisualTransition](https://developer.mozilla.org/en-US/docs/Web/API/NavigateEvent/hasUAVisualTransition) 只告诉页面浏览器是否已经做过视觉过渡。它不是 iPhone 边缘侧滑识别器，更不能表示手势是否已经被微信窗口接管。真机还要区分手指中途撤回、完整滑动、系统返回键和容器直接关闭。

## 7. 学完后做一道验收题

用户刚从主题作品详情回到首页，在插件中打开搜索结果，随后用浏览器返回。测试人员说「主题地址一直没动，说明隔离成功」。你还要查什么？

- 打开搜索结果前，作品详情是否仍是一条可前进的记录？操作后它还在吗？
- 导航属于哪个真实文档？链接、GET 表单和脚本写入是否走了同一个入口？
- 守卫是否执行，拒绝后局部游标、地址和画面是否一致？
- 若产生网络请求，实际方法、目标、次数是否符合原操作？
- 系统返回是脚本 API、浏览器历史遍历、鼠标事件还是实机手势？是否具有取消资格？

接下来读 [MicroApp 的默认动作实际落点](../../microapp/20-native-navigation.md) 和 [qiankun 的窗口与应用调度](../../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3)。最后看[设计对照](../../framework-comparison/20-native-navigation.md)与[逐项证据](../../framework-comparison/21-native-navigation-lab.md)。

[下一课 · 守卫通过、地址提交与 DOM 更新能否同时发生](precommit.md)
