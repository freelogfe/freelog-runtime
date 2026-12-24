# Freelog 展品加载实验室

**结论**　用公开发布的 qiankun 3.1.0 可以挂载新 Vue 主题和多个 React 插件。Freelog 需要在框架查缓存前确定资源所属的展品、依赖位置、版本与会话，并独立决定此次是否允许挂载。只接管 `fetch` 会漏掉缓存命中。

本目录是独立 npm 工作区。三个项目由 create-vite 9.4.2 创建，锁定 Vite 8.4.5。没有链接仓库里的 qiankun、micro-app2 或运行时包，不占用节点映射端口。没有写入 dev 数据、上传作品或改变线上主题。

## 1. 启动和观察

在本目录用 Node 22.18 或更新版本运行。

```sh
npm ci
npm run dev
```

打开 [本地实验页](http://127.0.0.1:17419/)。命令先构建三个项目，再启动只监听回环地址的服务。实验刻意使用生产构建，修改源码后重新构建并刷新。可以用 `PORT` 更换端口。

1. **本地对照**　看到 Vue 主题和三个 React 插件。前两个插件代表同一作品同一版本的两个不同依赖位置。初始挂载前检查、HTML、JS、CSS 应各为 4。
2. **查看文件**　展开任一插件，触发相对路径的原生 `import('./files.js')`。新分块在插件自己的包目录内。浏览器另读第一份站内 CSS 的二进制，比较清单中的字节数。只展示名称与长度，不执行远端代码或应用远端样式。
3. **再挂载首个插件**　授权检查增加一次。新实例有独立状态，已有的 HTML、JS、CSS 不重复下载。摘要的复用来自本地服务，模块的复用来自 qiankun，两个计数要分开看。
4. **切换账号、切换版本、撤销授权**　只在本地模拟。查看销毁顺序与新会话编号。撤销后用“重新验证”恢复模拟授权。
5. **Dev 真链路**　用匿名只读请求访问音乐节点。主题和三张卡片展示真实的依赖名称、NID、版本与文件清单。上方显示另一个展品的两种授权结果。结束会话只回收本地状态。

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
| 账号、版本与撤销时序 | 本地样本、可控上游响应 | 缓存命中时拒绝、读取中撤销、换号后旧响应迟到 |

新主题和插件由本地开发映射覆盖。线上旧应用的 HTML 和脚本只参与读取检查。**本次尚未验证把新构建上传为 Freelog 作品后，完全从文件域直接执行的路径。** 也未使用真实账号登录、签约或购买。

## 3. 为什么选这个接入点

### 3.1 先确认调用者，再定位依赖

[dev 适配器](server/dev.js) 只访问固定 dev 域名，不转发浏览器 Cookie、令牌或任意目标 URL。文件域没有向本地页面开放所需的跨域读取能力，所有远端请求由本地服务发起。

以 `https://api.devfreelog.com/v2/runtimes/` 为基准。

| 顺序 | GET 路径 | 使用方式 |
|---|---|---|
| 1 | `base/nodes/detail?nodeDomain=music&isLoadThemeAuthAndDependency=1` | 发现当前 nodeId、主题 exhibitId 和版本 |
| 2 | `{nodeId}/exhibit/auth?authType=4&exhibitIds={id}` | 按展品 ID 唯一匹配并检查布尔值 isAuth，缺失或歧义时拒绝 |
| 3 | `{nodeId}/exhibit/{id}/detail?isLoadVersionProperty=1` | 读取 versionInfo.dependencyTree，校验唯一根、无孤儿和无环 |
| 4 | `{nodeId}/exhibit/{id}/dep?articleNids={nids}` | 按 NID、articleId、版本和类型核对直接插件 |

主题从 `sdk.plugins` 选择依赖。宿主在 [catalog.js](shared/catalog.js) 校验调用者的 NID 与目标 parentNid，并限制插件类型。展品 ID 继承自宿主会话，应用不能通过 SDK 传入任意 URL。实例名还包含序号，重复挂载不共享组件状态。

真实主题包使用 `/exhibits/{id}/packages/`，依赖包使用 `/exhibits/{id}/articles/{nid}/packages/`。这里的 `nid` 表示在依赖树中的位置。用作品 ID 做唯一键会把同作品的两个位置合并。

### 3.2 地址必须在缓存查询之前确定

假设插件 A、B 都声明 `/static/main.js`。普通 URL 解析会把它们放在域名根目录。即使给两个实例传入不同的 `fetch`，qiankun 查询共享缓存时也可能直接返回 A 的内容。两个缓存池分别存普通资源和模块源码，键包含规范化 URL 与 credentials 模式。`include` 无法区分两个账号。

[对照测试](test/contracts.test.js) 直接使用 qiankun 当前依赖的 `makeFetchCacheable`。两份响应设置 `Cache-Control: no-store`，同址请求仍然只执行了第一次传输函数。给两个地址分配独立路径后，A 与 B 均取得各自的响应。

[本地网关](server/main.js) 采用以下路径。

```text
/r/{本轮ID}/{versionId}/exhibits/{exhibitId}/packages/index.html
/r/{本轮ID}/{versionId}/exhibits/{exhibitId}/articles/{nid}/packages/index.html
                                                        └─ assets/index-*.js
                                                        └─ assets/files-*.js
```

- 新包采用 `base: './'` 与官方 Vite 插件。入口保留生命周期导出，动态分块按父目录解析。仅在入口附加查询参数，子模块不会自动继承它。
- 现有包同时出现 `./assets/...` 与 `/static/...`。验包时解析 HTML，按包根处理这两种写法，只读站内脚本和样式，跳过第三方链接、预取和越界地址。此处没有改写任意旧 JS、CSS 内的绝对路径。
- [宿主](host/src/run.js) 先向网关预检，通过后才调用 `loadMicroApp`。自定义 fetch 只核对当前包前缀和统计实际下载。页面指标不含远端授权、验包和二进制复核的请求。

### 3.3 授权决定和已下载数据分别管理

1. dev 仅合并并发中的权限和版本检查，检查完成后即清除进行中的 Promise。重新挂载也经过检查。
2. 同一会话按 NID 复用入口检查摘要。输出摘要或真实样式前后均回查权限与版本。授权被拒绝或依赖版本变化就停止这轮服务。公开的本地 Vite 替身只校验会话存活和路径归属。
3. 换号、换版本和关闭时中止宿主请求、关闭服务端会话，逆序调用 `unload()`，先插件后主题。旧地址得到 HTTP 410。新会话使用新路径，即使其他实例仍持有旧缓存也不会撞键。
4. 同一会话仍在页面上时，下一次挂载或真实资源操作才发现上游失效。没有实现服务端推送，也不能追回已交付的字节。实验中的 UUID 只用于分区，不能代替服务端身份认证。

## 4. 可复现结果

```sh
npm test
npm run e2e
npm run live
```

后两条会各自构建并启动随机本地端口。默认使用 Playwright Chromium，缺少对应构建时尝试本机 Chrome，也可设置 `PLAYWRIGHT_EXECUTABLE_PATH`。无浏览器环境可运行 `npx playwright install chromium --only-shell`。仅 `npm run live` 需要 dev 网络访问，不会回退到本地数据。

本次使用 Node 22.18 和 Chrome 159 验证。dev 数据会变动，不把以下版本号写死在加载器里。

| music 节点 80000256 | NID | 版本 | 入口及站内 JS、CSS |
|---|---|---|---:|
| ZhuC/music-theme | 1f4cb30788fa | 1.0.117 | 3 |
| 展品分享 | 87aa77305c1b | 1.0.31 | 4 |
| 主页分享 | 72c680c23a69 | 1.0.12 | 3 |
| 评论插件 | 2b800c4d6598 | 1.0.13 | 3 |

- 主题展品 `66bef20c8e2bc50030e6060e` 通过全链路授权。4 份 HTML、5 份 JS、4 份 CSS 共 1,071,519 字节。另有 4 次浏览器复核 CSS，合计 17 次文件域 GET。
- 对照展品 `687e09be763b440030dacf25` 在 `authType=3` 时通过，业务码 200。在 `authType=4` 时拒绝，业务码 502。测试记录服务端出站请求，确认该展品文件请求为 0。若未来授权策略改变，需要重新核对对照样本。
- 同一 NID 再挂载，额外 1 次宿主预检、0 次 HTML/JS/CSS 下载。展开清单另读一次二进制样式。
- [服务端测试](test/gateway.test.js) 模拟摘要已缓存和文件读取中撤销，两种场景均拒绝旧数据。后续请求返回 410。
- [浏览器测试](test/browser.js) 校验并发分块的 `import.meta.url`、实例复用边界、切换账号与版本、旧地址、迟到响应及服务端先行撤销。前端不直接访问文件域。

## 5. 上线前仍要解决的事

- 真实文件接口按当前展品路径交付。两次查询能发现可见的版本变化，无法保证整个包是一个不可变快照。生产网关仍需将授权主体、确切依赖版本和实际文件绑定到同一份服务端快照。
- 付费资源要由服务端逐次核验交付权限，不能只依靠浏览器卸载、缓存分区或 CSS 字节数。样式长度对照只验证传输路径。
- 需要在独立测试节点发布这两个新包，去掉开发映射，再验证真实文件域的动态分块、登录与签约后续办、跨账号退出回收和 iPhone 微信。当前结果限定于桌面浏览器和匿名读取。
- 这个宿主适用于受信任的测试应用。第三方恶意脚本隔离、授权通知及生产可用性不在本实验的证明范围内。

参考 [Vite 构建说明](https://vite.dev/guide/build.html)、[qiankun 原生 ESM](https://www.qiankunjs.com/zh-CN/concepts/esm-sandbox) 和 [loadMicroApp 生命周期](https://www.qiankunjs.com/zh-CN/api/load-micro-app)。
