# 插件的 JavaScript 在哪里执行，退出时怎样释放整个环境

[专题首页](README.md) · [上一轮资源生命周期](01-side-effects.md) · [双项目、堆快照与 116 条实测记录](02-realm-isolation.validation.md)

**给需要按普通网站开发的主题和插件，优先保留独立 Window、原生模块和自己的文档。** 需要限制插件直接读取宿主时，再用独立来源和受控消息通信。只想减少可信脚本的全局变量重名，可以用同窗 Proxy。若希望代码执行在独立窗口、页面直接画在宿主，最昂贵的部分会变成跨文档的组件兼容。

先用一个真实问题理解这三个选择。书架主题和播放器插件各自加载一份 SDK，都写入 `window.StudySDK`，都在 Window 上订阅事件，还通过同一个 URL 导入模块。两个实例分别需要自己的配置和登录状态。给全局名加前缀能解决第一件事，谁收到事件、模块内部状态由谁持有、退出后哪部分可以回收，还需要另外三项证据。

## 1. 画清三个边界

### 1.1 Realm 决定代码使用哪组内建对象

按 [ECMAScript 的 Realm 定义](https://tc39.es/ecma262/multipage/executable-code-and-execution-contexts.html#sec-code-realms)，一个 Realm 关联一组内建对象、全局对象、全局环境及其他状态。两个页面的 Array、Object、Function 可以同名，实际是不同对象。函数在创建时会关联其执行环境。

```js
// 两个同源窗口，子页面已经完成加载
const child = iframe.contentWindow
const make = child.Function('return [this, [], Promise]')
const [receiver, list, P] = make.call(window)

receiver === window             // true
list instanceof window.Array    // false
list instanceof child.Array     // true
Array.isArray(list)             // true
P === child.Promise             // true
```

`call` 选择接收者，函数体内数组字面量的创建仍使用该函数所属 Realm。实验还让 iframe 切换到下一份真实 HTTP 文档，再用旧函数与新编译的函数对照。旧函数仍能构造上一代的数组。这也是“缓存源码”和“缓存函数对象”必须分开的原因。

Realm 本身不承诺独立线程、独立进程、独立 Cookie 或独立垃圾回收器。不要据此推断主线程卡顿已经解决。

### 1.2 WindowProxy 决定跨导航的窗口身份

浏览器给外部代码的 `iframe.contentWindow` 是 [WindowProxy](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-windowproxy-exotic-object)。它和我们在业务代码里 `new Proxy(...)` 创建的对象是两种不同机制。

```text
同一个 iframe
外部保存的 WindowProxy ──导航前──→ Window 1 → Document 1 → Realm 1 的对象
                       └─导航后──→ Window 2 → Document 2 → Realm 2 的对象

删除后新建 iframe
旧句柄 ─→ 旧窗口及其对象       新句柄 ─→ 新窗口及其对象
```

普通跨文档导航后，外部句柄可以相等，内部构造函数已经改变。初始 about:blank、同文档路由和页面缓存恢复需要分别判断。关于初始文档复用，见 [HTML 文档初始化算法](https://html.spec.whatwg.org/multipage/document-lifecycle.html#initialise-the-document-object)。

这直接影响平台回调。插件刷新前请求登录，刷新后又打开了另一个编辑页。旧结果送达时，窗口和来源仍可能匹配。平台还要识别该请求属于哪份文档。反过来，移除并重建 iframe 时，宿主若一直保留旧窗口句柄，旧环境仍可能被引用。

### 1.3 来源决定能直接访问谁

同源的两个窗口通常拥有不同 Realm，却能直接读取对方的 DOM 和对象。宿主和插件用不同来源，可以依靠[同源策略](https://developer.mozilla.org/en-US/docs/Web/Security/Same-origin_policy)限制直接读写，双方只暴露需要的消息能力。来源隔离与站点隔离也要分清。两个 localhost 端口不同就不同源，仍可能同站。实验的宿主用 127.0.0.1，跨站组的插件用 localhost。

**决定策略时按三个问题走。** 代码需要自己的构造函数和模块状态吗？业务 DOM 能留在自己的文档吗？宿主能否允许对方直接读取页面？分别对应 Realm、DOM 归属和来源边界。

## 2. 三种架构到底差在哪里

独立 iframe 天然就有 Window Realm。本轮把“Window Realm 方案”具体化为用独立窗口执行应用，挂载后将根节点移到宿主。同时保留同源且不搬 DOM 的对照，便于拆分原因。

| 比较项 | 同窗口 Proxy | 同源 Window 执行，根节点移到宿主 | 跨站独立 iframe |
| --- | --- | --- | --- |
| JS 内建对象 | 与宿主共享 | 使用子窗口的内建对象 | 使用子窗口的内建对象 |
| 原生 ESM | 同文档相同 URL 复用 | 子文档有自己的模块表 | 子文档有自己的模块表 |
| 全局属性 | 被代理的读写可分开 | 自然分开，仍可显式访问宿主 | 自然分开，直接跨源访问受限 |
| DOM、事件与布局 | 同一文档，需要处理冲突 | 需处理两份文档、坐标和类型 | 应用内保持原生，浮层受视口限制 |
| 第三方库 | 单例、事件、注册表可能共享 | 取决于库使用原文档还是节点文档 | 一般维护自己的实例，授权与通信另验 |
| 退出 | 逐条撤销，原页面模块表还在 | 清外部引用、迁移节点，再移除窗口 | 注销通信和外部代办，再移除窗口 |

另一个常见术语是 [TC39 ShadowRealm 提案](https://tc39.es/proposal-shadowrealm/)。它对跨界值与可调用对象有专门规则，不能直接当成附带 Window 和 Document 的浏览器页面。本轮在两版浏览器默认配置中读取到 `typeof ShadowRealm === 'undefined'`，没有把它纳入可运行方案。

## 3. 同一窗口的 Proxy 到底拦住了什么

### 3.1 经典脚本与原生模块走两条路径

```text
经典脚本文本
  → Function 包一层作用域
  → with 在对象环境中解析名称
  → Proxy 的 has、get、set 决定部分读写

Vite 原生入口
  → 浏览器解析模块记录
  → 链接静态依赖，执行模块
  → 路由触发动态 import，再由同一个文档加载
```

同窗实验给每个实例一张属性表，让 `window`、`self`、`globalThis` 指到自己的代理。经典脚本直接赋值可以分开。`[]` 这样的字面量不需要先从代理读取 Array。即使代理换掉名称 Array，字面量、已有对象、库内部持有的构造函数仍有自己的来源。详见 [Proxy 支持的内部操作](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy)。

原项目两个 Vite 入口都包含 ESM 语法。将原文直接当作普通 Function 的函数体解析，两套都得到 SyntaxError。实验因此保留产物，通过代理启动函数调用原生 `import(绝对地址)`。入口和懒加载页面能运行，模块内的 globalThis 指向真实环境。**能从代理里发起加载，不意味着后续模块在代理环境里求值。**

### 3.2 顺序相同，语义仍可能不同

把两个独立的经典脚本分别交给浏览器和函数包装器。第一个声明 `var` 和 `let`，第二个读取前一段的绑定。原生页面里 var 出现在全局对象，下一段能读到前一段的全局词法绑定。函数包装后，声明留在各自函数里。第二段丢失了前一段的 let，第一段自己保存的闭包仍能读到它。

同一组定时器和微任务轨迹完全相同，但代理内注册的普通计时器函数读到的 this 是原窗口，代码里的 window 却是代理。试图把所有回调再包一层，会继续遇到函数身份、撤销监听、调用栈和错误传播问题。

**如果保留 JavaScript 原有语义是硬约束，最稳妥的做法是让浏览器原生加载完整应用。** 同窗 Proxy 更适用于已经了解脚本行为、允许限定部分接口的兼容场景。它不能作为运行不可信代码的权限边界。

## 4. 独立 Realm 为什么仍然会遇到 DOM 问题

把子窗口已经渲染的 `#app` 移到宿主。先点开 Select，再看元素和下拉框属于谁。

```text
执行框架代码的窗口 A
├─ Vue 或 React 的闭包、全局 document、组件调度
└─ Teleport 或 Portal 选择的浮层容器仍可能在 A

宿主窗口 H
└─ 已迁入的应用根
   └─ 触发器的 ownerDocument 变为 H.document
      对象仍可由 A.HTMLElement 识别
```

这一次两套 Select 的触发器都能打开，选项在原窗口。原窗口排在宿主根节点下方，选项的屏幕坐标超过 2200 px。正对照将窗口置于同一视口，裁剪到单个浮层范围，点击恢复。但输入节点的原型身份并未跟着改变。

[跨窗口 instanceof](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/instanceof#instanceof_and_multiple_realms) 对数组可用 Array.isArray。判断节点时，若平台知道创建窗口，可以同时查创建记录和当前 ownerDocument。**已经迁移的节点，连 ownerDocument.defaultView.HTMLElement 都可能选错构造函数。** 不能指望所有第三方代码都改用平台的判断方法。

对齐实验每帧扫描原 body，是定位原因的操作。它未解决多浮层、嵌套、焦点、滚动与裁剪性能。更完整的策略可结合[视口与双窗口](../04-iframe-integration/04-viewport.md)、[跨文档 DOM 迁移](../04-iframe-integration/05-document-migration.md)及[浮层生命周期](../04-iframe-integration/06-dom-ownership.md)。优先保留应用根和常规 DOM 在原窗口，只对确有需要的浮层做小范围适配。

## 5. 第三方 SDK 最容易共享哪几层状态

先把一份 SDK 拆成五个观察点，再选择运行位置。

| 观察点 | 双项目同时运行时的证据 | 平台策略 |
| --- | --- | --- |
| 全局名称 | 代理组 A 和 B 的 `window.__actor` 能分开 | 只对已知的全局导出做名称映射 |
| 库自身的构造器 | 各自加载一份 Day.js UMD 后，两个扩展值可分开 | 对可多实例化的库，优先保持每个应用独立初始化 |
| 宿主内建原型和事件 | 代理组 A 读到 B 的数组标记，A 收到了 B 的窗口事件 | 放到独立窗口，或给平台自有事件分派增加实例身份 |
| 动态加载的后续脚本 | 直接追加的 script 在所属 document 执行 | 明确加载文档与基准地址，连同依赖和后续脚本一起核验 |
| 注册表和模块级单例 | 同窗第二次注册同名元素失败，两边读到共享的模块列表 | 原生整页应用按窗口隔离，真正共享的服务单独管理 |

Day.js 是现有环境中的真实库。另一个本地 SDK 样本模拟单例、重复初始化、窗口事件和 dispose，补充脚本模拟二次加载。它们只能证明这些机制。支付、微信、地图类 SDK 还可能依赖顶层窗口、跳转白名单、Cookie、弹窗和用户手势，不能从本表推断它们全部兼容。

全平台只能存在一份的服务，例如宿主负责的统一登录，应保留在宿主，给应用提供现有入口。跨窗口传递结果时，可复制的字段通过消息分发，原始回调留在注册它的窗口，退出时撤销登记。避免把整份 SDK 实例、原始响应对象或 UI 节点存成长期状态。

## 6. 缓存什么决定了能否彻底重建

| 缓存内容 | 谁控制它 | 如何更新 |
| --- | --- | --- |
| 文件字节、授权后的响应 | 平台与网络缓存 | 按资源版本和权限隔离。授权改变时重新核对 |
| 原始文本、变换后的脚本文本 | 运行时 | 可在变换规则、基准地址和授权一致时复用 |
| 通过 Function 创建的可执行对象 | 创建它的 Realm 和持有引用的代码 | 按实例和文档代隔离。新窗口从文本重新创建 |
| ESM 模块记录、命名空间和依赖状态 | 浏览器的模块表与持有者 | 同文档按解析后的 URL 和模块类型复用。完整重置时使用新文档并释放旧引用 |

[HTML 的 module map](https://html.spec.whatwg.org/multipage/webappapis.html#module-map) 和 HTTP 缓存分工不同。即使本地服务返回 no-store，清掉应用根节点后再次 import 完全相同的入口，两套项目都没有自行重新挂载。显式导出 mount 并再次调用是另一种应用契约，本轮没有要求项目提供。

给根模块加 `?v=2` 后，根模块重新求值。它的 `import './dep.mjs'` 仍解析到原地址，依赖计数继续增长。连续创建六个地址还会多出六份可访问的导出状态。[动态 import 的缓存行为](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/import)也解释了为什么不宜给每次挂载无限追加时间戳。

本轮故意让一个模块在求值时抛错。第二次导入同一 URL 得到同一个错误对象。加载失败、链接失败和求值失败的处理应分别设计，不能把这条结果套到断网重试。

## 7. 从堆路径倒推桥接层设计

宿主只存一个对象也可能保留整个页面。下面是一类实际路径的简化形式。

```text
宿主登记表 → 子窗口创建的对象 → NativeContext → 旧 Window → 旧 Document
```

应用自建的数据对象即使表面没有 DOM 字段，也可能通过对象的来源环境建立引用。实验对象含数组、Date 和一个自定义类实例。将它在宿主侧做结构化克隆后，数据副本能继续使用，旧文档可回收。克隆只处理[可序列化的内容](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Structured_clone_algorithm)。函数、DOM 节点和代理对象在本轮均抛出 DataCloneError，自定义类方法不会被复制。

### 7.1 生产桥接应保存什么

```text
应用侧                                       宿主侧
保存业务函数                                 保存实例 ID、文档代、请求 ID
发起调用 ─── 可复制参数与请求 ID ───────────→ 核对来源、授权和当前代
等待结果                                     调用宿主服务
本地查找对应回调 ←── 可复制的结果与请求 ID ── 再次核对订阅是否有效
退出时删除本地回调                            退出时解除该实例的订阅
```

按 [postMessage 的来源约束](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage)，发送时指定目标来源，接收时核对 origin、source 和消息格式。宿主创建并维护当前文档代与请求记录。测试里的数字代号用于排除过期响应，不能单独作为身份凭证。跨站服务还要检查操作范围、实例授权、超时和重复结果。

同步只读数据可考虑在初始化阶段注入版本化快照。原本就是异步的宿主操作可保持应用侧 Promise 或回调接口。同步依赖实时宿主状态、同步返回 DOM、函数或具有对象身份的 SDK 实例，无法通过异步消息透明等价实现。对这些接口要逐项保留可信运行路径，不能悄悄改成异步返回。

### 7.2 保活、换代、销毁的顺序

1. **保活**留下当前文档和模块状态。只暂停平台有权暂停的任务，沿用[上一轮的资源处理规则](01-side-effects.md)。
2. **换代**先停止接受旧代提交，撤销该代的订阅和待处理请求。新文档完成握手后建立新代。不能只比较 contentWindow。
3. **销毁**由宿主主动注销监听、共享订阅、定时器、端口及跨文档节点。可协作的应用完成清理后移除 iframe。清掉宿主持有的旧窗口、构造器、模块对象、回调和选项，诊断记录只保留可复制字段。
4. **复核**同时看活跃连接、旧文档可达路径、其他应用状态和新一代首个操作。旧窗口引用回收了，也不能推出服务端写入已撤销。

## 8. 在 Freelog 当前代码里从哪里开始读

以下均相对于仓库根目录，行号用于定位本轮工作区的版本。实验使用独立原型，未直接运行完整 micro-app2。

| 顺序 | 文件与符号 | 阅读重点 |
| --- | --- | --- |
| 1 | `packages/pc-ui/src/App.tsx` 约 265 行，`packages/mobile-ui/src/App.tsx` 约 304 行 | 两端创建主题时，bundleTool 为 vite 会传 iframe 为 true。其他插件需要看各自的 renderWidgetOptions |
| 2 | `packages/freelog-runtime-core/src/structure/widget.ts` 约 278、344 行 | mountApp 展开选项，强制启用沙盒，并通过 data 传入 bindName 的 Proxy。它返回带函数调用的对象，跨站不能直接复制 |
| 3 | `packages/micro-app2/src/micro_app_element.ts` 约 363 行，`src/create_app.ts` 约 761、817 行 | 读取 iframe 配置，选择 IframeSandbox 或 WithSandBox，iframe 路径强制 inline |
| 4 | `packages/micro-app2/src/source/scripts.ts` 约 43、61、73、106、134、493、621、670 行 | 跟踪 isTypeModule、isInlineMode、getEffectWindow、getParsedFunction、脚本元素创建及 bindScope |
| 5 | `packages/micro-app2/src/sandbox/with/window.ts` 约 90 行 | 跟踪 Proxy 的 get、set、has、注入键及宿主回退 |
| 6 | `packages/micro-app2/src/sandbox/iframe/index.ts` 约 95、128、228 行，`src/sandbox/iframe/window.ts` 约 49 行 | 现有实现创建隐藏的同源 iframe，并将部分窗口属性和方法关联宿主。卸载是否移除取决于 UMD 模式与 destroy |
| 7 | `packages/pc-ui/src/main.tsx` 与 `packages/mobile-ui/src/main.tsx` | 当前全局加载插件处理库地址，自定义 fetch 调用 freelogFetch。切换加载方式前要重新验证资源寻址和授权 |

**两处容易作出错误推论。** 第一，现有 iframe 路径有自己的隐藏窗口和 DOM 补丁，不能等同于独立跨站页面。第二，源码里能找到 parsedFunction 复用逻辑，同时还有强制 inline 与原生 module 分支。实验已经证明跨代复用旧函数有风险，尚未证明实际 Vite 入口必然命中该函数缓存。

建议先做两项独立审计。一项给公开桥接 API 标注同步返回值、函数与对象身份依赖，另一项梳理长期容器持有的窗口、业务回调和模块引用。优先解决明确可释放的引用，保留现有统一登录和资源加载链路。要把某个插件迁到跨站执行，再逐项通过接口语义和真实组件验收。

继续看[实验矩阵、反例与复现命令](02-realm-isolation.validation.md)。
