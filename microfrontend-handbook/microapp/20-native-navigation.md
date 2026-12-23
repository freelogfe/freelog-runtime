# 20 MicroApp 原生导航控制，插件点了一次链接，究竟是哪一个窗口在前进

[从浏览器原理开始](../foundations/deep/native-navigation.md) · [上一课的模块执行环境](19-native-esm.md) · [qiankun 3](../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3) · [架构对照](../framework-comparison/20-native-navigation.md) · [主题与插件实验](../framework-comparison/21-native-navigation-lab.md)

想象一份插件处于 pure 模式，脚本运行在 iframe。开发者添加了一个普通链接。你在子窗口的 navigation 上订阅 navigate，遇到片段导航就取消，希望留在插件内部。点击后，**子窗口没收到事件，主题地址却出现了 #inner，原来可以前进到的作品也消失了**。

本课从这个反例出发。学完应该能判断每次导航的目标文档、取消时机，以及「已经保住主题历史」和「插件体验已经正确」之间还差多少工作。

## 1. 先独立推导一次点击

先把框架名字拿开，想象浏览器拿到这样一个元素。

```html
<a href="read?x=1">继续阅读</a>
```

不要急着搜 history.pushState。按先后顺序回答下面四个问题。

1. 哪个文档里有这个节点？脚本可以在另一个窗口运行，也可以先创建再把节点插入其他文档。
2. 这条相对链接从哪个基准地址出发？元素字面值只有 read?x=1，最终 URL 还取决于所属文档和有效 base。
3. 由谁接收导航？普通同窗口链接默认使用自己的浏览上下文。显式 target、base 的默认 target、下载、用户要求新页打开都会让问题变化。
4. 谁能在提交之前决定取消？若点击已经被组件处理并 preventDefault，通常不会再发生这次默认导航。若浏览器继续，接收导航的窗口可能收到可取消的 navigate。等 popstate、hashchange、页面销毁都已经晚了一步。

[HTML 的超链接跟随算法](https://html.spec.whatwg.org/multipage/links.html#following-hyperlinks)与 [Navigation API 的事件分发](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-navigate-event)解释了这里的分工。浏览器可以直接执行默认动作，无须调用 JS 层替换过的 history.pushState。

先画本地框架中的真实位置。以 iframe 沙盒、可见节点挂入宿主微应用容器为例。

```text
宿主文档 H                                      子文档 F
  main                                         隐藏 iframe 的执行环境
    micro-app                                    app 的脚本
      micro-app-body                       ←     document.querySelector('.root')
        .root                              ←     创建、插入 a 与 form
          a
          form
  H.navigation  ←  真实节点的默认动作              F.navigation
```

把「脚本在哪跑」「节点属于谁」「最终导航投给谁」分开。这一轮的普通点击，三者依次是 F、H、H。若脚本调用自己的 window.navigation.navigate，目标可以变为 F。若一个链接真正留在 F 内，默认动作也可以落回 F。

## 2. 直接读一次节点的真实归属

本实验只在回环站运行。宿主文档为 `/host/frame-link?h=1`，资源从另一端口的 `/app/` 加载。下文用 H 表示宿主源，用 R 表示资源源。脚本分别用 with 经典入口、iframe 经典入口和 iframe 外部模块运行。三组共同设置 `router-mode="pure"`。

在框架启动前保存浏览器原生属性的 getter。等到插件创建好元素并插入页面，比较普通 JS 读取与原生 getter 的结果。下例是同源诊断工具，不应用于推断不可信节点的权限。

```js
const readOwner = Object.getOwnPropertyDescriptor(Node.prototype, 'ownerDocument').get
const readBase = Object.getOwnPropertyDescriptor(Node.prototype, 'baseURI').get
function inspect(anchor) {
  return {
    reported: anchor.ownerDocument,
    actual: readOwner.call(anchor),
    reportedBase: anchor.baseURI,
    actualBase: readBase.call(anchor),
    resolvedTarget: anchor.href
  }
}
```

| 实际读数 | with-link | frame-link | esm-link |
| --- | --- | --- | --- |
| 脚本里的 location | R/app/ | R/app/ | H/app/ |
| 脚本里的 window.navigation | 宿主 | 子窗口 | 子窗口 |
| 链接的 ownerDocument 与 getRootNode() | 宿主 | 子文档 | 子文档 |
| 原生 getter 读取的链接和表单所属文档 | 宿主 | 宿主 | 宿主 |
| 普通 baseURI | 宿主测试页 | R/app/ | R/app/ |
| 原生 getter 读取的 baseURI | 宿主测试页 | 宿主测试页 | 宿主测试页 |
| 链接 href 解析结果 | H/host/read?x=1 | H/host/read?x=1 | H/host/read?x=1 |
| 表单 action 解析结果 | H/host/find | H/host/find | H/host/find |
| 收到链接 navigate | 宿主 | 宿主 | 宿主 |

这张表有个很容易忽视的推论。假设用 `new URL(a.getAttribute('href'), a.baseURI)` 自己预测跳转，iframe 两组算出来是 R/app/read?x=1。浏览器实际准备访问 H/host/read?x=1。**即使两边都按 URL 标准计算，输入的基准地址也不同。** 框架必须明确产品想要的目标与浏览器已解析的目标是否相同。

### 沿着源码把每一列解释回来

1. 宿主先把内容放进自己的容器。看 [挂载调用](../../packages/micro-app2/src/create_app.ts#L299-L311) 和 [cloneContainer](../../packages/micro-app2/src/create_app.ts#L738-L752)。[创建 iframe](../../packages/micro-app2/src/sandbox/iframe/index.ts#L123-L145)还有单独的执行文档。两者不是同一棵展示树。
2. with 的 [document.createElement](../../packages/micro-app2/src/sandbox/with/document.ts#L72-L96)直接调用宿主文档的原始创建方法，再补应用标记。这里的普通链接天生就是宿主节点。
3. iframe 的 [createElement](../../packages/micro-app2/src/sandbox/iframe/document.ts#L85-L102)先创建子文档节点。[querySelector](../../packages/micro-app2/src/sandbox/iframe/document.ts#L115-L154)却可以找到宿主容器中的 .root。[append 和 appendChild](../../packages/micro-app2/src/sandbox/iframe/element.ts#L70-L130)把普通节点转交给实际目标。插入不同文档的树时浏览器可以收养节点。参看 [DOM 的 adopt 算法](https://dom.spec.whatwg.org/#concept-node-adopt)。
4. [baseURI、ownerDocument 和 getRootNode 的改写](../../packages/micro-app2/src/sandbox/iframe/element.ts#L153-L191)让插件看到符合沙盒预期的对象与地址。这些 JS 属性的结果不能替浏览器改变节点内部的所属文档。
5. [资源属性补全](../../packages/micro-app2/src/sandbox/iframe/element.ts#L231-L264)对若干 src、link 或图片的 href 有处理。不能由此推断业务 a.href 和 form.action 已被重定向。子窗口的 [base 元素](../../packages/micro-app2/src/sandbox/iframe/index.ts#L426-L430)也无法自动改变宿主文档的链接基准。

这里还要区分源与文档。R 是下载脚本的资源源，iframe 通过同源空文档启动。iframe 外部模块读到 H/app/，不代表它和地址栏中的 H/host/... 是同一个 Document。

## 3. 为什么单装一个 navigate 监听器不够

实验先以宿主真实历史创建 H1、H3，后退到 H1，把 H3 留作前进哨兵。随后执行插件操作，采集浏览器历史，再关闭本轮导航监听逻辑，真正执行公共 history.forward()。这一设计可以排除测试器误拦最后一次前进的情况。

### 三个只差监听位置的实验

| 记录 | 目标链接在哪里 | 取消位置 | 结果 |
| --- | --- | --- | --- |
| frame-guardchild | 宿主容器，href 是 #inner | 只允许子窗口监听器取消 | 宿主收到 push，地址追加 #inner，失去 H3 |
| frame-hash | 同上 | 在收到事件的窗口取消 | 宿主收到 push 并取消，公共 forward 到 H3 |
| frame-framegate | 特意留在真实 iframe body 中的对照链接 | 只允许子窗口取消 | 子窗口收到 push 并取消，公共 forward 到 H3 |

还有一个容易忽略的对照。frame-plainframe 放行最后一行的子窗口链接。地址栏仍然是 H1，但真实历史索引已经向前移动，原有 H3 消失。**即使节点和脚本都留在 iframe，浏览器返回仍可能消费子文档的历史。** 这也是为什么只把渲染树整体搬回 iframe 还不够。

这里两项真实子文档对照使用框架初始化前保存的创建方法、body getter 与 appendChild，将元素留在子窗口原生树中，使用程序化 click。常规可见容器组由调试协议投递鼠标按下与释放，检查真实 click 的 isTrusted。两类触发方式分别记录，不直接比较用户激活。

### 四个看似都接管了地址的处理结果

接下来用 iframe 经典入口在宿主容器点击普通链接，目标为 H/host/read?x=1。

| 处理方式 | 是否发出目标文档请求 | 当前位置 | 作品 H3 |
| --- | --- | --- | --- |
| open 允许默认动作 | 一次 GET | 新文档 | 丢失 |
| prevent 插件自己的 click 调用 preventDefault | 无，未见本次 navigate | 原页面 | 保留 |
| link 在 navigate 同步调用 preventDefault | 无 | 原页面 | 保留 |
| intercept 调用 event.intercept 并完成 handler | 无 | 原文档，地址已成为 /host/read?x=1 | **丢失** |

[intercept 的用途](https://developer.mozilla.org/en-US/docs/Web/API/NavigateEvent/intercept)是让这次导航按同文档方式处理。它可以保留 JS 页面，同时改变当前条目与公共栈。实验中 handler 内访问 location 已看到目标地址。要实现完全私有的插件切页，不能把「没有请求新文档」当成「没有提交公共导航」。

跨端口的 cross 又展示另一个差异。目标是 R/remote，实测宿主事件的 `canIntercept === false`，但 `cancelable === true`。本轮可以直接取消，crossgo 放行则目标服务器确实收到一次 GET。禁止 intercept 和无法 preventDefault 是两个不同判断。要不要允许真正离站，应按宿主的产品策略另算。

## 4. 表单如何暴露通用路由层的盲区

先写一份最朴素的搜索表单。

```html
<form action="find" method="get">
  <input name="p" value="one">
  <button name="from" value="go" type="submit">搜索</button>
</form>
```

让它分别由用户点击、脚本请求提交、脚本直接提交。每次只改变一个条件。以下三条加载路径相同，均在宿主收到实际 navigate。本表的 formData 指 NavigateEvent.formData，不是 formdata 事件次数。

| 场景 | 看到 submit | navigate.sourceElement | URL 或 formData |
| --- | --- | --- | --- |
| get 点按钮 | 有 | BUTTON | /host/find?p=one&from=go，formData 为 null |
| post 将 method 改为 post 后点按钮 | 有 | BUTTON | /host/find，含 p 与 from |
| request 调用 requestSubmit(btn) | 有 | BUTTON | 与上行相同，userInitiated 为 false |
| submit 调用 form.submit() | **没有** | FORM | 只含 p，没有按钮的 from |
| invalid 必填项留空再点 | 没有，先收到 invalid | 无导航 | 无请求 |
| override 表单为 post，按钮指定 formmethod=get、formaction=choose | 有 | BUTTON | /host/choose?p=one&from=go，**本轮仍有非空 formData** |

据此可以直接否决几种做法。

1. 只拦 click 会漏掉脚本提交。只拦 submit 又会漏掉 [form.submit()](https://developer.mozilla.org/en-US/docs/Web/API/HTMLFormElement/submit)。同样以程序化方式发起的 [requestSubmit](https://developer.mozilla.org/en-US/docs/Web/API/HTMLFormElement/requestSubmit) 还会走约束验证和 submitter 逻辑。
2. 只读 form.method、form.action 会漏掉按钮覆盖。也不要用 `!!event.formData` 猜请求方法。override 组实际观测了目标 URL 和事件字段，这一组在提交前被取消，并没有抓到对应的网络方法。实现应按[表单提交规则](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#form-submission-algorithm)求有效方法、目标、编码和提交者。
3. 先复制一次请求再让默认动作继续，可能重复提交。post 组取消后服务端记录为零，postsend 放行时只收到一次 POST，正文为 `p=one&from=go`。本轮在这两组都记录到两次 formdata 事件，不能从事件计数推断服务器操作次数。
4. 不能把所有 POST 都降格成 pushState。授权、支付、登录、文件上传需要保持原来的服务器交互、新文档、凭据和重定向约定。若既要求这些行为完全不变，又要求原本要替换宿主文档的提交永不影响宿主，两项目标发生冲突。保守策略是标识平台负责的流程，未知非幂等操作不要擅自重复发送。

## 5. 一次“刷新”至少可能走四条调用链

### 对比脚本主动导航

三个应用都执行相同代码。实验的 assign 和 replace 使用**明确的宿主源绝对 URL** H/jump，刻意让真实子窗口与代理 Location 的解析输入一致。不同输入还会进入 [commonHandler 的地址转换](../../packages/micro-app2/src/sandbox/router/location.ts#L90-L153)，表中结果不外推到所有相对地址。

| 调用 | with 经典 | iframe 经典 | iframe 外部 ESM |
| --- | --- | --- | --- |
| location.assign、location.replace | 宿主 | 宿主 | 子窗口 |
| location.reload() | 宿主 | 宿主 | 子窗口 |
| history.go(0) | 宿主 | 宿主 | **宿主** |
| window.navigation.navigate(H/jump) | 宿主 | 子窗口 | 子窗口 |
| history.back()，预先放好公共前一页 | 公共遍历 | 公共遍历 | 公共遍历 |

逐列判断可以解释这些差异。

- [初始化 iframe 路由](../../packages/micro-app2/src/sandbox/iframe/router.ts#L19-L46)会保留原生 History 对象并合入框架提供的方法。具体看 [createMicroHistory](../../packages/micro-app2/src/sandbox/router/history.ts#L53-L99)，pure 判断影响 pushState、replaceState，iframe 的 go 仍显式调用宿主 rawHistory.go。with 对其他方法也会绑定原始目标。
- iframe 的 back 并不等于上面那行 go。源码中合入的方法没有另外定义 back，本轮它遍历了当前页面的公共历史。不要把一致的外部读数解释成同一个 JS 函数。
- [代理 Location 捕获宿主 rawLocation](../../packages/micro-app2/src/sandbox/router/location.ts#L62-L81)，其 [assign、replace、reload 实现](../../packages/micro-app2/src/sandbox/router/location.ts#L189-L220)可以调用宿主原生接口。iframe 经典包装读代理，外部原生 ESM 在子窗口中拿到真实 Location。上一章的[入口身份测试](19-native-esm.md)给出了引用证据。
- 对 Navigation API 的 nav 组，监听器同步取消。返回对象的 committed 和 finished 都以 AbortError 拒绝。实验分别观察两个 Promise。运行时若把它们直接替换成成功，会改变插件能观测到的控制流。

允许 location.reload 的 reloadgo 对照更能说明区别。with 与 iframe 经典入口都向 H 请求了**宿主当前文档**，宿主初始化标记消失。ESM 入口实际请求 H/app/，宿主标记保留。三组仍可前进到 H3。历史没新增不等于业务状态没丢，刷新要同时检查文档代次和页面是否存活。

### 框架的 reload 又是另一件事

假设产品要求「刷新这个插件，保留主题」。浏览器真正的 reload 能重新请求文档、重建执行环境，还可能涉及表单重提交等行为。MicroApp 的 [reload 入口](../../packages/micro-app2/src/micro_app.ts#L184-L204)转调 [自定义元素的 reload](../../packages/micro-app2/src/micro_app_element.ts#L106-L140)，由卸载、重新连接和挂载事件驱动。

| 调用 | 新挂载是否上报新节点 | 上报的窗口与前一次是否相同 | 公共前进目标 |
| --- | --- | --- | --- |
| reloadsoft，`micro.reload('alpha', false)` | 是 | 相同 | H3 |
| rebuild，`micro.reload('alpha', true)` | 本测试中没有，上报函数已丢失 | 没收到新上报，不下结论 | H3 |
| remount，显式销毁，重新传入 data 运行 renderApp | 是 | 不同 | H3 |

第二行在三种入口都返回了 true，控制台却记录 `setup59.expose is not a function`。这首先是一个引导数据恢复问题。实验入口取 `microApp.getData()` 并依赖其中的 expose 回调上报链接。[卸载逻辑](../../packages/micro-app2/src/create_app.ts#L539-L557)在 destroy 时连同数据一起清理。新入口重新求值时拿不到原回调。框架 [handleMounted](../../packages/micro-app2/src/create_app.ts#L373-L401)对本例被拒绝的挂载 Promise 记日志，接着仍走挂载完成路径。外层收到了生命周期信号，不能据此证明内部路由与桥接已就绪。

这不是说所有应用 reload(true) 都会报错。它说明依赖启动数据的应用需要重新交付能力，尤其不能把旧账号、旧历史对象或上一代回调盲目塞回去。生产中应以新的挂载代次、有效 SDK、首个路由和真实视图为恢复条件。实验没有检查所有模块、定时器和异步请求的回收。

## 6. 在现有插件不改代码的条件下，可以做到哪一步

### 小实验，宿主按来源分流两个相同的链接

让插件和主题各自创建一个指向 `read?x=1` 的链接。若只按 URL 判断，两次点击完全一样。再加入一次性测试登记，只有插件创建的链接、表单和按钮进入 WeakMap。以下为删减的示意，`selectLocalTarget` 代表运行时识别出的、确实允许在本地消费的路由。

```js
function routeForOwner(navigation, owners, selectLocalTarget) {
  const listener = event => {
    const owner = owners.get(event.sourceElement)
    if (!owner || !event.cancelable || event.navigationType !== 'push') return
    const path = selectLocalTarget(owner, event)
    if (path == null) return
    event.preventDefault()
    queueMicrotask(() => {
      if (owner.live) owner.navigate(path)
    })
  }
  navigation.addEventListener('navigate', listener)
  return () => navigation.removeEventListener('navigate', listener)
}
```

取消必须在浏览器仍接受这次决定时同步完成。异步购买或离开确认可以在取消后单独执行，但这样已经改变了原导航的返回结果和时序。尤其不能拦住任意导航后再声称 JavaScript 可观察行为完全未变。实验中的 queueMicrotask 只是把二次写入放在监听器返回之后，未证明与框架所有守卫、微任务或浏览器提交的先后关系完全等价。

| 本轮动作 | 观察 |
| --- | --- |
| hublink 插件普通链接 | 宿主取消，局部路径 /panel/host/read?x=1，H3 仍可到达 |
| hostlink 同址宿主链接 | 未登记，不接管，请求目标并正常换页 |
| hubget 插件搜索 | 宿主取消，局部路径 /panel/host/find?p=one&from=go，未发送查询 |
| hubpost 插件提交 | 已知测试用 POST 被取消，无出站请求，无局部伪提交 |
| prevent 点击已被组件取走 | 没有第二次导航，不再主动推一页 |

这里的 /panel 前缀只是为了认出二次局部写入。实验对来源已知的极少数组件做登记，按有无表单数据区分上表两个固定表单。**override 已经证明该简化判断不能拿去当通用方法识别器。** 对未知目标应遵守明确的站点导航策略。不能把一个原需新文档响应的搜索随意变成前端路由，再认为搜索功能仍然可用。

hublink 与 hubget 的实际落点是应用脚本中的 `history.pushState({virtual59:true}, '', path)`。三条入口都读到相应路径，框架 current 也更新了。但测试写入的 virtual59 标志没从 history.state 读回来。iframe 两组还在子窗口看到一次内部 replace 导航，用于镜像当前项。因此，宿主分流只解决了部分**动作归属**。局部历史、路由通知、前进后退和状态恢复仍然需要[上一轮完整适配](18-virtual-history.md)。只把 URL 换掉无法自动让 Vue 或 React 路由库确认它。

### 放进实际运行时还要收紧哪些条件

1. **登记来源。** 由框架在实际创建、采用或挂载节点时维护实例和代次，覆盖静态 HTML、动态节点、表单与提交按钮。不能让两个插件仅凭相同路径或最后一次活跃应用互相接管。真实 DOM 属于宿主时，子窗口导航监听只能作为补充。
2. **区分合法的局部意图与真实网站动作。** 已被 router-link 或组件取消的点击不重复转换。普通新窗口、下载、外部 URL、跨文档表单和统一登录离站需要专门策略。sourceElement 可能是 null，特别是脚本直接操作 Location 或历史遍历时，没有足够身份就不能推断归属。
3. **给局部路由器一条完整写入路径。** 同一个实例的地址、状态与事件必须一致，守卫仍交给业务路由库。内部镜像的 replace 要避免再次被当成业务导航。若当前插件暴露的只是纯浏览器 History，不能凭一次宿主 cancel 就保证原库会收到合法的局部导航。
4. **把真实刷新与重建分开。** 已有插件使用 location.reload 时，经典入口和原生模块可能选了完全不同的目标。决定替换前先核实它依赖的是网络刷新、全新文档，还是一次应用状态重置。产品不明确时，运行时不能自行把全部刷新吞掉。
5. **公共返回保持公共语义。** back、backcancel 从 H1 → H2 → H3 再回 H2 开始，程序化调用插件 history.back。前者走到公共 H1，再前进到 H2。后者在本轮 Chromium 收到可取消的宿主 traverse，取消后停在 H2，再前进到 H3。这是脚本触发的同文档后退。**没有触发浏览器工具栏、Android 返回键或 iPhone 左侧边缘手势。** 没有证据说明每一个系统返回都可取消，更不能从无来源的公共 traverse 猜出应该退哪一个插件。

## 7. 怎样复核本轮 95 个框架实验

进入实验包的 micro 目录。只核对记录需要 Node.js 22。重采集使用已安装的 Chrome 或 Edge 和本仓库现成构建。

```powershell
node check.cjs
$repo = 'D:/appinside/freelog-runtime'
node run.mjs $repo frame-link frame-guardchild frame-framegate frame-post frame-submit frame-intercept esm-reload esm-go0 frame-hublink frame-rebuild frame-remount
node check.cjs part-chrome-159.json
```

按实际浏览器产品名和主版本替换末行文件名。也可用 HANDBOOK_BROWSER 指定浏览器可执行文件。不传场景名会覆盖对应完整记录，请使用实验包副本。

- `entry.js` 负责动态创建链接、输入框和表单。with 与 frame 作为经典入口执行，esm 作为 iframe 外部模块执行。`host.mjs` 负责时序、来源登记、双窗口监听和回调。
- `run.mjs` 为每个场景建独立页面，使用两个本机回环端口提供宿主和资源。跨文档前通过浏览器调试事件保留原页面日志。`network` 只统计测试着陆请求，不含框架或初始化资源。请求只含合成测试字段。`check.cjs` 同时核对目标、事件、请求、旧页面是否还活着、历史索引和前进结果。
- 每条 trace 中 navigate 后面的字段依次是窗口、navigationType、目标、来源元素、hashChange、cancelable、canIntercept、userInitiated、决策、表单数据。setup 中 raw、rawBase 通过先前保存的原生 getter 读取。真实子窗口对照的 control 是额外创建的链接，setup 仍描述默认展示树里的链接。
- 共 31 个动作分别走 with、frame、esm，另有 2 个真实子文档链接对照，合计 95 组。Chrome 159.0.8154.113 与 Edge 139.0.3405.102 各通过 2,070 条检查，两份 cases 一致。包含三项 rebuild 的预期错误。使用的 `packages/micro-app2/lib/index.esm.js` 的 SHA-256 为 `e2fbbef4c38ac26a4839f9fea0f0a03832dda81e7f6b73282e851282e72f1a36`。
- 两个产品均基于 Chromium。触发动作后约 165 ms 采样，再前进后约 150 ms 复查。这些是回环测试采样间隔，不能作为生产导航完成信号。本章不等价于完整业务主题测试或移动设备实测。

[继续读 qiankun 3](../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3) · [对照两套实现](../framework-comparison/20-native-navigation.md) · [复核真实主题和插件](../framework-comparison/21-native-navigation-lab.md) · [返回 MicroApp 目录](README.md)

[下一篇 · MicroApp 怎样协调浏览器提交与微应用路由](21-precommit.md)
