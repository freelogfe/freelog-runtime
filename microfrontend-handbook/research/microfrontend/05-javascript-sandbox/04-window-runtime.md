# 同源独立 Window Realm，怎样让完整的主题和插件像普通页面一样运行

[专题入口](README.md) · [双项目实测与复现](04-window-runtime.validation.md) · [上一轮的接口契约](03-realm-bridge.md) · [65 个成员清单](03-realm-bridge.inventory.md)

**对宿主信任的完整 Vue、React 应用，建议先验证一条最短路径。给每个实例一份真正显示的同源文档，让浏览器照常解析 HTML、加载 ESM、布局和派发事件。宿主提供资源、身份、同步 API 和退出清理。**

先做个选择。假如一个 Select 在插件右下角打开，你是否愿意让它受插件视口裁剪？若答案是否定的，独立窗口不能单独满足要求。若插件占满页面，保留原生文档的收益通常更大。这是一条可以按实例选择的运行路径。

## 1. 从一个真实节点开始画架构

`Window Realm` 指这个窗口执行 JavaScript 的环境，包含全局对象、全局环境和自己的内建对象。每个窗口通常有自己的 `Array`、`Object`、`Promise`。`Document` 负责文档树、样式、焦点与布局。`iframe` 是本实验创建和显示子文档的浏览器机制。单独得到一套 JavaScript 内建对象，并不会自动改变节点在哪棵树里。

选中同一个 `#trigger`，顺着它往上走。

```text
当前 micro-app2 的 iframe 模式（本次使用默认样式隔离）
宿主 Window
├─ 宿主 Document
│  ├─ micro-app → micro-app-body → #app → #trigger
│  └─ 隐藏 iframe → 子 Window → ESM、框架、被转接的 DOM 接口
└─ 业务数据、回调队列、路由、脚本和样式缓存

同源独立窗口
宿主 Window
├─ 宿主 Document → 显示中的 iframe
│                    └─ 子 Window → 子 Document → #app → #trigger
│                                   └─ 原生 head、body 和浮层
└─ 实例记录 → 当前 Document、可撤销的 API、订阅归属、子实例
```

为什么要检查实际节点？在原沙盒里，`el.ownerDocument === document` 可以为真，宿主预先保存的原生 getter 却指向宿主文档。监听器、样式匹配、布局和事件路径都受真实节点树影响。只验证子应用看到的属性会漏掉这部分差异。

### 三条不能混淆的边界

1. **执行环境。** 让脚本在子文档中正常执行，不改写源码、`Promise`、定时器、构造器和事件队列。应用自己的微任务、异常和模块初始化交还浏览器。独立 Realm 不保证独立线程。子应用的长任务仍可能拖慢宿主。
2. **界面。** 原生子页面有独立层叠、滚动、视口和焦点。Vue Teleport 与 React Portal 指向本窗口的 `document.body` 时仍留在自己的文档。宿主只能看到 iframe 元素，除非显式进入子文档操作。
3. **权限。** 同源父子窗口可以同步拿到对方对象，实验中两个子项目都能读父文档。它们也可以有意影响对方。同源可执行脚本不适合作为不可信插件的权限隔离。`allow-scripts` 与 `allow-same-origin` 同时打开不能解决这个问题。参见[同源策略](https://developer.mozilla.org/en-US/docs/Web/Security/Same-origin_policy)与 [HTML 的 sandbox 说明](https://html.spec.whatwg.org/multipage/iframe-embed-object.html#attr-iframe-sandbox)。

## 2. 完整的运行时应该把哪些事留给谁

下面是建议的生产分工。右列逐项说明本轮验证范围，避免把局部原型误认为已完成生产替换。文件名以实验包为准。

| 责任 | 输入和输出 | 原型与缺口 |
| --- | --- | --- |
| 宿主实例管理 | 从容器、名称、资源版本建立一代实例，返回幂等退出入口 | `host.js` 的 start、connect、create、retire、destroy。测试双实例、重挂和重新导航，未做任意深度实例树 |
| 同源资源入口 | 从获准的展品版本提供 HTML 和完整依赖图，浏览器按 URL 正常请求 | `lab.mjs` 的本地入口、包路径和根路径映射。未接生产授权 |
| 启动接入 | 首个业务脚本之前把本代 API 放在 SDK 原本读取的位置 | `connect.js` 与 `sdk.mjs`，仅覆盖本轮需要的 getData 和 rawWindow。未实现全部数据中心接口 |
| 模块和渲染 | 解析原 HTML、入口、静态依赖、路由懒加载和样式 | 浏览器执行原 Vite 文件。`probe.mjs` 仅观察和驱动 API，另有移除探针的交互对照 |
| 平台业务 | 同步读取、异步请求、登录与订阅按现有 ABI 调用 | `extract.mjs` 抽取原函数，`source.js` 仅给外围网络、Cookie、UI 注入替身 |
| 路由和界面协调 | 主题地址、插件局部状态、统一登录回跳、弹层边界 | 本轮使用直接进入编辑页的真实路由。完整策略沿用[浏览器历史实验](../04-iframe-integration/02-history-routing.md)与[视口研究](../04-iframe-integration/04-viewport.md) |
| 回收和诊断 | 释放本代持有的注册和对象，观测残留 | `bench.mjs`、`retainers.mjs` 检查监听、弱引用和堆路径。`variant.mjs` 只对实验服务响应做对照 |

### 一次启动的顺序

```text
宿主检查来源、授权、版本和容器
  → 预留实例编号，把可见 iframe 导向同源入口
  → 浏览器创建当前 Window 与 Document
  → 同源接入脚本找到属于自己的槽位
  → 宿主登记本代，提供 microApp.getData().freelogApp
  → 浏览器继续解析原入口，执行模块依赖图
  → 框架解析路由，加载 Editor 和 CSS
  → 校验这一代的挂载结果，再开放后续操作
```

这里有两个关键时点。

- **接入要早。** 在空白初始窗口赋值，再把 `src` 改到目标页，导航后赋值可能消失。等 `iframe.onload` 再赋值，业务模块可能已经读过 SDK。本轮由平台在同源 HTML 的第一个业务脚本之前插入普通外部接入脚本，避免异步竞速。实际投产要由可信模板生成，遵守 CSP、nonce 和完整性约束。实验字符串替换只认识这两个固定入口。
- **可用要晚。** 接入、`load`、首个模块执行、框架挂载、路由组件可交互是五个时点。入口脚本返回 404 时依然看到了接入和 `load`。实验以两种 Select 的实际可操作节点为验收信号。通用平台可以确定桥就绪和明确的加载失败，不能仅凭一个 DOM 变动推断任意业务已可用。没有现成生命周期信号时，分开报告可确认的阶段，给加载设超时和本代重试。参见 [iframe 加载行为](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe#error_and_load_event_behavior)。

### 文档换代的判定

```text
slot = 宿主分配的挂载位置
generation = 每次接入自增的编号
document = 接入当时 frame.contentDocument

可接受一条完成通知
  = 槽位仍绑定这份实例记录
  且编号一致
  且 frame.contentDocument 仍等于登记时的 document
  且实例未退出
```

`iframe.contentWindow` 暴露的是 [WindowProxy](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-windowproxy-exotic-object)。同一 iframe 刷新后，这个引用可保持相等，活动文档却已更换。用应用名或 WindowProxy 单独作键，旧回调就可能操作同名新页面。

本轮由下一份文档接入时撤销上一代，在 load 时核对文档。生产实现还需覆盖接入前取消、未接入的新文档、跨源重定向、并发挂载和历史恢复。在每个异步完成点重新执行上面的校验。把卸载设计成从任意阶段都能调用的幂等操作。隐藏或 KeepAlive 继续持有窗口和状态，不计入销毁。

## 3. ESM 原生加载为什么仍有两种表现

### 先理解浏览器的两层去重

- 网络缓存回答这次需不需要再传一份字节。
- [模块映射表](https://html.spec.whatwg.org/multipage/webappapis.html#module-map)决定一个环境里同一请求 URL 和模块类型对应的模块记录。两个独立窗口可以读取相同地址，各自执行一次模块顶层。重复导入同一模块得到稳定的命名空间对象和实时绑定。

本轮关闭 HTTP 缓存以便观察请求。两个项目同时导入同一个计数器，第一次都得到 1，各自动态导入后都得到 2。每次重建窗口后重新从 1 开始。缓存了 JS 字节，不能据此推断插件共享了模块单例。

### 沿着本地 micro-app2 读一遍

下表路径相对 `packages/micro-app2/src`。行号对应本轮核对的工作区构建。

| 阶段 | 文件与位置 | 发生的事 |
| --- | --- | --- |
| 产生容器 | `micro_app.ts` 约 223 行，`micro_app_element.ts` 约 363、550 行 | renderApp 生成自定义元素，读取 iframe 和默认路由等参数 |
| 创建沙盒 | `create_app.ts` 约 725–758、817 行，`sandbox/iframe/index.ts` 约 95–144、372–414 行 | 可见内容进入宿主容器，另建隐藏同源 iframe，等文档换代后 stop、建模板并接管浏览器接口 |
| 判定 ESM | `source/scripts.ts` 约 43、61、134、410–438 行 | iframe 下保留模块类型。经典脚本与模块走不同分支 |
| 执行 | 同文件约 490–529、613–647、681–701 行 | 外部模块按 src 交浏览器，内联模块用 textContent 并模拟完成时机。经典脚本可包装为 IIFE。另有宿主最后代理字段 |
| 分派节点 | `source/patch.ts` 约 236–259 行，`sandbox/iframe/document.ts` 约 130–152、255–305 行 | 脚本进入 iframe，普通节点、查询和特殊属性按规则映射到宿主 |
| 修饰身份 | `sandbox/adapter.ts` 约 171–198 行，`sandbox/iframe/element.ts` 约 167–189 行，`sandbox/iframe/window.ts` 约 51–102 行 | 修饰 ownerDocument、根节点、构造器判定。由此产生可观察差异 |
| 退出 | `create_app.ts` 约 540–598 行，`sandbox/iframe/index.ts` 约 208–247 行 | 依据 UMD、保活和 destroy 分支释放副作用、删 iframe、清路由及应用记录。外链缓存和浏览器模块状态须分开检查 |

**外链使用了原生模块加载器，宿主仍掌握了标签的插入时间。** 普通解析器遇到多个无 async 的模块时有原有的文档执行次序。提取 HTML 后重新创建脚本，调度条件随之变化。强行把所有模块改成串行 `await import()` 也会改变并发获取、异步脚本和文档生命周期。优先保留原标签、顺序、属性和导入图。参见 [HTML 脚本处理模型](https://html.spec.whatwg.org/multipage/scripting.html#prepare-the-script-element)和[本轮慢外链对照](04-window-runtime.validation.md)。

## 4. 真正的接入难点在资源 URL

`packages/pc-ui/src/main.tsx` 和 `packages/mobile-ui/src/main.tsx` 在启动时提供 loader 和自定义 fetch。`packages/freelog-runtime-core/src/structure/freelogFetch.ts` 会按文件域名、展品标识、entry 重组部分地址，并在匹配平台域名时设置 credentials。沙盒里的 window.fetch、框架的资源钩子、浏览器模块加载器是三条不同路径。不要指望一个 JS fetch 钩子覆盖它们。

以本轮默认 Vite 产物为例。

```text
HTML → /pkg/vue/assets/index-….js
    ├─ Vite 生成的预载 URL → /assets/Editor-….css
    ├─ Vite 生成的预载 URL → /assets/Editor-….js
    └─ import("./Editor-….js") → /pkg/vue/assets/Editor-….js
```

仅给入口加前缀，两套项目都因根路径 CSS 不存在而失败。`<base>` 不能改变以斜杠开头的绝对路径。简单把所有资源交给“最近启动的插件”会导致两个插件并发时串包。

### 在不改业务源码的前提下，网关怎么设计

1. 发布时登记包版本、入口、静态依赖和资源摘要。平台可控制构建时优先让构建工具生成一致的资源基址，路由基址与资源基址分开设计。已发布包先做 URL 冲突检查。
2. 网关把请求限定在已授权的展品、版本和文件范围内。返回正确的 MIME，保留查询参数和必要的缓存隔离。脚本鉴权失败返回明确错误，避免返回登录 HTML。不要把任意 URL 作为可代理目标。
3. 对根路径依赖，仅在路由无冲突且授权条件允许时提供别名。本轮只测了本地按字节比较的映射。即使字节相同，授权也可能不同。若两个包都硬编码 `/assets/config.js` 且内容不同，不能仅从同一请求 URL 可靠判断来源。应在发布阶段消除歧义，或保留原运行通道。
4. 对跨域或重定向依赖，验证最终响应地址、CORS、凭据和 CSP。相对依赖按模块响应地址解析。跨站文件服务不能仅凭改写入口就等同于同源子文档。参见[模块获取算法](https://html.spec.whatwg.org/multipage/webappapis.html#fetch-a-single-module-script)。
5. 原 loader 还会替某些 `getLibraryEntryUrls` 调用补 nid。保留原生模块字节时，要把调用方身份从实例记录传入库服务，核对 `rawWindow.FreelogLibrary` 与当前窗口。当前实验没有运行这个生产库链。

## 5. 怎样直连 freelogApp 又不改调用顺序

沿着一次读取追踪。

```text
packages/freelog-type/src/index.ts 约 55 行
  initFreelogApp → window.microApp.getData().freelogApp
packages/freelog-runtime-core/src/structure/widget.ts 约 278、344 行
  bindName(name) → 获取成员 → 原函数(name, ...args)
packages/freelog-runtime-core/src/structure/user.ts 约 25、36、78 行
  getCurrentUser / isUserChange / callLogin
```

同源接入层只需提前准备兼容的数据入口。这里的直连允许复用原来的 bindName 代理。代理只处理 SDK 成员访问，应用的全局变量、DOM、Promise 和模块均按原生规则执行。

| 契约 | 推荐处理 | 为什么 |
| --- | --- | --- |
| 同步 getter、异常 | 原调用栈取值或抛出 | 包一层 async 会改变返回类型和 catch 时点 |
| 返回对象与 Promise | 直接返回原值 | 克隆改变身份，额外 then 或 await 会改变任务轨迹 |
| 方法解构 | 保留原 bindName 的读取行为 | 当前每次读取函数都会生成包装函数，强行缓存也会改变行为 |
| 持久订阅与单次回调 | 在宿主登记具体注册项，带实例代号 | 同一函数可能被多个插件或多个入口重复使用 |
| 旧控制器与已取出的函数 | 每次调用重新检查能力是否有效 | 同名重挂后旧方法不能解析到新记录 |

原型用 `Proxy.revocable` 包在 bindName 的目标上。原 bindName 返回的函数会再次读取目标成员，所以已取出的函数也会触发撤销。若实现改为提前保存裸函数，该保证随之消失。可撤销代理不能让已经交出去的普通对象失效。

在原型中只有登录类队列注入了按注册项生成的转发函数，用 `Reflect.apply` 保留接收者、实参和返回值。正式接入宜在宿主事件中心保存注册记录，避免在需要按函数取消注册的 API 上丢失原监听身份。不要给所有参数递归套代理。控制器、鉴权等待项和数据监听器的其他约束见[上一轮分类](03-realm-bridge.inventory.md)。

### 能否同时保留所有 instanceof 的历史结果

不能给出这个保证。宿主返回的用户对象具有宿主原型，原生子窗口执行 `user instanceof Object` 可以是 false。原沙盒人为扩大了一些判定范围。若保留对象身份，又拒绝修改原型和 `Symbol.hasInstance`，这两种判定结果不能同时满足。需把依赖旧补丁的应用列入兼容名单。本轮还发现一个影响宿主自身的[构造器递归问题](04-window-runtime.validation.md)。

### 统一登录怎样保持现有职责

- 登录和注册仍由拥有 UI 与登录状态的宿主处理。子窗口发起的调用同步到达宿主，在用户手势链上执行原有策略。由宿主决定新窗口、当前页和统一登录回跳地址。
- `bridge/eventOn.ts` 的共享监听继续由宿主拥有。插件只登记自己的 `onUserChange`、`onLogin` 和本次调用回调。退出一个实例不得关闭其他实例依赖的全局监听。
- 登录回跳使用顶层节点的可恢复地址。整页离开后没有旧 JS 闭包可继续执行，新实例读取登录状态并恢复业务。此轮验证登录队列和顺序，未走真实 Cookie、微信和私密节点。

## 6. 销毁从哪一步开始才可靠

```text
停止接入这代的新任务
  → 标记退出，阻止迟到通知进入新实例
  → 按子到父清理插件、宿主浮层、控制器和等待项
  → 移除该代所属的回调和宿主事件注册
  → 释放宿主拥有的请求、Worker、端口、缓存引用
  → 撤销业务能力，解除路由与状态关联
  → 移除 iframe，断开文档、窗口和 DOM 的强引用
  → 检查功能退出、监听注册和堆可达路径
```

宿主清理代码应持有自己的 disposer。需要调用应用已有卸载钩子时，在窗口仍有效时完成，设置退出时限，最终清理放到 finally。重复销毁不得作用于同名新实例。原生 Promise 没有通用取消操作，保留原有执行语义，对已退出实例的结果只在宿主消费边界丢弃。参见[资源生命周期实验](01-side-effects.validation.md)。

[HTML 移除 iframe 的步骤](https://html.spec.whatwg.org/multipage/iframe-embed-object.html#the-iframe-element)不提供可靠的 unload 清理机会。外部仍持有函数、节点、构造器、命名空间或代理时，旧环境可以继续存在。参见[文档销毁](https://html.spec.whatwg.org/multipage/document-lifecycle.html#destroy-a-document)及[脱离页面的窗口引用](https://web.dev/articles/detached-window-memory-leaks)。

**运行时可以承诺自己登记的资源已解除，无法承诺任意同源第三方代码在某一时刻已被 GC。** 尤其当插件直接把闭包交给 `parent` 上的第三方 SDK，运行时既未观察注册，也没有可靠的反向删除接口。不要为了拦截所有外部写入而改写 JavaScript 的执行环境。

## 7. 如何逐步落地

1. **先修现有沙盒中可以独立复现的问题。** 为借用构造器、捕获监听、宿主最后代理、登录回调归属分别建立回归。修复这些问题不依赖切换架构。
2. **将可信的整页主题作为第一类候选。** 默认整页视口，浮层可以留在子文档。先验证同源入口、资源授权和顶层路由，然后对比真实登录与刷新。
3. **插件按能力选择。** 独立视口且浮层可留在本地的插件适合直接接入。需要跨边界的浮层、宿主选择器、宿主事件委托或旧沙盒专有全局的插件，继续保留相应适配。读[跨文档 DOM 迁移](../04-iframe-integration/05-document-migration.md)和[多插件所有权](../04-iframe-integration/06-dom-ownership.md)核对代价。
4. **不可信代码独立评审。** 需要强制权限边界时另选隔离源和受限通信协议，重新确认可接受的同步语义。不要把门户的同源权限交给未经信任决策的包。

最终以[双项目对照表和销毁证据](04-window-runtime.validation.md)做验收。要保留普通网页语义，优先缩小运行时改写范围。要兼容已有主题，则需要单列那些依赖旧沙盒额外行为的用法。
