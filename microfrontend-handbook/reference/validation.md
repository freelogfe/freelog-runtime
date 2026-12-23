# 手册验证记录与复跑说明

[手册首页](../README.md)　·　[资料目录](README.md)　·　[历史结果](../history/VALIDATION.md)

主课拆分时复核了 Markdown、导航、图表、来源摘要和离线教学示例。主课中的平台行为沿用原实验报告。之后的框架专题另有独立采集记录。

| 框架专题 | 单独复核的范围 |
| --- | --- |
| [MicroApp 两套沙盒](../microapp/01-sandbox.validation.md) | 17 组对照，覆盖全局写入、DOM、CSS 与回调 |
| [MicroApp 同名换版](../microapp/04-browser-lab.md) | 25 个场景分别跑 with 和 iframe，定位缓存与迟到脚本 |
| [MicroApp 与 qiankun 3.1.0](../framework-comparison/03-browser-lab.md) | Chrome 159 与 Edge 139 各 14 个场景，核对 494 项观测，包含已复现的清理问题 |
| [JavaScript 沙盒与模块图](../framework-comparison/05-js-lab.md) | Chrome 159 与 Edge 139 各 33 个场景，718 项断言。区分沙盒包、整链装载、主题片段与只读源码 |
| [DOM、CSS 与副作用](../framework-comparison/07-dom-css-lab.md) | Chrome 159 与 Edge 139 各 75 个场景，1,538 项断言。覆盖动态节点、作用域、弹层命中、样式复挂与 React 文档监听 |
| [事件、观察器与异步归属](../framework-comparison/09-event-lab.md) | Chrome 159 与 Edge 139 各 108 个场景，2,356 项断言。包含真实 React、Vue 运行库、小说与评论插件片段、三轮退出和调试接口登记核对 |
| [异步执行与资源所有权](../framework-comparison/11-async-lab.md) | Chrome 159 与 Edge 139 各 63 个场景，1,754 项断言。覆盖原生调度、Zone.js 0.15.1、跨 Realm Promise、同代终止、签约桥接和 Markdown 更新 |
| [qiankun 沙盒原理实验](../qiankun-v3/README.md) | Chrome 159 与 Edge 139 复核经典脚本双应用、标准沙盒直调、代理描述符、7 组播放器、模块语法反例及共享文档实验。各篇分开标明原生模型与框架读数 |
| [MicroApp 原理与三路沙盒对照](../framework-comparison/13-sandbox-lab.md) | Chrome 159、Edge 139 各 33 项双插件场景，共 1,758 项读数断言，含一项预期静态导入失败。with、iframe、生命周期各章实验另计 |
| [主题路由与插件历史](../framework-comparison/15-routing-lab.md) | Chrome 159 与 Edge 139 各 71 项主场景、340 次稳定采样，合计 3,110 项断言。MicroApp 的 22 + 2 项和 qiankun 的 5 项分章验证另计 |
| [虚拟 History、Location 与导航守卫](../framework-comparison/17-virtual-history-lab.md) | Chrome 159 与 Edge 139 各 74 项主场景、529 个快照，合计 13,158 条断言。每个浏览器另测 MicroApp 23 项、qiankun 12 项和无沙盒守卫 14 项。 |
| [原生 ESM、全局引用和片段导航](../framework-comparison/19-native-esm-lab.md) | Chrome 159 与 Edge 139 各 60 组主实验、377 个快照，两份共 20,534 条断言。MicroApp 28 组和 qiankun 15 组按浏览器另计。 |
| [原生导航、表单和连续返回](../framework-comparison/21-native-navigation-lab.md) | Chrome 159 与 Edge 139 各 156 组主实验、523 个快照、5,083 条断言，另各有提交前重定向 22 组、 MicroApp 95 组与 qiankun 37 组。合计 620 组、17,556 条检查。桌面输入和历史遍历未覆盖 iPhone 侧滑。 |
| [提交前等待、守卫和并发回滚](../framework-comparison/23-precommit-lab.md) | Chrome 159 与 Edge 139 各 80 组主实验、39 组 MicroApp、18 组 qiankun。Chrome 159 与 Chromium 145 各 15 组帧实验。共 304 组、8,957 条检查。帧采样未覆盖物理显示。 |
| [沙盒原理与实际 Vite 交付物](../framework-comparison/12-vite-lab.md) | Chrome 159 和 Edge 139 各 17 组受控插件，每份记录 174 项检查。各有 11 组双挂载、3 组缺少 mount、3 组静态导入语法失败。热更新覆盖一个自接收 JS 模块。另用原始 Vue 分享包各跑 4 组、13 项检查。 |
| [qiankun ESM 与 Vue 阅读器](../qiankun-v3/05-build/07-integration.md) | Chrome 159 与 Edge 139 各 9 个双实例页面，每份 287 项检查。另运行正文 with、手写加载器和两次错误改动。受控同源项目，保留预期的循环读取错误。 |

既有实验记录日期为 2026-12-15，业务代码基线为 `dev` 的 `0447fdff`。复用本地 Node 22.18、Chrome 158、仓库 PC 包与 docs-new 已安装的依赖。下面的实验均独立于生产部署，不要求登录。

## 1. 哪份证据能回答哪个问题

| 证据 | 本次范围 | 无法直接推出的结论 |
| --- | --- | --- |
| [课程检查](../scripts/verify.mjs) · [导航规则](../scripts/course-check.mjs) | 23 课连续、链接与锚点、围栏、折叠、41 个内核源码入口、两段正文输出和 125 份来源 | 所有技术判断都正确 |
| [图表检查](../scripts/check-diagrams.mjs) | 解析当前手册中全部 Mermaid 图的语法 | 所有 Markdown 阅读器的排版都一致 |
| [手写协议](../foundations-lab/runtime.test.mjs) · [迟到结果](../examples/pending-result.test.mjs) · [地址规则](../examples/reader-location.test.mjs) | 连同导航、Markdown 校验与 HTTP 服务共 26 项测试。包含实例身份、并发、清理、旧请求与简化 URL 约定 | 运行时已启用新路由 |
| [工具链](../evidence/toolchain-inspection.json) · [Vue 正文](../evidence/vue-examples.json) | 7 项工具链和 3 项编译、响应式、jsdom 断言 | 生产 HMR 或完整浏览器兼容性 |
| [基础浏览器](../evidence/foundations-browser.json) · [页面截图](../evidence/foundations-desktop.png) | 8 项，原生模块、多根、作用域、Teleport、Portal、原生历史与两个视图、窄屏 | 已运行 Vue Router 和 React Router 包。这里手写通知，旧版路由示例只作静态对照 |
| [双栏阅读器](../reader-lab/results.json) | 5 组，独立 Vue、手写 Vue/React 适配、MicroApp iframe、异步 CSS 故障 | 同源教学插件具备平台权限或跨域交付能力 |
| [引擎实验](../evidence/browser-smoke.json) · [页面截图](../evidence/lab-desktop.png) | 7 项，经典脚本、消息合并、隐藏与重挂、iframe、窄屏 | 原生 ESM 的每一条请求都经过文本加载器 |
| [导航回放](../evidence/routing.json) | 7 组，search 双实例及两种原生模式各三种 state | 服务器支持深链刷新或真实主题已采用 native |
| [Freelog 隔离检查](../scripts/check-freelog.mjs) | 5 项。TypeScript 编译本地源码，模拟外部依赖，提取 PC、移动端 loginFinished 验证分流 | 已连接用户站点、微信、签约 UI 或真实文件服务 |

## 2. 在仓库根目录复跑

下列命令用于复跑各项检查。部分测试会创建临时文件，只读核查文稿时使用前两条即可。`check-freelog.mjs` 的断言记录当前实现，包括第 19–22 课探讨的风险。若将来修复这些行为，先复核预期，再改断言。

```powershell
node microfrontend-handbook/scripts/verify.mjs
node microfrontend-handbook/scripts/check-diagrams.mjs
node --test microfrontend-handbook/examples/pending-result.test.mjs microfrontend-handbook/examples/reader-location.test.mjs microfrontend-handbook/labs/server.test.mjs microfrontend-handbook/scripts/markdown-check.test.mjs microfrontend-handbook/scripts/course-check.test.mjs microfrontend-handbook/foundations-lab/runtime.test.mjs
node microfrontend-handbook/scripts/check-freelog.mjs
node microfrontend-handbook/scripts/check-routing.mjs --check
```

以下命令会更新对应的本地报告或截图。浏览器脚本会启动临时服务和独立配置目录。如需指定可执行文件，设置 `HANDBOOK_BROWSER`。实验不依赖当前浏览器登录态。

```powershell
node microfrontend-handbook/scripts/inspect-toolchain.mjs
node microfrontend-handbook/scripts/check-vue-examples.mjs
node microfrontend-handbook/scripts/check-foundations-browser.mjs
node microfrontend-handbook/reader-lab/check.mjs
node microfrontend-handbook/scripts/check-lab-browser.mjs
node microfrontend-handbook/scripts/check-routing.mjs
```

另见[第 23 课](../freelog/23.md)的实际源码对照。按教学约定，原函数 8 个样例中 2 项失败，候选函数通过 8 项。候选修改只在内存中运行。手册没有重建 micro-app2，也没有运行 PC、移动生产构建或向节点发布。

## 3. 本次如何处理来源差异

旧记录的基线为 `4945c01f`。保留了[旧来源清单](../history/sources-2026-11-09.json)、[旧工具链清单](../history/technical-sources-2026-11-09.json)及[旧实验报告](../history/VALIDATION.md)。旧清单中的相对路径仍按当时的手册根目录解释。

| 旧校验报告的差异 | 核对方法与处理 |
| --- | --- |
| 8 个文件有内容变化 | 对照 Git 版本。API urls 新增统一登录地址，bridge/eventOn 调整回到页面时的检查，bridge/index 增加入口参数，core/index 增加登录窗口导出，freelogApp 与类型加入注册，两个 App 调整回调与跳转。见[登录课](../freelog/22.md)及隔离检查 |
| 路由 index.ts、location.ts 两处换行 | 统一为 LF 后匹配原摘要，Git 基线间没有内容改动。当前两份清单使用 UTF-8 文本，计算 SHA-256 前将 CRLF 统一为 LF |
| lib/index.esm.js 一处产物摘要 | Git 基线间没有内容改动，当前产物与历史浏览器所用摘要不同，无法仅凭仓库追溯那次构建。重新实测本地引擎，保留新旧两份报告 |

[当前来源](../sources.json)与[工具链来源](../technical-sources.json)共 112 + 13 项。源码清单补充了旧索引缺少的文件、路由示例、登录和前端库调用链。文本摘要用于发现内容改动。下载到浏览器的原始引擎字节由各次实验另计摘要，检查 `engineSha256`。本次三个使用引擎的实验记录一致，不能由此推断源码与产物已经做过可复现构建对照。
