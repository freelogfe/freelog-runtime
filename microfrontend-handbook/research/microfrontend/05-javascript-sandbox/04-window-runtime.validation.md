# 同源独立窗口与 micro-app2 iframe 沙盒的双项目对照

[专题入口](README.md) · [架构和加载流程](04-window-runtime.md) · [跨 Realm 接口实验](03-realm-bridge.validation.md) · [第三方引用和模块缓存实验](02-realm-isolation.validation.md)

接着读[同源资源网关](../../runtime/01-resource-authorization/01-resource-gateway.md)，通过[双项目分流实验](../../runtime/01-resource-authorization/01-resource-gateway.validation.md)验证下面遇到的根路径资源问题。

**两条路径均能原样运行这两份 Vite 业务产物。** 真正拉开差距的是 HTML 脚本顺序、DOM 归属、跨窗口类型判定和释放宿主引用。实验还在当前本地沙盒中复现了宿主 `RangeError` 判断递归，应该优先单独处理。

## 1. 先看同一组操作

在 Vue + Element Plus 和 React + Ant Design 中均从 `/editor?case=select` 进入路由懒加载页，以浏览器鼠标事件打开下拉框、选择 Beta，读取组件自己的输出。表中为两项目、两个 Chromium 版本一致的观测。原沙盒列使用本地原构建。另有实验变体，单列在第 6 节。

| 观测项 | 显示式同源 iframe，宿主按代管理 | micro-app2 的 iframe 模式 |
| --- | --- | --- |
| 业务代码 | 原 Vite 模块和懒加载分块 | 同一份文件 |
| 外部模块获取 | 浏览器 | 浏览器 |
| 慢外链在 HTML 中排第一 | 慢外链 → 内联 → 探针 | 内联 → 探针 → 慢外链 |
| 同一文档内重复导入 | 同一命名空间，实时值 1 → 2 | 相同 |
| 两文档同 URL 首次求值 | 1、1 | 1、1 |
| 子应用读取 ownerDocument | 等于子 document | 等于子 document |
| 宿主原生 getter 与根节点 | 子文档 | 宿主文档 |
| 宿主的 #trigger 规则 | 未命中 | 命中 |
| 子应用动态样式 | 自己生效，未影响宿主外侧 | 本例同样如此 |
| 选中 Beta，宿主捕获点击 | 成功，0 次 | 成功，2 次 |
| 同步取用户对象 | 宿主同一引用 | 宿主同一引用 |
| 用户对象与子窗口 Object.prototype 相等性 | 对象原型不相等 | 对象原型不相等 |
| 用户对象 instanceof 子窗口 Object | false | true |
| 宿主判断自己的 RangeError | true | 挂载及销毁后均递归抛错 |
| 四次销毁，未额外注册回调 | 旧文档 0 份 | 旧文档 1 份 |
| 四次销毁，额外注册捕获事件 | 旧文档 0 份 | 旧文档 4 份，宿主还挂着 8 个测试监听 |

对比最后两行要特别注意。**每组结束时 iframe 元素数量都已归零。** 下文进一步把业务回调和框架自身的引用分开。

## 2. 实验怎样做到可核查

### 范围和版本

- 工作区分支 `codex/explore-worker-remote-dom`，核对时 HEAD 为 `93bb5cb4`。本轮没有修改运行时、两端 UI、微前端框架或项目源码。
- 复用[同一对项目](../01-remote-dom/07-ui-runtime.validation.md)的构建产物。Vue 3.5.34、Vue Router 4.6.4、Element Plus 2.14.0。React 18.3.1、React Router 6.30.3、Ant Design 5.20.6。两个 dist 共 10 个文件核对 SHA-256。
- 使用本地 `packages/micro-app2/lib/index.esm.js`。对照 source map 的 39 份源码，忽略 CR 换行差异后全部一致。另核对 14 个原函数来源文件的哈希。没有以另一个 npm 版本代替本地实现。
- Windows、Node 22.18.0、1200 × 840 CSS px。Headless Chrome 153.0.8010.12 使用 Shell，Chromium 136.0.7103.25 使用完整浏览器无头模式。每版 80 条，共 160 条。含故意失败的反例，不作成功率、速度或统计显著性推断。
- 本地 HTTP 回环域名，资源关闭缓存。沙盒设置 `iframeSrc=/empty` 避免测试宿主自启动，启动参数用 iframe、search 和默认编辑页。独立窗口直接导航到编辑页。用宿主 `process.env.NODE_ENV = 'production'` 模拟本地构建预期的打包环境。没有改变原沙盒文件。
- 原型从平台入口加接入脚本和独立探针。`bare` 对照去掉探针、计数器和 SDK 测试，保留接入机制，两个项目仍能选择 Beta。无需业务开发者改源码。平台入口和资源服务仍需配合。

### 五种组合

| 报告标识 | 运行方式 | 用途 |
| --- | --- | --- |
| `native` | 显示式同源 iframe，业务 API 直连，未按代注销 | 检查单靠 remove 能做什么 |
| `owned` | 同上，增加注册归属和按代撤销 | 独立窗口候选 |
| `micro` | 本地 micro-app2 原构建，原回调队列 | 当前对照 |
| `fixed` | 同一原构建，只增加业务回调归属和 API 撤销 | 分离业务与框架责任 |
| `patch` | 在 fixed 上再对返回的框架 JS 做三项实验调整 | 验证针对性修正方向，未改仓库源码 |

第三组调用 `renderApp` 和 `unmountApp(name, {destroy:true, clearData:true})`。实际平台里 `widget.ts` 的控制器允许调用方传卸载选项，并非每次卸载都等于最强销毁。本轮用强销毁仍能复现残留，不能用保活策略解释它。

## 3. ESM、路由分块和故障

### 3.1 先测模块内部，再测模块之间

探针以静态 import 取得计数器，调用一次加到 1。随后 `await import('./counter.mjs')`，比较命名空间身份，再次调用，静态导入的值也读到 2。并发挂载时两个应用的 URL 相同，Window、Document、Object 构造器不同，两个计数器独立。交换挂载顺序仍成立。销毁重建四次，首次计数为 `[1,1,1,1]`。

两条路径都观察到模块顶层 this 为 undefined、window 等于 globalThis，`import.meta.url` 指向真实探针 URL。独立窗口探针执行时文档为 interactive，隐藏窗口为 complete。这只描述探针执行当下。

再把模块按下列顺序放到原入口前。第一项的 HTTP 响应延后 260 毫秒。

```html
<script type="module" src="/slow.mjs"></script>
<script type="module">(window.steps ??= []).push("inline")</script>
<script type="module" src="/probe.mjs"></script>
```

独立文档测得 `first → inline → probe`。原沙盒测得 `inline → probe → first`。原沙盒保留了模块解析和求值机制，但提取脚本后再动态插入改变了调度条件。不能用一次简单的 import 成功证明所有 HTML 启动语义一致。

### 3.2 自定义 fetch 究竟覆盖了谁

本轮在 `microApp.start` 的 fetch 位置记录 URL，并由本地服务器独立记录真实请求。两项目各记录到 3 次框架钩子调用，分别为入口 HTML、入口 CSS、Editor CSS。入口 JS 与 Editor JS 均被服务器收到，均未进入此 fetch 钩子。不要把这个结果外推到经典脚本或所有框架插件。

把原 JS 入口指向 404 后，独立窗口仍报告了 bridge 和 load，探针也已存在。原沙盒在故障观察的 600 毫秒内没有报告 mounted。两边的实际 Select 都没出现。故障组均主动退出，剩余 iframe 为 0。这里只能确认这个观察期，不能断言 mounted 永远不会发生。

### 3.3 为什么只改 index.html 不够

| 独立窗口资源实验 | Vue | React |
| --- | --- | --- |
| 保持原路径 | 选中 Beta | 选中 Beta |
| 入口加 `/pkg/项目名/`，只开放包内路径 | Editor CSS 预载失败 | 相同 |
| 为不冲突的根路径增加按字节校验的别名 | 选中 Beta | 选中 Beta |

错误信息包含 `Unable to preload CSS for /assets/Editor-BxiCyIPt.css`。两个构建的这个 CSS 文件摘要确实相同。恢复后还能观察到 JS 先从 `/assets/Editor-*.js` 预载，随后从 `/pkg/项目名/assets/Editor-*.js` 请求。不同 URL 可能带来重复传输。实验未证明不同内容的同名绝对路径可以通用映射，也没有验证线上授权。

## 4. 为什么界面看起来一样，事件和样式却不一样

在宿主启动框架之前保存原生入口。读实际节点，不信任同名实例属性。

```js
const owner = Object.getOwnPropertyDescriptor(Node.prototype, 'ownerDocument').get
const root = Node.prototype.getRootNode
const query = Document.prototype.querySelector

function inspect(el, child) {
  return {
    reportedChild: el.ownerDocument === child.document,
    physicalHost: owner.call(el) === document,
    rootIsHost: root.call(el) === document,
    foundByHost: query.call(document, '#trigger') === el
  }
}
```

在单实例场景下，独立窗口得到 `true / false / false / false`，原沙盒得到四个 true。再给宿主 `#trigger` 添加独有的 CSS 自定义属性，原沙盒里的组件读到了它。子页运行中向 head 插入 `#trigger,#outside` 规则，两个方案都只改变了本例组件。样式作用域能限制部分向外泄漏，仍需检查宿主样式向内进入。

最后用 CDP 发出真实的鼠标按下和释放，选择下拉选项。两边都由框架状态更新输出。只有宿主树中的组件让宿主 document 捕获两个 click。若现有宿主依赖全局埋点、点击空白关闭、快捷键或焦点判断，迁移后必须在每个受管文档登记所需监听并按代释放。不要把事件重新派发到父页面来伪造原始手势。

## 5. 同步 API 和旧回调

### 5.1 对照真实 SDK 调用轨迹

`extract.mjs` 保留 initFreelogApp、bindName、用户方法、订阅、getExhibitById 和 loginFinished 的原执行逻辑。PC 和移动端的 loginFinished 去除空白后比较一致。服务请求、展示 UI、Cookie、刷新动作由本地替身提供。

```text
先登记 queueMicrotask
开始 → 同步读 user7 → 同步捕获 TypeError → 当前调用栈末尾
     → microtask → 已登记的 then → await 续体
```

`getStaticPath(Symbol())` 触发同步异常，合法路径返回当前实例的地址。`getCurrentUser()` 返回宿主同一对象。重复读取同一方法是两个包装函数，与原 bindName 一致。原沙盒里用户对象、宿主 TypeError 和请求 Promise 都通过子窗口对应的 instanceof，独立窗口下三项都是 false。原型检查明确显示用户对象没有变成子 Realm 创建的对象。

### 5.2 登录按既有队列运行

```text
子应用 callLogin → 宿主 UI 收到 LOGIN 事件 → 函数返回
受控改变 uid → isUserChange 为 true → notifyUserChange
→ onUserChange → loginFinished(0) → onLogin → 本次 callLogin 回调收到 0
```

两项目三种实现的轨迹一致。`onLogin` 登记调用返回带 then 的对象，`callLogin` 返回 undefined。上述相对次序由实验主动先触发状态检查、再给出登录结果。实际窗口回来时是否先检查 Cookie 取决于原登录流程，不能承诺两种通知总同时出现或固定先后。

### 5.3 同名重挂会复用哪些东西

第一代取出 `getStaticPath` 方法并登记两个回调，退出后用相同名称创建第二代。再触发两种通知，调用保存的旧方法。

| 处理方式 | 第一代收到通知 | 第二代收到通知 | 调用旧方法 |
| --- | --- | --- | --- |
| 无归属的独立窗口和原沙盒 | 各 2 次 | 各 2 次 | 仍能得到 `/stream/reader0/old` |
| 独立窗口按代管理、原沙盒加业务清理、修正变体 | 0 次 | 各 2 次 | 同步抛 TypeError |

用同一个可见 iframe 执行 reload 后，WindowProxy 身份未变、Document 已变、首次模块计数仍为 1。新文档接入时重新发放 API 才能把旧控制器隔开。双实例组交替以 Vue 和 React 作为第一个应用，销毁第一个后，第二个的控件仍在、两类通知仍能到达。

## 6. 把四条保留路径拆开

每一项都用新的宿主页面。每轮连续四次挂载、校验组件、登记文档标记、销毁。等待异步释放并清空控制台历史，通过 CDP 请求两次 GC，观察 WeakRef，再取堆快照。只把含标记的子文档计入下表。`retainers.mjs` 排除弱边和部分内部边，从根查找一条可达路径。原始快照不打包，仅保存提取出的路径。

| 条件 | 原生无归属 | 独立窗口按代管理 | 原沙盒 | 只加业务清理 | 再加三处实验修正 |
| --- | --- | --- | --- | --- | --- |
| 未额外注册回调 | 未测 | 0/4 | 1/4 | 未测 | 0/4 |
| 每代额外注册 onLogin、onUserChange | 4/4 | 0/4 | 4/4 | 1/4 | 0/4 |
| 每代在 window、document 注册捕获和非捕获监听 | 未测 | 0/4 | 4/4 | 未测 | 0/4 |

分母是每个项目、每个浏览器、每种条件下的四代文档。0/4 表示这次采样没有看到标记文档，不证明所有对象、原生内存、网络或外部服务都已释放。

### 路径 A　业务回调闭包

```text
宿主 → loginCallback / userChangeCallback → 旧回调 → 保存的 doc
```

无归属时两个共享队列各留下四项，销毁后再触发通知仍收到八次旧回调。给每次注册分配归属、退出时定向移除，两个队列均归零。宿主的其他实例继续工作。这一步适用于两种底层，不能只靠替换微前端实现。

### 路径 B　最后执行脚本的代理

```text
宿主 Window → __MICRO_APP_PROXY_WINDOW__ → Proxy → 子 Window → HTMLDocument
```

`source/scripts.ts` 约 696–701 行会记录当前代理。原沙盒未加订阅也留下第 4 代。实验在所有实例退出后删去该字段，再次请求 GC 和快照，仍能看到第 4 代，路径已经转到下一项。生产清理必须确认字段仍指向退出实例，避免删除别人的代理。

### 路径 C　借来的宿主构造器

```text
宿主原生上下文 → RangeError → Symbol.hasInstance
               → 闭包 → microAppWindow → HTMLDocument
```

这是本轮最值得优先修复的行为问题。最小验证代码要在宿主执行。

```js
const error = new RangeError('test')
Function.prototype[Symbol.hasInstance].call(RangeError, error) // true
error instanceof RangeError
```

在原沙盒挂载后和强销毁后，最后一行都得到 `RangeError: Maximum call stack size exceeded`。独立窗口和实验修正变体均返回 true。

1. `sandbox/iframe/special_key.ts` 的 `/^range/i` 也会匹配 `RangeError`。
2. `sandbox/iframe/window.ts` 约 51–102 行先借用宿主属性。此时两个窗口的 RangeError 为同一个构造器。
3. 再给它装上自有 `Symbol.hasInstance`，其中又计算 `target instanceof rawWindow[key]`。右侧仍是同一个函数，重新进入刚安装的方法。参见 [ECMAScript 的 instanceof 判定](https://tc39.es/ecma262/multipage/ecmascript-language-expressions.html#sec-instanceofoperator)。
4. 该方法还关联子窗口的词法环境，解释了另一条文档保留路径。实验跳过所有与宿主同一引用的构造器。生产修复还应收紧借用规则，检查其他共享构造器，避免直接覆盖第三方已有描述符。

### 路径 D　捕获阶段的事件注册

```text
宿主 Document → RegisteredEventListener → bound_this → 旧子文档
```

`sandbox/iframe/window.ts` 约 224–247、302–310 行和 `document.ts` 约 317–335、444–462 行，登记时传入 options，释放时没有按 capture 匹配。本轮给宿主 window 和 document 转接的测试事件都添加捕获与非捕获函数。

销毁后通过 CDP 分别查到 4 条 capture 为 true 的 window 注册和 4 条 document 注册。向宿主派发测试事件，旧回调没有写入日志。**没有收到回调不等于监听已被解除。** 观察注册表和堆路径才能把两者区分开。

实验变体为仍在登记表的测试监听补一次捕获阶段移除。生产实现应使用 `target + type + 实际 handler + capture` 记账，还要处理同一函数注册两个阶段、手动只移除一个阶段、once、AbortSignal、绑定包装和保活恢复。参见 [removeEventListener 的匹配规则](https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/removeEventListener#matching_event_listeners_for_removal)。

### 修正实验的边界

`variant.mjs` 仅对已核对行号的构建响应做三项调整，跳过共享构造器、按身份释放最后代理、为登记监听补捕获移除。三个改动共同验证了原项目交互、宿主类型判定和上述回收场景。单独拿掉最后代理的实验还暴露了路径 C。没有逐一穷举三个修正的全部排列，也没有在修正变体重测慢外链顺序。不能把变体当作正式补丁。

## 7. 复核路线

打开离线报告可以切换浏览器和框架，点击组件截图放大。每页下方可展开原始记录。实验包内运行以下命令，无需安装第三方依赖。浏览器路径用 `HANDBOOK_BROWSER` 指定。

```powershell
node check.mjs
node make-report.mjs
node report-test.mjs
node bench.mjs types intrinsics vue,react owned,micro,patch
node bench.mjs modules order,fail vue,react owned,micro
node bench.mjs resources prefix,alias vue,react owned
node bench.mjs dispose clean,capture vue,react owned,micro,patch
node bench.mjs callbacks leak vue,react native,owned,micro,fixed,patch
```

`reports/window153.json`、`reports/window136.json` 是完整矩阵。`matrix.mjs` 定义组别，`check.mjs` 核对键集合、原文件哈希、预期失败、调用顺序、原型判定、监听计数和堆路径。`ok` 仅代表采集完成。精确的内存时点可能受引擎、调试器和系统负载影响，复测偏差应回到原始证据调查。堆快照阅读可参考 [Chrome DevTools 说明](https://developer.chrome.com/docs/devtools/memory-problems/heap-snapshots)。

未覆盖 Safari、Firefox、iPhone 微信、生产登录与展品授权、完整 PC 和移动端启动、所有 SDK 成员、任意第三方副作用和长期运行。下一项最值得做的接入验证是把真实授权资源图和登录回跳放进同一个可信主题，检查脚本、懒加载 CSS、资源拒绝和续期时的路由恢复。
