# qiankun 3 从微前端架构到沙盒实现

左栏读到第 7 页，右栏读到第 42 页。左栏翻了一页，右栏数字没动，点开右栏批注却显示第 8 页。哪里串了？

要找出原因，先分清按钮显示的值、函数读的变量和模块保存的状态。这本教程沿着同一对阅读器，先解释浏览器如何产生这些现象，再自己改掉出错的那一步。到第六篇再把预测交给真实的 qiankun，第七篇查明实现为什么会给出这样的结果。

**[从第一章开始](01-architecture/01-micro-frontends.md)**　·　[检查沙盒应该管什么](02-isolation/01-contract.md)　·　[运行双栏实验](05-build/01-registry.md)　·　[直接看 qiankun 架构](06-qiankun/01-architecture.md)　·　[用三个故障练习维护](07-source/11-effects-and-review.md)

**动手使用 qiankun 3.1.0**　[六组 API 实验和中文注释索引](../../experiments/qiankun-freelog/API.md)覆盖 17 个运行时导出。先用 React 和 Vue 对照更新、重挂和销毁，再观察路由调度、ESM 模块、超时与旧预取接口。

**路由隔离实验**　[从 React Router 污染主题地址推导出实例级 History 和 Location](../framework-comparison/27-qiankun-router-isolation.md)，包括 Vue Router 导航守卫的回滚过程和九层嵌套测试。

**原生导航实验**　[为什么浏览器点击链接能绕过沙盒，如何接管表单和插件刷新](../framework-comparison/28-qiankun-native-navigation.md)。

**DOM 与事件实验**　[从 ownerDocument 推导动态节点归属，用 Portal 和 Teleport 验证浮层、事件分发与销毁](../framework-comparison/29-qiankun-dom-ownership.md)。

## 第一次读这本书

起点是能看懂 HTML、CSS 和普通 JavaScript，能在浏览器开发者工具里查看元素、网络和控制台。不要求提前掌握 Proxy、模块图、Vue 或 React 内部实现。首次阅读按 A 到 G 的顺序，每章末尾有一道可以核对结果的任务。遇到陌生概念，点小节下的“先修”回到第一次完整推导的地方。

| 先问什么 | 用什么方式回答 |
| --- | --- |
| A　哪些工作原来由浏览器负责 | 从独立发布和整页导航推导应用、实例、挂载与容器 |
| B　说“已经隔离”需要哪些证据 | 分开验证 JS、DOM、CSS、长寿命资源和平台能力 |
| C　为什么程序会这样运行 | 沿名字查找、模块链接、解析、节点、事件和层叠逐步手算 |
| D　改变哪一步能消除干扰 | 比较工厂、代理、模块改写、样式作用域、独立文档与 Worker |
| E　这些机制合在一起能工作吗 | 自己装配内核，运行源码模块、Classic、ESM 与真实组件实验 |
| F　qiankun 选择了什么，代价在哪里 | 从公开调用、配置、时序和反例核对设计 |
| G　明天遇到故障从哪里改 | 回到具体的源码、条件和错误分支，设计修复和回归 |

### 贯穿案例

H 是宿主，A、B 是两个独立的阅读位置。典型测试初值按 H、A、B 的次序为 90、7、42。A 翻一页后应当是 90、8、42。若某章刻意构造共用状态、同名样式或迟到回调，会同时写出不同的结果。先遮住答案，把真实读写位置画出来，再运行程序。

```text
H　书架与公开地址
├─ A　正文 → 翻页 → 动态导入批注 → 打开弹层
└─ B　正文 → 独立返回 → 切换版本 → 卸载重挂
                  ↓
        账号切换、旧请求返回、容器重新分配
```

三种证据要分开读。C 篇用浏览器原生实验，D、E 篇给出有意缩小范围的教学实现，F、G 篇核对 qiankun。观察到一个版本上的行为，不等于所有版本都作出了相同的公开承诺。避免把合作应用间的隔离当成运行不可信代码的安全证明。

## 按问题找章节

### 为什么会有 with 和 ESM 两条路

先比较[普通脚本与模块的语法目标](03-browser/05-module-records.md#c5-1)。同一条 `window.page`，前半段 window 是怎么找到的？再看[名字查找](03-browser/02-bindings.md#c2-3)与[对象操作](03-browser/03-object-operations.md#c3-2)。with 能让对象参与普通脚本的名字查找，原生模块有自己的语法与绑定规则。后者要分别处理**名字指向谁**和**哪几个文件共享一份状态**。

[普通脚本执行器](04-techniques/02-global-sandbox.md) → [模块的名字](04-techniques/03-esm-bindings.md) → [模块的地址图](04-techniques/04-esm-linker.md) → [手写两条执行路径](05-build/04-script-runners.md) → [真实 Classic](06-qiankun/04-classic.md) 与 [真实 ESM](06-qiankun/05-esm.md) → [绑定、重写和发布](07-source/07-esm-rewrite.md)

### 限定了查询，菜单为什么仍然跑到别处

[节点归属要求](02-isolation/03-dom-surface.md) → [树与文档](03-browser/08-dom-tree.md) → [事件传播](03-browser/09-events-and-focus.md) → [Vue 和 React 弹层](03-browser/13-vue-react.md) → [文档视图](04-techniques/05-document-views.md) → [浮层根](04-techniques/06-events-and-overlays.md) → [实际覆盖](06-qiankun/06-dom.md) → [插入补丁](07-source/09-dom-patches.md)

### style 已经在应用里面，为什么另一个按钮变色

[样式影响方向](02-isolation/04-css-surface.md) → [选择器和层叠](03-browser/10-css-cascade.md) → [CSSOM 与布局](03-browser/11-css-layout-and-runtime.md) → [规则范围](04-techniques/07-css-boundaries.md) → [动态写入](04-techniques/08-style-pipeline.md) → [双栏验证](05-build/05-dom-and-css.md) → [选项和限制](06-qiankun/07-css.md) → [真实转换与重挂](07-source/10-style-patches.md)

### 打开、返回、取消和卸载为什么会撞在一起

[实例与挂载](01-architecture/03-composition.md) → [时间与资源](02-isolation/05-resources-and-trust.md) → [浏览器导航](03-browser/12-navigation-and-io.md) → [构建器与路由器](03-browser/14-bundlers-and-routers.md) → [私有历史](04-techniques/10-navigation.md) → [调度实验](05-build/02-scheduler.md) → [实际复用](06-qiankun/02-scheduling.md) → [single-spa](07-source/02-single-spa.md) → [容器和运行环境](07-source/03-orchestration.md)

### 谁负责执行入口、回收副作用

[入口契约](01-architecture/02-application-contract.md) → [HTML 解析](03-browser/07-html-and-assets.md) → [加载器实验](05-build/03-entry-loader.md) → [实际装配](06-qiankun/03-html-entry.md) → [游标](07-source/04-html-stream.md) → [资源转换](07-source/05-assets.md)

[任务与微任务](03-browser/04-execution-and-tasks.md#c4-3) → [资源归属方案](04-techniques/09-effects.md) → [会话和挂载](05-build/06-ownership-and-navigation.md) → [框架覆盖表](06-qiankun/08-effects-and-limits.md#f8-4) → [故障定位](07-source/11-effects-and-review.md)

## 完整目录

七篇共 58 章、238 节。每章的链接打开正文。章节末尾可以顺序前进，或回到本页。

### A　微前端架构

一份网页怎样成为宿主可管理的应用？

- [A1　什么是微前端](01-architecture/01-micro-frontends.md)　·　4 节
- [A2　网页怎样变成可以装入和撤下的应用](01-architecture/02-application-contract.md)　·　4 节
- [A3　同时运行多个应用需要哪些运行时模块](01-architecture/03-composition.md)　·　4 节

**读完这一篇**　画出从发现入口到关闭应用的时序图，标出宿主、微应用和框架各自承担的责任。

### B　沙盒的范围与验收标准

说“已隔离”之前，必须规定哪些东西互不影响？

- [B1　怎样才算实现了沙盒](02-isolation/01-contract.md)　·　4 节
- [B2　JavaScript 要隔离哪些状态和访问路径](02-isolation/02-javascript-surface.md)　·　4 节
- [B3　DOM 要隔离哪些节点和操作](02-isolation/03-dom-surface.md)　·　5 节
- [B4　CSS 要隔离哪些规则及其影响](02-isolation/04-css-surface.md)　·　5 节
- [B5　DOM 清空以后还有哪些影响](02-isolation/05-resources-and-trust.md)　·　5 节

**读完这一篇**　列出对象、操作、读写方向、归属与寿命。对照基线，能分别判定 JS、DOM、CSS 三条边界是否成立。

### C　浏览器和前端基础

浏览器按照什么规则执行脚本、寻找节点和决定样式？

- [C1　浏览器给一张网页提供了哪些边界](03-browser/01-browsing-context.md)　·　4 节
- [C2　执行一行 JavaScript 时怎样找到变量](03-browser/02-bindings.md)　·　4 节
- [C3　代理到底能观察到哪些操作](03-browser/03-object-operations.md)　·　4 节
- [C4　代码在何时、哪套环境里运行](03-browser/04-execution-and-tasks.md)　·　4 节
- [C5　ESM 的导入到底绑定到了什么](03-browser/05-module-records.md)　·　5 节
- [C6　模块形成环时，谁先运行](03-browser/06-module-graphs.md)　·　4 节
- [C7　HTML 字节怎样变成可以执行的页面](03-browser/07-html-and-assets.md)　·　4 节
- [C8　创建节点、拥有节点、把节点插入页面有什么区别](03-browser/08-dom-tree.md)　·　4 节
- [C9　监听绑在哪里，弹层为什么收不到事件](03-browser/09-events-and-focus.md)　·　4 节
- [C10　一个按钮最后为什么是这个颜色](03-browser/10-css-cascade.md)　·　4 节
- [C11　样式为什么晚到、错位或在重挂后消失](03-browser/11-css-layout-and-runtime.md)　·　4 节
- [C12　哪些操作由浏览器替页面执行](03-browser/12-navigation-and-io.md)　·　4 节
- [C13　Vue 和 React 如何使用浏览器提供的能力](03-browser/13-vue-react.md)　·　4 节
- [C14　构建器和前端路由器改变了什么](03-browser/14-bundlers-and-routers.md)　·　4 节

**读完这一篇**　不借助框架，逐步预测一段程序的变量、节点、样式和事件结果，解释每一步。

### D　隔离方案及其实现原理

哪些机制能改变上一篇的默认行为？

- [D1　先选执行边界，再决定需要哪些拦截](04-techniques/01-realm-or-cooperation.md)　·　4 节
- [D2　从快照到 with 与 Proxy，怎样改变名字的去向](04-techniques/02-global-sandbox.md)　·　4 节
- [D3　严格模块中怎样提供应用自己的全局视图](04-techniques/03-esm-bindings.md)　·　4 节
- [D4　怎样为每个实例建立一张可执行的模块图](04-techniques/04-esm-linker.md)　·　5 节
- [D5　DOM 沙盒应在查询、创建还是插入时决定归属](04-techniques/05-document-views.md)　·　4 节
- [D6　弹窗跨出应用以后谁管理它](04-techniques/06-events-and-overlays.md)　·　4 节
- [D7　怎样限制 CSS 的影响范围](04-techniques/07-css-boundaries.md)　·　4 节
- [D8　动态 CSS 如何跟随应用一起加载和释放](04-techniques/08-style-pipeline.md)　·　4 节
- [D9　如何约束任务、订阅和长寿命资源](04-techniques/09-effects.md)　·　4 节
- [D10　应用激活与私有历史能否独立实现](04-techniques/10-navigation.md)　·　4 节

**读完这一篇**　为同一个失效场景实现两种以上方案，用同一组测试比较可见性、兼容性和代价。

### E　从零组装微前端内核

这些机制如何在一个可以运行的系统中协作？

- [E1　搭出一个能启动和关闭应用的宿主](05-build/01-registry.md)　·　3 节
- [E2　写出生命周期状态机和调度器](05-build/02-scheduler.md)　·　4 节
- [E3　把独立页面接进内核](05-build/03-entry-loader.md)　·　4 节
- [E4　给同一内核接入两种 JS 执行器](05-build/04-script-runners.md)　·　4 节
- [E5　让真实页面能同时承载两份应用](05-build/05-dom-and-css.md)　·　4 节
- [E6　把路由、通信和资源释放接起来](05-build/06-ownership-and-navigation.md)　·　4 节
- [E7　接入真实 Vue 和 React，检验教学内核](05-build/07-integration.md)　·　4 节

**读完这一篇**　在可控样例中跑通注册、加载、隔离、挂载、失败清理和重挂。接入 Vue 和 React，公开未支持的行为。

### F　qiankun 3 的设计与实现原理

真实框架怎么组合这些技术，在哪些条件下生效？

- [F1　qiankun 把哪些工作交给了谁](06-qiankun/01-architecture.md)　·　4 节
- [F2　同一个入口为什么会复用或重建](06-qiankun/02-scheduling.md)　·　4 节
- [F3　HTML Entry 如何交出应用](06-qiankun/03-html-entry.md)　·　4 节
- [F4　qiankun 如何实现经典脚本沙盒](06-qiankun/04-classic.md)　·　4 节
- [F5　qiankun 如何保留原生模块又分开应用状态](06-qiankun/05-esm.md)　·　5 节
- [F6　qiankun 的文档视图到底改变了什么](06-qiankun/06-dom.md)　·　4 节
- [F7　qiankun 的样式隔离能约束哪些规则](06-qiankun/07-css.md)　·　4 节
- [F8　关闭之后还剩哪些资源和权限](06-qiankun/08-effects-and-limits.md)　·　4 节

**读完这一篇**　不翻源码，先推导实际行为，再从公开入口做对照实验，给第二篇的表回填支持范围。

### G　qiankun 3.1.0 源码验证与维护

真实调用链、数据结构和错误分支能否解释实验？

- [G1　从宿主调用定位框架入口](07-source/01-entrypoints.md)　·　5 节
- [G2　还原 single-spa 的状态机与调度循环](07-source/02-single-spa.md)　·　4 节
- [G3　谁持有运行环境和容器](07-source/03-orchestration.md)　·　4 节
- [G4　流式解析如何保持节点顺序](07-source/04-html-stream.md)　·　4 节
- [G5　一次资源请求如何被复用、改写和释放](07-source/05-assets.md)　·　4 节
- [G6　一次 window 写入经过了哪些真实对象](07-source/06-classic-sandbox.md)　·　4 节
- [G7　一个 Vite 文件如何变成可执行的沙盒模块](07-source/07-esm-rewrite.md)　·　4 节
- [G8　从模块任务到浏览器原生求值](07-source/08-esm-publish.md)　·　4 节
- [G9　节点最终属于谁，补丁什么时候退出](07-source/09-dom-patches.md)　·　4 节
- [G10　一条 CSS 规则从哪里来，到哪里失效](07-source/10-style-patches.md)　·　4 节
- [G11　怎样判断一次沙盒故障应该改在哪里](07-source/11-effects-and-review.md)　·　4 节

**读完这一篇**　独立定位一次故障，给出源码证据、最小复现、拟议修复与回归用例。

## 运行与核对

从仓库根目录运行下列命令。前两行分别做调度测试和浏览器回归，最后一行供手动实验。Node 版本、已安装依赖和可选组件库见 [E7 实验说明](05-build/07-integration.md#e7-1)。浏览器回归使用独立临时配置，只访问本机实验服务。

```powershell
node --test microfrontend-handbook/qiankun-v3/05-build/lab/kernel.test.mjs
node microfrontend-handbook/qiankun-v3/05-build/lab/browser-check.mjs
node microfrontend-handbook/qiankun-v3/05-build/lab/serve.mjs
```

| 实验 | 何处核对 | 没有覆盖什么 |
| --- | --- | --- |
| 七组调度与回收测试 | [测试脚本](05-build/lab/kernel.test.mjs) | 不测浏览器实际绘制 |
| 三种交付形态、组件与 20 轮重开 | [浏览器检查](05-build/lab/browser-check.mjs) 与 [实测记录](05-build/07-integration.md#e7-4) | 不代表任意 Vue、React 项目能免改造运行，不证明没有泄漏 |
| 真实 qiankun 3.1.0 | [脚本](06-qiankun/04-classic.md)、[模块](06-qiankun/05-esm.md)、[节点](06-qiankun/06-dom.md)、[样式](06-qiankun/07-css.md)、[资源](06-qiankun/08-effects-and-limits.md) | 真实框架实验与教学内核分开，F 篇的结果不能从 E 篇脚本推出 |
| 业务登录与授权 | [能力边界](02-isolation/05-resources-and-trust.md#b5-4)、[失效设计](05-build/06-ownership-and-navigation.md#e6-3) | 教学模型未向真实账号发起登录、签约或付费操作 |

## 官方资料与源码位置

本书固定本地 qiankun 3.1.0，提交 `0a4121cda4af4608729dadc83c2c4a879cd4513e`。仓库根下的 `qiankun/` 是独立检出。读源码时，下文路径均从该检出目录开始。换版本优先搜索函数名，再核对行号。官方文章、当前指南、实现和实验各有时间范围。

| 本地 `docs/zh-CN/` 下的文档 | 对应章节 | 核对重点 |
| --- | --- | --- |
| `internals/index.md` | [F1](06-qiankun/01-architecture.md)、[G1](07-source/01-entrypoints.md) | 区分稳定契约、内部实现细节和版本变化。 |
| `internals/runtime-orchestration.md` | [F1](06-qiankun/01-architecture.md)、[F2](06-qiankun/02-scheduling.md)、[F3](06-qiankun/03-html-entry.md)、[G1](07-source/01-entrypoints.md)、[G2](07-source/02-single-spa.md)、[G3](07-source/03-orchestration.md) | 从注册到退出画出调度与装配，核对 start、包依赖和两种执行路径。 |
| `internals/lifecycle-resolution.md` | [F2](06-qiankun/02-scheduling.md)、[F3](06-qiankun/03-html-entry.md)、[G3](07-source/03-orchestration.md)、[G4](07-source/04-html-stream.md) | 导出解析优先级、宿主钩子、生命周期参数与重复挂载。 |
| `internals/streaming-html-entry.md` | [F3](06-qiankun/03-html-entry.md)、[G4](07-source/04-html-stream.md)、[G5](07-source/05-assets.md) | 字节流、虚拟 head、入口脚本、阻塞、预取和结束条件。 |
| `internals/js-sandbox.md` | [F4](06-qiankun/04-classic.md)、[F6](06-qiankun/06-dom.md)、[F8](06-qiankun/08-effects-and-limits.md)、[G6](07-source/06-classic-sandbox.md)、[G9](07-source/09-dom-patches.md)、[G11](07-source/11-effects-and-review.md) | 隔离对象、执行上下文、原生方法转发、共享项、激活与停用。对 DOM 查询范围另做逐项验证。 |
| `internals/esm-sandbox.md` | [F5](06-qiankun/05-esm.md)、[G7](07-source/07-esm-rewrite.md)、[G8](07-source/08-esm-publish.md) | 对照 Classic，核实改写、实例连接、冲突探测、import map、Vite 和缓存。 |
| `internals/style-isolation.md` | [F7](06-qiankun/07-css.md)、[G9](07-source/09-dom-patches.md)、[G10](07-source/10-style-patches.md) | 核对开关、作用域、内联外链、CSSOM、存量改写与适用条件。 |
| `guide/ · tutorial/ · concepts/` | [F1](06-qiankun/01-architecture.md)、[F3](06-qiankun/03-html-entry.md)、[F4](06-qiankun/04-classic.md)、[F5](06-qiankun/05-esm.md)、[F7](06-qiankun/07-css.md) | 固定接入方式、支持条件与 CSP 约束，为实验建立官方基线。 |
| `api/ · errors/` | [F2](06-qiankun/02-scheduling.md)、[F8](06-qiankun/08-effects-and-limits.md)、[G1](07-source/01-entrypoints.md)、[G11](07-source/11-effects-and-review.md) | 反查公共选项与错误的触发条件，保留可复现输入。 |
| `cookbook/ · ecosystem/` | [F1](06-qiankun/01-architecture.md)、[F2](06-qiankun/02-scheduling.md)、[F5](06-qiankun/05-esm.md)、[F8](06-qiankun/08-effects-and-limits.md)、[G1](07-source/01-entrypoints.md) | 核对构建、组件接入、多实例、插件扩展和通信，补齐独立使用与组合使用的差别。 |
| `blog/qiankun-3.0.md · faq/` | [F1](06-qiankun/01-architecture.md)、[F5](06-qiankun/05-esm.md)、[G8](07-source/08-esm-publish.md) | 把发布时的浏览器结论与本地代码版本、实际能力检测分开。 |

<details>
<summary>源码索引　按 11 个问题展开 124 个非测试 TS、TSX 和声明文件</summary>

每个文件在下表只列一次，跟踪时按实际调用链跨组阅读。入口、类型和辅助代码只在解释具体行为时查阅。

### [G1　从宿主调用定位框架入口](07-source/01-entrypoints.md)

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

### [G2　还原 single-spa 的状态机与调度循环](07-source/02-single-spa.md)

分开跟踪应用与 Parcel。声明、性能工具和兼容代码只在相关分支查证。

- `packages/single-spa/src/applications/app-errors.ts`
- `packages/single-spa/src/applications/app.helpers.ts`
- `packages/single-spa/src/applications/apps.ts`
- `packages/single-spa/src/applications/timeouts.ts`
- `packages/single-spa/src/declarations.d.ts`
- `packages/single-spa/src/devtools/devtools.ts`
- `packages/single-spa/src/devtools/profiler-api.ts`
- `packages/single-spa/src/devtools/profiler.ts`
- `packages/single-spa/src/index.ts`
- `packages/single-spa/src/jquery-support.ts`
- `packages/single-spa/src/lifecycles/bootstrap.ts`
- `packages/single-spa/src/lifecycles/lifecycle.helpers.ts`
- `packages/single-spa/src/lifecycles/load.ts`
- `packages/single-spa/src/lifecycles/mount.ts`
- `packages/single-spa/src/lifecycles/prop.helpers.ts`
- `packages/single-spa/src/lifecycles/unload.ts`
- `packages/single-spa/src/lifecycles/unmount.ts`
- `packages/single-spa/src/lifecycles/update.ts`
- `packages/single-spa/src/navigation/navigation-events.ts`
- `packages/single-spa/src/navigation/reroute.ts`
- `packages/single-spa/src/parcels/mount-parcel.ts`
- `packages/single-spa/src/single-spa.profile.ts`
- `packages/single-spa/src/single-spa.ts`
- `packages/single-spa/src/start.ts`
- `packages/single-spa/src/utils/runtime-environment.ts`
- `packages/single-spa/src/window-globals.d.ts`

### [G3　谁持有运行环境和容器](07-source/03-orchestration.md)

用手动挂载复用入口，沿核心编排核实容器、实例与生命周期。注册路径从 G1 进入。

- `packages/qiankun/src/addons/engineFlag.ts`
- `packages/qiankun/src/addons/index.ts`
- `packages/qiankun/src/addons/runtimePublicPath.ts`
- `packages/qiankun/src/apis/loadMicroApp.ts`
- `packages/qiankun/src/core/containerOccupancy.ts`
- `packages/qiankun/src/core/idleInstanceCache.ts`
- `packages/qiankun/src/core/loadApp.ts`
- `packages/qiankun/src/error.ts`
- `packages/qiankun/src/utils.ts`

### [G4　流式解析如何保持节点顺序](07-source/04-html-stream.md)

核实流转换、临时树、写入游标与容器。资源何时执行联读 G5。

- `packages/loader/src/index.ts`
- `packages/loader/src/parser.ts`
- `packages/loader/src/TagTransformStream.ts`
- `packages/loader/src/utils.ts`
- `packages/loader/src/writable-dom/index.ts`

### [G5　一次资源请求如何被复用、改写和释放](07-source/05-assets.md)

请求复用、脚本分发和依赖解析。模块改写联读 G7、G8，样式联读 G10。

- `packages/qiankun/src/apis/prefetch.ts`
- `packages/shared/src/assets-transpilers/index.ts`
- `packages/shared/src/assets-transpilers/module.ts`
- `packages/shared/src/assets-transpilers/script.ts`
- `packages/shared/src/assets-transpilers/types.ts`
- `packages/shared/src/assets-transpilers/utils.ts`
- `packages/shared/src/deferred-queue/index.ts`
- `packages/shared/src/fetch-utils/makeFetchCacheable.ts`
- `packages/shared/src/fetch-utils/makeFetchRetryable.ts`
- `packages/shared/src/fetch-utils/makeFetchThrowable.ts`
- `packages/shared/src/fetch-utils/miniLruCache.ts`
- `packages/shared/src/fetch-utils/utils.ts`
- `packages/shared/src/module-resolver/index.ts`
- `packages/shared/src/module-resolver/satisfies.ts`
- `packages/shared/src/module-resolver/types.ts`

### [G6　一次 window 写入经过了哪些真实对象](07-source/06-classic-sandbox.md)

核实普通脚本的全局身份、执行包装和对象代理，文档读取联读 G9。

- `packages/sandbox/src/consts.ts`
- `packages/sandbox/src/core/compartment/globalProps.ts`
- `packages/sandbox/src/core/compartment/index.ts`
- `packages/sandbox/src/core/compartment/types.ts`
- `packages/sandbox/src/core/globals.ts`
- `packages/sandbox/src/core/membrane/index.ts`
- `packages/sandbox/src/core/sandbox/StandardSandbox.ts`
- `packages/sandbox/src/core/utils.ts`
- `packages/sandbox/src/index.ts`
- `packages/sandbox/src/utils.ts`

### [G7　一个 Vite 文件如何变成可执行的沙盒模块](07-source/07-esm-rewrite.md)

保留改写前后的文本、标识符表、预编译与映射。声明文件只用来核对输入。

- `packages/sandbox/src/core/esm-globals.ts`
- `packages/shared/src/esm-sandbox/es-module-lexer-js.d.ts`
- `packages/shared/src/esm-sandbox/identifier-scan.ts`
- `packages/shared/src/esm-sandbox/import-bindings.ts`
- `packages/shared/src/esm-sandbox/index.ts`
- `packages/shared/src/esm-sandbox/instance-registry.ts`
- `packages/shared/src/esm-sandbox/lexer.ts`
- `packages/shared/src/esm-sandbox/precompile.ts`
- `packages/shared/src/esm-sandbox/rewrite.ts`
- `packages/shared/src/esm-sandbox/source-map.ts`
- `packages/shared/src/esm-sandbox/types.ts`

### [G8　从模块任务到浏览器原生求值](07-source/08-esm-publish.md)

核实执行图、浏览器能力、映射与开发环境。对照 G7 的输入输出。

- `packages/shared/src/esm-sandbox/capability.ts`
- `packages/shared/src/esm-sandbox/engine.ts`
- `packages/shared/src/esm-sandbox/import-map-registry.ts`
- `packages/shared/src/esm-sandbox/vite-client-stub.ts`

### [G9　节点最终属于谁，补丁什么时候退出](07-source/09-dom-patches.md)

以动态追加为主，兼看原生放行路径以及 G6 的文档视图。样式部分与 G10 共读。

- `packages/sandbox/src/core/nativePassthrough.ts`
- `packages/sandbox/src/patchers/consts.ts`
- `packages/sandbox/src/patchers/dynamicAppend/common.ts`
- `packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts`
- `packages/sandbox/src/patchers/dynamicAppend/index.ts`
- `packages/sandbox/src/patchers/dynamicAppend/types.ts`

### [G10　一条 CSS 规则从哪里来，到哪里失效](07-source/10-style-patches.md)

从样式转换追到 G9 的 dynamicAppend/forStandardSandbox.ts，再追 G3 的样式配置。

- `packages/shared/src/assets-transpilers/css.ts`
- `packages/shared/src/assets-transpilers/link.ts`
- `packages/shared/src/assets-transpilers/style.ts`

### [G11　怎样判断一次沙盒故障应该改在哪里](07-source/11-effects-and-review.md)

把沙盒容器、插件与具体补丁放在同一条时间线上。回到 G2 与 G3 核对退出原因。

- `packages/sandbox/src/core/sandbox/container.ts`
- `packages/sandbox/src/core/sandbox/index.ts`
- `packages/sandbox/src/core/sandbox/types.ts`
- `packages/sandbox/src/patchers/historyListener.ts`
- `packages/sandbox/src/patchers/index.ts`
- `packages/sandbox/src/patchers/interval.ts`
- `packages/sandbox/src/patchers/types.ts`
- `packages/sandbox/src/patchers/windowListener.ts`

</details>

读到最后，可以回到 [B5 的检查表](02-isolation/05-resources-and-trust.md#b5-5)，任选一个从未见过的 API。先判断它返回什么对象、谁保留它、调用何时发生，再决定是否需要新补丁。能写出一个会失败的反例，才能判断修复是否真的有效。
