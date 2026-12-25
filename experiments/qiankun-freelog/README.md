# Freelog 展品加载实验室

**学习 qiankun 3.1**　[17 个运行时导出与类型索引](API.md) · [打开六组逐步实验](http://127.0.0.1:17420/api.html) · [中文注释入口](host/src/api/index.ts)。从实验目录执行 `npm run dev`，也可在展品页右上角进入 API 实验。

**结论**　原版 qiankun 3.1.0 可以挂载 Vue 主题和多个 React 插件。宿主在框架查缓存前确定包身份并预检授权。浏览器自行加载的图片、字体、Worker 和媒体由同源网关校验。实现原理和反例见[第 26 章 · Freelog 资源网关](../../microfrontend-handbook/framework-comparison/26-freelog-native-gateway.md)。

本目录是独立 npm 工作区。三个应用均由 [Vite CLI](https://vite.dev/guide/) 的 TypeScript 模板生成，锁文件使用 Vite 8.4.6。没有链接仓库里的 qiankun、micro-app2 或运行时包。未写入 dev 数据、上传作品或改变线上主题。

## 1. 先运行三个标准工程

进入 `experiments/qiankun-freelog`，用 Node 22.18 或更新版本运行。以下命令在 Windows PowerShell 中也可用 `npm.cmd` 执行。

```sh
npm ci
npm run dev
```

| 项目及 CLI 模板 | 开发命令，在本目录执行 | 源码入口 | 接入位置 |
| --- | --- | --- | --- |
| [host](host/package.json) · vanilla-ts | `npm run dev --workspace host` · [17420](http://127.0.0.1:17420/) | [main.ts](host/src/main.ts) | [run.ts](host/src/run.ts) 调用 qiankun 3 的 `loadMicroApp` |
| [theme](theme/package.json) · vue-ts | `npm run dev --workspace theme` · [17421](http://127.0.0.1:17421/) | [main.ts](theme/src/main.ts) · [App.vue](theme/src/App.vue) | [vite.config.ts](theme/vite.config.ts) 加载 Vue 和 qiankun 插件 |
| [plugin](plugin/package.json) · react-ts | `npm run dev --workspace plugin` · [17422](http://127.0.0.1:17422/) | [main.tsx](plugin/src/main.tsx) · [App.tsx](plugin/src/App.tsx) | [vite.config.ts](plugin/vite.config.ts) 加载 React 和 qiankun 插件 |

每个子目录也能直接执行 `npm run dev`、`npm run build`、`npm run preview`。独立启动时，Vue 和 React 使用[独立开发数据](shared/standalone.ts)，可以调试各自的 UI 与本地资源。主应用通过 [Vite 中间件](host/vite.config.ts) 将两个子应用的源码分别挂在 `/apps/theme/` 和 `/apps/plugin/`，同源启动 Worker。只启动主应用即可联调，不依赖另两个端口。

建立工程时在空目录执行了以下命令。已有工程直接运行上面的开发命令即可。

```sh
npm create vite@9.4.2 host -- --template vanilla-ts --no-interactive --no-immediate
npm create vite@9.4.2 theme -- --template vue-ts --no-interactive --no-immediate
npm create vite@9.4.2 plugin -- --template react-ts --no-interactive --no-immediate
```

保留 CLI 的 TS 配置、开发、构建、预览和 React 的 Oxlint。替换欢迎页示例，增加 [SDK 与数据类型](shared/contracts.ts)、qiankun 生命周期、构建清单与网关。Vue 通过 `vue-tsc` 校验单文件组件，主应用和 React 使用各自模板的 `tsc`。Node 网关和 Worker 也按独立环境做类型检查。

### 在哪里看 B 的路由和插件嵌套

直接打开 [专辑详情](http://127.0.0.1:17420/albums/42)，选择「本地对照」。看授权工具栏下方的 **B · 主题路由**。每个应用在谁的页面里出现、哪个应用使用浏览器历史、谁调用 qiankun 是三个独立问题。

| 层级 | 在页面上的操作 | 观察结果 |
| --- | --- | --- |
| A · 主应用 | 看顶部账号、会话和底部挂载记录 | A 创建会话，递归检查依赖并调用 `loadMicroApp` |
| B · Vue 主题 | 点击 [音乐首页](http://127.0.0.1:17420/)、[专辑详情](http://127.0.0.1:17420/albums/42)、[我的收藏](http://127.0.0.1:17420/favorites)，再按浏览器后退 | 页面内容和地址栏同步变化。换页保留插件实例。刷新会重建会话，B 从深链恢复对应页面 |
| C · React 单曲分享 | 点「版本信息」，再用卡片的 ← 和 → | 只有该实例在 `/` 和 `/version` 间切换。其他卡片和浏览器历史不变 |
| D、E · 嵌套插件 | 在单曲分享里点击「加载 D · 同步歌词」，再点「加载 E · 歌词翻译」 | 挂载前授权检查从 4 增至 6。卸载 D 后，日志按 E、D 的顺序记录销毁，C 保留 |
| D · Vue 同步歌词 | 点「逐行」和「署名」，勾选「导航守卫禁止离开」后按卡片后退。取消勾选后再后退一次 | 第一次停在署名，第二次准确回到 `/lines/2?lang=zh#verse`。主题地址不变 |
| E 至 I | 逐级展开，分别点各自的前进后退箭头 | Vue 和 React 交替嵌套，各自保存当前位置。重复挂载同一 NID 仍从根路径开始 |

**实际路由器**　[Vue Router 5.7.7](theme/src/router.ts) 的 `createWebHistory()` 同时用于 B 和 D。[React Router 7.18.8](plugin/src/PluginPages.tsx) 使用默认 `BrowserRouter`。两个项目都没有切换到内存模式。A 在[沙盒初始化](host/src/navigation/isolation.ts)时为插件注入[独立 History 和 Location](host/src/navigation/session.ts)，让路由库保持标准用法。刷新重建会话，B 读取地址栏，插件历史清空。

**谁加载谁**　[B](theme/src/App.vue)、[React 插件](plugin/src/ChildSlot.tsx) 和 [Vue 插件](theme/src/LyricPlugin.vue) 各自提供 DOM 容器，向 A 传入直属插件的 NID 和容器。[A](host/src/run.ts) 核对父子关系，预检授权，挂载后返回该子树的卸载函数。深度只用于标识演示层级。

**嵌套边界**　[本地依赖树](server/fixture.ts)实测 A 至 I 共九层。加载逻辑递归复用，不能跳过父节点或形成环。深度还受内存、可用布局空间和挂载耗时限制。Dev 真链路目前只开放已通过 `dep` 核对的主题直接插件。绕过沙盒取得的真实窗口仍可影响宿主。详见[第 27 章 · 路由虚拟化与失败对照](../../microfrontend-handbook/framework-comparison/27-qiankun-router-isolation.md)。

运行 `npm run test:vite` 和 `npm run e2e` 可在源码、预览和独立网关重放[这组浏览器断言](test/nested.js)。[API 第 03 课](http://127.0.0.1:17420/api.html?lesson=routes)单独演示 A 按 `#theme` / `#plugin` 切换应用，B 的内部页面入口在上表。

### 在哪里验证原生导航

打开 [17420 专辑详情](http://127.0.0.1:17420/albums/42)，在单曲分享卡片底部展开「原生导航实验」。加载同步歌词 D 之后，也可以在 Vue 插件内展开同样的面板。面板由实验宿主提供，主题和插件项目无需接入额外接口。

1. 点击「普通链接」或提交 GET。观察当前卡片的路径与历史条数，再点 `navigate()`、`back()`、`forward()`。地址栏保留主题路径。
2. 点击「独立 HTML」「跨站链接」或 POST。面板给出拒绝原因。实验不会发送这笔 POST 或自动替用户打开新窗口。
3. 先加载 E，再「仅刷新此插件」刷新 D。D 实例编号变化，保留当前路径，E 被回收，C 保留。浏览器刷新仍然重建整个文档。
4. 在主题导航里切到「我的收藏」，将焦点放入插件输入框，再用浏览器返回。主题应回到专辑，插件保持原位。

[第 28 章 · 浏览器原生导航隔离](../../microfrontend-handbook/framework-comparison/28-qiankun-native-navigation.md)记录对照组、原生表单差异、局部刷新和系统手势边界。

### 哪个插件会收到浮层的点击

1. 打开[本地专辑页](http://127.0.0.1:17420/albums/42)，在单曲分享中加载同步歌词，再点「＋ 再挂载首个插件」。
2. 展开两张分享卡片和歌词里的「DOM 与事件」。按照实例编号分别点击右下角的浮层。React 的按钮和组件父级各加一，Vue 只有按钮加一。按 K 可以检查键盘接收方。
3. 点击「版本信息」和「制作信息」，检查插件分别进入 `/version`、`/credits`，地址栏仍在专辑页。卸载歌词时只移除它自己的浮层。

宿主按需在原隔间运行独立的 React Portal 和 Vue Teleport 测试组件。普通 body 继续指向应用容器，命名出口可放在主题容器外。实验只在本地样本中显示，临时修改 Node 原型的方式适用于验证可信插件的兼容性。详见[第 29 章 · DOM 所有权与事件隔离](../../microfrontend-handbook/framework-comparison/29-qiankun-dom-ownership.md)和[自动化对照与销毁断言](test/dom-ownership.js)。

### 用构建产物验证授权

在实验目录运行 `npm run lab`，打开 [本地实验页](http://127.0.0.1:17419/)。该命令先构建三个项目，再启动回环地址上的网关。修改构建产物后重启实验服务，避免复用旧清单。可以用 `PORT` 更换端口。

开发模式的原生文件由 Vite 提供，适合组件与挂载联调。以下网关授权、计数、媒体撤权结果针对 `npm run lab`。也可先 `npm run build`，再 `npm run preview` 访问 [17430](http://127.0.0.1:17430/)。

1. **本地对照**　看到 Vue 主题和三个 React 插件。前两个插件代表同一作品同一版本的两个不同依赖位置。初始挂载前检查、HTML、JS、CSS 应各为 4。
2. **查看文件**　展开任一插件，触发相对路径的原生 `import('./files.js')`。新分块在插件自己的包目录内。浏览器另读第一份站内 CSS 的二进制，比较清单中的字节数。只展示名称与长度，不执行远端代码或应用远端样式。
3. **再挂载首个插件**　授权检查增加一次。新实例有独立状态，已有的 HTML、JS、CSS 不重复下载。摘要的复用来自本地服务，模块的复用来自 qiankun，两个计数要分开看。
4. **切换账号、切换版本、撤销授权**　只在本地模拟。查看销毁顺序与新会话编号。撤销后用“重新验证”恢复模拟授权。
5. **Dev 真链路**　用匿名只读请求访问音乐节点。主题和三张卡片展示真实的依赖名称、NID、版本与文件清单。上方显示另一个展品的两种授权结果。结束会话只回收本地状态。
6. **验证主题资源、验证插件资源**　打开主题和前两个插件的面板。每个面板显示背景图、封面和字体图标，Worker 从自己包里读出 24 个采样点。播放本地音频和视频，拖动进度条。观察“原生资源”计数与日志增加，qiankun fetch 总数不变。
7. **停用本地音视频**　播放中点击，所有面板停止播放，图片和采样仍在。收起面板会终止对应 Worker。点击“重新验证”换到新会话。该按钮只修改实验服务的内存状态。

## 2. 哪些环节连了真实服务

```text
浏览器                                       本地 Node 服务
宿主 ── 打开新会话 ──────────────────────────→ 节点 → 全链路授权 → 展品版本 → 依赖核对
  │                                                │
  ├─ qiankun.loadMicroApp → 新 Vue 主题              ├─ 本地 Vite 构建按展品路径提供 HTML / ESM / CSS
  │    └─ sdk.mountPlugin → 新 React 插件 × N        │
  │                                                │
  └─ sdk.readPackage / readStylesheet ─────────────→ dev 入口 HTML → 站内脚本和样式 → 复核授权与版本
```

| 环节 | 实验数据来源 | 验证范围 |
|---|---|---|
| 节点、主题展品、依赖、授权 | dev 音乐节点匿名 GET | 节点当前主题，依赖树和 dep 接口交叉核对，全链路放行和拒绝对照 |
| 真实资源包 | file.devfreelog.com | 服务端实际下载入口及站内 JS、CSS，浏览器取得清单和按需读取的 CSS 字节 |
| 执行入口 | 本地 theme/dist、plugin/dist | qiankun 原生 ESM 生命周期、动态分块、多实例、卸载 |
| 浏览器原生资源 | 两个本地构建中的 SVG、单字形 TTF、Worker、CSV、8 秒 WAV 和无声 WebM | 真实浏览器请求与播放。dev 模式下每批原生请求另复核真实主题授权和版本 |
| 独立 dev 只读抽查 | `npm run live` 最后执行 [dev-native.js](test/dev-native.js) | 按 HTML 和 CSS 定位真实 SVG、TTF。另查独立音乐展品授权和版本。每个区间仅读 32 字节 |
| 账号、版本与撤销时序 | 本地样本、可控上游响应 | 缓存命中时拒绝、读取中撤销、换号后旧响应迟到 |

新主题和插件由本地开发映射覆盖。线上旧应用的 HTML 和脚本只参与读取检查。**本次尚未验证把新构建上传为 Freelog 作品后，完全从文件域直接执行的路径。** 也未使用真实账号登录、签约或购买。

## 3. 为什么选这个接入点

### 3.1 先确认调用者，再定位依赖

[dev 适配器](server/dev.ts) 只访问固定 dev 域名，不转发浏览器 Cookie、令牌或任意目标 URL。文件域没有向本地页面开放所需的跨域读取能力，所有远端请求由本地服务发起。

以 `https://api.devfreelog.com/v2/runtimes/` 为基准。

| 顺序 | GET 路径 | 使用方式 |
|---|---|---|
| 1 | `base/nodes/detail?nodeDomain=music&isLoadThemeAuthAndDependency=1` | 发现当前 nodeId、主题 exhibitId 和版本 |
| 2 | `{nodeId}/exhibit/auth?authType=4&exhibitIds={id}` | 按展品 ID 唯一匹配并检查布尔值 isAuth，缺失或歧义时拒绝 |
| 3 | `{nodeId}/exhibit/{id}/detail?isLoadVersionProperty=1` | 读取 versionInfo.dependencyTree，校验唯一根、无孤儿和无环 |
| 4 | `{nodeId}/exhibit/{id}/dep?articleNids={nids}` | 按 NID、articleId、版本和类型核对直接插件 |

主题从 `sdk.plugins` 选择依赖。宿主在 [catalog.ts](shared/catalog.ts) 校验调用者的 NID 与目标 parentNid，并限制插件类型。展品 ID 继承自宿主会话，应用不能通过 SDK 传入任意 URL。实例名还包含序号，重复挂载不共享组件状态。

真实主题包使用 `/exhibits/{id}/packages/`，依赖包使用 `/exhibits/{id}/articles/{nid}/packages/`。这里的 `nid` 表示在依赖树中的位置。用作品 ID 做唯一键会把同作品的两个位置合并。

### 3.2 地址必须在缓存查询之前确定

假设插件 A、B 都声明 `/static/main.js`。普通 URL 解析会把它们放在域名根目录。即使给两个实例传入不同的 `fetch`，qiankun 查询共享缓存时也可能直接返回 A 的内容。两个缓存池分别存普通资源和模块源码，键包含规范化 URL 与 credentials 模式。`include` 无法区分两个账号。

[对照测试](test/contracts.test.js) 直接使用 qiankun 当前依赖的 `makeFetchCacheable`。两份响应设置 `Cache-Control: no-store`，同址请求仍然只执行了第一次传输函数。给两个地址分配独立路径后，A 与 B 均取得各自的响应。

[本地网关](server/main.ts) 采用以下路径。

```text
/r/{本轮ID}/{versionId}/exhibits/{exhibitId}/packages/index.html
/r/{本轮ID}/{versionId}/exhibits/{exhibitId}/articles/{nid}/packages/index.html
                                                        └─ assets/index-*.js
                                                        └─ assets/files-*.js
```

- 新包采用 `base: './'` 与官方 Vite 插件。入口保留生命周期导出，动态分块按父目录解析。仅在入口附加查询参数，子模块不会自动继承它。
- 现有包同时出现 `./assets/...` 与 `/static/...`。验包时解析 HTML，按包根处理这两种写法，只读站内脚本和样式，跳过第三方链接、预取和越界地址。此处没有改写任意旧 JS、CSS 内的绝对路径。
- [宿主](host/src/run.ts) 先向网关预检，通过后才调用 `loadMicroApp`。自定义 fetch 只核对当前包前缀和统计实际下载。页面指标不含远端授权、验包和二进制复核的请求。

### 3.3 授权决定和已下载数据分别管理

1. dev 仅合并并发中的权限和版本检查，检查完成后即清除进行中的 Promise。重新挂载也经过检查。
2. 同一会话按 NID 复用入口检查摘要。输出摘要或真实样式前后均回查权限与版本。存活会话还要匹配路径绑定的 HttpOnly Cookie。本地替身的入口、普通 JS、CSS 按预检和文件清单交付，原生文件再经过网关的权限检查。
3. 换号、换版本和关闭时中止宿主请求、关闭服务端会话，逆序调用 `unload()`，先插件后主题。旧地址得到 HTTP 410。新会话使用新路径，即使其他实例仍持有旧缓存也不会撞键。
4. [本地网关](server/native.ts)支持单区间 206、越界 416、传输中止和 SSE 停播。实际 dev 授权变化在下一次复核时发现，没有接入上游推送。实验凭据限时 15 分钟，无法区分同一页面上的不同脚本，也无法追回已交付的字节。

## 4. 可复现结果

```sh
npm run typecheck
npm run lint
npm test
npm run test:vite
npm run test:api
npm run e2e
npm run live
```

[Vite 浏览器测试](test/vite.js)逐个运行三个工程的开发服务器与构建预览，检查单独启动、联合挂载、重复实例、动态分块、Worker 和换号。最后两条命令通过独立 Node 网关验证构建产物。默认使用 Playwright Chromium，缺少对应构建时尝试本机 Chrome，也可设置 `PLAYWRIGHT_EXECUTABLE_PATH`。无浏览器环境可运行 `npx playwright install chromium --only-shell`。仅 `npm run live` 需要 dev 网络访问，不会回退到本地数据。

本次使用 Node 22.18 和 Chrome 159 验证。dev 数据会变动，不把以下版本号写死在加载器里。

| music 节点 80000256 | NID | 版本 | 入口及站内 JS、CSS |
|---|---|---|---:|
| ZhuC/music-theme | 1f4cb30788fa | 1.0.117 | 3 |
| 展品分享 | 87aa77305c1b | 1.0.31 | 4 |
| 主页分享 | 72c680c23a69 | 1.0.12 | 3 |
| 评论插件 | 2b800c4d6598 | 1.0.13 | 3 |

- 主题展品 `66bef20c8e2bc50030e6060e` 通过全链路授权。4 份 HTML、5 份 JS、4 份 CSS 共 1,071,519 字节。另有 4 次浏览器复核 CSS，浏览器场景合计 17 次文件域 GET。独立抽查另计。
- 对照展品 `687e09be763b440030dacf25` 在 `authType=3` 时通过，业务码 200。在 `authType=4` 时拒绝，业务码 502。测试记录服务端出站请求，确认该展品文件请求为 0。若未来授权策略改变，需要重新核对对照样本。
- 同一 NID 再挂载，额外 1 次宿主预检、0 次 HTML/JS/CSS 下载。展开清单另读一次二进制样式。
- [服务端测试](test/gateway.test.js) 模拟摘要已缓存和文件读取中撤销，两种场景均拒绝旧数据。后续请求返回 410。
- [浏览器测试](test/browser.js) 校验并发分块的 `import.meta.url`、实例复用边界、切换账号与版本、旧地址、迟到响应及服务端先行撤销。前端不直接访问文件域。
- [原生请求测试](test/native-browser.js) 在分块加载后观察到 21 条不同的原生文件路径，qiankun fetch 计数保持 15。关闭字体改名的对照组三个面板共用一份字体。无凭据请求被拒，换模拟账号后旧路径全部 410。
- [媒体测试](test/native.test.js) 覆盖区间计算、验权中撤销、发出第一块后停止管线。浏览器另测六个播放器定位到 5.5 秒，并验证服务端单独发出的停播通知。
- 独立音频展品 `6881e294763b440030dc1029` 通过单独的全链路授权。上游返回的两个区间为 `bytes 0-31/9801375` 和 `bytes 1024-1055/9801375`。类型取证见[第 26 章](../../microfrontend-handbook/framework-comparison/26-freelog-native-gateway.md)。

## 5. 上线前仍要解决的事

- 真实文件接口按当前展品路径交付。两次查询能发现可见的版本变化，无法保证整个包是一个不可变快照。生产网关仍需将授权主体、确切依赖版本和实际文件绑定到同一份服务端快照。
- 付费资源要由服务端逐次核验交付权限，不能只依靠浏览器卸载、缓存分区或 CSS 字节数。样式长度对照只验证传输路径。
- 需要在独立测试节点发布这两个新包，去掉开发映射，再验证真实文件域的动态分块、登录与签约后续办、跨账号退出回收和 iPhone 微信。当前结果限定于桌面浏览器和匿名读取。
- 这个宿主适用于受信任的测试应用。第三方恶意脚本隔离、授权通知及生产可用性不在本实验的证明范围内。

参考 [Vite 构建说明](https://vite.dev/guide/build.html)、[qiankun 原生 ESM](https://www.qiankunjs.com/zh-CN/concepts/esm-sandbox) 和 [loadMicroApp 生命周期](https://www.qiankunjs.com/zh-CN/api/load-micro-app)。
