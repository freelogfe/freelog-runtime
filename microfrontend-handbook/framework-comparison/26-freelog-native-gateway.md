# 26　Freelog 资源网关怎样接住浏览器自己发出的请求

[选型](24-freelog-selection.md) · [上一章的请求对照](25-freelog-request-lab.md) · [可运行项目](../../experiments/qiankun-freelog/README.md)

假设书架插件已经挂载。封面来自 `<img>`，卡片花纹来自 `background-image`，标题使用插件带的字体。点击播放后，播放器向文件中间请求一段数据。这时宿主的 `loadMicroApp` 已经返回，负责加载入口的函数也早已执行完毕。谁知道这张图属于哪个版本？谁能拒绝下一段音频？

**本章的做法是让文件地址保留资源归属，让收到请求的服务端判断交付权限。** 原版 qiankun 3.1.0 继续装载 Vue 主题和 React 插件。包内静态资源按 Vite 约定写，浏览器保留图片解码、字体选择、Worker 启动和原生播放行为。独立音频展品另查它自己的授权。

**复现环境**　使用三个 Vite CLI TypeScript 工程。在实验目录运行 `npm run lab`，访问 [17419](http://127.0.0.1:17419/)。下文的授权、清单和次数对应构建产物。开发模式 `npm run dev` 直接加载 Vue 和 React 源码，文件由 Vite 提供。

## 1. 从丢失目录的背景图推导网关

上一章把入口、静态导入和动态导入都修回了插件目录，背景图依然请求站点根下的 `/bg.svg`。把下面三行放在一起就能看出问题。

```js
const css = new URL('https://music.example/r/S/V/exhibits/E/articles/P/packages/assets/card.css')
new URL('./bg.svg', css).pathname  // /r/S/V/exhibits/E/articles/P/packages/assets/bg.svg
new URL('/bg.svg', css).pathname   // /bg.svg
```

第二种写法丢掉了会话 S、版本 V、展品 E 和插件位置 P。假如另外两个插件也写 `/bg.svg`，服务器会收到相同的路径。三个插件甚至可以共享同一份页面、Cookie 和发起页面地址。按“最后挂载的应用”分配资源，在并发请求和延迟加载时都会出错。

再试着把版本塞到 `card.css?v=V`。解析 `./bg.svg` 时，浏览器换掉最后一段路径，也丢掉了 CSS 的查询参数。**资源需要继承的身份应当放在父目录中。** 查询参数依然适合单文件变体，前提是清单明确允许且按变体区分缓存。

### 1.1 一次请求经过哪几层

```text
主应用打开会话 → 验证节点、主题授权和依赖树 → 生成每个包的入口 URL
       │
       ├─ qiankun fetch ─── HTML、JS、CSS ──────────────┐
       │                                                ↓
       ├─ 浏览器样式系统 ─── 背景图、字体 ──────→ 同源 /r/ 资源网关
       ├─ DOM 与媒体管线 ── 图片、音频、视频 ────────────┤
       └─ Worker 加载器 ─── 线程入口 → 线程内 fetch ─────┘
                                                        ↓
                           会话凭据 → 包和清单 → 对应授权 → 文件或字节段
```

这里的“经过主应用”可以落在主应用同源的服务端路径上。主应用负责确定入口并管理会话，浏览器自行向这个路径发请求。无需让前端把每份响应读成 ArrayBuffer，再为图片、字体和播放器分别制造 Blob URL。

[宿主适配器](../../experiments/qiankun-freelog/host/src/run.ts)把下面的入口交给 `loadMicroApp`。[路径函数](../../experiments/qiankun-freelog/shared/catalog.ts)与服务端共用，最后一个斜线不能省略。

```text
主题      /r/{会话}/{主题版本ID}/exhibits/{主题展品ID}/packages/
直接插件  /r/{会话}/{插件版本ID}/exhibits/{主题展品ID}/articles/{插件NID}/packages/
每个目录  index.html
          assets/index-*.js
          assets/index-*.css
          assets/contours-*.svg
          assets/spectrum.worker-*.js
          assets/levels-*.csv
```

本地 `track` 和 `album` 是同一作品、同一版本，区别只有依赖树位置。把 NID 省掉会提前合并两份资源。反过来，同一个 NID 打开两个实例可以共用文件地址，仍要独立持有两组 DOM、Worker 和停止函数。

### 1.2 为什么只改 fetch 或者全局打补丁都不够

[qiankun 的 fetch 配置](https://www.qiankunjs.com/zh-CN/api/configuration)能影响框架主动发出的请求。即使给它加上鉴权头，CSS 引用的下一张图片也不会继承这次 JavaScript 调用的参数。给 `window.fetch` 加补丁同样看不到原生图片加载和另一个 Worker 全局里的调用。

| 备选方式 | 能处理的部分 | 在 Freelog 的限制 |
| --- | --- | --- |
| HTML 转换、模块解析钩子 | 已知入口标签和模块说明符 | CSS、运行时字符串、播放器后续 Range 各有发起者 |
| 在 JS 里取完文件再生成 Blob URL | 由 SDK 显式读取的小图片或二进制数据 | 需要处理对象 URL 释放和新的解析基址。整段读完才播放会失去按需取段的好处 |
| Service Worker | 在受控页面上统一观察和转发很多原生请求 | 首次接管、版本更新和作用域需要另外处理。多个插件共享页面，还要从 URL 确定归属，服务端仍需验权 |
| 同源路径加服务端网关 | 进入该路径的常规 HTTP 请求，包含原生加载器 | 需要服务器配置、构建约定和文件清单。写死的外站 URL 不会自动经过网关 |

## 2. 从源码写法追到实际发出的 URL

[Vue 配置](../../experiments/qiankun-freelog/theme/vite.config.ts)与 [React 配置](../../experiments/qiankun-freelog/plugin/vite.config.ts)采用相同的四项设置。`base: './'` 让可分析的引用跟随产物目录。`manifest: true` 列出产物。`assetsInlineLimit: 0` 让小图和测试字体也生成独立文件，便于观察请求。`worker.format: 'es'` 生成模块 Worker。实验另关闭模块预加载，减少对请求来源的干扰。可对照 [Vite 的静态资源规则](https://vite.dev/guide/assets.html)。

### 2.1 先区分四种解析基址

| 写法 | 谁决定最终地址 | 这个项目如何验证 |
| --- | --- | --- |
| CSS `url('./assets/contours.svg')` | Vite 改成相对 CSS 产物的带哈希文件名，qiankun 在内联前按外链 CSS 地址补全 | 读取计算样式的 `backgroundImage`，对照网关收到的 SVG 路径和类型 |
| `@font-face src: url(...)` | 同样按样式表定位，实际下载还取决于浏览器最终选中了哪个字体 | 同时看字体名、`document.fonts` 的加载状态和 TTF 请求 |
| `import cover from './assets/sleeve.svg'` 后将 `cover` 赋给 `img.src` | Vite 生成以所在 JS 模块为基准的 URL | 等待 `img.decode()`，读取 `currentSrc`，核对包根 |
| `new Worker(new URL('./spectrum.worker.ts', import.meta.url), …)` | 创建线程的模块先定位入口，线程里的模块再独立定位数据 | 核对 Worker 自报地址、CSV 地址、24 个采样点和服务端记录 |
| `audio.src = audioURL`、`video.src = videoURL` | 导入产物先得到 URL，媒体加载器决定何时请求、取多大范围 | 核对浏览器实际 Range、响应类型、播放时间和视频宽度 |
| `img.src = './cover.png'` 这种未经编译的字符串 | 当前文档的基址，可能跟着主题路由变化 | 列为不支持的写法。改用静态导入，动态资源使用平台解析结果 |

外链样式原本有自己的 URL。把文本塞进宿主 `<style>` 后，浏览器已不知道那份文件放在哪里，所以转换过程需要保留原地址。qiankun 在[处理外链和嵌套样式](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/style.ts#L121)时补全相对 URL，再划定选择器范围。图片字节要等样式命中后才可能下载。参见 [CSS 的相对 URL 规则](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/url_function)。

### 2.2 为什么 Worker 跑进另一个线程后还能找到文件

```js
// Vue 和 React 都打包这段代码
const worker = new Worker(new URL('./spectrum.worker.ts', import.meta.url), { type: 'module' })

// spectrum.worker.ts 内部
const source = new URL('./assets/levels.csv', import.meta.url)
fetch(source)
```

一次生产构建出现了以下三步。哈希只用于复核这次产物。

1. Vue 的入口模块在 `packages/assets/index-DH80fPmn.js`。qiankun 重建 ESM 时用[原模块 URL 构造 import.meta](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L344)。因此从模块解析得到同目录的 `spectrum.worker-0yQ-M5hA.js`。
2. 浏览器向主应用同源地址请求 Worker 脚本，响应为 `text/javascript`。直接传远端文件域 URL 给 Worker 构造器会遇到[同源限制](https://developer.mozilla.org/en-US/docs/Web/API/Worker/Worker)。把入口路径映射在宿主源下就不需要改构造器。
3. [Worker](../../experiments/qiankun-freelog/shared/spectrum.worker.ts) 有自己的 `import.meta.url`。Vite 把采样文件输出到同目录，线程直接请求 `levels-J5zLSwnj.csv`，结果返回主线程。网关按构建清单的 `isWorker` 和 `isWorkerEntry` 标识识别 Worker，扩展名同为 JS 也能单独处理。

`fetch('./x.csv')` 在 Worker 和页面中的基址不同。更复杂的 Worker 若还要导入其他分块，应当把这些文件也纳入清单。当前验证了一层 Worker 加一份数据文件，没有覆盖 SharedWorker、嵌套 Worker 或第三方线程池。

## 3. 字体的反例，地址正确仍然会串包

把主题、单曲分享、专辑分享三个面板打开。三个面板都用 U+E000 绘制小波形。所有应用都有自己的样式作用域，字体文件也分布在不同目录。能否据此认定各自加载了自己的字体？

**不能。** 选择器决定哪条 `font-family` 声明命中了元素。随后浏览器还要用字体族名、字重、字形和字符范围选择字体。qiankun 在[生成作用域样式](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/style.ts#L147)时把 `@font-face` 放到 `@scope` 外。于是三个元素命中不同作用域，仍可能共同查找同一个全局字体名。

[反例测试](../../experiments/qiankun-freelog/test/native-browser.js)只改 CSS 中的字体名，保持 URL 不变。页面上挂载了一个主题和三个插件，第四个应用“听众评论”的面板没有展开。

| 条件 | 浏览器实际选择 |
| --- | --- |
| 全部声明 `fl-native-pulse` | 这次仅请求一份 TTF，来自未展开的 `comments` 包。加载顺序变化时不能依赖究竟是哪一份胜出 |
| 字体声明和引用同时改为 `fl-{会话}-{NID}` | 三个面板各自命中本包字体，看到三条 TTF 请求和三个已加载的字体族 |

这里的测试字体字节完全相同，看截图发现不了。测试同时验证网络路径和浏览器选中的字体，没有用程序主动下载三份字体来制造通过结果。

[网关](../../experiments/qiankun-freelog/server/native.ts)只替换两个测试包共同保留的一个名字。生产构建应由打包插件解析 CSS，配对处理 `@font-face`、`font-family`、`font` 简写及声明过的变量。字体名中包含稳定的包身份和版本，必要时再加依赖位置。动态注入的字体、Canvas 的 `font`、JS 创建的 `FontFace` 也要使用同一个映射。任意第三方 CSS 不能直接套用这个字符串替换。

## 4. 有权打开应用，是否就有权取走音乐

这里有三次不同判断。打开音乐主题时，宿主检查当前节点和主题展品。加载分享插件的字体时，网关还要在这份主题依赖树里找到具体插件版本和文件。用户点播一首独立发行的音乐时，授权对象已经换成音乐展品。即便三个动作来自同一按钮，也不能沿用上一层的授权结果。

### 4.1 包内静态资源

[服务端路由](../../experiments/qiankun-freelog/server/main.ts)按以下顺序处理实验中的原生资源。

1. **识别会话。** `POST /api/open` 生成随机路径 ID，另外设置一份路径限定为 `/r/{ID}/` 的 HttpOnly、SameSite=Strict Cookie，寿命 15 分钟。来自另一个客户端的请求只有 URL，缺少独立凭据会得到 403。实验只监听 HTTP 回环地址。正式部署应使用 HTTPS、Secure Cookie 和平台认可的服务端身份。详见 [Cookie 属性](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie)。
2. **验证包归属。** 从已经核实的依赖树枚举允许的包根。未知 NID、错误版本、清单外文件拒绝。请求只能匹配服务器事先从两个可信构建生成的 Map，不能提供任意磁盘路径或回源地址。实验拒绝额外查询参数和非规范路径。
3. **复核权限。** dev 模式下，原生文件请求先复核主题 `authType=4` 和当前依赖树。同一轮并发共用尚未完成的检查，完成后不缓存“已允许”。`HEAD` 和超出文件范围的请求也要先检查。主题授权或版本复核失败会关闭会话。用于执行的本地 HTML、普通 JS、CSS 另有挂载预检和会话检查，未把它们当成付费文件。
4. **交付或停止。** 按允许的类型响应，设置 `nosniff`、`no-store`，Worker 另加脚本和连接来源限制。执行中撤销时中断数据管线。已关闭会话上的旧路径返回 410。

**路径能标识文件，不能证明发起代码的身份。** 同一页面内的另一个脚本若知道地址，也能让浏览器携带正确 Cookie。HttpOnly 只限制 JS 读取 Cookie 值。即使检验 Origin 和请求目的，也无法据此区分同源下的两个插件。实验适用于受信应用。若要对不受信插件分别授权，需要独立源和受控通信，且不能把受保护原文直接交给它所在的执行环境。

### 4.2 独立内容的生产接口建议

下图是上线设计，当前实验只实现了本地媒体控制及独立 dev 只读抽查。

```text
主题选择音乐展品 M
  → 调用平台 openMedia(M)，不允许传入任意回源 URL
  → 服务端以当前账号、节点、M、实际版本和交付策略核验权限
  → 签发绑定当前身份的短期播放会话 L
  → 返回同源 /media/{L}/{不可变版本}/audio
  → 原生播放器请求文件或区间
  → 网关核验 L、有效期、撤权状态及版本，读取允许的字节
```

- **授权范围**分开管理。包里的提示音可随包交付。独立展品按各自的授权记录交付。音乐 M 被撤销时只停止 M 的播放会话。退出账号时注销这个身份的所有会话。实验页“停用本地音视频”按整轮统一撤销本地样本，没有实现逐首播放许可。
- **版本和缓存**分开管理。服务端可以按不可变文件标识、表示格式、字节范围复用内容，交付前仍需判断当前用户的权限。不能让缓存命中直接跳过授权。也不能在上游任意换版时，仅靠网关 URL 写着旧版本就声称读到了旧文件。
- **签约与登录**复用宿主原有流程。成功后重新确认账号、请求发起实例和展品版本，重新申请会话。不能把上个账号的续播请求直接交给新账号。本实验没有接管登录页、改 Cookie 域或代理 `/login`、`/api` 等业务地址。
- **加密交付**另行设计。如果不允许第三方代码取得原始媒体，不能把可读取的同源明文 URL 直接发给它。应由可信播放器持有凭据，按产品要求采用受保护播放方案。禁止缓存、隐藏真实地址和移除播放器都不能追回已经交付的明文。

## 5. 音视频怎么拖动，怎么在撤权时停止

### 5.1 一次播放不等于一个固定请求

以实验中 128,044 字节的 WAV 为例。区间端点包含在结果里，所以 `1055 - 1024 + 1 = 32`。以下是网关对本地样本的行为，参见 [HTTP Range](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Range_requests) 和 [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html#name-range-requests)。

| 请求 | 授权通过时的响应 |
| --- | --- |
| `HEAD` | 200，长度 128044，`Accept-Ranges: bytes`，无响应体 |
| 普通 `GET` | 200，整份文件 |
| `Range: bytes=1024-1055` | 206，`Content-Range: bytes 1024-1055/128044`，正文 32 字节 |
| `Range: bytes=-16` | 206，最后 16 字节 |
| `Range: bytes=128036-` | 206，直到末尾的 8 字节 |
| `Range: bytes=128044-` | 416，`Content-Range: bytes */128044` |
| 已被撤销的媒体请求 | 403，不披露文件的 Content-Range |

[实现](../../experiments/qiankun-freelog/server/native.ts)按区间打开文件流。对多区间、无法识别的单位和没有验证器可匹配的 `If-Range` 回退到完整响应。生产代理还要核验上游 206 的起止、总长、版本验证器和表示编码。上游忽略 Range 返回 200 时，不能原样把整份内容标成 206。超大文件应限制读取成本，避免无意下载整部作品。

浏览器实测了三个音频、三个视频的播放、跳到 5.5 秒并继续推进。当次观察到六次 206。小样本可能一次就全部缓冲，**不能由此推断每次拖动都会重新联网**。测试另外发出指定区间，逐字节与整份本地文件切片核对。真实音频只读两段各 32 字节，不做整曲对照。

### 5.2 为什么撤权要同时处理服务器和播放器

```text
服务器本地媒体授权结束
  ├─ 后续 GET、HEAD、Range → 403
  ├─ 正在传输的 pipeline → AbortSignal → 关闭流
  └─ SSE 事件 → 宿主发出停止信号 → 各播放器 pause → 清除 src → load()
```

第一条挡住新请求。第二条减少已经开始交付的后续字节，响应头一旦发出，就不能把进行中的 206 改写成 403。第三条停止已经进入本机缓冲的播放。只做前两条时，八秒的短音频可能照样播完。

- [浏览器测试](../../experiments/qiankun-freelog/test/native-browser.js)从测试进程直接请求服务端撤权，绕开界面按钮自带的停止动作。六个播放器都进入无源、暂停状态。图片仍为 200，Worker 到收起面板才终止。
- [流测试](../../experiments/qiankun-freelog/test/native.test.js)在服务端输出第一块之后，分别撤销整轮会话和单独的媒体权限。两条管线均在完整文件写完之前结束，未计入完成交付。该测试使用可控写入端，不代表对真实网络在途字节数的测量。
- [宿主](../../experiments/qiankun-freelog/host/src/run.ts)让多个实例共享一条事件流，初次连接补发媒体状态，连接异常时停止当前会话。事件来自本地实验服务。真实 dev 上游的授权变更仍依赖下一次复核发现，未接入平台推送。

## 6. 哪些结论已经由真实环境支持

### 6.1 同一组 Vue、React 应用

[实验工程](../../experiments/qiankun-freelog/README.md)保留一个 Vue 主题与三个 React 直接插件。自动化先展开三个动态分块，并重复挂载首个插件，再打开主题和前两个插件的资源面板。面板共用[同一组测试代码](../../experiments/qiankun-freelog/shared/native.ts)，由两个项目各自编译。使用三个依赖位置是为了暴露“同文件名、同版本、不同包根”的问题。

| 在桌面 Chrome 159 实测 | 本地对照 | 匿名 dev 依赖树加本地执行包 |
| --- | --- | --- |
| 展开资源面板 | root、track、album | 1f4cb30788fa、87aa77305c1b、72c680c23a69 |
| 独立原生文件路径 | 3 × 7 = 21 | 3 × 7 = 21 |
| qiankun 自定义 fetch 总调用数 | 15 → 15 | 15 → 15 |
| 其中 HTML、JS、CSS | 4、7、4，保持不变 | 4、7、4，保持不变 |
| 线程、音视频 | 每个 Worker 读取 24 点，6 个播放器定位成功 | 同样通过 |
| 只复制 URL，不带会话凭据 | 21 条 HEAD 全部 403 | 同样通过 |
| 换本地模拟账号 | 旧 21 条路径全部 410 | 未切换真实用户 |

“21”是观察区间内去重后的文件路径数，包含背景图、封面、字体、Worker、采样 CSV、音频、视频。页面“原生资源”按完成交付次数累计，重新播放和重复取段都可能再增加。测试同时从 HTTP 服务观察响应和读取框架回调计数，没有用文件扩展名推断调用者。若直接打开页面而未展开动态分块，起始总数是 12。

### 6.2 dev 上游单独复核

[只读探针](../../experiments/qiankun-freelog/test/dev-native.js)复用[授权及依赖校验](../../experiments/qiankun-freelog/server/dev.ts)，只访问固定 dev 域名。主题展品为 `66bef20c8e2bc50030e6060e`。为避免执行线上旧包，入口和 CSS 仅用于提取地址，以下抽查与浏览器播放实验分开进行。

| 资源与定位依据 | 实际读取结果 |
| --- | --- |
| 主题 HTML 里 `./vite.svg`，相对主题 `packages/` | 206，`bytes 0-31/1497`，`image/svg+xml` |
| 主页分享插件的 `assets/index-DyHB_iQQ.css` 引用 `./NotoSans-Regular-D96CXwz4.ttf` | 解析到 `articles/72c680c23a69/packages/assets/`，206，`bytes 0-31/629024`，`application/font-sfnt` |
| 音频展品 `6881e294763b440030dc1029`，单独检查 `authType=4`，业务码 201 | 两次 206，`bytes 0-31/9801375` 与 `bytes 1024-1055/9801375` |

还有一个容易漏掉的事实。文件域给这份音频的类型是 `application/octet-stream`，展品详情的 `versionInfo.exhibitProperty.mime` 为 `audio/mpeg`，元数据大小与两次区间的总长度一致。生产网关应在入库时核实媒体格式，把可信 MIME、长度和内容版本绑定。不能照搬客户端传来的类型，也不能指望播放器替平台猜格式。

这次只验证匿名可读样本。浏览器播放的 WAV、WebM 以及视觉样本由实验工程提供。未上传两个新构建、未执行旧主题代码、未修改真实授权，也没有验证真实付费账号、CDN 失效、长视频或 iPhone 微信。

## 7. 怎样接入现有平台

1. **发布工具先做检查。** 扫描相对构建产物、静态导入、CSS 依赖和 Worker 清单。给已知包内资源稳定身份。对 `/static/...`、`public` 目录、第三方域名、内联资源和运行时生成的地址分别决定策略。需要独立撤权的资源不能内联进 JS 或 CSS。
2. **在主应用域名保留专用路由。** 正式部署可用 `/_freelog/packages/` 和 `/_freelog/media/`，优先于主题页面的 SPA 回退。未知资源返回错误，避免把宿主 HTML 当作模块、字体或播放器数据。缓存按不可变版本复用，授权按会话复核。
3. **在独立节点去掉开发映射。** 发布两个测试包，由实际文件服务提供相同的文件清单和版本固定能力。沿用本章断言，增加上游请求中换版、真实换号、签约成功、撤权推送中断、跨段 seek 和移动端 WebView 验证。
4. **按失败位置决定改哪里。** 请求地址丢了包根，先查构建和基址。地址正确却命中了别的字体，查字体命名。返回 200 却不能拖动，查 MIME、Range 和版本。只有发现 qiankun 在正确的原始输入下破坏了这些机制，才有依据改内核。

目前这组需求可以在 qiankun 外部完成。新增工作集中在平台的发布约定、同源文件服务、独立内容授权和宿主回收。现有 `packages/`、统一登录及 qiankun 源码均未参与改动。
