# 同源资源网关，怎样让原生 ESM 找到正确的展品文件

[专题入口](README.md) · [上一轮的独立窗口架构](../../microfrontend/05-javascript-sandbox/04-window-runtime.md) · [双项目实验、反例与复现](01-resource-gateway.validation.md)

**先保留业务看见的 URL，再解决这份文件属于谁。** 可信主题和插件可以各用一份受控子文档。浏览器照常解析 Vite 入口，按文档识别实例，同源服务核对展品、依赖边、版本和授权。统一登录、签约、旧文件流和宿主页面继续走原来的通道。

这条路线在两套原构建上验证了 JS、分块、动态 CSS、嵌套样式和图片。要推广到所有历史包，仍有两处歧义需要平台处理。同一文档中两个库硬编码了相同的绝对 fetch 地址时，请求本身没有调用库的身份。异步回调里只传库名时，原调用者也可能已经不可知。

## 1. 先跟踪一次 Editor 的加载

想象打开书架，浏览器解析到 `/assets/index-….js`。同一页另一个插件也在取 `/assets/…`，两个包甚至可能有同名不同内容的文件。宿主最后加载了谁与请求归属无关。

实验中，宿主位于 `/`，子文档先访问 `/_gw/a/index.html`。接入脚本把显示路由恢复为 `/editor?case=select`。以下是 Vue 的真实文件名，a 是本地演示的实例键。

```text
子页面看到的地址                 /assets/Editor-Q3-b2mDl.js
浏览器给 fetch 事件提供的身份     clientId → 这份子文档
从浏览器 Client.url 取入口        /_gw/a/index.html → a
同源网关内部路径                 /_bytes/a/assets/Editor-Q3-b2mDl.js
映射到顶层展品文件               /exhibits/ex-one/packages/assets/Editor-Q3-b2mDl.js
返回 JS 字节给原生模块加载器       模块仍以 /assets/Editor-Q3-b2mDl.js 为基址
```

对插件 b，同一算法得到 `/exhibits/ex-two/articles/plugin/packages/…`。对库 lib，沿已声明的依赖边取目标 nid。最后一步尤其重要，如果直接把带上游地址的响应交回去，相对 import 可能改从内部路径出发。这正是本轮 React 挂载失败的触发条件。

### 三个标识各自负责什么

| 问题 | 标识与职责 | 不足之处 |
| --- | --- | --- |
| 这次加载由哪个页面发起 | 浏览器提供的 clientId，找回初始入口和实例 | 无法区分同文档的两个库，不能证明用户拥有权限 |
| 谁声明了这个依赖 | 顶层展品、固定版本图、消费方 nid、资源名和类型，解析出目标 nid | 只有资源名时可能命中同名旁支 |
| 能否把这份字节交给当前用户 | 服务端会话、节点、展品、目标依赖及授权结果 | URL、版本号和前端缓存的用户信息均不能单独授权 |

**实验和生产的界线。** 本地服务器按固定清单返回两份真实构建和补充测试文件，授权、用户站及依赖树由本地夹具提供。展品路径通过仓库原函数逐条复算。下文的生产服务端职责属于架构建议，仓库尚未接入它们。

## 2. 沿现有代码找到最小接入点

下面路径均从 `packages/` 起算。建议按表格顺序读。

| 位置 | 现有行为 | 新路径如何共存 |
| --- | --- | --- |
| `pc-ui/src/App.tsx` 约 223–269 行，`mobile-ui/src/App.tsx` 约 238–308 行 | 先判断主题授权与可用性，必要时显示错误或进入 addAuth。可用后创建 FreelogLibrary 并挂载主题 | 保留既有判定和 UI。只有完成授权并符合条件的实例进入候选路径 |
| `freelog-runtime-core/src/structure/widget.ts` 约 99–169、217–250、278–290 行 | 顶层展品从展品文件 API 取入口，依赖插件使用顶层展品与目标 nid。支持本地替换和 microApp.renderApp | 在入口和配置都确定后选择挂载实现，保留原 entry、本地调试与原控制器 |
| `freelog-runtime-api/src/api/exhibit.ts` 约 135–170、190–207、228–290 行 | 授权状态、可用性、依赖详情和两类文件流 | 继续复用原查询语义，保持 returnUrl 与真实读取的区别 |
| `freelog-runtime-api/src/services/api/modules/exhibit.ts` 约 103–157 行，`services/handler.ts` 约 24–81 行 | 定义路径、位置参数、凭据和 GET URL 构造 | 网关按明确映射取文件，避免靠字符串包含关系猜类型 |
| `pc-ui/src/main.tsx`、`mobile-ui/src/main.tsx` 和 `freelog-runtime-core/src/structure/freelogFetch.ts` | 旧框架提供自定义 fetch 和部分 JS 文本转换 | 保留给原路径。浏览器原生 import、link 和 CSS 子请求并不统一经过这个函数 |
| `freelog-runtime-core/src/structure/widgetUtils.ts` 约 54–68、106–126 行 | getStaticPath 以原 entry 拼接。getSelfDep 只返回当前直接依赖，还会更新实例的 dependencyTree | 分开保存内部完整图和 SDK 公开视图。保留已对外返回的原始资源地址契约 |
| `freelog-type/src/index.ts` 约 55–87 行，`freelog-runtime-core/src/freelogLibrary/index.ts` | SDK 将子窗口补到库调用末尾，原库读 meta.json，再插入经典脚本和 link | 复用 SDK 接入点。对前端库单独解析消费者与入口，不能直接把经典库全部改成 ESM |

### 两种文件流和容易混淆的地址

```text
顶层展品     /exhibits/{exhibitId}/packages/{subFilePath}
依赖作品     /exhibits/{topExhibitId}/articles/{targetNid}/packages/{subFilePath}
合集单品     /exhibits/{id}/items/{itemId}/{subFilePath}
合集单品依赖 /exhibits/{id}/items/{itemId}/articles/{nid}/{subFilePath}
```

后两类见 `freelog-runtime-api/src/services/api/modules/collection.ts` 约 109–127 行。实验网关只为前两类生成文件路径。原展品、合集、API、非 GET 和第三方资源不纳入同一重写规则。网关内部路径也不应作为 getStaticPath 的公开返回值，否则外部下载、分享和已有调用将依赖临时实例。

顶层入口传 `subFilePath: "/"` 时，原函数拼出 `/packages//`，widget.ts 再去掉多余末尾斜杠。实际文件使用相对包内路径。生产清单生成时统一检查路径段，分开处理路径与查询串，拒绝越界、未知文件和冲突项。不能把任意客户端 URL 转成服务端可访问的目标。

## 3. 把运行时分成四层

```text
节点宿主
  1 取得当前用户、节点与授权结果
  2 选择可信实例和版本，保留原挂载通道
  3 等待专用 Service Worker 激活
  4 导航到受控子入口，提前接入原 SDK

独立子文档
  原始 HTML → 原生模块图 → Vue Router 或 React Router → Editor
              预载、import()、CSS、@import、url() 和业务 fetch

浏览器侧资源分流
  只处理声明的同源静态路径
  clientId → Client.url → 当前实例 → 同源资源服务

服务端资源网关
  会话 × 节点 × 展品 × 依赖图 × 版本 × 文件清单
  复核权限 → 按映射取文件 → 校验状态、类型与重定向 → 返回流
```

### 3.1 宿主只管理受控子文档

实验注册 `/_gw/sw.js`，作用域限于 `/_gw/`，宿主根页面不受控制。宿主检查注册返回对象的激活状态后再创建子页面。宿主在作用域外，直接等待自己的 `navigator.serviceWorker.ready` 可能一直等不到对应注册。参见 [register](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerContainer/register) 和 [ready](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerContainer/ready)。

作用域选择的是受控客户端。该页面随后发出的 `/assets/…` 子请求也可以经过该工作线程。反过来，同一子页面请求登录、授权和原文件接口时也可能触发 fetch 事件。因此还要做第二道筛选。

```js
self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.mode === 'navigate' || request.method !== 'GET') return
  if (url.origin !== location.origin) return
  if (!isDeclaredResourcePath(url.pathname)) return
  event.respondWith(resolveResource(event.clientId, request, url))
})
```

这是说明职责的伪代码。实验 `sw.js` 先按两个专用路径族筛选，再由服务端逐文件校验。`respondWith` 必须在事件回调中同步调用，内部 Promise 可以异步获取客户端。对于原本就不属于网关的请求，不调用 respondWith。对于已认领但无法确定归属的私有资源，明确拒绝，不能落回宿主的同名文件。参见 [Service Worker fetch 事件](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerGlobalScope/fetch_event)。

### 3.2 不依赖一个永远活着的 JS Map

实验使用 `clients.get(event.clientId)` 再读 `Client.url`。在本轮两个浏览器中，子应用用 replaceState 切到编辑路由后，仍能从这个入口恢复实例。人为停止工作线程后，同一个文档发起的新请求也得到正确文件。工作线程内存不承担持久会话职责。参见 [Client.url](https://developer.mozilla.org/en-US/docs/Web/API/Client/url)、[FetchEvent.clientId](https://developer.mozilla.org/en-US/docs/Web/API/FetchEvent/clientId) 和 [ServiceWorkerGlobalScope 生命周期](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerGlobalScope)。

完整导航会创建新文档。测试中直接刷新 `/editor` 离开专用作用域，出现 404。附加对照只给已知 iframe 路由提供恢复页，由宿主校验当前 WindowProxy、允许的路径和查询，再回到专用入口。正式实现应校验实例代号、预期 URL 和路由快照，限制重试次数。普通顶层 URL、未登记子应用和外站导航不使用该机制。

这条路径需要 HTTPS 或本地可信开发环境，并要求服务器能提供专用入口和工作线程脚本。若节点存在其他 Service Worker、用户禁用该能力或专用脚本注册失败，应在新页面执行前选择已验证的原通道。不要自动接管已有客户端或全站清理注册。本轮未做线上多版本升级和已有 PWA 的共存验证。

### 3.3 服务端保存实例和完整依赖图

生产上建议由服务端发放短期实例引用。实验用 a、b、r 简写，它们只是路由标记。真正的上下文至少要能定位以下信息。

| 记录 | 何时变更 | 用途 |
| --- | --- | --- |
| 站点、节点、用户会话代号 | 登录、退出、切换账户 | 阻止旧实例读取新身份的资源 |
| 顶层展品、依赖图版本、目标 nid | 换展品、更新版本、重建实例 | 区分同名库、应用与依赖，防止新旧包混装 |
| 当前实例、文档代号、有效期 | 导航、卸载、重试 | 已退出实例不能继续使用可撤销的访问入口 |
| 允许的文件、MIME、资源摘要 | 发布阶段或可信元数据更新 | 校验路径、类型和依赖边，便于故障定位 |

浏览器无需获得上游服务凭据。客户端传来的 consumer、nid 和版本只可用于查表，不能单独授权。原文件 URL 中没有显式版本参数。若文件服务只保证返回最新内容，网关需要不可变发布快照、可核对的摘要或版本化读取协议，才能兑现版本固定。**本地实验使用固定文件映射，没有证明线上具备这项能力。**

## 4. 原生 ESM 的关键是请求地址和响应地址

模块映射表按请求 URL 和模块类型区分记录。相对依赖解析时还会用模块的响应基址。详见 [HTML 模块映射表与获取算法](https://html.spec.whatwg.org/multipage/webappapis.html#module-map) 与 [respondWith 的最终 URL 行为](https://developer.mozilla.org/en-US/docs/Web/API/FetchEvent/respondWith#specifying_the_final_url_of_a_resource)。

### 直接返回上游响应会发生什么

```text
HTML 引用 /assets/index.js
  → 子请求拿到最终地址 /_bytes/a/assets/index.js 的响应
  → Vite 预载 /assets/Editor.js
  → 入口内 import("./Editor.js") 解析为 /_bytes/a/assets/Editor.js
  → Editor 回引 ./index.js 又指向 /_bytes/a/assets/index.js
```

同一份文件有了两组模块身份。真实入口和 Editor 在该对照里各请求两次。React 报无效 Hook 调用，Vue 的界面仍可显示，额外的模块探针已确认顶层执行两次。

### 保留原请求地址

浏览器侧在确认响应可交付后，取流构造没有上游 URL 的新 Response，让浏览器按原始请求地址处理。无需读取 JS 文本、正则替换 import 或给模块包函数。以下只展示本轮成功分支。

```js
return new Response(upstream.body, {
  status: upstream.status,
  headers: {
    'Content-Type': verifiedType,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff'
  }
})
```

适用范围是可信同源服务返回的完整静态资源。拒绝意外重定向、登录 HTML、错误响应以及类型不匹配。不可照搬压缩头、长度、Cookie、跨域和缓存头。不要将此实现用于媒体 Range、流式下载、带完整性约束的任意第三方脚本。它们需要原链路或独立测试。

CSS 同样依赖基址。样例依次检查 Vite 入口 CSS、懒路由 CSS、动态 link、相对 `@import`、相对 `url(../stamp.svg?sz=16)`。除网络记录外，还检查真实计算样式。保留原始 URL 后，根路径预载与相对模块导入可以汇合到同一资源。

## 5. 同一文档装多个库怎么办

### 5.1 ESM 用导入方限定映射

两个库分别位于 `/_dep/root/lib/` 与 `/_dep/root/flat/`。它们都静态和动态导入同一个绝对 URL。仅按文档分流时，二者都会得到应用自身的模块。已知发布图时，平台可在模块开始解析前生成作用域映射。

```html
<script type="importmap">
{
  "scopes": {
    "/_dep/root/lib/":  { "/assets/token.mjs": "/_dep/root/lib/token.mjs" },
    "/_dep/root/flat/": { "/assets/token.mjs": "/_dep/root/flat/token.mjs" }
  }
}
</script>
```

两个库的静态、动态导入都能选中各自文件。相同的 `fetch('/assets/info.json?esm=1')` 仍落在应用上，即使给 JSON 写了同名映射也不生效。Import Map 管理模块说明符，无法替任意网络调用判断归属。参见 [Import Map 规范说明](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/script/type/importmap)。

要避免同一文档同一路径的非模块冲突，优先检查包中已有的相对依赖和独立资源目录。能由发布工具重新生成明确基址的包可在平台处理。若历史包的两个调用在浏览器看来完全一致、实际又必须返回不同文件，应停止自动迁移并保留已验证的兼容路径。把最近访问的库当作默认上下文会引入并发串包。

### 5.2 当前 FreelogLibrary 仍按经典库协议工作

`meta.json`、命名空间、经典 script 和 link 是现有协议。原实现明确没有提供 ESM 库通用加载。本轮将真实经典加载器和新增的 ESM 探针分开检验。

```text
主题 root
  ├─ book/format，nid=lib
  │    └─ book/font，nid=child
  └─ book/font，nid=side
```

- **完整图与公开视图分离。** getSelfDep 只返回 root 的直接子节点。原实现再按 lib 过滤时，child 已经不在列表中。适配层从实例持有的完整版本图中查找消费方的直接子边。SDK 的公开返回不变。
- **按包根解析元数据。** `packages/docs/library/guide.md` 给出了 `js/index.js` 与 `css/index.css` 并列的例子。原实现以 JS 父目录拼接 CSS，得到 `js/css/index.css`。适配时各入口独立从包根解析。未声明 CSS 时返回空值，不拼出 undefined。
- **保留同步调用点。** 经典脚本执行时可对照已经登记的 `document.currentScript.src` 恢复消费方。已显式传入 consumerNid 时先核对它所在的边。定时器执行时该脚本上下文已经消失，ESM 也不能一般性依靠它。参见 [Document.currentScript](https://developer.mozilla.org/en-US/docs/Web/API/Document/currentScript)。
- **失败可结束。** 原 loadLibraryJs 监听 load 后从命名空间取值。脚本 404 时实验在 400 毫秒内没有得到结果。实验适配对原 Promise 加失败处理。生产应由加载器自己持有具体标签，在写入 DOM 前绑定 load、error、超时与退出清理。改变挂起为拒绝需要回归旧调用方。

实验适配能消除一部分错误，仍会在丢失上下文的延时调用中命中同名旁支。生产上不要静默接受这种结果。对于有歧义的包，发布阶段先分流，直到可由平台证明调用者。另需单测并发加载同一命名空间、同版本不同展品、重复卸载和 CSS 生效时点。

## 6. 授权、登录与资源请求各自如何收尾

### 授权不是获取 URL 的副作用

`returnUrl: true` 只构造字符串。本轮直接调用原函数时网络替身的计数仍为 0。现有 `getExhibitAuthStatus` 使用 authType 4，包括用户。`getExhibitAvailable` 使用 3，只看节点和作品。文件可读性还应由服务端按真实业务规则判断。

`freelog-runtime-core/src/structure/freelogApp.ts` 的业务码分组和 HTTP 状态码是不同维度。实验用业务码 301 表示撤权，对应文件读取返回 HTTP 403。遇到 401、900 等其他业务失败也不交付文件。**这是实验拒绝策略，不能当成线上协议定义。** 对生产必须保留原授权原因与原 UI 分支，不能统一跳登录。

### 会话切换的正确顺序

1. 宿主收到真实用户变化、签约完成或资源版本更新，确认新会话与授权。
2. 停止旧代继续取文件，撤销绑定的宿主能力，丢弃旧代晚到的结果。对于还没送出响应的慢操作，服务端在交付前再次检查。已经传出的数据无法追回。
3. 需要丢弃模块状态时，释放当前文档和外部引用，重新创建绑定新图的实例。切换路由或只清 HTTP 缓存不会清空当前文档的模块表。
4. 新文档从已授权入口重建应用，恢复可恢复的路由和业务数据。不能保证旧 JavaScript 闭包跨页面继续执行。参考[旧窗口回收证据](../../microfrontend/05-javascript-sandbox/04-window-runtime.validation.md)。

授权相关响应在本轮没有写入 Cache Storage。即使 HTTP 指定 no-store，也不能把主动写入 [Cache API](https://developer.mozilla.org/en-US/docs/Web/API/Cache) 当成自动受它保护。未来若做字节缓存，须逐次验证有权交付，并按版本和授权边界隔离。模块、HTTP 和 Service Worker 存储需分别检查。

### 保留统一登录

- 宿主继续通过 `structure/loginWindow.ts` 和 `bridge/eventOn.ts` 管理原窗口、关闭检测、Cookie 状态、回调和重试。请求失败时由宿主决定是否需要登录或签约。网关不创建窗口，不消费用户手势。
- 新窗口使用原 autoClose 策略，当前页流程由原 UI 传入顶层节点 URL。不得用子 iframe 的 `/editor` 或 `/_gw/…` 替代 goTo。登录站点、API、授权 UI 和已有文件域名不经过专用静态资源分流。
- 不增加 COOP、COEP 要求，不改变跨窗口登录现有条件。实际平台仍需测试多域 Cookie、微信、私密节点和登录窗口拦截。见[本轮登录对照](01-resource-gateway.validation.md)。

## 7. 怎样上线才不打断旧应用

| 阶段 | 允许进入的范围 | 失败时的处理 |
| --- | --- | --- |
| 离线核对 | 构建清单、文件路径、依赖边、冲突检测 | 只报差异，不改变现有请求 |
| 隔离环境 | 明确可信的测试主题，版本和授权可复核 | 失败原因交回宿主，不会用原路径绕过授权 |
| 少量启用 | 构建兼容、专用作用域可用、已有登录与资源回归通过的实例 | 开始执行前可选原加载器。已经运行过的实例先完整退出，避免重复执行和写入 |
| 扩大范围 | 真实授权、签约续期、旧文件流、卸载、路由和回跳已覆盖 | 停止为新实例签发新入口，旧代按生命周期退出，保留无关注册与缓存 |

同源独立文档只适用于互信代码。同源脚本能访问宿主，Service Worker 的客户端标识也不能充当安全凭证。未经信任判断的插件需要另行选择隔离源和通信契约。现阶段建议先用一组真实、可控的授权展品做开发环境联调，再决定是否迁移任何用户流量。
