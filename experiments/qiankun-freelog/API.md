# qiankun 3.1.0 逐步实验

[打开源码联调页](http://127.0.0.1:17420/api.html) · [打开构建版](http://127.0.0.1:17419/api.html) · [返回项目](README.md) · [官方 API 总览](https://www.qiankunjs.com/zh-CN/api/)

从实验工程目录运行 `npm run dev` 可看源码联调。运行 `npm run lab` 则先构建三个工程，再使用本地网关。每页点「执行下一步」看视图、地址与日志的变化。点「运行到底」可以复现完整顺序。「重新开始」会打开干净页面，因为路由注册和首次事件都属于当前文档。

范围以安装包 `qiankun@3.1.0` 的根 ESM 入口及配套声明为准。17 个运行时导出均在浏览器中使用，另有 33 个仅用于类型检查的名字。第 1、2、3 组加载本工程真实的 React 和 Vue 入口，使用本地模拟展品。第 4、5、6 组使用受控的内存响应，便于确定模块来源、重现超时、观察预取。所有实验都不需要真实账号。

## 1. 先分清谁决定挂载

如果同一页面要同时放两个评论插件，应用的存在由容器决定。宿主保存两个句柄，关闭哪个就操作哪个。如果 URL 决定当前内容是书架还是播放页，宿主只需登记匹配规则，路由器负责切换。先选定控制方式，再设计退出时保留哪些东西。

| 场景 | 谁决定下一次挂载 | 暂时离开 | 最终释放 |
| --- | --- | --- | --- |
| 按需实例 | 宿主调用 `loadMicroApp` 或已有句柄的 `mount` | `handle.unmount()` | `handle.unload()` 针对该实例，`unloadMicroApp(name)` 针对同名全部实例 |
| 路由应用 | `registerMicroApps` 的 `activeRule` 配合 `start` | 当前 URL 不再匹配 | `unloadApplication(name)` 释放已加载内容，仍然保留注册 |
| Freelog 账号切换 | 平台确认新身份后重新决定加载 | 停止旧账号的后续操作 | 收回网关会话、取消请求、先卸插件再卸主题。框架方法不负责撤销平台权限 |

观察代码时先看 [宿主入口](host/src/api/index.ts)，再看[两个实际应用的接入参数](host/src/api/apps.ts)。原有展品实验仍然由 [run.ts](host/src/run.ts) 控制。应用的真实授权检查放在调用加载器之前，因为复用缓存时可能根本没有新的文件请求。

## 2. 根入口的 17 个运行时导出

| 序号 | 导出与调用位置 | 观察方法 |
| --- | --- | --- |
| 01 | [isRuntimeCompatible](host/src/api/index.ts) | 同步读取布尔值。它检查 Proxy、TransformStream 和 URL.createObjectURL。ESM 模块链接和 CSP 仍需实际运行确认 |
| 02 | [loadMicroApp](host/src/api/manual.ts) | 观察立即返回的句柄、随后完成的三个 Promise 和容器中的应用 |
| 03 | [unloadMicroApp](host/src/api/manual.ts) | 两个容器同名并存，先销毁其中一个，再按名称销毁余下的实例 |
| 04 | [registerMicroApps](host/src/api/routes.ts) | 注册两个互斥的 hash 规则，注册后检查容器仍为空 |
| 05 | [microApps](host/src/api/routes.ts) | 读取注册描述。一个容器只展示一个应用时仍有两条记录，不要直接修改数组 |
| 06 | [started](host/src/api/routes.ts) | 分别在显式启动前后读取，观察 false → true。它不表示所有子应用都已挂载 |
| 07 | [start](host/src/api/routes.ts) | 让路由器开始匹配。`urlRerouteOnly` 只控制 URL 调度，应用配置放在各自的 `configuration` 中 |
| 08 | [setDefaultMountApp](host/src/api/routes.ts) | 直接进入无 hash 的路由页，第一次无应用变化且无应用挂载时去 #theme。再带 #plugin 深链进入，两种启动过程不同 |
| 09 | [runAfterFirstMounted](host/src/api/routes.ts) | 挂载前订阅，连续导航后计数仍为 1。它监听首次挂载事件，不会补发历史通知 |
| 10 | [navigateToUrl](host/src/api/routes.ts) | 由同一份 single-spa 运行时发起真实导航，等目标应用的 afterMount 才可操作新视图 |
| 11 | [unloadApplication](host/src/api/routes.ts) | 请求离开时回收，导航离开后等待销毁。再进入同一路由，重新出现 beforeLoad |
| 12 | [precompileModuleSource](host/src/api/modules.ts) | 先生成可复用模块制品，再用两个全局视图分别执行，观察相同歌曲与不同频道 |
| 13 | [addErrorHandler](host/src/api/failures.ts) | 先注册错误监听，再制造手动、路由两种入口超时。全局回调只收到这组实验中的路由错误 |
| 14 | [removeErrorHandler](host/src/api/failures.ts) | 同一函数引用移除两次，返回 true 再返回 false |
| 15 | [QiankunError](host/src/api/failures.ts) | 用 instanceof 确认框架错误，按稳定的 code 判断，不解析报错文字 |
| 16 | [LoadAppTimeoutError](host/src/api/failures.ts) | 在框架真实抛出的对象上检查 appName、loadTimeout、elapsed，实际耗时可超过预算 |
| 17 | [prefetchApps](host/src/api/prefetch.ts) | 仅在独立教学页调用已废弃接口。先看到函数返回，再看到空闲回调读取 HTML、JS、CSS。省流、离线和弱网可能跳过 |

## 3. 手动实例，逐步观察两套组件树

[React 实验](http://127.0.0.1:17420/api.html?lesson=react) · [Vue 实验](http://127.0.0.1:17420/api.html?lesson=vue) · [手动挂载源码](host/src/api/manual.ts) · [官方句柄说明](https://www.qiankunjs.com/zh-CN/api/load-micro-app)

```text
宿主创建句柄        loadMicroApp → 立即拿到 handle
准备初始实例        loadPromise → bootstrapPromise → mountPromise
使用已挂载视图      getStatus() → update(下一份 props)
结束本轮视图        unmount() → 首次 unmountPromise
再次挂载            等本次 mount() 的返回值
永久销毁            unload() 或 unloadMicroApp(name)
```

1. **先展开“验证插件资源”再更新。** 点击第一步后打开面板。第二步更新时观察文字变化，原来的 24 根采样柱仍在。React 在原来的 Root 上重新 render，Vue 通过暴露的方法改 ref 并等 nextTick。更新沿用原 SDK，不把更换账号、授权对象或容器伪装成一次普通属性变化。
2. **卸载后重新挂载。** 初始几个 Promise 对应首次周期。再次执行时，使用 `await handle.mount()`，等待旧的 `mountPromise` 会立即通过。空闲实例仍在时可跳过重新加载和初始化，组件树会重新创建，已展开的面板回到关闭状态。若空闲缓存已被自动回收，重新挂载可能再次加载入口。
3. **让两个同名实例同时存在。** 先调一个句柄的 `unload()`，另一个仍为 MOUNTED。再用 `unloadMicroApp(name)` 清理余下实例。主动销毁后丢弃旧句柄。需要调整已经缓存的沙盒配置、钩子或 loader 时，先销毁旧实例再加载。

### 3.1 宿主与子应用各自收到什么

| 阶段 | [宿主钩子](host/src/api/lesson.ts) | [Vue 入口](theme/src/main.ts)与 [React 入口](plugin/src/main.tsx) |
| --- | --- | --- |
| 加载 | `beforeLoad(app, global)` 可观察入口加载过程，请求可能已经发出 | `bootstrap({name, entry})` 初始化稳定身份。没有本轮容器或业务 props |
| 挂载 | `beforeMount` 可接受数组，顺序等待每个异步函数。`afterMount` 表示本轮挂载钩子已完成 | `mount({container, sdk, message})` 在容器内部定位自己的根元素 |
| 更新 | 通过句柄调用并等待返回值。先确认 `handle.update` 存在 | 可选的 `update` 接收调用方给的新 props，宿主需显式传递本轮要保留的 sdk。不会自动注入 container |
| 卸载 | `beforeUnmount` 和 `afterUnmount` 包围本轮卸载 | `unmount` 调用框架自身的卸载方法，让组件清理 Worker、订阅等资源 |

`loader(true/false)` 适合显示加载状态，不能代替 Promise 的异常处理。`getStatus()` 是当前快照，调度器可能已经进入下一阶段。`__POWERED_BY_QIANKUN__` 决定是否自行挂载，`__INJECTED_PUBLIC_PATH_BY_QIANKUN__` 提示当前应用的公共路径。Vite 项目仍按模块 URL 解析资源。`__QIANKUN_DEVELOPMENT__`、`Zone` 和 `__zone_symbol__setTimeout` 用于诊断或运行时协作，不作为业务身份标记。

## 4. 路由调度为何放到新页面

[空地址进入](http://127.0.0.1:17420/api.html?lesson=routes) · [插件深链进入](http://127.0.0.1:17420/api.html?lesson=routes#plugin) · [官方路由注册](https://www.qiankunjs.com/zh-CN/api/register-micro-apps)

- 在同一文档中，注册记录会跨导航保留。刷新实验页可以从空注册表重新观察启动过程。不要把 `microApps.length` 当成屏幕中的应用数量。
- 先注册、安装一次性事件，再启动。初始 hash 已经匹配时保留深链。`setDefaultMountApp` 只处理第一次相关事件，不能承担长期的 404 跳转。
- `unloadApplication(name, { waitForUnmount: true })` 会等待应用离开活跃路由。先拿到 Promise，再触发导航，最后等待两者完成。先 await 销毁再发起导航会让流程互相等待。默认立即销毁时，仍匹配的应用可能马上再次加载。
- 这节课的 `#theme` 和 `#plugin` 由 A 解释，决定容器中挂载哪个应用。打开[专辑详情](http://127.0.0.1:17420/albums/42)才能观察 B 自己的页面导航。详见[主题路由与插件嵌套实验](README.md#在哪里看-b-的路由和插件嵌套)。

## 5. 配置如何改变一条请求

[ESM 实验](http://127.0.0.1:17420/api.html?lesson=modules) · [可执行代码](host/src/api/modules.ts) · [官方配置](https://www.qiankunjs.com/zh-CN/api/configuration) · [官方沙盒插件示例](https://www.qiankunjs.com/zh-CN/cookbook/sandbox-plugins)

```text
HTML 入口
  fetch → 字符串分块 → streamTransformer → HTML 节点 → nodeTransformer
  script type=module
    resolveHook → 规范化的 URL
       优先查 modules → 未命中才交给 importHook 或别名 loadHook
    入口 main.js 取预编译制品 → 依赖 title.js 在表中命中
    当前实例的全局视图提供 labChannel → 渲染出频道与歌名
```

| 配置 | 解决的问题与实验边界 |
| --- | --- |
| `fetch`、`loadTimeout` | 入口读取与加载预算。预算从取得容器后开始，覆盖 HTML 流与生命周期解析。慢速业务接口或长时间 mount 另行管理 |
| `streamTransformer` | 解码后的字符可能被拆在任意位置。实验只统计并转发，不对残缺标签做替换 |
| `nodeTransformer` | 会接管内置转换。实验对受控单入口记录 script，并借助同版本 `@qiankunjs/shared` 的 `transpileAssets` 继续处理。这里没有共享模块重定向。真实 Vue、React 入口保留默认行为 |
| `sandbox`、`styleIsolation` | 布尔 true 开启默认 JS 沙盒，false 关闭 JS 隔离。本例传对象保留 JS 沙盒并开启 CSS 作用域。样式作用域不能隔离同名字体 |
| `globals`、`incubatorContext` | 每个实例有独立的频道名，未遮蔽的全局属性可从指定宿主窗口读取。全局对象代理无法提供恶意代码安全隔离 |
| `modules`、`resolveHook` | 同一个依赖要解析到同一个规范 URL。表内有 title.js，所以两个实验都只为 main.js 调用一次加载钩子 |
| `importHook`、`loadHook` | 两个名称对应同一个扩展点，分两个实例演示。返回原始字符串还要链接，返回预编译制品可复用已经处理过的模块。预编译本身不执行应用 |
| `plugins` | 初始化一次，挂载时订阅，Free 时移除，重挂时执行 Rebuild，最终销毁调用 dispose。只有插件自己安装的订阅由它清理 |
| `cspNonce` | 从现有授权脚本读取。严格 CSP 需要服务端为本次响应生成并在策略中许可 nonce。此处没有部署严格 CSP，未验证策略拦截 |

**一个能从实验迁回项目的例子。** 从 React 深链出发，切到 Vue，在三秒内销毁 Vue。开发构建里的 DevTools 延迟探测可能在代理撤销后写入全局对象。只监听账号退出会漏掉这次主动销毁。[开发计时器适配](host/src/run.ts)在 `globals` 登记计时器，将清理接到 `plugins.dispose`。测试特意等过三秒，确认旧回调不再访问失效代理。这个适配只用于 Vue 开发构建。

## 6. 错误、预取与授权边界

[错误处理实验](http://127.0.0.1:17420/api.html?lesson=failures) · [旧预取实验](http://127.0.0.1:17420/api.html?lesson=prefetch) · [官方错误处理](https://www.qiankunjs.com/zh-CN/api/error-handling)

手动加载首次超时，用 `try/await handle.mountPromise/catch` 处理。路由加载超时由 `addErrorHandler` 注册的回调报告。日志中出现两条 `load-timeout` 和一条全局回调，能区分这两种传播方式。后续手动重挂失败还可能进入全局回调，调用方仍需逐次处理各操作的 Promise。移除监听传回原函数引用。

`prefetchApps` 已废弃，保留它是为了完整复现 3.1 的公开入口。不要将教学中的空闲请求接到真实私有展品。即使内容已预取也不能由此推断当前账号获得权限。

## 7. 33 个仅用于 TypeScript 的导出

这些名称通过 `import type` 消费，运行后不会成为可调用函数。可结合[官方类型参考](https://www.qiankunjs.com/zh-CN/api/types)和项目中的调用点对照。`@qiankunjs/sandbox` 的独立控制器工厂不在 `qiankun` 根入口中。

| 角色 | 类型及用途 |
| --- | --- |
| 应用描述 | `ObjectType` 约束 props，`HTMLEntry` 表示入口字符串，`AppMetadata` 保存 name 和 entry，`LoadableApp` 增加容器和属性，`RegistrableApp` 再增加路由规则 |
| 配置与生命周期 | `AppConfiguration` 约束加载选项，`SandboxConfiguration` 约束沙盒选项，`LifeCycleFn` 是单个宿主钩子，`LifeCycles` 是整组钩子。`BootstrapContext` 只包含固定身份，`MicroAppLifeCycles` 描述子应用导出，`MicroApp` 是手动实例句柄 |
| 错误与历史接口 | `QiankunErrorCode` 约束稳定错误码。`PrefetchStrategy` 是历史兼容类型，3.1 的 start 不接收这项设置 |
| 全局环境 | `Compartment` 描述插件收到的隔离执行环境，`CompartmentGlobals` 定义初始全局值，`CompartmentOptions` 描述创建参数，`UnshadowableGlobals` 定义不可遮蔽的全局描述符 |
| 独立沙盒 | `CreateSandboxOptions` 描述底层创建参数，`SandboxController` 负责挂载、卸载和最终释放，`SandboxContainerPreparation` 包含容器作用域及恢复函数 |
| 插件 | `IsolationPlugin` 定义钩子，`IsolationPluginContext` 提供执行环境和当前容器，`IsolationPluginConfig` 提供资源处理配置，`Free` 执行清理并返回 `Rebuild` 供下次恢复 |
| 模块 | `ResolveHook` 解析规范地址，`ImportHook` 提供 `ModuleDescriptor`。`Modules` 是描述符表。描述符可以提供字符串、`ModuleSource`、`ModuleNamespace` 或重定向说明符。`PrecompileModuleSourceOpts` 指定预编译输入 |

## 8. 如何查漏

```sh
npm run typecheck
npm run test:api
```

[自动化测试](test/api.js)从安装包的根 ESM 入口取得导出名称，用 Chrome 或 Chromium 分别运行构建版和 Vite 源码版。每轮运行六组实验，路由额外跑一次插件深链。测试同时检查 DOM、保留的面板状态、调用顺序、路由变化、插件清理、错误分发与记录覆盖。版本升级后，如果入口导出数量、形式或实际行为改变，需要重新核对。
