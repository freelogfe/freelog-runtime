# 14 主题拥有公开地址，插件如何独立返回

[原生历史推导](../foundations/deep/microfrontend-routing.md) · [MicroApp](../microapp/17-routing.md) · [qiankun 3](../qiankun-v3/07-source/02-single-spa.md) · [实验记录与复核](15-routing-lab.md)

打开小说详情，调出插件，点进两层面板。此时**浏览器后退一次要回首页，插件的上一步只退面板**。再问一个更严格的问题，用户先从详情退回首页，然后在插件里操作，按浏览器前进还能回到详情吗？

这两个验收条件足以排除几种看起来可用的方案。本轮用本地 MicroApp 的 with、iframe 和 qiankun 3.1.0 做同题实验。页面内容换成显示当前路由的组件，使用真实样例路由表和路由库。以下标有场景名的结果在两款 Chromium 浏览器复现。**最后的 Freelog 改造建议尚未接入运行时。**

## 1. 先给“普通网站”下一个可测试的定义

外部地址用 `/v0.5/detail?id=7#p2` 举例。`/v0.5` 是这次实验明确保留的部署前缀。若节点通过域名或网关选择版本且支持根路径，也可以直接公开 `/detail?id=7#p2`。无论哪一种，读者都不需要了解 `theme`、插件名或内部编码。

| 验收动作 | 地址、条目与画面应该如何变化 |
| --- | --- |
| 从首页点作品 7 | 公共历史只新增一项，详情路由收到作品 7，定位点 p2 保留 |
| 复制地址，在空白标签打开 | 无需旧标签页的 state、应用实例或插件，照样定位详情 |
| 刷新后按后退，再按前进 | 先回首页，再回作品 7。视图、地址、业务参数一起核对 |
| 插件打开第一层、第二层、返回第一层 | 地址、浏览器当前位置、已有前进分支、主题 state 均不被插件改写 |
| 关闭或重建插件 | 无需让浏览器再后退两次。是否重开上次面板由实例生命周期决定 |
| 拒绝导航或授权晚返回 | 迟到结果不能把已经离开的用户带回原页面 |

在浏览器里，“URL 漂亮”“状态分开”“有独立的返回键”“前进分支还在”是四个可单独失败的条件。

## 2. 沿一次 push 对照两套框架

```text
业务调用 router.push('/detail?id=7#p2')
   │
   ├─ 路由库先解析参数、匹配、运行自己的守卫
   │
   ├─ MicroApp 子应用的 history 方法
   │    ├─ 把子路径映射为地址或状态
   │    ├─ 依模式调用宿主真实 history，或略过这一步
   │    └─ 更新本应用看到的 location，按来源决定事件
   │
   └─ qiankun 3 默认的浏览器路由
        ├─ 写真实 history
        ├─ 若满足条件，single-spa 补发 popstate
        └─ 重新判断应用活动状态，分阶段通知监听器

若业务在第一层就使用实例内存 history，该次面板跳转不会进入下面两条浏览器写入路径。
```

| 比较点 | 本地 MicroApp | 本地 qiankun 3 |
| --- | --- | --- |
| 框架首先解决什么 | 子应用看到什么地址，怎样把地址和状态带到宿主 | 地址改变后，哪些应用应挂载或退出，谁在什么时机收到路由通知 |
| 应用入口与路由 | [入口属性与路由选择](../../packages/micro-app2/src/micro_app_element.ts#L559-L569)，JS 沙盒与路由模式是不同维度 | [注册式装载](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/registerMicroApps.ts)按 activeRule 调度，[手动装载](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts)由调用者持有句柄 |
| 改写什么 | [子 history](../../packages/micro-app2/src/sandbox/router/history.ts#L52-L106)、[location](../../packages/micro-app2/src/sandbox/router/location.ts)及宿主的同址保护等 | [补丁](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/navigation/navigation-events.ts#L83-L175)包裹宿主 push/replace 及部分监听器注册 |
| 默认运行浏览器路由库 | search 把子路径挂在公开 URL，子路由仍能获得局部路径 | 两个沙盒可同时读写同一个真实地址和条目 state |
| 浏览器前进、后退 | [宿主监听](../../packages/micro-app2/src/sandbox/router/event.ts#L39-L87)先做模式和状态过滤，再延后读取各应用目标 | [重新调度](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/navigation/reroute.ts)，原生早期监听与被接管的监听可能在不同阶段执行 |
| 无地址变化的一次 push | state 可留下同址条目。pure 的普通子 history 写入跳过宿主写入 | 默认 urlRerouteOnly 可以省掉此次合成通知，真实 push 已执行 |
| 路由守卫 | [框架 beforeEach](../../packages/micro-app2/src/sandbox/router/api.ts#L176-L231)在写入后的通知链中，不消费返回值来否决这次写入 | [cancelNavigation](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/navigation/reroute.ts#L142-L157)能取消本轮切换，不能据此推断历史项已消失 |
| 独立插件栈 | pure 可降低部分意外写入。插件返回与越界仍需明确的局部策略 | activeRule、容器、JS 全局代理均不会自动分配一个局部历史栈 |

还有一个与 JS 沙盒相关的细节。with 的 history 代理和 iframe 里被改写的原生方法走不同入口。iframe 的经典脚本与原生模块也可能读到不同的 origin。上表描述公共历史的行为，不能据此推断所有脚本看到的 URL 对象都相同。见 [MicroApp 分章实验](../microapp/17-routing.md)。

## 3. 同一个主题，为什么只改 native 就跳回了首页

### 从真实小说和播客的启动代码推导

小说用 [createBrowserHistory 与五个业务路由](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/router/index.tsx#L36-L44)，没有传 basename。还写了[兜底重定向](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/router/index.tsx#L82-L91)。播客的 [Vue Router 3](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/main.js#L56-L68) 使用 `base: "/"`、`mode: "history"`，同样有[首页兜底](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/router/index.js)。

1. 原来地址是 `/v0.5?theme=%2Fhome`。search 先解出 `/home`，主题能匹配。
2. 直接切换到公开路径 `/v0.5/home`。路由库如果以根为基准，拿到的仍是 `/v0.5/home`。注册的路由是 `/home`，兜底逻辑接手。
3. 主题将地址改回 `/home`。下一次进入详情，写成 `/detail?id=7#p2`。实验服务器只在 `/v0.5` 下提供入口，刷新收到 404。
4. 把部署前缀交给路由库，入口读时剥一次，生成链接时加一次。服务器同时接受版本下的文档导航。三条框架路径都能在刷新后正确后退、前进。

```js
// 分属三个样例项目，按项目选一行。mountBase 来自宿主明确下发的公共路径约定。
const mountBase = '/v0.5'
const novelHistory = createBrowserHistory({ basename: mountBase })
const podcastRouter = new VueRouter({ mode: 'history', base: mountBase, routes })
const musicRouter = createRouter({ history: createWebHistory(mountBase), routes })
```

音乐主题的 [路由器](https://github.com/freelogfe/freelog-sample-themes/blob/09515c222f0a7c3de2052d48319db751669ca7bd/【7】music-theme/src/router/index.ts#L74-L125) 用的是 `import.meta.env.BASE_URL`，这个版本的 [Vite 配置](https://github.com/freelogfe/freelog-sample-themes/blob/09515c222f0a7c3de2052d48319db751669ca7bd/【7】music-theme/vite.config.ts#L12-L17) 为 `./`。实验将该值与显式 `/v0.5` 分开输入。前者在这套部署下也丢掉前缀。**静态包能相对加载，并不意味着路由器知道宿主选中的挂载路径。**

| 测试组 | 进入详情后地址 | 刷新时服务器收到 | 后退 / 前进 |
| --- | --- | --- | --- |
| 三个主题原有根或相对 base，3 × 3 | `/detail?id=7#p2` | `/detail?id=7`，实验站 404 | 无可启动的入口 |
| 三个主题明确 base，3 × 3 | `/v0.5/detail?id=7#p2` | `/v0.5/detail?id=7`，返回入口 | 首页 / 作品 7 |
| 只关闭详情文档回退，browser-noshell | 前缀正确 | 仍是 404 | 未启动 |
| 冷开小说详情，三种执行路径 | 地址保留 | 不依赖上一页 state | 首屏已经是详情 |

“冷开”和“刷新后恢复”要分别验证。只测刷新，可能误以为从旧 state 读回的页面也能被朋友直接打开。

## 4. 插件有两层页面，逐种验证哪一种占用后退

测量时，小说已从 H 导航到 D。令 H 的位置为 0，D 的位置为 1。Markdown 插件取自[真实入口](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【2】markdown-widget/src/main.ts#L13-L37)与[实际路由表](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【2】markdown-widget/src/router/index.ts)。两个地址都能落到同一视图。我们将视图替换成显示路径的组件，并给它发 `/one`、`/two` 两个测试指令。

| 插件配置 | D → one → two 的浏览器相对位置 | 紧接着浏览器后退 | 结论 |
| --- | --- | --- | --- |
| MicroApp search + WebHistory | 1 → 2 → 3 | 仍在 D，对应的插件恢复还受挂载顺序影响 | 地址和历史均受影响 |
| MicroApp state + WebHistory | 1 → 2 → 3 | D，面板从 two 回 one | 地址看起来很干净，但消耗一次后退 |
| MicroApp pure + WebHistory | 1 → 1 → 1 | H，面板保留 two | 拦住了这两次写入，尚未实现插件自己的返回 |
| MicroApp pure + MemoryHistory | 1 → 1 → 1 | 先在插件内退到 one，再按浏览器后退到 H | 两个返回键各自生效 |
| qiankun + MemoryHistory | 1 → 1 → 1 | 同上 | 本组即使插件 window 能读到主题地址，插件路由也独立 |
| qiankun + 两份 WebHistory | 见第 6 节 | 两个应用可能同时变页，或在插件首次提交时已经失败 | 取决于两边路由器的状态格式和匹配规则 |

### 看不见的损失，前进分支被截断

```text
初始              [H] → D             用户从 D 退到了 H
state 插件 push    H  → [H + 面板]     D 已被截断，再按前进仍是 H
内存插件 push     [H] → D             面板自己多一项，再按前进仍能到 D
```

`state-seed` 先保证主题能正常回首页，排除了主题首项恢复异常。此时插件 push 前后，顶层 URL 都是 H，条目总数也相同，旧 D 却消失了。`branch` 中先让插件走两步、退一步，浏览器前进仍到 D。随后再退到 H，**由主题**打开作品 8，旧 D 才应被替换。这比检查 history.length 更能说明写入者是谁。

### pure 为什么仍需独立插件路由

[子 history 实现](../../packages/micro-app2/src/sandbox/router/history.ts#L52-L106)在 pure 下跳过宿主的 push/replace，并继续更新子 location。但 [路由 API 的遍历](../../packages/micro-app2/src/sandbox/router/api.ts#L177-L181)仍直接使用原生 history。分章实测在 pure 中调用 back 和 go(-1) 仍可退宿主，写 href 也可能重载。因此需要逐项审查插件的返回按钮、普通链接、SDK、重定向和旧的 window 访问。

最低改造成本通常是按挂载创建一个真正的内存路由器，或让只有一个面板的插件只维护视图状态。保留匹配、参数、组件、转场与守卫。点击插件内的“查看完整作品”时，显式向主题请求一次公开导航。

## 5. MicroApp 特有的两个恢复故障

### A. 返回时地址已经是首页，主题仍在详情

实验给初始条目加 `{shell:1}`，随后再启动 native 小说和内存插件。打开详情再后退。`with-hostkey` 和 `frame-hostkey` 都能观察到真实 popstate，地址回到 H，但小说没有收到对应事件，仍然显示 D。初始条目只有 state 插件记录时也可复现。

按以下顺序读源码就能推导出来。

1. [读取初始路径](../../packages/micro-app2/src/sandbox/router/core.ts#L109-L148)允许 native 在缺少自己的记录时使用浏览器路径。
2. [初始化](../../packages/micro-app2/src/sandbox/router/index.ts#L69-L101)在已有路径时走更新分支，因此“能读出首屏”不保证“首项已经为主题登记”。
3. [真实后退过滤](../../packages/micro-app2/src/sandbox/router/event.ts#L65-L81)对自定义模式额外检查。若目标条目的整体 state 为真，且里面找不到该主题的记录，这次通知不会进入宏任务。
4. 首次显示是对的，出错发生在下一次返回。检查应该放在“目标条目的 state”上。

**只改一个条件。** `seed` 在主题沙盒内、挂载完成后执行一次下面的同址替换。保留宿主 shell 字段，初始条目多了主题记录。两种沙盒再次后退都显示 H。

```js
// 仅用于说明本地分支的对照实验。调用者必须是主题，不能拿宿主 history 替代。
window.history.replaceState(window.history.state, '', window.location.href)
```

生产设计应由入口适配层在确认当前地址属于主题后幂等登记。先核对该版本路由库是否已经登记、条目是否仍为启动时的同一项。已有记录时不要覆盖。不能简单取消所有过滤，否则宿主自己的页面也会被交给主题。

### B. 浏览器确实退到了 one，插件最终却还在 two

`with-search` 和 `frame-search` 把 native 主题先挂，search 插件后挂。读四个时间点。

| 时间点 | 观察 |
| --- | --- |
| 刚后退，宿主早期监听 | 地址中有 `widget=%2Fone` |
| 主题的延迟任务执行 | 从当前项记录取回主题 fullPath，其中没有 widget 字段 |
| 插件的延迟任务执行 | 从当时的 URL 再找插件路径，one 已经不在 URL 中 |
| 页面稳定 | 地址只剩主题路径。state 中插件仍记着 one，插件视图却是 two |

[事件入口](../../packages/micro-app2/src/sandbox/router/event.ts#L70-L82)安排的任务在执行时才调用 getMicroPathFromURL。[主题的 location 更新](../../packages/micro-app2/src/sandbox/router/location.ts#L374-L382)在目标与当前 URL 不同的分支使用 replaceState。随后，[没有目标路径时的分发](../../packages/micro-app2/src/sandbox/router/event.ts#L98-L121)仍可能发事件。把两个应用的挂载顺序换过来，`reverse` 的插件先取到了 one，稳定后的地址照样不带 widget。

这个反例说明了两项设计原则。第一，遍历时应该先冻结该次输入，再给各应用分配目标。第二，多个应用不应在回放同一次遍历时争相改写公共地址。只把某个应用提前挂载或增加延时，无法保证以后仍然正确。

## 6. qiankun 特有的两个冲突

### A. 只是主动跳详情，为什么日志先 POP 再 PUSH

在 `q-novel-base` 中，主题调用一次 history.push。真实的 React history 监听记录依次出现 `POP /detail?id=7`、`PUSH /detail?id=7`，实际历史只加一项。

1. history 4 先调用浏览器 pushState，之后才通知自己的订阅者 PUSH。
2. [single-spa 的补丁](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/navigation/navigation-events.ts#L88-L125)比较地址，在 pushState 返回前派发合成 popstate。
3. 沙盒内这次监听通过[预存的监听入口](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts)收到了事件，路由库先报告 POP。宿主较晚登记的监听又可能在调度后才收到通知。
4. 业务不能把每次 POP 都当“用户后退一步”。单看事件名或 isTrusted 也不能完整确定方向。

在 `q-music-live` 中，音乐页确实显示详情，但它的 [myPush 与 popstate 记账](https://github.com/freelogfe/freelog-sample-themes/blob/09515c222f0a7c3de2052d48319db751669ca7bd/【7】music-theme/src/router/index.ts#L81-L125)只剩一条记录。用 MicroApp 跑相同动作此时有两条。音乐样例在调用 push 后追加，遇到 popstate 又直接弹出。浏览器前进、框架合成通知、守卫拒绝都会让这种镜像栈失真。建议让路由库负责确认导航，转场方向用明确的条目标识判断，无法判断时使用中性动画。

### B. 两个应用都没有写错路径，插件为什么拼出 undefined

`q-web` 把 React 小说和 Vue 3 Markdown 插件的浏览器路由放在同一页。整个故障只需三步。

| 时刻 | 顶层 history.state | 下一步的影响 |
| --- | --- | --- |
| Vue 插件先初始化 | 有 current、position、back、forward 等 | 插件以为这份状态属于自己的 WebHistory |
| 小说打开详情 | history 4 写入自己的 key 等字段，本例已无 current | 合成事件把该状态带给 Vue |
| 插件首次 push | Vue 要先替换上一项的 forward、scroll 等 | 用缺失的 current 构造 URL，实验站出现含 undefined 的错误目标，replaceState 失败，回退调用也失败 |

核对 [history 4.10.1 的 push](https://github.com/remix-run/history/blob/v4.10.1/modules/createBrowserHistory.js)与 [Vue Router 4.2.4 的 useHistoryStateNavigation](https://github.com/vuejs/router/blob/v4.2.4/packages/router/src/history/html5.ts)。Vue 先修改前一项再追加下一项，浏览器里只有一份当前 state。这里的具体错误文本取决于版本与站点地址，不能概括为所有 Vue 和 React 都不能共存。

换成 Vue 音乐与 Vue 插件，`q-two-vue` 没有上述异常。插件到 `/v0.5/voice-list?at=two` 时，音乐主题也跟到了列表。换成内存插件后，`q-memory` 两次内部切换都不改主题地址。两份路由库共享 state 即使结构碰巧相容，也没有获得独立的游标。

## 7. Freelog 接入设计，从现有地址走到新地址

**这里是建议，不是当前 dev 分支行为。** 先跟踪一遍用户实际入口，再选择改动点。

| 入口 | 当前行为 | 建议的职责 |
| --- | --- | --- |
| [PC 启动](../../packages/pc-ui/src/App.tsx#L248-L271)、[移动启动](../../packages/mobile-ui/src/App.tsx#L287-L310) | 主题以 null 进入挂载流程，按产物选择 iframe 等。两端单独的授权应用使用 pure | 运行时先确定节点与公开路径前缀，只允许一个活动主题负责默认公开导航 |
| [应用身份](../../packages/freelog-runtime-core/src/structure/widget.ts#L109-L129)、[参数合并](../../packages/freelog-runtime-core/src/structure/widget.ts#L273-L289) | 主题命名 theme，插件动态命名。默认 search，后面的参数展开还可以覆盖前面的值 | 按角色选择默认值，合并后校验。主题 native，普通插件优先局部内存，MicroApp 配 pure 作补充 |
| [公开类型](../../packages/freelog-type/src/widget.ts#L93-L137) | 接口列出的路由选项与引擎支持范围不同 | 将内部主题策略和可由插件选择的选项分开。不能仅在类型里加 native 就交付 |
| [SDK 路由对象](../../packages/freelog-runtime-core/src/structure/freelogApp.ts#L77-L86) | 直接暴露 microApp.router | 对插件提供局部导航和显式请求主题跳转两种能力。不要把宿主遍历当插件返回 |
| [地址生成](../../packages/freelog-runtime-core/src/structure/widgetUtils.ts#L14-L52)、[微信分享](../../packages/freelog-runtime-core/src/structure/share.ts#L107-L118)、[分享映射](../../packages/freelog-runtime-core/src/structure/share.ts#L255-L295) | 当前逻辑依赖按应用名编码的查询参数。微信链只抽取 search，部分分支重新从 origin 拼地址 | 统一从公开路由记录生成链接，平台中转单独携带路径、查询与片段，旧链接只在入口解一次 |
| [登录目标](../../packages/freelog-runtime-core/src/structure/loginWindow.ts#L33-L39)、[移动端回跳](../../packages/mobile-ui/src/App.tsx#L459-L480) | 新窗口使用 autoClose，同页跳转带 goTo | 保留统一登录分支。携带当前完整公开地址，返回后用新实例恢复主题，不恢复旧闭包 |

### 两种部署约定只选一种

- **版本在路径上**。`/v0.5/detail?id=7`。适合需要公开保留运行时版本的节点。网关、路由器、分享与域内回跳都应认识相同前缀。
- **版本由节点解析**。`/detail?id=7`。网关根据域名、节点配置选择运行时，静态资源仍可带版本。需要先确认节点服务已为该范围提供文档回退，且不会与平台保留路径冲突。

本轮实测第一种。未替产品决定线上是否移除 `/v0.5`。若旧地址是 `/v0.5?theme=%2Fhome&w652207=%2F`，只改新挂载参数并不会自动把历史分享地址转换成首页。

### 公开地址的单次转换流程

1. 在路由器启动前判断是否为旧入口。使用现有解码规则处理 theme，校验该节点和版本允许的站内路径，拒绝外部目标和越界。已有完整新路径与旧字段冲突时明确优先级。
2. 分开平台启动参数、业务查询、片段与临时面板信息。开发态的 [dev、auth、devconsole](../../packages/freelog-runtime-core/src/structure/dev.ts) 和按应用名替换入口的参数需在原有环境中消费，不自动传播到公共分享链接。不要按一个宽泛的字母前缀删除任意业务参数。
3. 公开目标若确实不同，只 replace 一次。首次加载不额外 push 一条迁移记录。`convert` 样例用一个固定白名单目标验证转换和刷新，不声称覆盖任意旧编码。
4. 初始化并登记正确的首条主题记录。若宿主需要改页，将命令交给当前主题路由器。不要在宿主先 push，再让主题 push 一次。`with-host` 和 `frame-host` 证实单独从宿主直接写也可能只有地址更新。
5. 统一登录跨文档返回时以实际到达的 URL 为准。旁仓 user 提交 `df0ea4c` 的 `packages/user/src/models/loginPage.ts` 第 126–142 行区分账户，新账户分支可能仅回到 origin。若要求换号仍回原书，需要产品和 user 站协同，不能靠前端历史栈自行假设。

### 插件是否允许生成公开链接

允许插件表达分享意图，例如“把作品 7 的第 2 页分享出去”。由主题把意图转为稳定的公开路由。如果某个面板确实需要可分享或浏览器后退关闭，就把它定义为一种公开导航，并重新确定一次后退的期望。**留在纯内存的面板无法只靠复制地址恢复**。同源 JS 沙盒也无法把这项协作约定变成针对恶意代码的权限边界。

[下一篇 · 逐条检查 71 个浏览器场景与源码入口](15-routing-lab.md) · [返回框架对照](README.md)
