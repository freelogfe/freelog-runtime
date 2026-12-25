# 24 Freelog 选型　MicroApp、Remote DOM 与 qiankun 3

[手册首页](../README.md) · [框架对照](README.md) · [下一篇　8 组请求实验](25-freelog-request-lab.md) · [真实 dev 展品实验](../../experiments/qiankun-freelog/README.md)

**如果新版本可以规定主题、插件的构建和挂载方式，优先用原版 qiankun 3.1.0 跑可信的完整应用。** 已验证的入口、分块、依赖位置、缓存隔离和实例回收，都在框架外完成。当前没有发现需要维护 qiankun 分支才能解决的阻塞项。

剩下的工作集中在 Freelog。平台要决定谁有权使用哪份作品、这次打开用哪个版本、账号变化后谁还能继续。对于只允许作者组合指定界面能力的第三方扩展，另选 Remote DOM。已发布的旧运行时继续运行 MicroApp，按版本分开。

这份判断有三个证据层次。**源码**指当前工程和固定版本的实现。**实测**指本章的浏览器请求实验、已有的 dev 匿名实验或明确标注的历史实验。**设计**指下一版应由谁实现，尚未接入线上。

| 最关心的问题 | 直接阅读 |
| --- | --- |
| 普通门户和 Freelog 的架构差别在哪里 | [三棵树](#trees) · [三条路线](#engines) |
| 主应用能不能看到每个文件请求 | [下载与授权的分工](#requests) · [本地框架的四处行为变更](#changes) |
| 换掉 MicroApp 还要补哪些能力 | [平台职责清单](#platform) · [是否需要改 qiankun 源码](#fork) |

<a id="trees"></a>

## 1. 从音乐节点的一次点击推导宿主该做什么

用户打开一张专辑，点击“分享”。页面中已有一个主页分享插件，专辑面板又要打开另一个分享插件。两份包都引用 `/static/main.js`，用户此时还可能切换账号。

普通企业门户常见的做法是预先登记“路径 → 应用名 → 部署入口”。例如 `/orders` 对应订单系统，订单系统知道自己的 CDN 地址，业务后端再判断用户能看哪些订单。也有门户需要运行时授权，这里只比较架构中**决定入口之前必须知道的事**。

在 Freelog，拿到一个文件名时，还缺好几个答案。

| 要回答的问题 | 常见门户 | Freelog |
| --- | --- | --- |
| 当前网站由谁展示 | 主应用提供导航和框架，子应用占业务区域 | 主题承担网站主体，宿主掌管启动、节点状态、登录和授权界面 |
| 谁决定加载哪份应用 | 路由表或预先登记的模块 | 节点当前主题、展品详情、依赖树和运行时版本共同决定 |
| 子应用从哪里来 | 已知部署目录 | 主题可以挂独立展品，也能挂本展品的一条依赖，插件还可能继续挂自己的依赖 |
| 文件名代表什么 | 通常相对部署目录或 CDN 根 | 同名文件可能属于不同顶层展品、依赖位置、版本或会话 |
| 权限何时变化 | 常见检查点是登录、进入页面和业务请求 | 主题本身可能不可用，插件或内容还可能在登录、签约、换版后改变可用性 |
| 谁拥有浏览器地址 | 壳和业务模块按路径前缀分配 | 主题应能刷新、分享、回跳。弹窗内插件翻页通常不应新增网站历史 |
| 何时结束 | 区域切出或标签页关闭 | 父插件关闭、展品换版、授权失效、账号变化都可能使原实例失效 |

### 三棵树不能用一个应用名表示

```text
展品依赖树                 正在运行的实例树                页面 DOM
展品 E                     运行时                           页面
└─ 主题 T                  ├─ 平台授权应用                  ├─ 主题区域
   ├─ 分享插件 P           └─ 主题 T#1                    │  ├─ 主页分享
   │  └─ 图标库 L             ├─ 分享 P#1                 │  └─ 专辑分享
   └─ 评论插件 C              ├─ 分享 P#2                 └─ 顶层浮层容器
                              └─ 评论 C#1                    └─ P#2 的弹窗
```

- **依赖树**决定能选哪些作品。库 L 的父节点是 P。主题自己查找直接依赖时不应越过 P 去取 L。
- **实例树**决定谁能控制、订阅和销毁谁。两个分享窗口可以复用一份代码，但关闭其中一个不能移除另一个的监听。
- **DOM 树**决定元素的位置、样式和事件路径。P#2 的弹窗即使挂到页面顶层，也必须随 P#2 一起销毁。仅靠 `container.contains()` 无法推断全部资源归属。

这个例子是为了说明模型。真实 dev 音乐节点对应一个主题、三个直接插件，重复实例由实验按钮创建。没有把示意图里的图标库当成实测依赖。

<a id="engines"></a>

## 2. 三条路线，究竟把什么交给框架

让分享按钮在点击后弹出一个带输入框的浮层。比较的关键是**谁执行插件代码，谁持有真实输入框，谁能同步量到它的宽度**。

### MicroApp　围绕应用名建立一套浏览器环境

宿主调用 `renderApp`，自定义元素连接后，取 HTML、分离脚本和样式、准备沙盒，再将界面放到容器。应用名把运行实例、虚拟路由、通信与缓存关联起来。

- **with 路径**。经典脚本被包进函数。`with` 参与裸变量查找，Proxy 决定属性从哪里读取、写到哪里。脚本与宿主在同一执行环境，真实 DOM 的读写仍是同步的。原生模块有自己的词法环境，不能直接把 `import` 声明塞进这个函数。
- **iframe 路径**。用另一套 Window 和内建对象执行脚本，再适配文档、节点和事件，让界面进入宿主页面。当前 Freelog 对 Vite 应用使用这条路。原生模块可以由浏览器沿 URL 继续加载，后续请求可能绕过框架的文本下载函数。

因此 MicroApp 能同时提供通信、虚拟路由与应用加载。平台需要接受它对应用名、Window、路由和生命周期的约定。详见 [with](../microapp/09-with-bindings.md)、[iframe](../microapp/10-iframe-realm.md) 与[资源加载](../microapp/02-source-and-cache.md)。

### qiankun 3　按实例装入应用，再由宿主决定如何编排

Freelog 已经知道要把哪个插件放入哪个容器，适合使用 [loadMicroApp](https://www.qiankunjs.com/zh-CN/api/load-micro-app)。通过 `props` 传入该实例的 SDK，等 `mountPromise` 完成。整页主题和弹窗插件都不需要额外登记一条全局激活路由。

- **经典脚本**。Compartment 组织应用的执行环境，Membrane 管理对全局对象的访问。经典脚本可以借助 `with` 建立名字查找边界。
- **ESM**。模块中的静态导入要在执行前完成解析。框架读取模块源码，找出依赖，解析标识符，重写相关引用，再交给浏览器链接和求值。无环图可直接连接 Blob URL，静态环等场景才需要额外的 import map 能力。全局对象的处理依赖转换，无法像 `with` 那样在运行时查询每个裸名。
- **实际影响**。这条受管模块链让宿主有机会在模块下载前决定它属于哪个资源包。插件仍在页面里操作真实 DOM，可以同步测量浮层，也能直接调用同步 SDK。宿主仍须规定路由、消息和授权如何分配。

详见[官方 ESM 机制](https://www.qiankunjs.com/zh-CN/concepts/esm-sandbox)和[手册的模块图推导](../qiankun-v3/04-techniques/03-esm-bindings.md)。

### Shopify Remote DOM　把“想画什么”交给宿主

[Remote DOM](https://github.com/Shopify/remote-dom) 解决的是两套 JavaScript 环境间的界面同步。远端可以是 iframe，也可以是 Worker。它没有替 Freelog 定义 HTML 入口加载、授权、插件调度和资源版本。

```text
远端插件创建分享按钮 → 发送节点变更 → 宿主接收树 → 真实按钮
用户点击真实按钮 → 宿主转发允许的事件 → 远端更新状态 → 宿主呈现弹窗
```

1. **受控组件路线**。远端声明按钮、输入框和事件，宿主决定对应组件、允许的属性、图片来源与授权动作。适合评论操作、分享卡片等规则明确的扩展。协议允许扩展元素类型，业务组件的粒度由平台定。
2. **原生 DOM 镜像路线**。我们过去另做了桥，把普通标签、属性、文本等操作同步到宿主。这样可以复用更多 Vue/React 界面，但宿主仍要实现事件、焦点、布局读取、滚动和资源 URL 处理。这是 Freelog 的研究原型，不能当成 Shopify 开箱提供的整站运行时。

为什么第二条难？插件先改输入框宽度，下一行立刻读 `getBoundingClientRect()`。Worker 知道自己的变更，真实排版发生在 Window。等下一条消息会改变同步调用方式，读旧缓存可能得到旧宽度，同步等待又增加交互延迟。即使转发了点击，也要单独处理事件取消和焦点时机。

[已有双项目实验](../research/microfrontend/01-remote-dom/07-ui-runtime.validation.md)跑通了 Vue + Element Plus 与 React + Ant Design 的指定流程。[高频输入记录](../research/microfrontend/03-render-scheduling/06-window-worker.validation.md)中，Vue 手柄延迟 P95 的轮间中位数为普通页 15.9 ms、镜像 23.3 ms、镜像逐条派发 31.8 ms。样本是 Chromium 153、1.8 秒发送 360 条移动指令。它展示了同步代价，不能据此给另外两套框架做性能排名。

### 同一需求的实现成本

| 需求 | 当前 MicroApp | Remote DOM，按 Worker 路线 | qiankun 3.1.0 |
| --- | --- | --- | --- |
| 完整 Vue、React 应用 | 经典脚本与 iframe 分流 | 受控组件需适配，通用 DOM 镜像需自建浏览器能力 | 生命周期导出，原生 ESM 模块图 |
| 真实 DOM、焦点和同步布局 | 宿主文档，iframe 有跨环境适配 | 宿主持有真实 DOM，跨线程测量需要专门协议 | 页面真实 DOM，仍需管理容器和浮层 |
| CSS | 选择器改写并处理部分 URL | 可由宿主制定样式协议，Shadow DOM 是可选承载方式 | 主动打开 `sandbox.styleIsolation`，使用 CSS `@scope` |
| 宿主同步 SDK | 数据通道传函数与代理 | 可同步读本地快照，远程调用要通信 | `mount(props)` 可直接传函数和对象 |
| 主题与插件路由 | 内置多种模式，本地另有路径补丁 | 远端发送导航意图，宿主决定，iframe 另看浏览上下文 | 页面 History 共享，插件需使用内存路由等约定 |
| 代码资源下载 | HTML、经典脚本、部分 CSS 有公开回调，原生模块另走浏览器 | 远端启动和资源服务需另行设计 | 有加载器 fetch、HTML 变换与 ESM 模块钩子 |
| 结束实例 | 区分隐藏、卸载、销毁，还要清平台记录 | 关连接、释放回调引用、清接收树，独占 Worker 才能直接终止 | `unmount` 允许复用，`unload` 销毁对应实例，平台仍管业务任务 |
| 最有价值的场景 | 现有运行时版本 | 受限的第三方扩展 | 新版本可信整站主题与完整 UI 插件 |

**信任边界单独判断。** [qiankun 官方说明](https://www.qiankunjs.com/zh-CN/concepts/js-sandbox)明确限定为可信应用间的干扰隔离。本地 MicroApp 还会把宿主能力交给子应用。Remote DOM 可缩小界面权限，但 [Worker 本身仍能发网络请求](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers)。允许任意第三方代码时，还要单独设计来源隔离、网络权限、消息校验和数据最小化，不能把付费明文交给插件后再依赖卸载收回。

<a id="requests"></a>

## 3. “文件请求要通过主应用”具体指什么

以插件 P 加载自己的 `main.js` 为例。把一条请求拆开，才能判断应该改哪一层。

| 阶段 | 决定的事情 | 应由谁负责 |
| --- | --- | --- |
| 解析 | P 属于哪个顶层展品，能用哪个依赖版本，哪个文件是入口 | Freelog 宿主与服务端 |
| 放行 | 本次会话能否挂载，旧授权是否已失效 | 宿主做挂载决策，服务端对实际受保护资源做授权 |
| 取文件 | 谁发送 HTTP，谁处理缓存、流、跨域和取消 | 按资源类型交给加载器、SDK 或浏览器 |
| 执行和呈现 | 脚本在哪个环境执行，样式作用在哪里，媒体交给谁播放 | 微应用执行器或可信渲染器 |
| 回收 | 关掉窗口、切换用户后，谁还能继续交付和回调 | Freelog 关闭会话和调用资格，执行器回收它掌握的实例 |

### 当前运行时已有两种取文件方式

[widget.ts](../../packages/freelog-runtime-core/src/structure/widget.ts#L139) 通过 `getExhibitFileStream` 取得展品包入口，[依赖插件](../../packages/freelog-runtime-core/src/structure/widget.ts#L217) 通过 `getExhibitDepFileStream` 取得带 NID 的入口。两处都用了 `returnUrl: true`。

看 [API 层](../../packages/freelog-runtime-api/src/api/exhibit.ts#L228) 和 [请求分支](../../packages/freelog-runtime-api/src/services/handler.ts#L69)，GET 在这个分支中拼完地址就返回。真正下载 HTML 的动作发生在后面的加载器里。另一条路是前端库读取 `meta.json`，它传 `returnUrl: false`，由宿主请求层读取数据。

```text
应用入口    SDK 给地址 → 框架读取 HTML → 脚本或样式加载器继续解析
库的描述    SDK 取数据 → 宿主解析 meta.json → 给出脚本和样式 URL
封面与音频  SDK 给允许的地址 → 浏览器按元素与播放进度发起请求
```

所以平台真正需要的是**让每一份受保护资源都能追溯到正确的身份和授权，并在交付处执行检查**。这允许宿主给出地址，再由浏览器直接取图、字体或音视频。若产品要求所有文件都经过统一服务，可以使用服务端文件网关。只覆盖加载器的 JavaScript `fetch` 做不到这一点。

### 本轮实测的反例

在同一份测试页面上同时记录加载器回调和本地 HTTP 服务收到的请求。用新页面避免前一轮缓存影响。[完整表格、路径和脚本](25-freelog-request-lab.md)可复跑。

| 动作 | MicroApp with | MicroApp iframe + ESM | qiankun 3 ESM |
| --- | --- | --- | --- |
| HTML | 经过 | 经过 | 经过 |
| 入口 JS | 经过，经典脚本 | 浏览器直接取 | 经过 |
| 静态 import、动态 import | 本组没有模块 | 浏览器直接取 | 都经过 |
| 页面追加经典 script | 经过 | 经过 | 经过 |
| 外链 CSS | 经过 | 经过 | 开启样式隔离经过，关闭后本组直接取 |
| 背景图、img、Worker 入口 | 不经过 | 不经过 | 不经过 |
| 应用自己发的 fetch、XHR | 不经过 | 不经过 | 不经过 |

“经过”只表示这次冷加载调用了配置中的下载函数。资源命中缓存时，连这个回调都可能不执行。**预检必须在尝试挂载之前，最终授权要落在交付服务。**

<a id="changes"></a>

## 4. 本地 MicroApp 到底改过什么

把本地构建对应的 39 个源码单元和 [npm 官方 rc.8 发布包](https://registry.npmjs.org/@micro-zoe/micro-app/-/micro-app-1.0.0-rc.8.tgz) 的 ESM source map 对照，统一换行后有 7 个文件出现文本差异。排除注释和空行，4 个文件影响行为。详见[核对方法](25-freelog-request-lab.md#diff)。

| 位置 | 改了什么 | 迁到 qiankun 后怎么办 |
| --- | --- | --- |
| [CompletionPath](../../packages/micro-app2/src/libs/utils.ts#L333) | 对文件域做特例，部分站点根路径按资源包内部文件处理 | 新包相对构建，暴露完整目录入口。旧包按已知规则在入口或网关规范化 |
| [with 沙盒初始化](../../packages/micro-app2/src/sandbox/with/index.ts#L111) | 文件入口初始化虚拟路由时去掉资源包路径 | 主题的地址来自当前网站，不从文件入口反推 |
| [iframe 沙盒初始化](../../packages/micro-app2/src/sandbox/iframe/index.ts#L104) | 给 iframe 的虚拟位置传裁剪后的地址 | qiankun 同窗口方案不需要复刻这个 iframe 初始化过程 |
| [卸载时复位](../../packages/micro-app2/src/sandbox/router/index.ts#L125) | 清理路由状态时同样避开包路径 | 插件销毁内存路由，主题更新真实站点地址，二者都不使用包目录做页面路径 |

**为什么有三处都在改路由？** 入口可能是 `file.devfreelog.com/exhibits/E/articles/N/packages`，用户看到的却是 `music.devfreelog.com/v1/album/123`。前者定位代码，后者决定页面。把前者当成初始路由，应用会拿到一串文件路径。只改初始化，第二次打开时还可能在复位阶段把错误路径写回来。

还有三处很容易被算成框架修改，实际写在 Freelog 侧。

1. [PC 启动配置](../../packages/pc-ui/src/main.tsx#L27) 和 [移动端启动配置](../../packages/mobile-ui/src/main.tsx#L24) 注册 `fetch`。MicroApp 已有 [fetchSource 扩展](../../packages/micro-app2/src/source/fetch.ts#L18)，这里返回文本。qiankun 的同名配置需要返回标准 `Response` 并传递取消信号。
2. [freelogFetch](../../packages/freelog-runtime-core/src/structure/freelogFetch.ts#L6) 按应用名取配置，在部分地址丢失展品前缀时补入口，对平台请求带凭据。这里是在传输阶段修正，遇到框架先查缓存就会太晚。新版本应先确定资源地址，并按解析后的目标来源决定凭据策略。
3. 两端还注册了 `plugins.global.loader`，从依赖 JS 的路径提取 NID，给符合条件的单参 `getLibraryEntryUrls(...)` 补参数。它依赖源码文本的形状以及脚本真的进入 loader。浏览器自行装入的模块不能指望统一做这次改写。

<a id="platform"></a>

## 5. 除了下载，还要迁走哪些平台能力

下面每行都是脱离 MicroApp 后仍然存在的职责。最后一列给出实现落点，避免把业务逻辑写进下一套框架。

| 能力 | 当前证据与遗漏风险 | 新版本落点 |
| --- | --- | --- |
| 启动顺序、私密节点 | [PC](../../packages/pc-ui/src/App.tsx#L154) 与[移动端](../../packages/mobile-ui/src/App.tsx#L180) 先启动授权应用，再检查节点和主题。被拒时仍需界面解释和签约 | 宿主先准备平台 UI，完成节点和主题准入后才允许主题挂载 |
| 独立插件、依赖插件、集合项 | [挂载逻辑](../../packages/freelog-runtime-core/src/structure/widget.ts#L93) 区分展品与依赖。[集合文件](../../packages/freelog-runtime-api/src/services/api/modules/collection.ts#L109) 还引入 itemId | 解析器分别生成展品包、依赖包和集合内容地址，不把所有资源拼成 `packages` |
| SDK 调用身份 | [bindName](../../packages/freelog-runtime-core/src/structure/widget.ts#L344) 自动补应用名。[SDK 初始化](../../packages/freelog-type/src/index.ts#L55) 读取 `window.microApp` 和 `rawWindow` | 每次 `mount` 创建绑定实例的 SDK，显式传入。不能在模块顶层提前读挂载参数 |
| 父子控制、数据通信 | [控制器](../../packages/freelog-runtime-core/src/structure/widget.ts#L292) 有 reload、setData、强制通知、订阅与清理。`props` 只负责传值 | 宿主管理实例表、允许操作的子集、首次快照、后续订阅和取消函数。可选 `update` 只处理实例更新 |
| 进度、书签和用户存储 | [user.ts](../../packages/freelog-runtime-core/src/structure/user.ts#L53) 用应用名拼业务数据键。若直接用随机实例名，刷新后可能找不到阅读进度 | 单独定义持久业务键。用实例名标识本次挂载，用版本和会话隔离下载 |
| 前端库与异步依赖 | [FreelogLibrary](../../packages/freelog-runtime-core/src/freelogLibrary/index.ts#L11) 按消费者 parentNid 查库，读 `meta.json`，向子环境插入 UMD 脚本和样式，读取命名空间 | 宿主显式携带消费者 NID。库 L 再加载子库时使用 L 的 NID，不能靠当前活跃插件猜。库格式兼容需单独验证 |
| 登录、注册、签约续办 | [事件桥](../../packages/freelog-runtime-core/src/bridge/index.ts#L45) 归并同展品的等待者。[PC 授权通信](../../packages/pc-ui/src/App.tsx#L346) 传 login 和 contracted，[返回监听](../../packages/freelog-runtime-core/src/bridge/eventOn.ts#L17) 处理窗口可见与用户变化 | 登录由宿主单点管理，区分用户变化广播与一次操作的完成回调。回跳后复核账号、权限、发起者是否存活 |
| 分享、刷新和开发替换 | [分享逻辑](../../packages/freelog-runtime-core/src/structure/share.ts#L258) 调用 router.encode 并保留开发参数。[dev.ts](../../packages/freelog-runtime-core/src/structure/dev.ts) 支持主题、插件替换、授权 UI 调试 | 主题使用站点真实路径，配置深链回退。插件用内存路由。开发时只换代码来源，保留真实依赖身份 |
| 视口、授权层与浮层 | [主题权限](../../packages/freelog-runtime-core/src/structure/widgetUtils.ts#L128) 限制 reload 和 viewport。[授权 UI](../../packages/freelog-runtime-core/src/bridge/index.ts#L188) 控制层级与移动端视口 | 宿主保留全局页面权限。每实例提供浮层根，弹窗关闭归还焦点，CSS 作用域必须覆盖真正的浮层节点 |
| 销毁与重入 | [登记子项](../../packages/freelog-runtime-core/src/structure/widget.ts#L340) 传控制器对象，[查询](../../packages/freelog-runtime-core/src/structure/jdPatch.ts#L29) 按名称比较。当前挂载记录不能直接当成完整的级联回收保证 | 用统一实例 ID 管理树，先禁止新操作，再取消请求、解除订阅、逆序销毁子项并释放宿主记录 |

### 一个应用名至少要拆成四种身份

假设同一用户在左右两栏看同一本小说，左栏换成新版本后，右栏仍停留在旧版本。

| 身份 | 示例 | 什么时候应该变化 |
| --- | --- | --- |
| 业务数据键 | 用户、节点、书籍、阅读进度 | 产品定义共享进度的边界改变时。重开窗口通常保留 |
| 资源位置 | 顶层展品 E、可选集合项 I、子节点 N、版本 V、文件路径 | 换展品、换依赖位置或换版时。查找子项先校验 parentNid |
| 运行实例 | 阅读器左栏 #1、右栏 #2 | 重新创建时，用来归属 DOM、监听、待办和销毁 |
| 授权会话 | 当前主体和授权状态对应的一轮有效期 | 账号或授权边界改变时。会话标识不可代替服务端凭据 |

将实例号放入所有静态文件 URL，会让两栏失去共享下载的机会。将实例号从订阅表去掉，又会让关左栏影响右栏。不同状态需要不同的键。

### 把这个区分用到一次登录续办

左右两栏都为展品 E 发起购买。用户在统一登录窗口操作时，左栏关闭，右栏仍然保留。应该有几个回调继续？

1. 宿主可以合并登录窗口和同展品的授权 UI，但为每位发起者保存独立的操作 ID 和实例 ID。
2. 左栏关闭时，注销它的订阅和待办。右栏还在使用的登录流程继续进行。
3. 登录成功后，旧的匿名授权结果过期。宿主重新确认主体、展品和应继续的操作，右栏仍存活且满足条件才继续，不能把旧账号的购买意图转移给另一个账号。
4. 如果走微信当前页跳转，原页面的函数已不存在。回跳时根据可恢复的路由和操作标识重新确认状态，不能把内存回调当成持久化任务。

这四步属于宿主的业务协议。MicroApp 可以用数据通道传函数，qiankun 可以通过 props 传函数，Remote DOM 可以通过消息引用标识操作。三条路都需要宿主回答同一个问题，即这个操作现在还有没有有效的接收者。

<a id="fork"></a>

## 6. qiankun 3 具体要改到哪里

### 第一选择　保留上游包，先规定新应用怎么交付

```text
节点与展品授权 → 解析依赖位置和版本 → 分配本轮目录
                                         ↓
                        loadMicroApp({name, entry, container, props})
                                         ↓
                   入口 HTML → JS / CSS → 静态模块与动态分块
                                         ↓
                       SDK 读取受保护资源 → 服务端校验交付
```

新主题和插件以相对路径构建，给加载器一份明确的 `index.html` 地址。宿主在调用加载器前确认版本和授权，实例身份留在 SDK 中。将资源分区放在**路径**，让相对导入自然保留它。只给入口追加 `?version=2`，相对分块通常不会继承该查询参数。

下例省略业务错误处理，完整实现见[实验宿主](../../experiments/qiankun-freelog/host/src/run.ts)和[路径函数](../../experiments/qiankun-freelog/shared/catalog.ts)。

```js
const grant = await platform.authorizeAndResolve(parent, dependency)
const instance = platform.createInstance(grant, container)
const handle = loadMicroApp({
  name: instance.id,
  entry: grant.entryURL,
  container,
  props: { sdk: instance.sdk },
}, {
  sandbox: { styleIsolation: true },
  fetch(input, init) {
    // 此时地址已能唯一定位文件。保留 Response 和加载取消语义。
    return fetch(input, init)
  },
})
await handle.mountPromise
```

为什么不能只在 `fetch` 里拼 NID？[加载器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L107) 先给传输函数套缓存。[缓存键](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/fetch-utils/makeFetchCacheable.ts#L32) 依赖规范化 URL 与 credentials 模式。[命中分支](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/fetch-utils/makeFetchCacheable.ts#L210) 可能根本不进入第二个应用的下载函数。两个用户都用 `include`，不代表他们能看同一份内容。样式表还存在[按 URL 组织的缓存](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/link.ts#L20)。

**已验证的收益**　同 NID 再开一次，预检多一次，HTML、JS、CSS 新增下载均为 0。换模拟账号或版本后，旧地址返回 410。读取中撤权由受控上游模拟，网关拒绝交付。真实 dev 环境验证了匿名允许和拒绝两个样本，未改变真实用户授权。

### 第二选择　确有特殊包格式，先试公开扩展

| 情况 | 优先手段 | 不能替代的工作 |
| --- | --- | --- |
| HTML 的入口写成 `/main.js` | 构建时修正，或在网关、`streamTransformer` 中处理已知标签 | 处理 HTML 不会自动处理模块源码及 CSS 内的地址 |
| ESM 中仍有绝对模块标识或私有依赖名 | `sandbox.resolveHook` 把标识和引用者解析到正确模块地址 | 要明确保留合法外部模块、共享库和其他解析规则 |
| 模块来源是私有服务 | 研究 `modules`、`importHook` 或其别名 `loadHook` | 仅适用于 ESM，接管后需自行维护相应加载语义 |
| 动态脚本、样式和生命周期副作用 | 优先保留内置处理，用 `sandbox.plugins` 增加登记与释放 | `nodeTransformer` 会接管默认节点转换，随意替换可能丢失脚本和样式隔离 |
| CSS 背景图、字体、媒体、Worker、普通 API | 构建清单、明确的资源 URL、SDK 或服务端网关 | 这些请求不都进入应用加载器，改下载回调无法全覆盖 |

本轮确实做了第二条路线的最小实验。入口、静态导入、动态导入都写成站点根路径。只用 `streamTransformer` 和 `resolveHook` 就把这三个脚本放回包内，**背景图仍然请求 `/bg.svg`**。参见[路径对照](25-freelog-request-lab.md#paths)和官方 [AppConfiguration](https://www.qiankunjs.com/zh-CN/api/configuration)。

### 什么时候才考虑修改框架

1. **目前没有修改依据**。新应用可以规定相对路径、导出生命周期、内存路由、浮层挂载点和 SDK 注入方式。现有实验证明这些场景的资源接入可走公开接口。
2. **需要平台工程**。服务端版本快照、授权变更通知、文件交付、深链与分享、前端库依赖、签约续办都要由 Freelog 实现。它们不会随一次框架升级自动获得。
3. **有条件才研究内核补丁**。例如业务真的强制保留完全相同的 URL、相同凭据模式、不同响应，并且无法分区、改造包或接管加载，这时才值得为可配置缓存键做最小复现并评估上游扩展。改一个缓存池未必覆盖样式缓存、已求值模块和实例复用。
4. **应改架构的情形**。要求任意第三方代码不能读宿主，同时能直接调用所有宿主对象，或要求通过一个 fetch 回调控制浏览器所有网络行为。给 qiankun 增加几处补丁不能提供这些保证。

## 7. 离正式替代还有多远

| 已有证据 | 尚需验证 |
| --- | --- |
| [真实 dev 音乐节点](../../experiments/qiankun-freelog/README.md) 匿名读取一个主题、三个插件，13 个入口相关文件，拒绝样本文件请求为 0 | 在独立节点发布新 Vue 和 React 包，去掉本地构建映射，验证真实交付域、分块、跨域响应与凭据 |
| [本地对照](../../experiments/qiankun-freelog/test/browser.js) 覆盖多实例、切换、旧地址、热缓存撤销和迟到回包 | 真实账号 A/B、登录后购买续办、私密节点、微信当前页回跳和主题换版 |
| [本章请求实验](25-freelog-request-lab.md) 覆盖两套加载器的 8 组冷请求 | 多层依赖与前端库、预加载、第三方 SDK、不同浏览器及 WebView |
| [同源资源网关](26-freelog-native-gateway.md) 实测两种图片、同名字体、Worker 二级请求、媒体 Range 与本地撤权 | 真实授权通知、跨节点身份、长媒体分段交付和原生播放器兼容性 |
| [历史 Remote DOM 研究](../research/microfrontend/01-remote-dom/README.md) 说明受控组件与通用镜像的取舍 | 若需要第三方受控扩展，再验证最小能力清单、网络限制、事件订阅和关闭回收 |

**当前选型建议**　把新版本的稳定接口定在 Freelog 的展品解析、授权、实例和 SDK 上。用原版 qiankun 承担可信应用装载，保留受控扩展的独立入口。决定是否替换时，首先看真实发布包能否不带本地映射完成加载和撤权回收，再看适配层是否仍然只依赖公开接口。
