# 双栏阅读器实验

同一份插件同时打开两次。A 关闭时留有批注，还有一份迟迟没返回的第 99 章。B 正在读第 2 章。现在用原来的名字重新打开 A，谁可以接收旧结果？

## 1. 打开实验

在仓库根目录运行，使用已安装的 Node.js 22、`packages/pc-ui` 的 Vite 和 React、`docs-new` 的 Vue。

```powershell
node microfrontend-handbook/reader-lab/serve.mjs
```

打开 [本地阅读器](http://127.0.0.1:4320/)，按 Ctrl+C 停止。宿主、完整插件和缺失样式的故障版本分别构建，结果保存在内存。改过源码需重启再刷新。页面顶部的链接会重新载入文档，便于从干净的环境比较各组。

| 顺序 | 页面 | 先预测，再观察 |
| --- | --- | --- |
| 1 | [独立 Vue](http://127.0.0.1:4320/reader/) | 打开 Network，筛选 `chapter-`。刷新后有请求吗？点“下一章”后标题旁为什么多了一条绿色竖线？ |
| 2 | [React 宿主装配 Vue](http://127.0.0.1:4320/?mode=vue) | 观察 `vue.js` 的请求次数。两栏是否会一起翻页？ |
| 3 | [React 宿主装配 React](http://127.0.0.1:4320/?mode=react) | 重复下表步骤。哪个时刻能把“已提交”报告给宿主？ |
| 4 | [MicroApp iframe 装配 Vue](http://127.0.0.1:4320/?mode=micro) | 比较 `/reader/`、`bootstrap.js`、`vue.js` 的请求。哪些代码由引擎接管，哪些清理由阅读器负责？ |

## 2. 按相同顺序观察三组双栏页面

| 操作 | 预期证据 |
| --- | --- |
| B 点“下一章”，再分别在 A 和 B 点“批注” | A 第 1 章，B 第 2 章。Elements 中两份批注在宿主的 `#notes` 下。订阅数为 2 |
| A 点“挂起请求”，再点“卸载 A” | A 的批注消失，B 的批注仍在。订阅数为 1，清理数为 1，仍有一份请求等待放行 |
| 点“广播一次”，再点“同名重挂 A” | B 收到 1 次。新实例显示 `A · 2`，广播从 0 开始，订阅数恢复为 2 |
| 点“放行最早请求”，再点“广播一次” | 丢弃数为 1。A 仍在第 1 章，收到 1 次广播。B 仍在第 2 章，收到 2 次 |
| 新 A 再点“挂起请求”，马上放行 | A 能进入第 99 章，B 不变。这一步排除了所有请求都被丢弃的假阳性 |

“挂起请求”由宿主保存一个 Promise 的完成函数，手动放行决定结果到达的时间。它模拟不可取消的业务回调。真正发往 HTTP 服务器的是入口、章节模块和样式请求。两类异步任务可分别在宿主记录和 Network 中观察。

## 3. 从现象回到代码

### 同一份代码为什么有两份进度

[serve.mjs](./serve.mjs) 将宿主产物放在 `/host/`，插件放在 `/reader/`。这两个前缀也是 Vite 各自构建的 `base`。第一次翻页才会运行 [model.js](./model.js) 的动态导入。[chapter.js](./chapter.js) 导入 [chapter.css](./chapter.css)，构建后生成带内容摘要的两种资源。看请求路径和标题的计算样式，可以分别确认加载与应用。

[手写运行时](../foundations-lab/runtime.mjs) 按入口 URL 缓存定义，再为每次挂载调用 `createApplication()`。A、B 复用定义，各自拥有新建的模型、容器和框架实例。首屏两栏只请求一次适配器入口，也可以持有两份状态。

### Vue 和 React 用什么证明挂载成功

两种适配器都导出 `createApplication()`，返回 `mount(container, props, capabilities)` 与 `unmount()`。容器来自宿主，`props` 传入显示名和批注容器，`capabilities` 提供订阅、请求、报告和退出信号。

| 适配器 | 提交和订阅 | 批注归属 | 退出 |
| --- | --- | --- | --- |
| [vue.js](./vue.js) | `onMounted` 调用 `connect()` | `Teleport` 把批注送至宿主提供的容器 | `app.unmount()` 触发 `onUnmounted`，解除订阅 |
| [react.jsx](./react.jsx) | `root.render()` 发起渲染，`useLayoutEffect` 调用 `connect()` 并兑现挂载 Promise | `createPortal` 使用同一个目标容器 | `root.unmount()` 执行 effect 清理 |

### 为什么旧 A 的结果不能写入新 A

在 [host.jsx](./host.jsx) 的 `request(signal)` 内给 `if (signal.aborted)` 打断点。宿主把第一次 A 的信号放进等待队列。同名重挂时，新 A 获得另一份信号。放行旧结果时，队列检查原信号，记录丢弃。阅读器还在两处 `await` 后检查信号和请求序号，防止加载途中退出，以及同一实例内先发后到的结果覆盖新进度。

试一次变式。让 A 挂起请求，保留 A 并直接翻页，等翻页完成后再放行。宿主记录“收到第 99 章”，A 却留在第 2 章。原因是退出信号仍有效，模型内部的请求序号已更新。页面的“丢弃”计数只统计宿主发现的退出实例。

### 换成 MicroApp 后，谁来调用卸载

[host.jsx](./host.jsx) 中的引擎分支从本仓库原样加载 `packages/micro-app2/lib/index.esm.js`，并为它提供页面内的 `process.env.NODE_ENV`。引擎使用 `iframe: true` 和 `router-mode: pure`。它接收 [HTML 入口](./reader.html)，由 [bootstrap.js](./bootstrap.js) 读取 `window.microApp.getData()`，再调用同一个 Vue 工厂。宿主同时等待引擎挂载结果和阅读器报告就绪。

该入口直接创建 Vue 应用，仅注册 `window.unmount`。销毁时，引擎调用这个钩子，入口先中止自己的控制器，再卸载 Vue。可沿 [iframe 钩子注册](../../packages/micro-app2/src/sandbox/iframe/index.ts) 的 `hijackUmdHooks` 到 [应用管理](../../packages/micro-app2/src/create_app.ts) 的 `umdHookUnmount` 追踪。这里没有同时注册 `window.mount`，请区分默认模式的卸载钩子和成对注册的 UMD 模式。

**故障练习**　在本实验临时注释 [bootstrap.js](./bootstrap.js) 中的 `window.unmount = close`，重启后重做引擎组。即使 A 栏已清空，也要检查宿主批注和订阅数。完成后恢复该行，再运行回归。

## 4. 故障练习 · 章节脚本返回 200，页面为什么没动

打开 [漏发章节样式的版本](http://127.0.0.1:4320/missing-css/)。这是独立的 Vue 页面。[服务端](./serve.mjs) 在发布 `/missing-css/` 时故意漏掉 `assets/chapter-*.css`，保留章节 JS 和页面基础样式。`/reader/` 下的完整版本保持可用。打开开发者工具的 Network，筛选 `chapter-`，每一步都观察标题和请求。

| 操作 | 本次 Chrome 实测的响应 | 可见结果 |
| --- | --- | --- |
| 第一次点“下一章” | 章节 JS 200，CSS 404 | 停在第 1 章，显示 `Unable to preload CSS` |
| 留在当前页面，再点“下一章” | 没有新的章节请求 | 进入第 2 章，错误消失，标题左边框仍为 `0px` |
| 点“打开文件完整的版本”，再点“下一章” | 章节 JS 和 CSS 均为 200 | 进入第 2 章，绿色左边框为 `4px` |

在开发者工具打开 `/missing-css/vue.js`，搜索 `__vitePreload`。本仓库的 Vite 5.4.3 将脚本预加载和样式加载放进同一个助手函数。它会先登记 `seen[dep]`，为 CSS 等待 `load`，再执行真正的动态导入。首次 CSS 失败让这条 Promise 链进入错误分支，[阅读器模型](./model.js) 把异常显示出来。JS 返回 200 只能证明浏览器已取得脚本。

同页再次点击时，助手函数发现这些依赖已登记，跳过重复预加载。动态导入能继续，页面却没有章节样式。检查 Elements 中标题的计算样式，可以区分“文字变了”和“完整恢复”。切换到完整版本会创建新文档并使用正确的资源路径。只刷新故障地址仍会遇到相同的 404。

这组行为与当前构建器生成的代码有关。升级构建工具后，可先复核产物中的预加载逻辑，再判断是否需要更新断言。

## 5. 自动复核

```powershell
node microfrontend-handbook/reader-lab/check.mjs
```

脚本启动临时端口和独立的 Chromium 配置目录，无需先运行服务。可用环境变量 `HANDBOOK_BROWSER` 指定 Chrome 或 Edge 可执行文件。四组正常路径和一组故障练习全部通过才更新 [results.json](./results.json)，其中包含浏览器、构建工具版本、被加载引擎的 SHA-256、首屏适配器请求次数和翻页资源。故障组同时记录本地 HTTP 服务实际返回的状态码、浏览器中显示的标题、错误和计算样式。请求次数是这次同源、`no-store` 条件下的观察，不能直接推断脚本求值次数。

这组实验只覆盖本地同源环境。没有连接 Freelog 节点、SDK 或文件服务，未验证授权、跨域、路由与生产发布。这里的 A、B 是固定教学名。真实节点的主题、插件和展品关系需要单独按运行时调用链核对。
