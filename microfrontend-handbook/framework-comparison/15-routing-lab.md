# 15 双框架路由实验室，怎样证明一次后退没有走错

[回到设计对照](14-routing.md) · [从浏览器开始](../foundations/deep/microfrontend-routing.md) · [MicroApp](../microapp/17-routing.md) · [qiankun 3](../qiankun-v3/07-source/02-single-spa.md)

## 1. 先跑一条最能区分方案的路线

选择 `with-branch`、`frame-branch` 或 `q-branch`。从小说首页打开作品 7，退回首页，打开 Markdown 插件的两层测试路径，按插件上一步，再按浏览器前进。以下是三路共同读数，首项记作 0。

| 步骤 | 公共位置 | 小说视图 | 插件视图 | 旧作品 7 还在前进方向吗 |
| --- | --- | --- | --- | --- |
| init | 0 | /home | / | 尚未打开 |
| detail | 1 | /detail?id=7#p2 | / | 已在当前项 |
| back | 0 | /home | / | 在 |
| one | 0 | /home | /one | 在 |
| two | 0 | /home | /two | 在 |
| inner | 0 | /home | /one | 在 |
| forward | 1 | /detail?id=7#p2 | /one | 已在当前项 |
| back | 0 | /home | /one | 在 |
| branch | 1 | /detail?id=8 | /one | 由主题创建了新分支 |
| forward | 1 | /detail?id=8 | /one | 已无下一项 |

换 `with-state-seed`。主题退回时是首页，插件第一次 push 就把原有前进目标截掉。最后再 forward，页面仍是首页。这两条记录最好并排看，重点查 `entries`，只查地址栏或 length 容易误判。

## 2. 哪些是真的，哪些是实验替身

真实装载本地 MicroApp 构建和 qiankun 固定源码构建。每个场景都创建新标签目标、两处宿主容器、固定入口、独立的浏览器历史。子应用用生产模式经典脚本运行，MicroApp 通过 renderApp 的 data 和 UMD 生命周期接入，qiankun 使用 loadMicroApp 和 props。调度场景另走 registerMicroApps。没有安装或修改仓库依赖。

| 样例 | 本轮实际取用 | 主动替换或限定 |
| --- | --- | --- |
| [小说路由](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/router/index.tsx) | 提取 routeList 与 Router/Switch/Route/Redirect JSX。React 17.0.2、React Router DOM 5.3.4、history 4.10.1 | 页面组件换为显示 pathname、search、hash 的 Probe。省去账户、书架、网络与业务 hooks |
| [播客路由](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/router/index.js) | 提取路由表、首页和未知路径重定向，按 [Vue 2 入口](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/main.js#L56-L68) 使用 history 模式。Vue 2.6.14、Vue Router 3.5.3 | 保留路由匹配，替换懒加载视图。未装整个 Vuex 与播放器 |
| [音乐路由](https://github.com/freelogfe/freelog-sample-themes/blob/09515c222f0a7c3de2052d48319db751669ca7bd/【7】music-theme/src/router/index.ts) | 从 Git 对象读取整份路由逻辑，保留 myPush、afterEach 和 popstate 的记账。Vue Router 4.6.3 | 用小型对象代替 store，视图使用 Vue 3.3.4 的 RouterView 与 Probe。分别传入 `./` 和 `/v0.5`，没有启动音乐 Vite 项目 |
| [Markdown 插件](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【2】markdown-widget/src/router/index.ts) | 提取原有两条路由，使用 Vue 3.3.4 和 Vue Router 4.2.4。WebHistory 与 MemoryHistory 对照 | 用显示 fullPath 的组件代替正文。one、two 是测试动作，命中通配路径，不能解读为插件已有二级菜单 |

路由表来自本机相邻仓库。小说、播客基准为 `fd4fe48a303d93e1d940f63add5f6936a78c4b3c`。音乐来自另一提交 `09515c222f0a7c3de2052d48319db751669ca7bd`，避免把当前分支缺失的源码当成当前版本。Markdown 为 `abde96ac68ea69f0137cd404c89a8a797bcc7ae0`。两个框架的入口构建与[上次沙盒实验](13-sandbox-lab.md)的哈希相同。

### 浏览器与测量方式

- Chrome 159.0.8154.113、Edge 139.0.3405.102，均为 Chromium，1440 × 1080，独立临时配置，本地回环 HTTP 服务，禁止 HTTP 缓存。每个新目标先在宿主页交互，再执行受控命令。后退和前进用真实 History API，刷新通过浏览器 Page.reload。
- 先等待 mounted、路由器就绪及实验入口暴露。每次动作后常规采样等待 115 ms，读取 DOM、JS 与浏览器调试协议的 Page.getNavigationHistory。这个等待只是测试采样窗口，不能用作生产导航完成条件。另一台机器若出现异步波动，先检查事件时间线与目标就绪条件。
- 顶层历史序列由调试协议观察，应用本身没有使用调试能力。各组基线从新目标开始，避免上限饱和或前组前进栈污染。原始索引通常从 1 起，展示时减去本场景首项的索引。
- 两个浏览器各 **71 个主场景、340 个稳定时点、1,555 项断言**。共 3,110 项断言。一个场景可以包含多个时点，不是 3,110 个独立用例。特意检查了不正确的产品行为，断言通过表示复现了预期读数。

## 3. 如何读一条记录

随课 `routing-principles.html` 可离线逐步回放。`routing-principles.zip` 提供原始 JSON、重建入口和检查脚本。先用 `cases["with-search"]` 展开 `tag === "back"`。

| 字段 | 先看什么 | 本例关键读数 |
| --- | --- | --- |
| `path`、`index`、`entries` | 当前 URL、游标与可遍历条目 | 游标退了一格，稳定时 URL 上的 widget 已消失 |
| `state.__MICRO_APP_STATE__` | 该条目的应用记录 | widget.fullPath 为 /one |
| `events` | 宿主早、晚监听，isTrusted、onlyForBrowser、当时的地址 | 真实后退刚发生时还能看见 widget=%2Fone |
| `theme / widget.url` | 分别从两个子应用的 window.location 读取 | 这一次插件仍读到 /two |
| `route / visible` | 路由库当前值、Probe 实际渲染文本 | 插件两者都是 /two，排除了只渲染慢一拍的解释 |
| `changes / pops / trace` | 路由库通知或音乐样例的手写栈、应用收到的 popstate、全局记录顺序 | 和 reverse 组比较，核对谁先读取了目标 |
| `network` | 实验站记录的顶层文档路径与查询 | 刷新详情请求没有 #p2。此列表没有统计所有静态资源 |
| `console / fail / errorPage` | 特意保留的错误或服务端回退缺失 | q-web 有预期异常。404 对照有单独的 errorPage |

不要把 `widget.url` 等同于 `widget.route`。在 `q-memory` 中，插件的有效路由可以是 /two，而插件通过 window 仍能看到主题详情。反过来，`hostkey` 中地址已经回首页，主题的路由与实际文字仍留在详情。

## 4. 主实验的 71 个场景

`with-`、`frame-` 分别是本地 MicroApp with 与 iframe 经典脚本。默认主题用 native。`q-` 是 qiankun 手动装载，除另行标明的注册实验。内存插件在 MicroApp 上同时选 pure。外部浏览器路径保留 `/v0.5`。

| 名称或后缀 | 数量 | 核对目标 |
| --- | ---: | --- |
| browser-plain、browser-noshell、browser-frame、browser-hash | 4 | 同址写入、替换、前进分支、404、原生 iframe 内历史、片段事件 |
| novel-root/base、podcast-root/base、music-asset/base，三种执行路径 | 18 | 现有路径基准与明确前缀，刷新后退前进，以及错误部署下的预期 404 |
| cold、branch、stateonly、host、close，三种路径 | 15 | 无 state 冷开、保留前进、同址额外历史、宿主主动写和关闭插件 |
| search、state、pure、memory，各两种 MicroApp 沙盒，另加 q-web、q-memory | 10 | 同一个小说主题与 Vue 3 插件的冲突和对照 |
| legacy、scope、state-replace，各两种 MicroApp 沙盒 | 6 | 双 search 旧链接、native-scope、同址宿主替换后元数据是否保留 |
| q-switch、q-cancel | 2 | registerMicroApps 的活动切换与取消后的真实历史 |
| music-live，三种路径 | 3 | 保留音乐主题的手写记录，检查真实视图和数组是否一致 |
| state-cut、reverse，各两种 MicroApp 沙盒 | 4 | 前进目标消失、交换主题和插件的挂载顺序 |
| q-two-vue | 1 | 两份 WebHistory 均能执行，插件导航仍会改主题 |
| hostkey、seed、state-seed、convert，各两种 MicroApp 沙盒 | 8 | 初始宿主状态、首项补登记、控制变量后的分支丢失和固定旧链接转换 |

**三组负例尤其重要。**

1. `q-web` 有意保留真实混用故障。断言要求进入主题详情后当前状态缺少 current，并观察到 replaceState 失败及含 undefined 的异常。该组到插件第一次写入就停止。没有编造后退结果。
2. 三类主题各自的 root 或 asset 对照，以及 `browser-noshell`，一共 10 组在本地故意限定的文档服务下刷新返回 404。无法推断线上节点的网关配置。
3. `q-cancel` 取消后路径回首页，当前项带 `{book:7}`，前一项也是首页。取消后的条目不是原首页那一项。`q-switch` 则观察到旧应用开始退出、退出结束、晚监听、新应用挂载的顺序。

## 5. 复核代码与浏览器

在解压后的实验目录操作。仅核对 JSON 用 Node.js 22，不会启动站点。

```powershell
node check.mjs
node report.cjs
```

重建真实应用另需本地相邻工作树及已有依赖。具体版本和构建脚本见实验包 README。使用新的实验副本，完整复跑会覆盖同名结果。

```powershell
$repo = 'D:/appinside/freelog-runtime'
node build.cjs $repo
node build-apps.cjs $repo
node build-music.cjs $repo
node run.mjs $repo with-branch frame-state-seed with-search with-reverse q-web q-memory
node check.mjs part-chrome-159.json
```

最后一行按浏览器生成的实际文件名替换。入口构建从指定的样例路径提取片段，源文件结构变化时先检查提取结果。运行实验只访问回环站，不发送账户或作品数据。构建 qiankun 时会校验依赖，缺少对应的压缩包时会请求 npm。

文件阅读顺序为 `cases.mjs` → `host.mjs` → 各个样例和 `footer.js` → `run.mjs` → `check.mjs`。主检查覆盖 URL、游标、屏幕、事件与特定负例。浏览器生成的随机 key、端口和异常格式不要求字节相同。

### 分章实验另计

- [MicroApp 第 17 专题](../microapp/17-routing.md)每个浏览器另有 22 个经典入口和 2 个 iframe ESM 场景，检查 pure 的 back、go、href、hash，跨端口与同址状态行为。
- [qiankun 应用调度](../qiankun-v3/07-source/02-single-spa.md)每个浏览器另有 5 个调度实验，拆开监听注册时机、取消、同址与连续导航。
- [原有 7 组路由回归](../microapp/17.md)继续独立运行。这三类都没有计入本章的 71 项。

## 6. 把实验移到真实节点时，还缺哪些证明

| 待核对 | 为什么本地结论还不够 |
| --- | --- |
| 网关和 CDN | 需要分别请求首页、详情文档、JS 分块、图片、资源与不存在的文件，确保只有文档走回退 |
| 正常链接行为 | 复制、右键新标签、前后台恢复、跨文档返回、滚动锚点和键盘操作不能由 router.push 代替 |
| 统一登录、私密节点、购买和分享 | 本轮只审查接入代码及受控 URL，没有进行真实登录、微信中转、跨账号签约或支付 |
| 设备 | Chromium 的两组结果不覆盖 WebKit、iPhone 微信、Firefox 或浏览器对连续无手势导航的干预 |
| 主题生命周期 | 测试用两个并列容器。真实插件嵌套、KeepAlive、主题切换与热更新应再按挂载代次复核 |

[回看框架设计判断](14-routing.md) · [回到对照目录](README.md)

下一轮保留插件原有的浏览器路由，比较[虚拟 History 和 Location](16-virtual-history.md)，并用[两个现成构建包](17-virtual-history-lab.md)验证。
