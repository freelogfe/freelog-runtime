# 28　qiankun 3 的浏览器原生导航隔离

[上一章 · 虚拟 History](27-qiankun-router-isolation.md) · [可运行工程](../../experiments/qiankun-freelog/README.md) · [打开专辑页](http://127.0.0.1:17420/albums/42)

在专辑 `/albums/42` 里打开一个分享插件。插件当前显示自己的首页 `/`。它的两种“查看版本”写法，看起来都应该进入 `/version`。

```html
<a href="version">查看版本</a>
```

```js
window.history.pushState({}, '', 'version')
```

前一章已经隔离了第二段代码。把这章新加的 DOM 处理关掉，点击第一段，浏览器实际发出 **GET /albums/version**，整个主题随之消失。为什么相对地址多出了 `albums`？为什么虚拟 History 一次也没收到调用？

## 1. 先分清谁在执行导航

JavaScript 调用 `history.pushState` 时，沙盒有机会提供另一个对象。点击链接时，JavaScript 可以完全不运行。浏览器派发 click，事件没有取消，就由浏览器执行链接的默认动作。它解析相对路径时使用链接所在文档的基准 URL。

qiankun 的三个应用共享一份真实文档。虽然 C 读取到 `window.location.pathname === '/'`，它的链接仍然是宿主文档中的 DOM 元素。试着分别计算两次就能复现差别。

```js
new URL('version', 'https://music.example/albums/42').pathname // /albums/version
new URL('version', 'https://music.example/').pathname          // /version
```

拿到 `a.href` 时浏览器已经做完第一次计算。因此要先读 `getAttribute('href')`，再以发起插件的虚拟地址重新解析。如果为整个页面改写 `<base>`，主题、兄弟插件和资源的相对地址都会跟着变。本实验保留真实文档的基准地址，资源仍使用[第 26 章的网关](26-freelog-native-gateway.md)。

### 做一个会失败的对照

[浏览器断言](../../experiments/qiankun-freelog/test/browser-defaults.js)中的 `exerciseDefaultControl` 只在一次性测试页面把宿主的 `bindDefaults` 换成空实现。Vue、React、qiankun、虚拟 History 和测试表单完全相同。Playwright 在本地接住发出的文档请求并返回测试 HTML，避免向真实站点提交。

| 动作 | 关闭 DOM 接管 | 开启 DOM 接管 |
| --- | --- | --- |
| React 卡片点相对链接 `version` | 浏览器请求 `/albums/version`，替换顶层文档 | C 进入 `/version` |
| 表单提交 POST | 浏览器请求 `POST /parent`，发送表单正文，替换顶层文档 | 提交前拒绝，面板提示未发送 |
| Vue 歌词卡片提交 GET | 默认动作由真实文档处理 | D 保留查询参数和提交按钮的名称、值，C 与 B 不切页 |

对照组只对前两行记录了实际文档请求。正常组还比较操作前后的地址、`history.length`、`history.state`、真实 Navigation 条目键，并单独统计顶层文档请求。只比较最终 URL 会漏掉同地址刷新和删掉前进分支的错误。

## 2. 从浏览器动作推导宿主架构

```text
应用脚本 → 沙盒 window.location / history / navigation ─────────┐
                                                              │
用户点击 → 路由器已 preventDefault → 保留路由器的处理           │
        └→ 仍有默认动作 → 找最近的插件容器 → 取原始路径 ──────┤
                                                              ├→ 本实例虚拟历史
用户提交 → 校验通过 → submit → 读取提交按钮和表单字段 ─────────┤
                                                              │
form.submit() → 无 submit 事件 → navigate.sourceElement 兜底 ─┘

浏览器返回、前进、整页刷新 → 不按焦点推测归属 → 浏览器和主题
```

### 2.1 为什么不在捕获阶段立即阻止所有点击

Vue 的 RouterLink 和 React 的 Link 都可能先检查 `event.defaultPrevented`。在 document 捕获阶段抢先取消，组件可能直接放弃本来要执行的跳转，业务守卫、状态参数和 replace 语义也可能丢失。

[默认动作处理](../../experiments/qiankun-freelog/host/src/navigation/defaults.ts)在每个插件容器的冒泡阶段判断。已经取消的事件直接返回。对普通主键点击，沿 `composedPath()` 找到链接，再从链接沿 DOM 祖先查找最近的已登记容器。点击 D 内的图标时，只有 D 接管。经过 C 时，C 看到动作已取消，且最近的所有者也不是 C。

容器由 `WeakMap` 标记，不依赖业务类名、路由前缀或嵌套深度。能找到所属 ShadowRoot 时继续向 host 查询。移到容器外的 Portal、关闭的 Shadow DOM 中被隐藏的目标和尚未登记的节点，需要单独的所有权机制。

### 2.2 表单为什么要分三条路径

| 入口 | 浏览器先做什么 | 宿主做什么 |
| --- | --- | --- |
| 点击提交按钮、回车提交 | 正常进行约束校验，成功后触发 submit | 在 submit 时读取 `event.submitter` |
| `form.requestSubmit(button)` | 按指定按钮提交，保留校验和按钮上的覆盖属性 | 优先读取 `formaction`、`formmethod`，再取表单属性 |
| `form.submit()` | 跳过常规校验和 submit 事件 | 优先使用真实 Navigation 的来源元素识别表单 |

可对照 [MDN 的 submit 说明](https://developer.mozilla.org/en-US/docs/Web/API/HTMLFormElement/submit) 和 [requestSubmit 说明](https://developer.mozilla.org/en-US/docs/Web/API/HTMLFormElement/requestSubmit)。因此不能靠一次 `submit` 监听保证全部覆盖，也不能把直接提交无条件改成 `requestSubmit()`，那会增加校验并额外触发业务监听。

GET 的数据使用 `new FormData(form, submitter)` 构造，按顺序加入 URLSearchParams，再替换 action 的查询部分并保留片段。实验输入 `a + b`，得到 `q=a+%2B+b&by=button`。通过按钮覆盖 action 的用例还验证了旧查询被替换。文件、POST 和需要真实服务器响应的动作没有通用的 SPA 等价操作。

为什么不直接 `fetch` 表单再把响应写进插件？原生提交可能创建订单、改变会话或触发服务端重定向。替换成 fetch 会改变文档加载、响应处理、下载和凭据上下文。实验默认拒绝这些动作，生产接入应按具体业务授权给宿主办理。当前统一登录、购买和签约没有接入这套实验策略。

### 2.3 浏览器的 navigate 事件能补什么

在 Chrome 159 中，链接导航的 `sourceElement` 是锚点，直接提交表单时是表单。运行时可以从元素查到所属插件，检查 `cancelable`，取消原本会替换整个页面的动作。对直接 GET 尽量复用浏览器已经序列化的查询，避免再次构造 FormData。

这里要分开两个问题。事件的 `cancelable` 表示能否取消。事件的 `canIntercept` 表示浏览器是否允许通过 `intercept()` 把导航改为同文档处理。即使允许 intercept，默认的提交仍可能改变真实地址和历史。插件要求真实历史增量为零，因此使用取消并转入局部历史的方式。参见 [HTML 的 Navigation 事件算法](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-navigate-event) 和 [Chrome 的 Navigation API 说明](https://developer.chrome.com/docs/web-platform/navigation-api)。

缺少 Navigation 或 `sourceElement` 时，实验对 `HTMLFormElement.prototype.submit` 装一层带使用计数的包装。只接管能归属到已登记容器的表单，其余委托原方法。最后一个插件卸载时，若当前方法仍是本包装才还原。这涉及共享原型，无法覆盖事先保存的原始函数。测试通过在独立页面隐藏 Navigation 模拟此分支，没有在旧版 Safari 上实测。

## 3. 插件读取 window.navigation 时看到什么

如果插件仍拿到真实 Navigation，直接调用 `navigation.navigate('/parent')` 就能绕过上一章的 History。更棘手的是，脚本调用和刷新可能没有 `sourceElement`，无法事后猜出执行者。因此先在[沙盒初始化](../../experiments/qiankun-freelog/host/src/navigation/isolation.ts)阶段提供实例自己的对象。

[局部 Navigation](../../experiments/qiankun-freelog/host/src/navigation/api.ts)和[History](../../experiments/qiankun-freelog/host/src/navigation/session.ts)使用同一组记录和游标。假设先用普通链接进入版本页，再用 navigation 进入父级页。此时调用 history.back，应该准确回到版本页。若另外维护第二套数组，两个返回按钮便会给出不同结果。

| 能力 | 实验处理 |
| --- | --- |
| `entries()`、`currentEntry`、前进后退能力 | 只暴露当前插件的条目，replace 保留 key、更新 id |
| `navigate`、`traverseTo`、`back`、`forward` | 本实例提交、遍历或拒绝越界，提供 committed 和 finished |
| `updateCurrentEntry` 和 `getState` | Navigation 的数据独立保存，不覆盖路由库的 history.state |
| 局部 navigate 事件 | 对局部 Navigation 方法允许同步取消，明确不提供 intercept |
| `reload` | 请求宿主重新挂载当前插槽，旧实例不获得新实例的窗口 |

这是一组可验证的局部能力。没有完整实现原生 Navigation 规范、`intercept`、`precommitHandler`、滚动恢复和真实文档过渡。局部 `finished` 表示虚拟调用完成，不能据此判定所有异步守卫和界面渲染均已完成。浏览器原本缺少 Navigation 时，沙盒继续保持该能力缺失。

### 3.1 为什么底层仍需认识两种路由器

普通链接原本会加载新文档，新的路由器会重新初始化。改为在旧文档里发送局部 popstate 时，直接塞入空 state 可能导致 React 不知道还能返回几步，Vue 无法算出守卫拒绝后需要补偿的位移。

[条目适配](../../experiments/qiankun-freelog/host/src/navigation/entries.ts)只在宿主合成导航时识别两种已验证的状态形状。React 使用 idx，Vue 使用 position、back、current 和 forward。路由器自己写入的 state 保持原样。未知状态不会被猜成 Vue 或 React。这部分依赖安装版本，后来升级库时应重新跑守卫测试。对自定义路由器还需要额外验证。

## 4. 刷新一个插件究竟刷新什么

```text
C 保留对 D 插槽的释放函数
  D 调用 location.reload()
  ① 保存 D 的当前虚拟 URL
  ② 回收后代 E，再卸载 D
  ③ A 重新核对插槽、账号会话和资源授权
  ④ 在原容器创建新的 D，使用原路径启动路由器
  ⑤ C 原来的释放函数现在可以卸载新的 D
```

[宿主实现](../../experiments/qiankun-freelog/host/src/run.ts)把插槽和实例分开。刷新替换插槽里的实例，父级保留的卸载函数仍然有效。插件的 `location.reload()`、`history.go(0)` 和局部 `navigation.reload()` 共用这个入口。路径保留，历史重新开始，内存状态和旧后代不自动恢复。新实例仍可能命中资源缓存，这不等同于强制重新下载文件。浏览器刷新按钮会重建整个页面和会话，主题靠地址栏恢复深链。

### 4.1 为什么输入框一获得焦点，旧 React 又运行了

首次实现刷新后，切换焦点会出现 `Cannot perform 'get' on a proxy that has been revoked`。单看画面像是新组件报错。复现时向真实 document 派发一次 selectionchange，就能触发已卸载的旧实例。

React 在根节点注册大部分委托事件，selectionchange 则经根节点的 ownerDocument 注册。每次加载独立 React 副本都可能多一份监听。真实文档比插件活得久，旧监听闭包仍可指向已销毁的沙盒。

本章最初只为 HTML Entry 中顶层带 id 的应用根提供对应的文档视图。将这类监听与隔间的 AbortSignal 关联，最终销毁时移除。卸载时还原根节点属性。测试会在刷新后显式触发选区变化并检查页面异常。这个处理只覆盖已识别的应用根。当前工程已在[第 29 章 · DOM 所有权与事件隔离](29-qiankun-dom-ownership.md)扩展到动态节点和容器外的浮层。

## 5. 系统返回为什么留给主题

假设真实历史已经有「专辑 → 收藏」。用户按返回后停在专辑，此时收藏是有效的前进记录。如果插件为接管下一次侧滑而偷偷执行一次真实 pushState，收藏这条前进记录就被截断了。随后把 URL 改回专辑，也无法恢复原来的历史分支。

本次对浏览器前进后退和 Chromium 输入层的鼠标返回、前进侧键分别做了测试。焦点刻意放在插件输入框里。四次真实遍历在当前环境都收到 `traverse`，`isTrusted` 和 `userInitiated` 为真，来源元素为空。这些样本的 `cancelable` 为真，不能据此推论跨文档返回或所有系统手势也可以取消。

因此主题负责浏览器返回，插件使用局部返回。测试在浏览器已经后退、仍可前进时点击插件链接，确认真实条目键、状态、长度和地址均未变化，随后还能回到收藏。没有注入占位历史，也没有根据焦点强行选择返回目标。

**待验证的真机项目**　iOS Safari 边缘侧滑及取消、微信关闭 WebView、Android 系统返回和跨文档恢复。桌面鼠标侧键不能替代这些手势。真机验收要同时观察手势完成与撤销，并检查真实前进分支是否保留，见[原生导航实验的设备矩阵](21-native-navigation-lab.md)。

## 6. 复现以及上线前的边界

在 [实验目录](../../experiments/qiankun-freelog/README.md)运行 `npm run dev`，打开本地专辑页。展开单曲分享的「原生导航实验」，再加载同步歌词，展开 D 的同名面板。测试面板由[宿主](../../experiments/qiankun-freelog/host/src/navigation/demo.ts)插入本地样本容器。普通链接和表单使用原生元素，脚本按钮使用沙盒提供的窗口。本章没有修改 Vue、React 工程和 qiankun 源码。

| 命令 | 验证范围 |
| --- | --- |
| `npm test` | 条目、地址策略、数据快照、取消、销毁与三种刷新入口 |
| `npm run test:vite` | 失败对照，源码与预览版导航，直接提交和隐藏 Navigation 的降级测试 |
| `npm run e2e` | 独立网关、插件嵌套、局部刷新、主题历史、授权与资源回归 |
| `npm run test:api` | 原有六组 qiankun API 实验在两种构建模式下的兼容性 |

这套方案能复用 SPA 导航，但同源和路径后缀无法充分判断目标是业务路由还是服务器页面。实验按同源、保留路径和扩展名分类，可能误判无后缀的服务器页面或含点的 SPA 路径。生产环境应由宿主从发布清单获得页面和外跳权限。需要真实新文档、下载、登录、支付或外站回跳时，应选择经过授权的独立导航方式。

普通主键链接是本次覆盖重点。带修饰键、下载和显式新窗口的链接保留浏览器处理，未对所有第三方脚本获得真实 Window 的途径做封锁。用这套机制可以避免已验证的路由和默认动作污染主题历史，不能将其视作不可信代码的安全隔离边界。
