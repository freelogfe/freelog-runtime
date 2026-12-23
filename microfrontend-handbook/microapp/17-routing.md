# 17 一条浏览器历史，MicroApp 怎样让主题和插件各有自己的地址

[学习地图](README.md) · [先在浏览器里手写路由](../foundations/deep/microfrontend-routing.md) · [主课 17 的两个阅读器实验](17.md) · [两套框架的路由对照](../framework-comparison/14-routing.md)

打开音乐节点，在首页点进一张专辑。播放器插件在右边从“列表”切到“歌词”，再切到“音效”。用户按浏览器后退，期待回到首页。用户按插件里的返回，期待回到歌词。再把专辑页链接发给朋友，朋友应该能直接打开这张专辑。

试着给这三个动作分别画一个箭头。

```text
浏览器后退         /v0.5/album/7  →  /v0.5/home
播放器自己的返回   /effects       →  /lyrics
新标签打开         空白页面       →  /v0.5/album/7
```

**后退要找上一条记录，分享只能带走地址，插件返回还需要自己的顺序。** “URL 好看”“后退次数正确”“每个插件能独立返回”要分别验收。这一篇从这三件事推导本地 MicroApp 的五种模式，再把同一份代码放进 with、iframe 两种沙盒。

## 1. 先自己实现，为什么会需要五种模式

### 第一步　只给每个插件一个 location

设插件路由器调用 `history.pushState({ tab: 2 }, '', '/lyrics')`。我们给它一个对象保存当前路径，并让它每次从那里读。能解决两个插件都要叫 `/lyrics` 的问题吗？能。那点“返回”时，上一页在哪？

```js
{
  const a = { path: '/list' }
  const b = { path: '/chapter/7' }
  a.path = '/lyrics'
  a.path = '/effects'
  console.log(a.path, b.path) // /effects /chapter/7
  // 现在只看 a，已经无法知道上一页是 /lyrics 还是 /list。
}
```

为每个应用保存**当前位置**很便宜。要获得带前进和后退的私有历史，还得再存一串记录和游标。MicroApp 的 `pure` 在普通 History API 写入上接近上面的模型。这个细节决定插件返回能否交给浏览器。

### 第二步　让浏览器替我们记住过去

如果每个应用都需要参与浏览器的后退，就把各应用的当前位置存进当前的浏览器记录。以下是普通对象模型，可直接在控制台执行，不会碰到真实的浏览历史。

```js
{
  function tryMode(mode) {
    const first = { url: '/v0.5/home', tabs: {} }
    const entries = [first]
    let plugin = '/list'
    function push(name, value) {
      if (name === 'player') plugin = value
      if (mode === 'pure' && name === 'player') return
      const last = entries.at(-1)
      const next = { url: last.url, tabs: { ...last.tabs, [name]: value } }
      if (name === 'theme') next.url = value
      if (name === 'player' && mode === 'search') {
        const u = new URL(last.url, 'https://example.test')
        u.searchParams.set('player', value)
        next.url = u.pathname + u.search
      }
      entries.push(next)
    }
    push('theme', '/v0.5/album/7')
    push('player', '/lyrics')
    push('player', '/effects')
    const previous = entries.at(-2)
    return [mode, entries.length, entries.at(-1).url, previous.url, previous.tabs.player ?? plugin]
  }
  console.table(['search', 'state', 'pure'].map(tryMode))
}
```

| 插件策略 | 记录数，含初始页 | 最后一条 URL | 后退一步的 URL | 后退后插件若仍挂载 |
| --- | ---: | --- | --- | --- |
| search | 4 | /v0.5/album/7?player=%2Feffects | /v0.5/album/7?player=%2Flyrics | /lyrics |
| state | 4 | /v0.5/album/7 | /v0.5/album/7 | /lyrics |
| pure | 2 | /v0.5/album/7 | /v0.5/home | /effects |

注意 state 行。**同一个地址可以对应三条连续历史记录。** 即使浏览器地址栏一字没变，用户仍要后退三次才离开专辑页。还要考虑用户已经后退到首页的场景，此时插件再 push，会从这个位置开出新分支，挤掉用户本来可以前进到的专辑。要保住原先的前进路线，就不能让这种插件操作进入宿主历史。

模型故意省略首次挂载、编码细节和实际事件。它只模拟当前条目和一次后退，最后一列假设插件在主题换页时仍存在。稍后会看到，真实实现还可能把插件的参数和主题保存的旧路径带到同一条记录里。

### 第三步　为主题破一次例

把 `/v0.5/album/7` 直接写进地址栏，朋友不用知道应用名也能打开。这种待遇一次只给一个主页面。插件要是也把自己的 `/effects` 写进去，用户分享出去的地址就变成了音效页。

接着还要决定子应用读取 `location.origin` 时看到谁。主题脚本可能从资源域加载，页面却在节点域。把“谁能写路径”和“读到哪一个来源”拆开，就自然得到 `native` 与 `native-scope` 两个选项。

| 当前子应用的模式 | 普通 push 写到哪里 | 是否占真实历史一步¹ | 新标签只凭 URL 通常能恢复什么 |
| --- | --- | --- | --- |
| search | 宿主 query 里的应用名，也保存状态 | 是 | 该应用参数编码的页面路径 |
| state | 当前 URL 文本保持不变，路径进入宿主 state | 是 | URL 里原有的信息，缺少插件路径 |
| pure | 更新应用自己的位置 | 否 | 插件入口或默认页 |
| native | 写宿主完整路径，代理的来源视角用宿主 | 是 | 主题公开路径 |
| native-scope | 同样写宿主路径，代理的来源视角用子应用 | 是 | 主题公开路径 |

¹ 表格假设应用已激活、沙盒开启、调用代理 `pushState` 成功且历史未到存储上限。`replaceState` 改的是当前项。整页跳转、宿主 API、hash 赋值和浏览器遍历稍后另测。上游[路由文档](https://github.com/jd-opensource/micro-app/blob/master/docs/zh-cn/router.md)说明设计用途，以下实现按[本地分支](07-版本基线.md)核对。

## 2. 为什么 JS 沙盒选完了，路由模式还要再选

回忆 [with 里的名字解析](09-with-bindings.md)。业务脚本里的 `history` 查到什么，决定这次调用能不能经过 MicroApp。再回忆 [iframe 里的执行窗口](10-iframe-realm.md)。浏览器就算给了另一份原生窗口，用户手上仍然只有一个标签页的前进与后退。HTML 规范会将[子文档的导航合并进同一条会话历史](https://html.spec.whatwg.org/multipage/browsing-the-web.html#navigation-and-session-history)。

两条入口在这里汇合。

```mermaid
flowchart TB
  W["with 脚本访问 history"] --> P["以宿主 History 为目标的代理"]
  I["iframe 脚本访问 history"] --> F["改写子窗口原有 History 的几个方法"]
  P --> M["createMicroHistory 定义 push / replace"]
  F --> M
  M --> D{"当前应用是 pure 吗"}
  D -->|"否"| B["计算宿主 URL 与 state，写真实记录"]
  D -->|"是"| C{"应用路径变了没"}
  B --> C
  C -->|"变了"| L["更新应用位置并执行导航回调"]
  C -->|"相同"| S["跳过应用位置更新"]
  L --> U["with 修改 URL 对象"]
  L --> V["iframe 用子窗口原始 replaceState 同步"]
```

- **with 怎么接线。** [patchRouter](../../packages/micro-app2/src/sandbox/with/index.ts#L540-L561) 用属性访问器把 location 和 history 暴露给脚本。前者内部持有 URL 对象，后者[截获 pushState、replaceState 和 state](../../packages/micro-app2/src/sandbox/router/history.ts#L91-L113)。读取其他成员时可能拿到绑定宿主的原生方法。
- **iframe 怎么接线。** [iframe 的 patchRouter](../../packages/micro-app2/src/sandbox/iframe/router.ts#L19-L71) 先保存子窗口自己的 replaceState，再把 pushState、replaceState 和 go 装进子窗口的原生 History。它还把 scrollRestoration 转接到宿主。子窗口真正的地址变化通过[保存的 replaceState](../../packages/micro-app2/src/sandbox/router/location.ts#L346-L365)完成。这样一次常规导航写完宿主记录后，同步子窗口位置无需再 push 一条。
- **两边如何选模式。** 元素读取 [router-mode](../../packages/micro-app2/src/micro_app_element.ts#L547-L569)，经过 [initRouterMode](../../packages/micro-app2/src/sandbox/router/core.ts#L328-L346)。优先级为元素的旧禁用开关、元素模式、全局旧禁用开关、全局模式、默认 search。有效的 `disable-memory-router` 对应 native。未知值最终回落到 [search](../../packages/micro-app2/src/constants.ts#L86-L101)。

因此 `iframe: true` 没有替你选 native。`native` 也仍然要读 MicroApp 的路由信息。如何确认？在应用里记录 `window.location.pathname`，到宿主记录同一时刻的 `location.pathname`、`history.state` 和 `microApp.router.current.get(name)?.fullPath`。切换模式，先别动沙盒。

## 3. 从一条复杂地址倒推读取规则

假设你第一次点开音乐节点，看到下面的地址。

```text
/v0.5?theme=%2Fhome&w652207=%2F
```

现在主题调用 `history.pushState({ scroll: 180 }, '', '/reader?id=7&tab=note#p2')`。要保留插件参数和版本前缀，外层就必须知道哪一个 `&` 分隔应用、哪一个 `&` 属于文章。亲手按本地 [encodeMicroPath](../../packages/micro-app2/src/sandbox/router/core.ts#L80-L104) 处理一次。

```text
内层完整路径     /reader?id=7&tab=note#p2
替换分隔符       /reader?id%M27%M1tab%M2note#p2
encodeURIComponent 后
%2Freader%3Fid%25M27%25M1tab%25M2note%23p2
最终浏览器路径
/v0.5?theme=%2Freader%3Fid%25M27%25M1tab%25M2note%23p2&w652207=%2F
```

这里的 `%25` 编码的是临时标记中的百分号。框架的 [parseQuery 和 stringifyQuery](../../packages/micro-app2/src/libs/utils.ts#L570-L620) 自己拆、合原始片段。把 `router.encode` 的结果又交给 `URLSearchParams.set`，后者还会再编码一次百分号。要区分“内层已经有占位符”和“外层工具重复编码”，可以直接记录 encode 前、后与浏览器最终地址，别只数斜线。

继续对照 [setMicroPathToURL](../../packages/micro-app2/src/sandbox/router/core.ts#L152-L202) 和 [getMicroPathFromURL](../../packages/micro-app2/src/sandbox/router/core.ts#L116-L144)，可以预测两个容易踩到的边界。

1. 宿主只有 hash，没有 search，写入会进 hash 的 query。例如 `/v0.5#/home?theme=%2Freader`。即使这个 hash 只是锚点，代码也只看有没有 hash 和 search。
2. 地址同时有 `?theme=%2Fnew#/home?theme=%2Fold`，读取先命中 hash 里的旧值。之后的写入又因已有 search 而落到前半段。当前画面可能切到了新页，刷新却回到旧页。要迁移旧链接，先认出两份参数、确定哪份有效、移除另一份，再启动应用。

再看同一次写入保存的结构。[setMicroState](../../packages/micro-app2/src/sandbox/router/core.ts#L33-L77) 浅合并当前宿主记录和其他应用的槽位，为本应用保存下面这部分。

```js
({
  __MICRO_APP_STATE__: {
    theme: {
      fullPath: '/reader?id=7&tab=note#p2',
      state: { scroll: 180 },
      mode: 'search'
    }
  }
})
```

这里的 fullPath 负责定位，state 负责这一次导航附带的数据。**复制 URL 可以带走文章地址，不能带走滚动位置 180。** 同一个标签页刷新可能保留当前条目的 state，另开一个空白标签粘贴 URL 没有这份先前的条目。state 模式下这个差别更明显，只有前者有机会恢复插件页面。

## 4. 把启动、写入、后退连成一次时间线

### 4.1 第一次启动，先看“已经有路径吗”

[with.start](../../packages/micro-app2/src/sandbox/with/index.ts#L131-L171) 和 [iframe.start](../../packages/micro-app2/src/sandbox/iframe/index.ts#L161-L201) 先初始化位置，再登记宿主 popstate 监听。顺着 [initRouteStateWithURL](../../packages/micro-app2/src/sandbox/router/index.ts#L69-L108) 给三个新窗口代入相同公开地址 `/v0.5/album/7`，假设 history.state 为空且没有 default-page。

| 模式 | 第一次取路径 | 继续做什么 |
| --- | --- | --- |
| native / native-scope | 没有自己的 fullPath，就读宿主地址 | 更新子位置，不一定为当前条目预写自己的 state |
| search / state | 查不到对应 query 或条目 | 从应用入口取得位置，经 replace 补到当前条目 |
| pure | 缺少一次性路径 | 保持应用入口位置，不向宿主补常规记录 |

如果确实传了默认页，只在没有可恢复路径时用。`native` 一般能读到宿主的 `/` 或更长路径，因此不能用 `default-page` 替主题决定版本根路径该跳哪页。让主题路由表直接定义根路径的行为。

### 4.2 主题主动 push，谁先看到新的 URL

断点从 [createMicroHistory](../../packages/micro-app2/src/sandbox/router/history.ts#L53-L89) 开始。让主题从 `/v0.5/home` 去 `/v0.5/album/7`。

1. 将相对地址按应用当前 href 解析，截出 pathname、search、hash。若是 `'/album/7'`，前导斜杠会从根开始，原来的 `/v0.5` 不会自己回来。
2. 除 pure 外，算出写入宿主的路径和 state。经过 [nativeHistoryNavigate](../../packages/micro-app2/src/sandbox/router/history.ts#L124-L171)，用该框架保存的原生方法写宿主 history。
3. 只有 search 且外层路径真的变化时，这个分支会同步向宿主派发合成 popstate。子脚本直接 push 时带 `onlyForBrowser=true`，MicroApp 的子应用恢复监听会跳过。监听器内立即读取 router.current，有机会看到旧值。
4. 接着才比较应用路径。变化时调用 updateMicroLocation，更新位置和导航回调。仅改 state、路径不变时，分支跳过。应用自己的路由器通常已经知道这次主动导航，不应再依赖一次浏览器 popstate 来刷新视图。

宿主主动调用 `microApp.router.push({ name: 'player', path: '/lyrics' })` 又怎样？看 [handleNavigate 和 createNavigationMethod](../../packages/micro-app2/src/sandbox/router/api.ts#L103-L157)。它先要求实例处于可操作状态，再等 sandboxReady。search 让事件回到恢复监听，其他模式直接调用 updateMicroLocationWithEvent 通知子应用。search 的恢复任务可能仍在排队，`await router.push(...)` 返回不能证明子组件已经渲染完成。

### 4.3 按下后退，先看监听条件，再找对应路径

浏览器已经切换到过去的条目。这时旧的主题页面、当前浏览器路径与应用快照可能是三个不同值。按以下顺序定位。

```text
浏览器 popstate 到达
  → 活动实例？非隐藏、非预渲染、没有 onlyForBrowser？
  → native 两种模式还须满足「宿主 state 为假值，或有自己那一项」
  → 将恢复排到之后的任务
  → 执行任务时重新读取地址和 state
  → 能找到应用路径就更新位置
  → 对仍有沙盒的实例派发应用 popstate，hash 若变化再派发 hashchange
```

[接收条件](../../packages/micro-app2/src/sandbox/router/event.ts#L39-L88)与[派发函数](../../packages/micro-app2/src/sandbox/router/event.ts#L99-L125)之间隔着一次调度。`router-event-delay` 只影响等待时间，无法把一份缺少标记的旧记录变成有效条目，也不会为同一批快速点击固定各自的快照。

**用一条确实能复现的记录解释 native 后退错位。** 挂载前，在宿主给当前条目写 `{point: 2}`。主题 native 启动时从 URL 读出当前位置，不补主题槽位。接下来应用 push 到 `/notes/7`，再 back。浏览器回到 `?h=2`，那条 state 是真值又没有本应用信息。过不了第二道判断，应用仍停在 `/notes/7`。

把旧记录换成 null，就能继续往下读。若旧记录里已有自己的 fullPath，取值时优先使用它，必要时甚至会[替换浏览器路径](../../packages/micro-app2/src/sandbox/router/location.ts#L367-L389)使两边一致。三种记录的原始对照见[第 17 课](17.md)和[七组基础路由回放](../labs/routing.md)。

这也解释了一种更加隐蔽的故障。宿主在应用运行时同地址替换 state，框架的 [reWriteHistoryMethod](../../packages/micro-app2/src/sandbox/router/history.ts#L195-L239) 在满足条件时保留旧槽位，缺少 native 应用信息时还可能补出空 fullPath 的条目。但在框架安装前写下的记录、或绕过该包装写入的记录，不会自动获得相同的修补。**测试后退必须保留“首次挂载前”的那一步。**

## 5. pure 能挡住哪些导航，哪些还会影响宿主

先严格定义目标。插件内切两次页，外部地址和宿主 state 不改，不增加条目，不截断原有前进路线。插件自己的“上一步”只移动插件游标。整页重载也不应发生。我们先测试前几项，再设计能满足全部要求的方案。

### 同一个按钮，换六种调用

给宿主准备两步 `?h=1`、`?h=2`，当前在第二步。插件叫 alpha，入口 `/alpha/`，模式 pure。下表**每行独立开一份页面**。两种沙盒都使用经典入口，子脚本里的 `window` 经过沙盒。宿主与插件各自记录事件。

| 场景 | 发起方和操作 | 宿主结果 | 插件最终位置及通知 |
| --- | --- | --- | --- |
| push | 插件 `history.pushState({n:7}, '', '/notes/7')` | 保持 h=2，新增 0 条 | /notes/7，没有收到事件，state 为 null |
| api | 宿主 `microApp.router.push({name:'alpha', path:'/notes/7', state:{n:7}})` | 保持 h=2，新增 0 条 | /notes/7，收到一次 popstate，事件 state 为 null |
| hash | 插件 `window.location.hash = 'part'` | 保持 h=2，新增 0 条 | /alpha/#part，依次收到 popstate、hashchange |
| back | 插件先 push，再 `history.back()` | **退到 h=1** | 仍是 /notes/7，却收到一次 popstate |
| go | 插件先 push，再 `history.go(-1)` | **退到 h=1** | 仍是 /notes/7，却收到一次 popstate |
| href | 插件 `window.location.href = '/notes/9'` | 保持 h=2，新增 0 条，**宿主整页重载** | 重新挂载，位置为 /notes/9 |

前三行都没有真实 push，子应用收到的事件却不一样。最后三行也没有新增记录，插件已经影响主页面。这正是只看 `history.length` 会漏掉的差异。

### 为什么插件的返回能带走主题

打开 [createMicroHistory](../../packages/micro-app2/src/sandbox/router/history.ts#L78-L99)，做一次反向推理。如果 pure 真的有一份独立栈，那么它在哪里给 A 保存了一组 entries 和一个 index？按 back 时又在哪里减少 index？这里找不到这样的实现。

- with 代理特判的是 pushState、replaceState、state。back 和 go 这类方法会绑定到原来的 History。
- iframe 把 go 转给宿主，back 仍是子窗口自己的浏览器方法。两种调用在本次两条宿主记录的设置中都使标签页回到第一步。不能把 iframe 的 back 解释成框架重写了同一个函数。
- `microApp.router.back()`、`forward()`、`go()` 走[宿主原始历史](../../packages/micro-app2/src/sandbox/router/api.ts#L177-L182)，没有应用名参数。传参不可能让这三个方法突然变成插件专用返回。

再按第 4 节的事件流程走一遍。pure 不受 native 的状态过滤。虽然没有可恢复的插件路径，`updateMicroLocationWithEvent` 仍会通知子应用。若一个监听器将“收到 popstate”直接解释为“上一条笔记”，用户离开主题页面时就会额外改变笔记。读取业务真正依赖的路径、参数和状态后再判断。

### 为什么改 href 会整页重载

在 [location 的 commonHandler](../../packages/micro-app2/src/sandbox/router/location.ts#L91-L155) 中，目标和代理看到的来源相同，但 pathname 改变了。pure 把宿主写入方式改成 replaceState，保留宿主地址文本，将 `/notes/9` 存入当前条目里本应用的字段，随后执行宿主 reload。新页面启动，读取这个一次性路径，再[从当前条目移除](../../packages/micro-app2/src/sandbox/router/index.ts#L69-L82)。

怎么验证中途真刷新了？href 行的入口 HTML 和 entry.js 均请求两次。第二次启动后，`performance.getEntriesByType('navigation')[0].type` 是 `reload`。应用恢复后宿主 state 又只剩 `{point:2}`。只检查操作的起点和终点会错过中间那一次宿主写入。

只改 [hash 属性](../../packages/micro-app2/src/sandbox/router/location.ts#L283-L304) 是另一条路径。若是 [pathname、search 赋值](../../packages/micro-app2/src/sandbox/router/location.ts#L269-L282)、跨来源 href、普通链接的默认跳转，或者整项 `window.location = ...`，也得分别检查。对比 [with 的整项 setter](../../packages/micro-app2/src/sandbox/with/index.ts#L544-L553) 和 [iframe 的窗口 setter](../../packages/micro-app2/src/sandbox/iframe/window.ts#L187-L198)，它们有直接操作宿主的路径。给插件选了 pure，依然需要约束站内导航入口。

## 6. 再用两个小反例验证 state

### 同一路径，只换状态，为什么 iframe 仍读到旧值

在 state 模式下，插件执行下面这两行，每次都到宿主和子应用分别读一次。

```js
history.pushState({ n: 7 }, '', '/notes/7')
history.replaceState({ n: 8 }, '', '/notes/7')
```

| 场景 same | 宿主的 `__MICRO_APP_STATE__.alpha.state.n` | 插件读 `history.state.n` | 宿主历史比挂载前多几条 |
| --- | ---: | ---: | ---: |
| with | 8 | 8 | 1 |
| iframe | 8 | **7** | 1 |

按第 2 节的图走。第二行照常写宿主，接下来因为目标路径和现有路径相等，跳过 [updateMicroLocation 的调用](../../packages/micro-app2/src/sandbox/router/history.ts#L61-L74)。with 每次读 state 都到宿主取本应用的字段，iframe 的原生 History.state 却仍是最后一次同步到子文档的副本。它恰好停在 7。两个沙盒都没有多触发一次路径变化的导航回调。

如果你在维护这个引擎，可以先把它变成一条回归用例。路径没变且子文档存在时，单独验证是否应该同步当前子条目的 state。修复时要保留“不多发一次 popstate、不多写一条历史、不误触发路径守卫”的性质，不能简单再走一次完整导航。此处只给出验证方向，没有变更引擎。

### 存进去的 0 去了哪里

将第二行替换成 `history.pushState(0, '', '/notes/8')`，让路径也改变以排除上一种问题。场景 states 中，宿主字段是数字 0，两边的子应用读数却都为 null。

[写入时](../../packages/micro-app2/src/sandbox/router/core.ts#L33-L52)使用 `microState ?? null`，保留 0。[读取时](../../packages/micro-app2/src/sandbox/router/core.ts#L68-L77)使用 `...state || null`，0 变为 null。iframe 在同步子窗口时也调用同一个读取函数。因此排查表单流程、滚动恢复和页码时，要区分“没存”“存了又被覆盖”和“读取时做了转换”。

## 7. 让 Freelog 的主题地址像普通网站

### 先把当前入口找对

在 [PC](../../packages/pc-ui/src/App.tsx#L249-L270) 和 [移动端](../../packages/mobile-ui/src/App.tsx#L288-L309) 搜 `mountExhibitWidget(null, ...)`。两处都给主题传属性、依赖及容器，并依据资源的 bundleTool 选择是否用 iframe。这里没传主题专用的路由模式。另一个直接调用 renderApp 并显式给 pure 的 [PC 授权应用](../../packages/pc-ui/src/App.tsx#L152-L164)和[移动授权应用](../../packages/mobile-ui/src/App.tsx#L178-L190)是不同入口。

继续进入 [widget.ts 的命名逻辑](../../packages/freelog-runtime-core/src/structure/widget.ts#L109-L122)。无调用方名称时，主题的应用名固定为 theme。展品插件使用 w、摘要及可选序号，依赖插件还会[结合顶层展品与文章](../../packages/freelog-runtime-core/src/structure/widget.ts#L207-L226)命名。现在能看懂旧地址里的 theme 和 w652207 是怎么来的了。

这些路径最终到同一个 [mountApp](../../packages/freelog-runtime-core/src/structure/widget.ts#L259-L290)。这里有三个层次容易混淆。

1. [公开类型](../../packages/freelog-type/src/widget.ts#L93-L110)给 router-mode 的候选是 search、pure、state，另有旧开关 disable-memory-router。
2. mountApp 先把局部变量设为 search，仅在传入 pure 或 state 时更换。因此没有显式选项的主题会得到 search。
3. 组装最终参数时，`...renderWidgetOptions` 位于 `"router-mode": routerMode` 后。调用方若另给同名属性，实际对象以展开后的值为准。单看日志里的 routerMode 不足以证明最终模式。将来要由平台保证角色对应的模式，需要在合并完选项后决定最终值，并一起处理优先级更高的旧开关。

### 从真实博客主题反推改造顺序

[博客主题的入口](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【4】blog-theme/src/main.ts#L17-L46)在 mount 时调用无参数的 `createWebHistory()`。它的[路由表](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【4】blog-theme/src/router/index.ts#L3-L26)包含 /home、/reader、/signedList 和未知路径转首页，页面的 [switchPage 与 routerBack](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【4】blog-theme/src/utils/hooks.ts#L18-L31) 最后调用 router.push 和 router.back。这里按固定提交核对代码，没有声称真实节点已改成以下配置。

假设对外要保留版本前缀，分享链接为 `/v0.5/reader?id=7`。没有配置匹配的 base、页面也没提供合适的 base 元素时，把整条 pathname 直接送给上述路由表，`/v0.5/reader` 匹配不到 `/reader`，很可能走兜底首页。用户会认为“刷新后阅读页丢了”，其实决定结果的是初次匹配。

```text
来自地址栏         /v0.5/reader?id=7
删去一次公开前缀          /reader?id=7      → 匹配 /reader
主题内部跳转              /signedList       → 路由器生成地址
写回地址栏         /v0.5/signedList
```

下面是验证方案，预设运行时已选定保留 `/v0.5`。若产品使用根路径或将版本移到内部配置，基路径要按实际公开地址调整。框架的 `baseroute` 只给出值，不能代替每个路由器处理路径。

```js
// 宿主的概念接线，themeEntry 为已取得的资源地址
await microApp.renderApp({
  name: 'theme',
  url: themeEntry,
  container: themeContainer,
  'router-mode': 'native',
  baseroute: '/v0.5'
})
```

```js
// 主题 mount 内，沿用主题的 routes
const base = window.__MICRO_APP_BASE_ROUTE__ || '/'
const history = VueRouter.createWebHistory(base)
const router = VueRouter.createRouter({ history, routes })
console.log(router.resolve('/reader?id=7').href) // /v0.5/reader?id=7
```

将 [Vue Router 的 base](https://router.vuejs.org/api/functions/createWebHistory.html)接到公开前缀后，组件仍然操作业务路径。资源入口地址由加载器负责，不要将展品包下载地址当作公开前缀。宿主要允许整个主题路径范围继续显示同一个容器，刷新深路径时服务端还得能返回正确版本的运行时页面，真实静态文件和接口按自身规则处理。

### 为什么不能只给主题换一个模式

先看 guard 与 origin 两组。资源服务器和页面服务器在回环地址的不同端口，资源服务允许跨源读取，iframe 执行文档仍从宿主同源的 /blank 创建。两组都显式传 `baseroute: '/v0.5'`，让子脚本直接 push `/notes/7`。

| 实测经典脚本 | 读到的 window.location.port 来自 | 读到的 __MICRO_APP_BASE_ROUTE__ | 浏览器最终路径 | 新增记录 |
| --- | --- | --- | --- | ---: |
| native | 节点服务器 | /v0.5 | /notes/7 | 1 |
| native-scope | 资源服务器 | /v0.5 | /notes/7 | 1 |

[location 的代理读取分支](../../packages/micro-app2/src/sandbox/router/location.ts#L225-L249)解释来源差异。两边都没有替直接写入自动拼上前缀。表中的 origin 视角也只说明代码读到了什么，不能据此推断文档实际来源、同源策略或 Cookie 范围。

再只改一个变量，入口用 `<script type="module">`，沙盒仍用 iframe。模块增加 `new URL(import.meta.url).port` 作为对照。结果很值得单列。

| 入口 | 脚本 URL 的端口 | 代码读到的 window.location.port | 写完后的宿主路径 |
| --- | --- | --- | --- |
| iframe + native 模块 | 资源端口 | 宿主端口 | /notes/7 |
| iframe + native-scope 模块 | 资源端口 | **宿主端口** | /notes/7 |

把 [经典脚本的包装](../../packages/micro-app2/src/source/scripts.ts#L670-L685) 展开，window、location 是框架传进来的形参。切到[原生模块](../../packages/micro-app2/src/source/scripts.ts#L621-L639)，浏览器在子文档内解析模块，使用该窗口的全局绑定。[iframe/window.ts](../../packages/micro-app2/src/sandbox/iframe/window.ts#L153-L165) 的代理只覆盖走到这个代理的读取。原生模块直接读到执行文档自己的窗口，子文档与宿主同源。History 的方法已经装到子窗口原生对象上，所以这里仍能把 push 送到宿主。**入口脚本从哪里下载、哪个文档负责执行、哪一层改了 history，是三条不同的线索。**

最后核对已有的 [mapShareUrl](../../packages/freelog-runtime-core/src/structure/share.ts#L255-L294)。命中分享映射时，它会组装应用名和编码路径，以 origin 加 query 替换当前记录，随后重载。若要把对外地址转换为主题路径，分享入口、生成链接、页面默认跳转与登录后返回目标也要共用同一条公开地址规则。仅仅让一个普通按钮能写出漂亮地址，还没有完成这项工作。

## 8. 给插件增加真正的局部返回

纯展示的卡片可以完全不建路由，用一个当前选项值即可。若播放器有多步向导、列表详情、未提交表单，需要自己实现或使用现成的内存路由。这个最小版本展示它比 pure 多保存了什么。

```js
{
  function makeHistory(initial) {
    const items = [initial]
    let index = 0
    return {
      get current() { return items[index] },
      push(path) {
        items.splice(index + 1, items.length, path)
        index++
      },
      replace(path) { items[index] = path },
      move(delta) {
        const target = index + delta
        if (target < 0 || target >= items.length) return false
        index = target
        return true
      }
    }
  }
  const player = makeHistory('/list')
  player.push('/lyrics')
  player.push('/effects')
  player.move(-1)
  console.log(player.current) // /lyrics
  player.push('/queue')
  console.log(player.move(1), player.current) // false /queue
}
```

`splice` 只裁掉插件自己的前进分支。若已经退到插件第一页，按钮可以禁用或由产品决定关闭浮层，**不要顺手调用浏览器 back**。每次挂载独立创建一份对象，卸载时释放引用。若需保活，先约定沿用还是重置。

实际应用可用 [Vue Router 的 createMemoryHistory](https://router.vuejs.org/guide/essentials/history-mode.html#memory-mode) 或 [React Router 的 MemoryRouter](https://reactrouter.com/api/declarative-routers/MemoryRouter)。下面示意替换已有 Vue 插件的挂载入口，组件、路由表和容器来自原插件。

```js
async function mountPlayer(Root, routes, container) {
  const memory = VueRouter.createMemoryHistory()
  const router = VueRouter.createRouter({ history: memory, routes })
  const app = Vue.createApp(Root)
  app.use(router)
  await router.push('/list')
  await router.isReady()
  app.mount(container)
  return () => {
    app.unmount()
    memory.destroy()
  }
}
```

内存路由没有浏览器地址供它推断初始页，所以主动选 /list。主题层正常使用浏览器路由，插件的组件只使用本实例的 router。建议宿主对插件另选 pure，减少意外调用代理 push 时的外部写入。但插件主动写 location、调用全局 back 或自行注册全局导航监听，仍会绕开这份内存栈的设计。**需要独立返回的旧插件若绑定了浏览器 history，只切配置无法保证其行为。**

### 谁处理未保存的表单

可以做一个直接实验。先在宿主登记 `microApp.router.beforeEach(() => false)`，让主题 push 到另一页。guard 场景中后退栈照常增加，公开地址变为 /notes/7。看看 [runGuards 和 executeNavigationGuard](../../packages/micro-app2/src/sandbox/router/api.ts#L198-L233)，框架先写 router.current，接着调用 before 回调，没有读取 false，也没有等待 Promise，after 被留到空闲任务。

应用要阻止表单页离开，应在**决定是否提交导航的路由器**里先处理，例如 [Vue Router 的导航守卫](https://router.vuejs.org/guide/advanced/navigation-guards.html)。如果主题准备换页并销毁整个插件，插件私有路由器没有收到自己的导航请求。此时要由主题在离开前向仍挂载的插件询问可否关闭，或先保存草稿。整页关闭、强制刷新与原生跳转还需要额外的恢复设计。

## 9. 隐藏、退出和刷新各保留什么

读源码时把“以后还能看到旧页面”和“现在还能改浏览器历史”分别勾选。

| 操作 | 本地实现 | 维护时要验证的异常 |
| --- | --- | --- |
| 隐藏已加载的 KeepAlive 应用 | [隐藏时](../../packages/micro-app2/src/create_app.ts#L616-L638)与[重显时](../../packages/micro-app2/src/create_app.ts#L679-L699)专门移除、恢复 search 路由信息 | 其他模式不能照搬这对分支。重显时究竟以哪次状态为准 |
| 隐藏后调用宿主 router.push | 活动应用筛选排除隐藏和预渲染 | 留在旧闭包里的代理 history 是否还能写 |
| 从旧回调直接调用 history.pushState | [isEffectiveApp](../../packages/micro-app2/src/sandbox/router/core.ts#L260-L277) 只检查实例存在且非预取 | 仅凭事件分发排除了隐藏应用，推不出所有写入口都阻止了隐藏应用 |
| 停止沙盒 | [with.stop](../../packages/micro-app2/src/sandbox/with/index.ts#L187-L207)、[iframe.stop](../../packages/micro-app2/src/sandbox/iframe/index.ts#L209-L228)清理路由并解绑历史监听 | 已经排进任务队列的恢复动作是否还找到同名新实例 |
| 保留内部路由 | [clearRouteStateFromURL](../../packages/micro-app2/src/sandbox/router/index.ts#L117-L145) 根据 keepRouteState 和模式决定是否重置内部位置，同时处理当前浏览器条目与 current 映射 | 保留内部位置的前提是下次仍能复用，不能指望该选项跨整页刷新或重造对象 |

最后一个细节尤其影响多步插件。卸载时替换当前条目，只能改变用户此刻所在的这一项。先前已经写过的 search 或 state 历史不会被逐条删除。一个插件在登录弹窗里跳过三步，弹窗关闭后才打算“清掉步骤”，为时已晚。若这些步骤不应参与浏览器后退，设计时就不要往宿主 push。

## 10. 怎样独立复核这些结论

本篇的补充实验与[主对比实验](../framework-comparison/15-routing-lab.md)分别计数。Chrome 159.0.8154.113、Edge 139.0.3405.102 各执行 **22 个经典入口场景和 2 个 iframe 原生模块场景**。两个产品都使用 Chromium，未覆盖 Safari、Firefox 或线上节点。实际加载 `packages/micro-app2/lib/index.esm.js`，SHA-256 为 `e2fbbef4c38ac26a4839f9fea0f0a03832dda81e7f6b73282e851282e72f1a36`。

1. 本地回环服务返回入口、宿主、空白 iframe 和固定业务脚本。每个场景前重置测试目标页历史，再导航到新文件。挂载前用 replace 写 `{point:1}` 和 `?h=1`，用 push 写 `{point:2}` 和 `?h=2`，此时记录长度作为基线。别连续几十次在一个已饱和的历史上看 length。
2. 同一个名字 alpha，依次用 with 与 iframe，按场景选择 pure、state、native、native-scope。所有场景都传 `baseroute: '/v0.5'`，都登记返回 false 的 MicroApp beforeEach。宿主在安装沙盒前监听 popstate，子脚本记录自己的 popstate 和 hashchange。
3. 让子应用在 mount 时交出调用自己 history 与 location 的闭包，分别采样挂载后、操作后、遍历后。后退等待宿主事件，再等子应用恢复任务。href 用 sessionStorage 保存第一次现场，重载后检查第二次启动。
4. 校验 `trace` 的每行 `[阶段, 宿主路径, 条目数相对变化, 宿主 state, 子应用快照, router.current 路径]`，另查 `events`、`guards` 与服务器请求。经典入口每个浏览器 324 项读数断言，两份记录的场景内容一致。模块两组另外核对下载来源和执行窗口。

| 经典入口实验名，每项各两种沙盒 | 这里验证的事实 |
| --- | --- |
| push、api、hash、back、go、href | 第 5 节的六种写入与返回行为 |
| same、states | 第 6 节的同路径换 state 和数字 0 |
| missing | 第 4 节中缺少应用标记的旧条目 |
| guard、origin | 第 7 节来源与版本前缀，第 8 节回调返回 false |

**学完后的验收题。** 在主题中访问首页、专辑 A、专辑 B，再按一次浏览器后退到 A。打开播放器，切两次页，用插件按钮返回一次，再按浏览器前进。预期插件按钮只回到歌词，浏览器仍可到 B。若按钮带走了主题，检查 back 的接收者。若不能再前进到 B，检查插件是否在 A 上偷偷 push。若 B 地址正确但内容不对，检查那条记录中保存的主题路径与应用实际收到的事件。

[继续 · 与 qiankun 3 的路由隔离详细对照](../framework-comparison/14-routing.md) · [复核主实验](../framework-comparison/15-routing-lab.md) · [回到 MicroApp](README.md)

[下一篇 · 旧插件能否在 pure 模式下独立返回](18-virtual-history.md)
