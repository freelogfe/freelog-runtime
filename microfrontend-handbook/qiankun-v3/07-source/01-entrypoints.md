# G1 从宿主调用定位框架入口

[七篇目录](../README.md)　/　G 篇　qiankun 3.1.0 源码验证与维护　/　5 节

<a id="g1-1"></a>

## G1.1 读仓库的顺序

先修　[F1.4 版本和证据](../06-qiankun/01-architecture.md#f1-4)

书架 H 可以给 A 注册一条规则，也可以直接打开 B，还可以把 B 写成 Vue 组件。先给三次操作各取一个不同的应用名，只用一份阅读器入口。搜索 mount 会同时命中业务组件、浏览器测试、调度器、包装函数。要确定哪一个断点能解释“B 没显示”，先找调用者拿到了什么。

从 `packages/qiankun/src/index.ts:1-10` 读公开导出。`registerMicroApps` 与 `loadMicroApp` 分处两个文件，`navigateToUrl` 直接来自调度包，`precompileModuleSource` 来自沙盒包。这里的转导出保证宿主可以从一个包引用它们，执行时不会为每个名字再过一层统一逻辑。

沿 `packages/qiankun/src/types.ts:42-70,90-135` 看输入与返回值。注册项多了一条激活条件，手动句柄有阶段 Promise 和操作方法。类型说明宿主可以写什么，值从哪里来要回到创建句柄的函数。例如 `update` 是可选项，刚拿到句柄就保存它，可能保存了 undefined。

失败也用同一办法定位。`packages/qiankun/src/error.ts:1-19` 复用 shared 的 QiankunError 构造器，并为 `load-timeout` 加上应用名、预算和实际耗时。看到超时先看错误码，再看哪个阶段创建了它。测试中模拟的超时、调度器的慢挂载警告和这个错误可以出现在完全不同的路径。

<a id="g1-2"></a>

## G1.2 应用注册路径

先修　[G1.1 读仓库的顺序](#g1-1)　·　[F2.1 两种调度对象](../06-qiankun/02-scheduling.md#f2-1)

在 `packages/qiankun/src/apis/registerMicroApps.ts:15-45` 的 `registerMicroApps` 放两个断点。第一个在 registerApplication 调用处，第二个在传进去的 app 函数里面。用已匹配的地址打开页面，暂时不 start，也别手动加载 B。

```text
注册时    检查已登记名称，加入 microApps
          activeRule → activeWhen，props → customProps
命中规则  调度器调用 app，loader(true)，等待启动信号
start 后  loadApp(应用描述, 合并后的配置, 主应用钩子)
          等配置工厂返回，传入 container，交出生命周期
```

第一个断点能证明已注册。第二个还能证明调度器已经请求加载。即使页面已出现 loading，等待启动信号的位置仍在真正获取入口之前。`start` 在同文件 47-57 行只在第一次启动时把选项交给调度器，再放行等待者。应用自己的 configuration 在合并时靠后。主应用传的 lifeCycles 继续进入装配层，加载提示的挂载部分也要在受保护的挂载链内执行，否则提示函数抛错也可能使容器一直占用。

另看 `packages/qiankun/src/apis/effects.ts:17-44`。`setDefaultMountApp` 等一次 no-app-change 通知，当时没有挂载应用才跳转。`runAfterFirstMounted` 监听 first-mount。正常处理后两者都移除监听。后注册的回调不会收到过去的事件，默认应用也不会替代每轮的路由匹配。

<a id="g1-3"></a>

## G1.3 手动路径

先修　[G1.2 应用注册路径](#g1-2)

把地址留在书架，从按钮直接打开 B。`packages/qiankun/src/apis/loadMicroApp.ts:357-399` 的 `loadMicroApp` 先创建一轮 cycle，再把这一轮的四个阶段 Promise 放到公开对象上。读状态和发操作却会通过闭包找到当前 cycle。

```js
const h = loadMicroApp(b)
const first = h.mountPromise
await first
await h.unmount()
const next = h.mount()
console.log(h.mountPromise === first) // true
await next
```

在第二次业务 mount 中加一道手动放行的等待。first 已成功，next 仍在等。即使空闲回收使框架不得不换一个内部 Parcel，外部那四个字段也没有重新赋值。更新成功后才保存用于以后重开的新 props。

同文件 401-469 行的 `loadMicroAppCycle` 挑选已有结果，或者新建持有配置、等待队列和取消信号的对象。新建且没有冷却等待时，会先启动 loadApp，再检查是否需要自动 start。471-549 行的 `createHandle` 把实例加入队列，通过 mountRootParcel 消费配置工厂。复用者等共享初始化结果，挂载还要等前驱结束。手动路径并没有暗中注册一条永远匹配的路由。

<a id="g1-4"></a>

## G1.4 UI 接入

先修　[G1.3 手动路径](#g1-3)　·　[C13.4 组件生命周期](../03-browser/13-vue-react.md#c13-4)

从 `packages/ui-bindings` 往下追。React 的 `react/src/MicroApp.tsx:42-153` 用 ref 保存容器与操作所需引用，在 effect 清理时请求卸载，句柄尚未返回时接着等待原挂载调用。Vue 的 `vue/src/MicroApp.ts:97-190,215-268` 在挂载后观察 name，通过串行链排入新旧操作。React 的这个 effect 也依赖 name。单改 entry 并不触发这两个按名字切换的分支。两边都要防备一种时序，用户已切换应用名，旧的异步调用还没交还句柄。仅在清理当下判断句柄是否存在就直接返回，会漏掉晚到的旧实例。

- `shared/src/index.ts:57-120` 的 mountMicroApp 分出设置、钩子和业务 props，调用手动 API。拿到句柄与结束 loading 分两步。挂载失败从 mountPromise 报一次，上游阶段的同一失败不重复展示。Loader 与 ErrorBoundary 负责呈现状态，不能借此捕获子应用日后任意定时器的异常。
- 同文件 122-159、188-209 行将更新接在上一次操作后。到执行时仍要有 update、处于 MOUNTED 且没请求卸载。卸载异常只有在确认它对应已报告的同一次挂载失败时才会被忽略。
- 两种 MicroAppLink 走 `shared/src/link.ts:47-93`。同源普通点击可由 navigateMicroAppLink 接管，有修饰键、下载或其他目标窗口时交还浏览器。高亮按路径、查询、哈希拼起来做前缀判断。`/reader` 也以 `/read` 开头，高亮不能证明 A 的精确规则成立。

<a id="g1-5"></a>

## G1.5 构建端与运行时交接

先修　[G1.4 UI 接入](#g1-4)　·　[C14.2 Vite 开发与构建](../03-browser/14-bundlers-and-routers.md#c14-2)

最后检查发布物，先弄清加载器会读到什么。`packages/bundler-plugin/src/vite/index.ts:60-145` 的 options 在符合条件的 HTML 构建中保留导出。transform 从 HTML 生成的副作用导入里筛出真正的模块，单模块补转导出和 default，多模块按顺序选首个在命名空间或 default 上提供三函数的候选。transformIndexHtml 对有构建 chunk 且未标记的外部模块优先匹配产物文件名，匹配不到才选最后一个。开发期没有这个 chunk 时直接返回。

一份本地 Vue 构建中，HTML 点名 `index-BZUHvYI8.js`，它从 `index-CaKhLnoB.js` 转出接口，点击笔记才涉及 `notes-CZUvqV7z.js`。从第一份脚本开始找模块图，静态依赖的顶层可以先于入口体执行。不能从标签顺序推断第一条业务日志。

换用 Webpack，查 `packages/bundler-plugin/src/webpack/index.ts:56-103,145-162`。configureOutput 选择配置或项目包名，用对应 Webpack 版本的 window 库输出方式交出对象。HTML 优先匹配入口资产，否则退到最后一个外部脚本。诊断时要同时核对哪个标签被标记、它实际写到了哪个属性。

### 本章验收

在一次全新加载中应能画出三条线。注册 A 经 registerApplication 的加载回调抵达 loadApp，手动 B 经 loadMicroAppCycle 抵达 loadApp，组件 B 经 mountMicroApp 并入手动路径。它们在配置工厂处又分开。前者交给地址驱动的 Application，后两者由 Parcel 使用，组件额外持有清理责任。若第二次 B 没命中 loadApp 断点，先找已有的配置工厂，再判定有无漏调用。

<details>
<summary>本章源码定位 · 展开文件范围</summary>

入口、类型与诊断先建立索引。注册联读 G2，构建标记联读 G4，UI 绑定只在应用采用它时追踪。

- `packages/bundler-plugin/src/index.ts`
- `packages/bundler-plugin/src/vite/index.ts`
- `packages/bundler-plugin/src/webpack/index.ts`
- `packages/qiankun/src/apis/effects.ts`
- `packages/qiankun/src/apis/errorHandler.ts`
- `packages/qiankun/src/apis/isRuntimeCompatible.ts`
- `packages/qiankun/src/apis/registerMicroApps.ts`
- `packages/qiankun/src/index.ts`
- `packages/qiankun/src/types.ts`
- `packages/shared/src/common.ts`
- `packages/shared/src/index.ts`
- `packages/shared/src/reporter/index.ts`
- `packages/shared/src/reporter/logger.ts`
- `packages/shared/src/reporter/QiankunError.ts`
- `packages/shared/src/utils.ts`
- `packages/ui-bindings/react/src/ErrorBoundary.tsx`
- `packages/ui-bindings/react/src/index.ts`
- `packages/ui-bindings/react/src/MicroApp.tsx`
- `packages/ui-bindings/react/src/MicroAppLink.tsx`
- `packages/ui-bindings/react/src/MicroAppLoader.tsx`
- `packages/ui-bindings/shared/src/index.ts`
- `packages/ui-bindings/shared/src/link.ts`
- `packages/ui-bindings/vue/src/ErrorBoundary.ts`
- `packages/ui-bindings/vue/src/index.ts`
- `packages/ui-bindings/vue/src/MicroApp.ts`
- `packages/ui-bindings/vue/src/MicroAppLink.ts`
- `packages/ui-bindings/vue/src/MicroAppLoader.ts`

</details>

---

[← F8 关闭之后还剩哪些资源和权限](../06-qiankun/08-effects-and-limits.md)　·　[七篇目录](../README.md)　·　[G2 还原 single-spa 的状态机与调度循环 →](02-single-spa.md)
