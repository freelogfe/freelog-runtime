# Vite 深读 · 从浏览器中的一条请求反查构建产物

[返回 03 · 第一次翻页的请求图](../03.md) · [从名字解析推导沙盒](sandbox-execution.md) · [Vite 与两套真实沙盒的实验](../../framework-comparison/12-vite-lab.md)

排查时先留下一条失败的 URL、它的 Initiator 和对应响应体。开发服务器会按请求改写源码，发布页面运行的是已经生成的文件。下面按两者出现差异的位置查找。

| 现象 | 先查 |
| --- | --- |
| 依赖在编辑器里找得到，浏览器却不认识 | [开发请求和依赖优化](#dev) |
| 直接加载开发入口后 Refresh 报错 | [初始化与热更新边界](#hmr) |
| 找不到预期的 chunk，或 JS 成功而样式阻断渲染 | [生产分块和预加载算法](#build) |
| 替换入口后，资源仍然去宿主域名 | [地址的计算者](#url) |
| 发版后只有旧标签页打不开下一章 | [清单与回退](#release) |

[工具链记录](../../evidence/toolchain-inspection.json) 使用 Vite 5.4.3、Rollup 4.21.2、esbuild 0.21.5、plugin-react 4.3.1。它检查一个临时 React 样本的开发响应和生产文件。另有[双栏阅读器记录](../../reader-lab/results.json)，其中有真实 Chromium 点击与页面结果。两组样本各自的文件名、入口和证据范围要分开。

<a id="dev"></a>

## 浏览器是怎么找到 `react` 和 `./logo.svg` 的

跟踪 [Vite 5.4.3 的 importAnalysis.ts](https://github.com/vitejs/vite/blob/v5.4.3/packages/vite/src/node/plugins/importAnalysis.ts)。先给出一个请求者 `/reader/main.jsx`，沿转换后的 import 看插件如何区分三种输入。

| 源代码想要什么 | 开发服务器要解决什么 | 在记录中查什么 |
| --- | --- | --- |
| `react/jsx-dev-runtime` 的导出 | 根据包入口解析，必要时优化依赖，再形成可请求的 ESM 地址 | `dev.dependencyPrebundling.optimizedUrl` 与 `respondsWithEsm` |
| `import logo from './logo.svg'` 的 URL 值 | 导入方期待能导出字符串的 JS 模块，需要区分直接请求图片的场景 | `dev.moduleMarkers` 中的 `/reader/logo.svg?import` |
| `import './style.css'` 的样式副作用 | 以 JS 响应驱动开发样式注入和替换 | `dev.cssUsesUpdateStyle = true` |

读源码时保留“导入方”和“原始 specifier”两个输入。解析器先得到模块 ID，再根据依赖优化、文件位置和资源类型转成浏览器 URL。插件可在这一过程中添加 query、版本信息和公开前缀，并记录谁依赖谁。虚拟模块 ID 和浏览器地址不必有一一对应的磁盘文件。

模板与 JSX 也经过转换。Vue 插件解析 SFC 的 descriptor，将脚本绑定、模板渲染和样式组装为组件模块。一个块可以内联，也可以变成带 query 的虚拟请求。React 插件可能引入 JSX runtime 和开发刷新逻辑。判断编译结果要读响应体，不能通过文件扩展名推算请求数。

### 为什么改了 workspace 源码，网络响应还是旧的

Vite 5 的开发依赖优化可以把 CommonJS 或 UMD 依赖转换成 ESM，也可以合并库中的大量小模块。版本化的优化地址与浏览器缓存又会影响下次请求。依赖优化不能替一个独立部署的插件选择共享哪些框架实例。

按以下顺序取证，前一步能解释差异时先停下来。

1. 看实际导入方解析到了哪个包和入口。若入口是 `lib/index.esm.js`，只改 `src` 尚未改变构建器的输入。
2. 比对该入口中的一个可辨认符号和 Network 响应。看是否经过优化依赖、别名或链接包的其他出口。
3. 核对锁文件、补丁、相关配置和环境是否影响优化缓存，再检查浏览器请求的版本 query。参考[固定版依赖预构建说明](https://github.com/vitejs/vite/blob/v5.4.3/docs/guide/dep-pre-bundling.md)。
4. 如果两个独立包都嵌入 React，继续查各自 renderer 与组件的[模块身份](react.md#identity)。一个开发服务中的去重无法跨越两次独立构建。

<a id="hmr"></a>

## 直接取出开发 JS，漏掉了哪一步

在[本地记录](../../evidence/toolchain-inspection.json)中对比 `dev.html` 和 `dev.moduleMarkers`。开发 HTML 里有三项互相配合的内容。

- Refresh 初始化脚本从 `/reader/@react-refresh` 导入 runtime，安装全局 hook 并设置 `__vite_plugin_react_preamble_installed__`。
- `/reader/@vite/client` 负责开发客户端和更新通道。
- `/reader/main.jsx` 的转换结果引用了刷新逻辑与 `import.meta.hot`。

如果宿主只取最后一项，JS 可以返回 200，但执行时找不到预期的初始化标记。先确认宿主是否使用经过转换的 HTML，再查 WebSocket 连接的协议、路径和反向代理。上述记录证明取到了转换后的响应，没有验证 HMR 消息送达。

[plugin-react 4.3.1 的 fast-refresh.ts](https://github.com/vitejs/vite-plugin-react/blob/plugin-react%404.3.1/packages/plugin-react/src/fast-refresh.ts) 涵盖初始化、注册与边界处理。模块变化时，服务端沿依赖关系寻找接收更新的位置。客户端取得新模块，由接收者处理引用替换。无法接收时可以继续向上传播或整页重载。

`import.meta.hot.dispose` 处理一次模块替换前的副作用，`hot.data` 可以在热更新间保留数据。想知道用户关闭插件后连接是否释放，仍须跟踪生产入口的卸载路径。参见 [HMR API](https://github.com/vitejs/vite/blob/v5.4.3/docs/guide/api-hmr.md) 和 [Vue 的 rerender 与 reload](vue.md#lifetime)。

<a id="build"></a>

## 一条动态导入如何变成两种文件

构建器面对的第一个问题是可达性。假设 HTML 入口中只有一个无人使用的 `getLazy = () => import('./lazy.js')`，该函数也没有需要保留的副作用。Rollup 可能连这条异步边一起移除。若它是需要保留公开导出的库入口，结果又可能不同。排查要看入口类型、导出保留规则和真实消费者。

[工具链样本](../../scripts/inspect-toolchain.mjs) 让按钮点击真正调用动态导入。核对报告中三处互相独立的信息。

1. `production.files` 里入口 chunk 的 `dynamicImports` 指向 `assets/lazy-B-ajjTsG.js`，说明输出中存在异步边。
2. `production.manifest["lazy.js"].css` 指向 `assets/lazy-MnbQ15sN.css`，说明该边还关联样式。
3. `production.lazyCall` 出现 `__vitePreload(() => import(...), __vite__mapDeps([0,1]))`。这里的索引指向助手的依赖表，不能用作章号或业务 ID。

### 预加载助手究竟等什么

在 [importAnalysisBuild.ts](https://github.com/vitejs/vite/blob/v5.4.3/packages/vite/src/node/plugins/importAnalysisBuild.ts) 分两次读。构建期看 `buildImportAnalysisPlugin` 怎样把依赖映射插回输出。浏览器运行时看 `preload` 怎样处理每个 URL。

```text
动态依赖列表
  → 转成公开 URL，跳过已登记或满足条件的已有链接
  → 将地址记入 seen，准备 link
      JS   → modulepreload，提前取得模块
      CSS  → stylesheet，为 load / error 建立 Promise
  → 等待依赖处理结果
      成功 → 调用原动态导入函数，等待模块求值
      失败 → 触发 vite:preloadError，默认继续向调用处传播异常
```

这条路径能解释三个容易混淆的状态。

- 请求返回 JS 字节后，模块仍可能没有完成链接或执行。
- CSS 失败后，记录尝试过的 URL 仍可能留在 `seen`。同页重试可以跳过失败的样式，因而出现“标题更新，绿色竖线消失”。
- 若监听器对可取消的 `vite:preloadError` 调用 `preventDefault()`，默认抛错路径会改变。调用者仍需要有效的模块结果。例如直接从缺失结果解构 `chapter` 可能产生另一处异常。

以上以本次生成的 helper 为限。插件配置不拆分 CSS、禁用预加载或改用其他构建器时，都应从最终代码重新判断等待条件。

<a id="url"></a>

## 用同一张地址表检查嵌入和独立访问

宿主文档在 `https://node.example.test/books/42`，没有额外的 `<base>`。JS 和外部 CSS 文件都在 `https://cdn.example.test/v7/assets/`。

| 引用位置 | 表达式 | 最终目标 |
| --- | --- | --- |
| 宿主插入的标签 | `src="/logo.svg"` | `https://node.example.test/logo.svg` |
| CDN 模块中的相对导入 | `import('./next.js')` | `https://cdn.example.test/v7/assets/next.js` |
| 同一模块内的资源 | `new URL('./x.png', import.meta.url)` | 未被另行转换时为 `https://cdn.example.test/v7/assets/x.png` |
| CDN 外部 CSS | `url('../fonts/a.woff2')` | `https://cdn.example.test/v7/fonts/a.woff2` |
| 助手插入的链接 | `href="/reader/a.css"` | `https://node.example.test/reader/a.css` |

构建 `base` 决定可静态分析的公开引用怎么写。运行时的 `fetch('/api/chapter')`、业务路由的 basename 和开发 WebSocket 地址各有自己的规则。统一给所有前导斜线追加 CDN 前缀，可能连业务 API 一起改错。对照 [Vite 5 的资源处理](https://github.com/vitejs/vite/blob/v5.4.3/docs/guide/assets.md)。

**换一种加载方式会发生什么？** 把模块文本传给 `new Function`，静态 import 在函数体语法中无法解析。改成 blob 模块虽能得到模块 URL，但原文件的相对基址、`import.meta.url` 和调试映射都要重新核对。手写的 `fetch` 回调也无法自动观察浏览器发起的字体、模块和 Worker 请求。

若产物中看到 chunk ID、factory 表和动态插入的经典脚本，转查 [Webpack 与 Federation](webpack.md)。此时需沿运行时代码计算 chunk URL，再检查模块登记。

<a id="release"></a>

## 首屏没问题，只有旧标签页出错

取一个版本切换的反例。旧标签页的入口仍然引用 `chapter-v7.js`。新发布只保留 `chapter-v8.js`，用户第二天才翻页。这次 404 与新入口是否可用可以同时成立。

1. 把旧标签页中实际执行的入口 URL、请求失败的 chunk 和关联样式并排记录，核对它们属于哪一版。
2. 若使用 manifest，从 entry 开始跟踪 `imports`，汇总首屏需要的 CSS。再沿 `dynamicImports` 确认每个用户动作可达的文件。注意清单中的模块键与输出文件名可能不同。
3. 发布时让新入口可见前先保证其依赖可取，保留仍被旧入口引用的散列文件。回退时用同样方法检查旧入口的依赖。清单本身不提供应用卸载或状态迁移协议。

[PC 配置](../../../packages/pc-ui/vite.config.ts) 与 [移动配置](../../../packages/mobile-ui/vite.config.ts) 都使用 `/v0.5` 相关前缀。移动配置还显式选择 legacy 输出。实际站点须核对最终 HTML 和脚本分支，不能把阅读器的现代 ESM 输出假定为两端的发布产物。

<details>
<summary>迁移练习 · 清单完整，用户第一次翻页仍然报 404，接下来查哪一层？</summary>

先检查失败请求的完整 URL 和响应来源。若它指向宿主域名而发布目录在 CDN，沿生成该 URL 的助手和文档基址排查。若地址正确，核对实际发布目录、入口版本和缓存。若 HTTP 状态为 200，再检查 MIME、返回体和模块求值错误。清单只能描述构建时的关联，不能保证用户收到的内容。

</details>

[版本和源码依据](../../research/vite-evidence.md) · [回到请求图](../03.md)
