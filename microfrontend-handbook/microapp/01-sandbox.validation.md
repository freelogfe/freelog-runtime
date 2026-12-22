# 01 同一份子应用切换 MicroApp 沙盒 · 17 组对照

[专题目录](README.md) · [沿源码解释](01-sandbox.md) · [手册原有的双实例实验台](../labs/README.md)

**本轮要辨认机制。** 复用仓库原始引擎，子应用只放一个 div、一条 CSS 规则与一份经典脚本或 ES 模块。这样能排除组件库、构建转换、旧 SDK 和登录状态的干扰。

## 1. 使用的究竟是哪份引擎

1. 按[仓库记录](../sources.json)取得[上游固定提交](https://github.com/jd-opensource/micro-app/tree/1d3802735266cd14958601609a51ef2d23b1e915)。逐项比较本地 `src` 的 41 个 TypeScript 文件和随包的 `docs/zh-cn/sandbox.md`，统一 CRLF 后有 7 个源码文件存在文本差异，沙盒说明相同。
2. 对照 [lib/index.esm.js.map](../../packages/micro-app2/lib/index.esm.js.map)，其中 39 份内嵌源码与本地对应文件一致。实验直接读取[本地 ESM 构建](../../packages/micro-app2/lib/index.esm.js)，没有重新构建或用 npm 新版替代。构建 SHA-256 为 `e2fbbef4c38ac26a4839f9fea0f0a03832dda81e7f6b73282e851282e72f1a36`。
3. 在 Windows、Node.js 22.18.0、Chrome 159.0.8154.110 与 Edge 139.0.3405.102 上运行。两个浏览器使用同一引擎家族，每个场景换一份顶层文档。服务器只监听本机，iframeSrc 为同源空文档。宿主为 bundler 构建提供 production 环境变量。

| 本地与上游的差异 | 对本次判断的影响 |
| --- | --- |
| [libs/utils.ts](../../packages/micro-app2/src/libs/utils.ts) | 特定文件域下的资源路径拼接。本轮回环 URL 不命中该分支 |
| [with/index.ts](../../packages/micro-app2/src/sandbox/with/index.ts)、[iframe/index.ts](../../packages/micro-app2/src/sandbox/iframe/index.ts)、[router/index.ts](../../packages/micro-app2/src/sandbox/router/index.ts) | 初始化或重置路由时处理文件域。with 使用 fileHost 截断，另外两处还涉及 HOST_END。线上资源路径需要另行验证 |
| [router/location.ts](../../packages/micro-app2/src/sandbox/router/location.ts)、[scoped_css.ts](../../packages/micro-app2/src/sandbox/scoped_css.ts)、[source/patch.ts](../../packages/micro-app2/src/source/patch.ts) | 比较到的差异为注释或空行 |

本轮只对本地构建做了浏览器实验。上游对照是源码比较。下面 17 个场景各跑两次，共 34 次，包含刻意保留的三种异常路径。检查程序将预期异常与正常挂载分别断言。

## 2. 先看全部场景

| 编号 | 实验名 | 相同结果出现在两个浏览器 |
| --- | --- | --- |
| 01 | with-classic | 新全局键留在应用，宿主配置的嵌套值改变，Array 与宿主相同 |
| 02 | iframe-classic | 新全局键留在应用，普通全局读取未取得宿主配置，Array 与宿主不同 |
| 03 | off-classic | 新键写入宿主，函数内 var 没有挂到 window，销毁后计时器和事件仍响应 |
| 04 | off-inline | 与 03 相比，经典脚本顶层 var 出现在宿主 window |
| 05 | with-inline | 仍有函数包装，var 没有成为 window 属性 |
| 06 | with-noscoping | JS 新键仍隔开，子样式已能命中宿主 |
| 07 | with-shadow | 子脚本查询抛出 Illegal invocation，1600 ms 内未收到挂载结果 |
| 08 | iframe-shadow | 同一查询抛错，renderApp 却返回 true，后续业务语句没有执行 |
| 09 | with-keep | 隐藏时自定义事件无响应，计时器继续，再显示只收到一次事件 |
| 10 | iframe-keep | 与 09 的现象一致，隐藏时 iframe 仍存在 |
| 11 | with-module | 带静态 import 的外部模块进入普通函数编译，出现语法错误，1600 ms 内未收到挂载结果 |
| 12 | iframe-module | 原生模块执行，依赖导入成功，模块顶层 this 为 undefined，Array 与宿主不同 |
| 13 | off-module | 原生模块执行，依赖导入成功，模块顶层 this 为 undefined，Array 与宿主相同 |
| 14 | with-shadowcontrol | 与 07 仅差一次业务查询，挂载成功且后续事件可用 |
| 15 | iframe-shadowcontrol | 与 08 仅差一次业务查询，挂载成功且后续事件可用 |
| 16 | with-pair | iframe 同伴先启动，销毁 with 后公共补丁仍在，最后销毁同伴才恢复 |
| 17 | iframe-pair | with 同伴先启动，销毁 iframe 后公共补丁仍在，最后销毁同伴才恢复 |

## 3. 两个最容易得到错误结论的实验

### 3.1 用哪一个方法判断 DOM 位置

在宿主加载微应用前保存原生方法，从实际容器取出可见的 `.target`。以下代码分两次执行，第二段的 child 是宿主从对应业务容器里取得的对象。

```js
const nativeRoot = Node.prototype.getRootNode
const owner = Object.getOwnPropertyDescriptor(Node.prototype, 'ownerDocument').get
const contains = Node.prototype.contains

// 子应用完成挂载后
child.getRootNode({ composed: true }) === document
nativeRoot.call(child, { composed: true }) === document
owner.call(child) === document
contains.call(container, child)
contains.call(frame.contentDocument, child)
```

| 读取方式 | with | iframe |
| --- | --- | --- |
| 通过节点当前的 getRootNode 得到宿主文档 | 是 | 否 |
| 通过预先保存的原生 getRootNode 得到宿主文档 | 是 | 是 |
| 通过原生 ownerDocument getter 得到宿主文档 | 是 | 是 |
| 业务容器实际包含节点 | 是 | 是 |
| 隐藏执行文档实际包含节点 | 无此文档 | 否 |

第一版探针还用了 `frame.contentDocument.documentElement.contains(child)`，结果为真。翻到 [iframe/document.ts](../../packages/micro-app2/src/sandbox/iframe/document.ts)，发现 documentElement 的读取已经映射到宿主。再看 [iframe/element.ts](../../packages/micro-app2/src/sandbox/iframe/element.ts) 的 getRootNode，它返回 microDocument。改为直接拿两份 Document 做原生查询后，矛盾消失。实验测量也要避开正被研究的代理层。

### 3.2 为什么 ShadowRoot 有节点，业务查询却抛错

宿主检查 `el.shadowRoot.querySelector('.target')` 时能找到目标。子应用打开 `shadowDOM` 后执行下面的普通代码。

```js
const found = !!document.querySelector('.target')
window.addEventListener('lab-event', onEvent)
```

1. [global_env.ts](../../packages/micro-app2/src/libs/global_env.ts) 缓存的是 `Element.prototype.querySelector`。
2. [micro_app_element.ts](../../packages/micro-app2/src/micro_app_element.ts) 把 `this.shadowRoot ?? this` 交给应用。
3. [CreateApp.querySelector](../../packages/micro-app2/src/create_app.ts) 使用 `rawElementQuerySelector.call(this.container, selectors)`。此时接收者是 [ShadowRoot](https://developer.mozilla.org/en-US/docs/Web/API/ShadowRoot)，继承 DocumentFragment，不满足 Element 方法要求的接收者类型。
4. 单独用同一个 Element 方法对 ShadowRoot 调用，两个浏览器均抛 TypeError。服务端只将脚本里的那次查询替换成固定值，URL、容器、样式、其余脚本和引擎不变，两种模式下监听都能登记。

这解释了本次报错。08 还揭示了第二个问题，框架报告 mounted 和应用初始化成功可以分离。应增加实际业务就绪断言，例如能否完成一次事件交互。修复前还要分别核实 querySelectorAll、动态插入和卸载路径。本次未修改引擎。

## 4. 一个窗口消失之后，哪些状态还在

| 观察面 | with | iframe | 关闭沙盒 |
| --- | --- | --- | --- |
| 读取宿主事先写入的同源 localStorage 键 | 能 | 能 | 能 |
| 子入口 `/child/` 主动请求 `./me.txt` | /child/me.txt | /child/me.txt | /me.txt |
| 子规则命中宿主同名元素，默认选项 | 否 | 否 | 是 |
| 宿主规则命中业务元素，默认选项 | 是 | 是 | 是 |
| 调用 destroy 后 145 ms 窗口内计时器继续增加 | 否 | 否 | 是 |
| 销毁后向宿主发送一次 lab-event，回调次数 | 0 | 0 | 1 |
| 销毁后再完成宿主持有的 Promise，已登记的回调次数 | 1 | 1 | 1 |

样式实验使用上下边框宽度两条独立规则，避免把继承误当作选择器命中。计时器间隔 20 ms，隐藏、恢复和销毁后分别采样。最后一行特意使用宿主创建并仍然持有的 Promise，子脚本在销毁前注册回调，宿主在销毁完成后放行。它不能证明 iframe 里任意异步任务都会继续，也不能证明浏览器发生内存泄漏。

在双实例组中，分别比较启动前与运行期间的 `Node.prototype.appendChild`、`history.pushState` 函数身份。两个实例并存时均改变，剩一实例时仍改变，最后一个退出后均恢复。该观测只覆盖这两个方法。

模块对照中，with 的框架 fetch 记录了入口 HTML 和 module.js。iframe 与关闭沙盒两组只记录了入口 HTML，依赖模块实际导出的标记仍在业务脚本中读到。不能把框架 fetch 钩子日志当作浏览器全部资源请求清单。

## 5. 如何复核

本轮独立实验包 `microapp-sandbox-lab.zip` 包含运行脚本、宿主、两份子脚本、两份浏览器记录与断言。解压后在目录中执行以下命令。第一条只核对记录，后两条重新采集并验证。请在实验副本中重采，同一浏览器主版本会写回对应文件。

```powershell
node check.mjs
node run.mjs D:\appinside\freelog-runtime
node check.mjs chrome-159.json
```

最后一个文件名按实际输出修改。浏览器路径可用 `HANDBOOK_BROWSER` 指定。实验从参数所指仓库读取引擎，使用临时用户目录，未安装依赖。仓库内已有的[双实例实验](../labs/README.md)也能单独观察构造器和同名根节点。完整 Vue 与 React、路由、真实登录、平台授权及非 Chromium 内核不在本轮实验范围内。
