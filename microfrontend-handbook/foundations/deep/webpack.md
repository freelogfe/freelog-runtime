# 专题 · Webpack、Federation 与多应用模块缓存

[返回 Vite 课](../03.md) · [资料目录](../../reference/README.md)

## 1. Webpack runtime：模块工厂、缓存与 chunk 登记

以下是理解用的极简模型，省略循环依赖、ESM getter、异步模块、运行时插件和错误恢复；它不是 Webpack 源码复制品。

```js
const factories = new Map()
const cache = new Map()

function requireModule(id) {
  if (cache.has(id)) return cache.get(id).exports
  const module = { exports: {} }
  cache.set(id, module)
  factories.get(id)(module, module.exports, requireModule)
  return module.exports
}
```

模块第一次执行时取得 exports，后续从缓存读取。于是入口重新调用，不一定重新创建模块顶层对象；应用实例状态若放在模块顶层，就可能由多个 mount 共享。独立应用 root 是否隔离，与打包器模块缓存是否复用必须分别设计。

常见 Webpack web classic 输出的动态 chunk 过程可概括为：

```text
import(目标模块)
  → 确定需要的 chunk ID
  → 若已加载则复用，否则缓存本次 Promise
  → publicPath + chunkFilename(chunkId)
  → 插入 script
  → chunk 向约定的全局数组提交模块 factory
  → runtime 把 factory 登记到自己的表，结束等待
  → 执行目标模块，返回导出
```

关键是“下载成功”与“登记到等待者的 runtime”不同。网络脚本取到了，但没有用等待者期待的 chunk 协议登记，仍可出现 missing／ChunkLoadError。固定 [JsonpChunkLoadingRuntimeModule.js](https://github.com/webpack/webpack/blob/v5.94.0/lib/web/JsonpChunkLoadingRuntimeModule.js) 同时维护 installedChunks、加载 Promise、URL 和回调登记，因此值得从这里逐段阅读。

## 2. 两个 Webpack 应用的冲突为何不只是 window.foo

### publicPath 决定动态资源从哪里取

Webpack runtime 用 publicPath 拼接 chunk 文件名；`publicPath:'auto'` 会根据输出模式尝试从脚本自身地址等上下文推导。固定 [AutoPublicPathRuntimeModule.js](https://github.com/webpack/webpack/blob/v5.94.0/lib/runtime/AutoPublicPathRuntimeModule.js) 区分 module 的 import.meta 与 classic 场景的 currentScript 等路径。

若一个加载器抽出文本、换一种执行方式，又没有保留脚本来源上下文，自动推导就可能错误或无法完成。修正可能是保持真实脚本身份，也可能是显式约定资源根；不应依赖文档中“看起来有个 script”这种视觉判断。初始化顺序也重要：若某个依赖在 publicPath 设置前就触发动态加载，事后再赋正确值已经太晚。参照 [Webpack public path](https://webpack.js.org/guides/public-path/)。

### chunkLoadingGlobal 是构建运行协议的命名空间

假设 A/B 的 classic runtime 都监听同一个全局数组，并且 chunk ID／module ID 也有重叠。B 下载的 chunk 可能进入 A 的登记链，污染工厂表、提前满足错误的 Promise，或产生依赖缺失。并非两个应用的业务变量没有重名就安全。

Webpack 5 的 output defaults 会从输出库名或 package name 等信息确定 uniqueName，再形成默认 hotUpdateGlobal／chunkLoadingGlobal。固定 [defaults.js](https://github.com/webpack/webpack/blob/v5.94.0/lib/config/defaults.js) 能看清两者关系；不能只记一个字符串推荐值。

```js
// 两个独立构建应各有不同身份；示例只表达相关配置。
output: {
  uniqueName: 'reader_player_build_a',
  chunkLoadingGlobal: 'webpackChunkReaderPlayerA',
}
```

这类配置减少 runtime 命名碰撞，却不提供 DOM、CSS、路由或权限隔离。独立运行的 B 还需要自己的 root 和清理协议。反过来，一层全局 Proxy 也未必能完整处理 runtime 取得原始对象、跨构建引用及不同输出格式的所有情况。

### UMD 只描述导出方式

UMD 包装可根据环境把库暴露给 CommonJS、AMD 或某个全局名。它不自动具有应用 `mount/unmount`，也不会自动知道 DOM 容器。文件是 UMD 格式与某个框架定义的 UMD 生命周期模式必须分开：一个是产物包装，一个是应用接入合同。

## 3. Module Federation：把跨构建链接延迟到运行时

普通打包时，模块大多在一个构建上下文中解析。Module Federation 允许一个构建在运行时连接另一个容器提供的模块。它改变了模块的取得、共享与版本协商方式；它没有因此创建一个独立浏览器安全环境。

典型容器消费链可以缩成三阶段：

```text
加载 remoteEntry，使容器对象存在
  → init(同一个共享 scope 对象)，建立共享依赖关系
  → get('./Player')，等待该暴露模块需要的 chunk
  → 获得 factory，再执行 factory 取得模块导出
  → 调用应用自己的 mount(容器, 能力)，并持有返回的清理责任
```

最后一步是应用架构需要提供的合同，不是 Federation 自动替你添加的。fixed [ContainerEntryModule.js](https://github.com/webpack/webpack/blob/v5.94.0/lib/container/ContainerEntryModule.js) 生成 get/init：get 查暴露映射并返回 factory；init 设置共享 scope，遇到与先前不同的 scope 对象会拒绝，避免容器被无声换到另一套共享关系。

因此，重复打开一个播放器不应盲目重复加载 remoteEntry 或拿新对象反复 init。应分别管理“容器连接一次”和“应用实例挂载多次”。这里的状态与 app root、业务数据又是不同层。

### shared 的三个问题必须同时回答

1. **谁提供什么版本？** shared scope 保存可用模块及版本，消费者有自己的版本范围。
2. **谁消费哪一份？** singleton、requiredVersion、strictVersion、eager 及已加载状态参与选择，具体行为必须核对配置与 runtime。
3. **拿到同一份之后共享了什么？** 它可能是框架模块、Context 定义、状态库或其他带身份的对象，不能只按文件大小决定共享。

`singleton:true` 的约束有 scope 与模块 key 的范围，不是全浏览器强制同一对象。某个应用若未加入相同 scope，或把另一份依赖完全打进私有包里，不能据配置文字断言它也使用了这个单例。版本不满足时究竟警告、失败还是走本地 fallback，要结合 strictVersion 等配置，不能把所有情况概括成“自动选最新版”。依据见 [插件选项](https://webpack.js.org/plugins/module-federation-plugin/) 与固定 [ConsumeSharedRuntimeModule.js](https://github.com/webpack/webpack/blob/v5.94.0/lib/sharing/ConsumeSharedRuntimeModule.js)。

`eager:true` 也不是普遍性能优化：它改变共享模块的可用时机与打包／加载边界，可能把本可延后的依赖提前。若初始化之前就同步消费共享模块，首先检查启动是否需要异步边界，而非给所有依赖加 eager。官方 [Module Federation](https://webpack.js.org/concepts/module-federation/) 给出异步 bootstrap 的背景。

### React 副本：为什么“各带一份”和“必须单例”都不能当万能规则

A/B 各自完全独立渲染、自己的 React 配自己的 renderer，可以存在多份框架。危险情况是把由 React A 语义创建／消费的组件、Hooks 或 Context，交给依赖 React B 的 renderer／调用链。

React 18 的 Hook 入口会读取该 React 副本的当前 dispatcher。renderer 设置 A 的 dispatcher 时，组件若从 B 调 useState，B 的 dispatcher 未必正在渲染，可能触发 invalid hook call。即使版本号完全相同，两次实例化的模块对象也可能不同。共享 React 与 ReactDOM 的版本／实例关系需要整体设计。

Context 还多一层身份：Provider 与 Consumer 要引用同一个 Context 对象。只共享 React，却把定义 Context 的业务模块分别构建两次，不能据此保证两边 Context 通了。源码依据可从 [React 18.3.1 Hooks](https://github.com/facebook/react/blob/v18.3.1/packages/react/src/ReactHooks.js) 与框架基础章继续跟踪。

**架构推论：** 跨边界传递序列化数据、框架组件、DOM 节点或可调用能力，分别要求不同的依赖身份协议。决定传什么，往往比决定“所有库是否都 singleton”更早。

### 自测 · 两个 Webpack 子应用都能单独打开，合在同页才随机失败？

<details>
<summary>从 runtime 协议提出可证伪假设</summary>

先记录构建 uniqueName、chunkLoadingGlobal、publicPath、实际 chunk ID 与全局登记；检查两个 runtime 是否接入同一数组及是否有 ID 碰撞。与 DOM 错根、共享业务对象、同名 CSS 作为竞争假设区分。给两个构建明确身份后仍要回归动态加载、HMR 和 Federation 共享，不宣称一个命名字段解决了所有隔离。

</details>
