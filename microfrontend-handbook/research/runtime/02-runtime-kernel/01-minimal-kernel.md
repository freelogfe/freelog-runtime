# 研究 26 · 新一代 Freelog 运行时与最小内核

[专题入口](README.md) · [双项目实验和旧引擎对照](01-minimal-kernel.validation.md) · [资源快照与授权网关](../01-resource-authorization/03-immutable-snapshots.md) · [接口清单](../../microfrontend/05-javascript-sandbox/03-realm-bridge.inventory.md)

假设一个 Vue 书架主题正在展示 A 版。用户在主题里打开 React 阅读插件，平台恰好发布 B 版。插件要求签约，用户登录后继续阅读，管理员随后撤销授权。此时有四个关键问题。

1. 书架和阅读器分别从哪里得到 DOM、浏览器历史和账号？
2. 插件首次加载晚于发布，为什么还应该取 A 的依赖？
3. 用户回来时，谁可以完成购买回调，哪个窗口应该被销毁？
4. 新内核遇到故障时，什么情况下仍可走原有资源入口？

**推荐先验证受信任应用的同源独立窗口。** 一个实例对应一个可见 iframe，窗口自己执行原生模块、渲染 DOM。宿主保留统一登录、签约和 API，负责协调窗口的创建、换代、路由、销毁。服务端固定版本、检查每次读取权限。旧引擎独立保留，按页面选择。可运行原型证明了这条主路径，也暴露了跨窗口浮层、登录后续操作、SDK 完整性三处迁移阻力。

> 本章使用三种范围。**原实现**指当前仓库代码。**原型**指配套实验包中实际运行的实现。**接入要求**是进入真实节点之前需要补齐的工作。业务包、登录配置、原文件服务和主题插件代码均未接入实验内核。

## 1. 先划边界，再读实现

```mermaid
flowchart TB
  U["节点页面 · 统一登录 · 签约 UI · 分享"] --> A["平台适配器 · 账号与授权队列"]
  U --> R["挂载入口 · 名称 · 依赖 · 容器"]
  R --> K["内核 · 实例树 · 代次 · 路由 · 销毁"]
  A <--> K
  K --> N["新加载器 · 同源可见窗口"]
  K --> L["旧适配器 · micro-app2"]
  N --> T["主题文档 · Vue 或 React"]
  T --> P["插件文档 · 独立路由与模块表"]
  T --> W["限定范围的 Service Worker"]
  P --> W
  W --> G["服务端网关 · 校验请求与依赖边"]
  G --> S["不可变清单 · 内容对象 · 授权版本"]
  L --> F["原展品与依赖文件入口"]
  A --> H["原用户站与平台接口"]
```

从上往下有三种不同的决定。平台决定用户是谁、展品是什么、允许走哪个入口。内核决定这次操作还属于哪个活着的实例。网关决定此刻能否把这一份字节交给它。把三个决定放进同一个布尔量，比如 `isLogin`，就无法表达「同一个用户仍已登录，插件 A 的某条依赖刚被撤权」。

### 前 25 轮哪些方案进入内核

| 前面解决的问题 | 本轮取舍 | 代价与保留路径 |
| --- | --- | --- |
| [Worker 镜像 DOM](../../microfrontend/01-remote-dom/06-native-dom.md)、[布局与跟手](../../microfrontend/03-render-scheduling/06-window-worker.validation.md) | Vue、React、布局与输入都留在可见 Window。内核不跨线程模拟同步 DOM | UI 脚本仍占用主线程。纯计算能单独放 Worker，本轮没有自动切分业务代码 |
| [Realm 与回收](../../microfrontend/05-javascript-sandbox/02-realm-isolation.md)、[跨窗口通信](../../microfrontend/05-javascript-sandbox/03-realm-bridge.md) | 每个应用一个全局环境，宿主直接传同步函数和对象。只对实例 API 使用可撤销代理 | 同源页面可以访问彼此。严格隔离需另走跨站 iframe 和异步协议，将失去部分同步接口 |
| [路由与历史](../../microfrontend/04-iframe-integration/02-history-routing.md) | 每页一个主题写顶层 URL。插件导航留在局部栈 | 原型只接 History API 的常用路径，完整守卫回滚、Hash 和跨文档跳转仍需专项测试 |
| [浮层](../../microfrontend/04-iframe-integration/03-overlay-boundary.md)、[视口](../../microfrontend/04-iframe-integration/04-viewport.md)、[跨文档迁移](../../microfrontend/04-iframe-integration/05-document-migration.md) | 保留应用自己的 body、视口、焦点和事件路径 | 边界外的 Select、Drawer 仍会裁剪。需要越界的旧应用保留旧加载路径 |
| [DOM 所有权](../../microfrontend/04-iframe-integration/06-dom-ownership.md)、[异步副作用](../../microfrontend/05-javascript-sandbox/01-side-effects.md) | 把宿主注册的订阅、等待项和授权归入实例。卸载时主动解引用 | 没有改写 Promise、定时器或第三方 SDK。隐藏保活不承诺暂停所有工作 |
| [原生模块](../../microfrontend/05-javascript-sandbox/04-window-runtime.md)、[资源寻址](../01-resource-authorization/01-resource-gateway.md)、[签约](../01-resource-authorization/02-authorization-lifecycle.md)、[快照](../01-resource-authorization/03-immutable-snapshots.md) | 文档决定资源上下文，版本与权限分开，旧文件入口保留 | 需要同源网关、限定的 Service Worker 范围、可复核的资源源站。单改前端无法落实服务端权限 |

[同源窗口访问规则](https://developer.mozilla.org/en-US/docs/Web/API/HTMLIFrameElement/contentWindow)解释了同步直连的前提。它也意味着同源 iframe 无法防御主动访问 parent、同源存储或原生网络接口的恶意代码。平台必须先定义信任范围。无法确认来源的插件不应仅凭展品获授权就进入这个模式。

## 2. 从一个真实挂载入口读到内核

仓库路径均从 `packages/` 起算。右侧文件均在实验包根目录。阅读时先打开 `kernel.mjs` 的 `mount`，遇到对应动作再进入旁边的文件。

| 顺序 | 现有仓库入口 | 原型里读什么 |
| --- | --- | --- |
| 1. 构造应用描述 | `freelog-runtime-core/src/structure/widget.ts` 的 `mountExhibitWidget`、`mountArticleWidget` | `host.mjs → mount` 提供固定展品与容器。`kernel.mjs → mountChild` 演示真实父文档内的依赖挂载 |
| 2. 选择引擎 | 同文件 `mountApp` 约 254–357 行，`micro-app2/src/micro_app.ts` 的 `renderApp` | `kernel.mjs → mount` 检查名称、代次、父级、容器、主题唯一性和加载策略。`legacy.mjs` 按需导入原构建 |
| 3. 发放资源上下文 | `freelog-runtime-api/src/api/exhibit.ts` 与 `services/api/modules/exhibit.ts` | `lab.mjs → /open`，`gateway.mjs → open / check / get`。`sw.js` 只分流受控文档的约定资源 |
| 4. 文档启动 | `micro-app2/src/sandbox/iframe/index.ts` 与 `src/source/scripts.ts` | `connect.js → kernel.connect` 核对窗口，再安装 `history.mjs` 和 `window.microApp`。原页面继续执行自己的入口 |
| 5. 公开 API | `freelog-type/src/index.ts → initFreelogApp`，`widget.ts → bindName` | `init.mjs` 是测试探针。`sdk.mjs` 来自仓库。`bridge.mjs → issue / channel` 管理每代的 API 与双向数据 |
| 6. 身份与签约 | `freelog-runtime-core/src/bridge/eventOn.ts`、`structure/loginWindow.ts`、`bridge/index.ts`、PC 和移动端 `App.tsx` | `bridge.mjs → createServices` 只接一个宿主登录服务，登录和退出后调用 `restart` |
| 7. 退出 | `micro-app2/src/create_app.ts` 的卸载流程与 `unmountApp` | `kernel.mjs → retire / dispose`，`legacy.mjs → release`。先检查持有者，最后检查资源剩余数 |

### 2.1 接口要小，边界要明确

原型中实际的调用形状如下。只有宿主和测试驱动使用这些参数。开发者仍通过现有 SDK 调用平台功能。

```js
const kernel = createKernel(options)
const control = await kernel.mount({
  name, target, kind: 'plugin', loader: 'native', allowLegacy,
  id, nid, tree, route, data, ready,
})
control.setData({ page: 2 })
await kernel.hide(name, true)
await kernel.hide(name, false)
await control.reload(true)
await control.unmount({ destroy: true })
await kernel.dispose()
```

- `options` 接受会话读取、用户站 URL、登出、详情、网关请求与观测回调。真实接入要复用已存在的用户状态和 UI 服务。实验适配器在本地构造这些服务。
- `ready` 是宿主提供的观测条件。实验使用原页面的链接、组件节点和样式。生产应分别暴露「文档可用」「入口执行完成」「业务可交互」。内核无法从任意 DOM 猜出业务数据加载完成的时刻。
- `getData / setData / forceSetData / clearData`、三个监听操作、`name / success / unmount / reload` 共 11 个字段复用现有控制器创建逻辑。字段相同不代表所有入参与失败行为相同。
- `inspect / stats`、测试握手、错误注入和 `/act` 只为实验服务。生产不能向应用公开其他实例的对象、授权管理入口或测试控制指令。

### 2.2 一个名字需要几层身份

| 维度 | 例子 | 它解决的问题 |
| --- | --- | --- |
| 业务位置 | 主题名，或 `w + digest(topExhibitId + articleId) + seq` | 同一插件多次使用时，控制器指向哪个位置 |
| 本次生命 | 名字、递增 `gen` 和当前实例对象 | 第一次打开比第二次更晚返回，哪一次可以写回 |
| 所在文档 | `contentWindow`、当前文档与真实容器 | 握手属于谁，换代后容器是否仍存在 |
| 依赖位置 | 顶层展品、`parentNid → nid` | 同名依赖在树上属于谁，子级可以读哪些文件 |
| 内容 | 不可变清单摘要、文件摘要 | 入口、懒加载、CSS 和依赖如何保持同版 |
| 权限 | 会话代次、授权修订、有效期、租约 | 同一份内容在本次请求中能否交付 |

原型中 `slots.get(name) === instance` 和未中止的信号共同判断存活。`versions` 保护等待旧实例退出的并发请求。主动 `reload` 可以把已有控制器指向下一代。普通同名挂载不会把旧控制器授权给新实例。已经发给旧窗口的 API 只能失效，不能偷偷操作同名的新窗口。

### 2.3 一次挂载的执行顺序

1. 为名字分配代次。若有前一代，进入退出流程。退出完成后再次核对代次，确保后来发起的请求优先。
2. 核对父级仍活跃、没有另一个主题占用顶层历史、容器可用。旧加载器只在显式允许且启动前已经选定时进入。
3. 新加载器等待限定范围的 Service Worker 激活，向网关申请清单租约。若响应回来时实例已被替换，直接归还迟到的租约。旧加载器单独请求旧入口许可。
4. 创建实例 API、双向通道和初始数据。窗口在执行框架之前完成连接。只有等待中的标识和实际 `contentWindow` 同时匹配才会被接受。
5. 浏览器加载入口、依赖、路由分块和 CSS。探针观察 SDK 与页面就绪，再次检查权限。校验失败则释放，成功才对外返回控制器。
6. 首个活跃实例启动共享授权事件流与周期复核。隐藏实例也要被复核。最后一个实例退出后关闭流、定时复核与对应的页面监听。

**时间边界。** 应用可能在就绪复核前就执行脚本。原型没有把已执行脚本回滚的能力。权限必须前移到 HTML 和每个受保护文件的交付处。真实接入还要给网络、旧加载器挂载和释放分别设置超时与中止策略，不能把原型中的页面就绪超时当作总期限。

## 3. 把版本绑定到文档，把权限留在服务器

```text
宿主 /?book=a%2Fb&h=1&h=2#page
  ├─ /login、/register、/api/*、/exhibits/*  沿用原路径
  └─ iframe /_gw/<lease>/index.html
       ├─ /assets/index-*.js
       ├─ /assets/Editor-*.js   点击编辑器后才加载
       ├─ /assets/Editor-*.css
       └─ /_dep/<nid>/...      明确依赖位置

受控客户端 → /_bytes/<lease>/<path> → 校验会话和租约
          → 按快照查文件摘要 → 命中或取源 → 核摘要 → 再验权限 → 响应
```

上面是实验路由。生产 URL 仍由环境配置和既有资源接口生成。宿主页面未受实验 Service Worker 控制。它只注册在 `/_gw/`，处理受控客户端的同源、非导航 GET，路径限定为 `/assets/` 与 `/_dep/`。该范围的 Range 请求在原型中返回 416，旧展品范围请求继续走原接口。注册机制参见 [ServiceWorkerContainer.register](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerContainer/register)。

**为什么用文档绑定。** 两个构建都能请求 `/assets/index.js`。URL 自身没有应用身份。按最后一次挂载的插件决定来源会串包，按当前页面路径决定来源又会受路由跳转影响。原型按请求的客户端找到入口文档，再根据租约映射。若客户端无法确定，返回冲突，不猜测。此方式在本轮两版 Chromium 和选定的 History 操作上通过。还需验证 WebKit、已有根范围 Worker、静态资源预加载、不同 Vite base、Worker 内导入和 CSP。

**晚挂子级的关键规则。**

1. 父应用从当前指针获得快照 A。发布 B 只更新展示指针。
2. 用户现在才打开子插件。网关核验父租约，沿父清单的依赖边取文件。错误做法是要求父清单等于最新 B，这会使合法的 A 子插件得到 409。
3. 原型把子应用自己的 `/assets/*` 映射到父清单内的 `/_dep/<nid>/assets/*`。父子租约独立，读子文件时再验父授权。旧快照缺失必须报错，不能拼接最新文件。
4. 用户登录或主动重建后才重新选择快照。原型仅验证一条已知的真实依赖边与合成的子包。正式网关要按清单校验完整的展品、版本、父子边和允许的子路径，限制递归深度及循环依赖。

内容对象按摘要复用，缓存命中也检查权限。文件摘要对应受控的原始文件，HTML 额外包含可信启动脚本，未做最终文档签名。原型密钥仅用于本地关联。线上租约不得充当可转发的独立授权凭据，需绑定会话、节点、展品、依赖范围、有效期，并限制日志和 Referer 泄露。

## 4. 让框架照常运行

### 4.1 浏览器负责 DOM 与调度

Vue 的 `createApp`、React 的 `createRoot`、两套 Router 及组件库都运行在各自窗口。普通 DOM、Teleport、Portal、事件委托、布局读取、CSS 和模块缓存自然属于该文档。主线程不会为一次 `getBoundingClientRect` 等待 Worker 回传。浏览器内部的渲染、长任务与布局开销依然存在。

需要另做选择的是小插件里的超大浮层。把整个应用放在可见 iframe 后，文档外边界仍然有效。直接搬走弹窗节点会重新引入样式表、ownerDocument、焦点栈、事件委托和销毁归属问题。**首批候选应该是全页主题、独立面板和不要求越界的插件。** 登录、平台签约等由宿主拥有的 UI 在顶层展示。其余需要跨界的业务继续使用兼容路径，参阅[浮层反例](../../microfrontend/04-iframe-integration/04-viewport.validation.md)。

### 4.2 主题和插件不能同时写顶层历史

| 动作 | 主题 | 插件 |
| --- | --- | --- |
| 应用初始化 | 先恢复顶层地址及保存的 state，再启动 Router | 从指定的初始路径启动 |
| `pushState` | 子窗口 replace，宿主 push 一条记录并保存子状态 | 子窗口 replace，向内存栈追加记录并截断前进分支 |
| `replaceState` | 子窗口与当前顶层记录同步替换 | 只替换局部当前位置 |
| 后退或前进 | 顶层遍历后，子窗口恢复状态并向 Router 派发 popstate | 局部栈移动，宿主历史不变 |
| 宿主刷新 | 服务端需返回宿主入口，再恢复主题路径 | 当前内存栈丢失，按挂载参数重新建立 |

浏览器的 [History API](https://html.spec.whatwg.org/multipage/nav-history-apis.html) 和 [popstate 事件](https://developer.mozilla.org/en-US/docs/Web/API/Window/popstate_event) 是这里的基础。原型会包装当前子窗口的历史方法，并合成部分事件。`isTrusted`、`history.length`、`go(0)`、连续快速遍历、跨文档导航、直接设置 `location.href` 等行为并未实现完整等价。先前的[守卫与补偿实验](../../microfrontend/04-iframe-integration/02-history-routing.validation.md)仍是上线前的专项用例。

### 4.3 双向数据中最容易写反的两个方法

| 行为 | 数据方向 | 原型如何处理 |
| --- | --- | --- |
| 宿主 `setData`、子级 `widgetApi.getData` | 宿主 → 子级 | 使用独立的入站通道，初始数据携带 `freelogApp` |
| 子级 `dispatch`、宿主 `getData` | 子级 → 宿主 | 从独立出站通道读取最新值 |
| 宿主 `clearData` | 清宿主 → 子级 | 清除子级可读的数据，不能从 `getData` 的方向反推 |
| 宿主 `forceSetData` | 宿主 → 子级 | 保留事件中心的合并与强制通知，避免改成同步逐条调用 |

`bindName` 将调用者名字补到平台方法首参。同步方法直接调用，原有 Promise 仍由原方法创建。两侧共用仓库事件中心，以原有微任务处理派发。这个选择能保留对象身份，但不同窗口具有不同原型链。不能承诺跨窗口 `instanceof` 一致，也不能靠给宿主构造器全局补丁来掩盖差异。

## 5. 账号换代和签约必须分开处理

原登录流程仍是唯一的登录事实来源。换内核不能再加一个抢先派发登录事件的轮询器。服务端授权通知只用于复核资源。两条通道的职责如下。

| 触发 | 保留的原行为 | 原型额外做的事 |
| --- | --- | --- |
| 主题或插件调用 `callLogin / callRegister` | 宿主打开原有登录或注册流程，完成后回查用户、执行回调 | 回调登记在本代。原型通过本地用户页改变会话 |
| 只监听 `onUserChange` | 没有 `onLogin` 与调用回调时，原 `loginFinished` 进入刷新分支 | 记录 reload 意图，没有自行补派登录或用户变化事件 |
| 另一窗口切换账号 | 继续由 `initWindowListener` 与 `isUserChange` 判断 | 验证两次鼠标进入只通知一次。此用例未实现自动重建全部业务窗口 |
| 签约面板回调成功 | 完成原等待项 | 回查具体展品授权。只有明确允许后才申请新租约并重载 |
| 撤权、会话失效 | 服务端拒绝后续读取 | 事件流触发复核，周期复核与 pageshow 补充。复核失败时回收相关窗口 |

### 5.1 为什么不能把「先回调再重建」直接上线

用户点击购买后，主题的 `callLogin` 回调可能继续请求下单、更新表单或打开签约。实验中回调顺序正确，随后窗口换代会撤销旧 API。假如回调在 `await` 后再次使用旧 API，该调用可能失败。普通异步闭包不能自动迁移到新窗口。

本轮把这条反例做成了可运行的对照。`init.mjs → continueLogin` 在原 `callLogin` 回调中先 `await getExhibitById(...)`，再调用 `getCurrentUser()`，然后由驱动进入尚未加载的编辑器。原型另加了一个默认关闭的可选策略。

1. `kernel.mjs → readLogin` 复用登录窗口既有的会话查询时机。只有一个受信任的活跃根实例，且此前匿名时才尝试保留。没有给登录监听增加第二套成功事件。
2. 在把成功结果交给原 `loginFinished` 前，本地 `POST /resume` 检查当前会话、上代匿名身份、代次恰好前进一步、授权修订、清单摘要、资源可读、有效期和唯一根租约。通过后用同一个文档标识绑定新会话。旧 Cookie 不能据此读取后续内容。
3. 内核记录本次成功对应的用户对象和实例，再次检查实例、代次和活跃性。只有匹配才跳过重建。原回调能在原窗口继续，登录后首次加载的分块也会用更新后的授权。退出登录仍销毁。
4. 发布改变了快照时，服务端返回 409，旧绑定不会续用。原型重新打开新版，旧回调中的后续调用失效。详见[三组续办对照](01-minimal-kernel.validation.md)。

这是模拟网关与单个公开实例的协作验证。`/resume` 是新实验接口。真实服务尚未提供等价保证。它增加了一次登录结果交付前的网络往返，需要限定耗时并验证并发换号、跨标签页、交易状态及多窗口的一致性。没有可核实的保留条件时，依赖异步登录续办的主题应继续走原路径。**购买等有副作用的操作不可由运行时盲目重放。**

### 5.2 真实嵌套与逻辑父子不同

`combination` 场景里的两个容器都在宿主文档。换代时宿主能重新挂载它们。`nestedSession` 中子容器在父 iframe 内，旧父文档一销毁，这个容器即使还被 JavaScript 引用，也没有可用的原窗口。重启时只重放宿主拥有的容器。新的父页面按原有挂载调用生成新容器和子代。测试驱动代替业务执行了这次调用。若一个应用只在用户点击后才挂插件，内核无法自行还原该点击。

### 5.3 前端库如何知道自己属于哪个调用者

在独立窗口里，两个前端库仍可能同在一个全局对象上。`libraries.mjs` 在经典脚本执行时通过 `document.currentScript` 和脚本元素映射找到依赖位置。库保留下来的作用域可用于异步调用。重新从全局取对象时，调用者信息可能已丢失。两个同名依赖都合理时拒绝猜测。保留当前 `meta.json` 与 JS 入口查询方式。没有在业务项目强制新的目录结构，也没有解决所有历史库和 ESM 的异步归属。

## 6. 销毁是一个有顺序的协议

```text
opening → loading → active ⇄ hidden
   └─────────┴────────┴────────┘
               ↓
            closing → closed
```

1. 从活跃索引移除本代，禁止新工作进入，删除未使用的握手。重复关闭复用已经启动的释放任务。
2. 沿真实父实例找到子级并触发退出。撤销本代信号，清除本代的订阅、数据通道、等待项、配置与 API。
3. 等待子级释放。新侧移除文档，归还租约。旧侧通过原 `unmountApp` 强销毁并清数据。最后释放引用，记录关闭。
4. 如果旧签约面板继续回调，比较原等待数组与当前批次的身份。不能仅因展品 ID 相同就结算新订单。状态 2 是本地给被撤销等待项的结算约定，仍需核对平台契约。
5. 离开页面时尽力归还租约。页面进入往返缓存时保留，恢复后复核。服务端仍需超时回收与限期续租。实验普通租约 60 秒，演示租约 15 分钟，未实现持续续租。

卸载后窗口计数归零不能证明垃圾回收。宿主可能仍持有用户给出的函数、控制器、容器、未决 Promise 或第三方 SDK 注册项。当前原型还有宿主生命周期的登录监听、名称代次表及控制器持有的旧实例描述。长驻场景需要追踪保留路径，按[生命周期堆分析](../../microfrontend/04-iframe-integration/06-dom-ownership.validation.md)与[副作用回收](../../microfrontend/05-javascript-sandbox/01-side-effects.validation.md)复测。

## 7. 真正接入仓库时，改动应该停在哪一层

下表是将来接入的候选边界，当前没有改动这些业务文件。

| 入口 | 预期职责 | 必须保留 |
| --- | --- | --- |
| `freelog-runtime-core/src/structure/widget.ts` | 在原展品解析流程完成后选择加载器，统一登记控制器、子级关系和失败结果 | 名称、开发替换、容器、property、seq、renderWidgetOptions 与现有默认值 |
| `freelog-runtime-core/src/structure/freelogApp.ts` 和 `freelog-type/src/index.ts` | 校验 65 个成员、嵌套 router、widgetApi 和库代理 | 不要求开发者增加新入口、导入另一套 SDK 或迁移业务生命周期 |
| `freelog-runtime-core/src/bridge` 与 PC、移动端 `App.tsx` | 由单一登录和授权服务发出已经确认的状态变化 | 原回调队列、跨窗口检查、私密节点、授权弹窗入口、微信当前页回跳 |
| `freelog-runtime-api/src/config/env.ts` 与展品、依赖接口 | 环境配置继续生成用户站和文件服务地址，新增受控网关能力探测 | dev、test、prod 现有地址、旧 Range、缓存与普通 API 请求 |
| 网关与发布服务 | 为清单做不可变存储，逐次鉴权，支持续租、通知恢复、回滚与审计 | 原文件入口独立可用，授权失败不能换路径绕过 |

### 迁移顺序

1. **先做契约回放。** 用真实主题插件集合验证启动、完整 API、路由、登录后异步购买及退出。没有覆盖的应用继续使用现有路径。
2. **再做整页小范围验证。** 只挑受信任的全页主题及其可兼容依赖。平台签约 UI 如果仍会在同页启动旧沙盒，就不能把该页当纯新侧统计。
3. **按故障性质停止或回退。** 已知不支持且平台允许旧入口时，在执行任何应用脚本前选旧引擎。403、409、缺文件、运行中异常和授权中心不可用都不能静默切旧。已启动过应用时，回退要重新进入干净的宿主页面，避免重复执行副作用。
4. **最后再讨论默认引擎。** 独立窗口降低了 DOM 补丁维护量，同时增加了窗口数、网关和会话协调成本。依据[对照记录和上线门槛](01-minimal-kernel.validation.md)决定能迁移的业务范围。
