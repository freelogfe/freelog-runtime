# 微前端手册 · 从双栏阅读器到 Freelog 运行时

同一本书打开两栏。B 翻到第 2 章，A 打开批注并发出请求。关闭 A 后，用原来的名字重新打开它。旧请求终于带着第 99 章回来了。

**这时谁还能改页面？** 从这里出发，你会画出浏览器里的对象关系，独立设计一个能容纳 Vue 和 React 的宿主，再拿自己的设计去检查本地 MicroApp，最后处理 Freelog 节点上的真实问题。

**[从第 01 课开始 →](foundations/01.md)**　每课沿页尾进入下一课。读到“深读”时可以直接跳过，主线所需的推导都留在正文。

全书分为四个阶段、十个模块、二十三课。[查看模块与文件的完整设计](reference/课程设计.md)可以先了解每课的输入、推导和交付物。

## 第一阶段　先弄清浏览器里发生了什么

| 模块 | 按顺序读 | 读完能做什么 |
| --- | --- | --- |
| 一　代码与实例 | [01 同一入口，两份进度](foundations/01.md) → [02 已经退出的 A](foundations/02.md) | 画出模块、实例和迟到请求之间的引用 |
| 二　一次翻页 | [03 Vite 发出哪些请求](foundations/03.md) → [04 Vue 何时更新](foundations/04.md) → [05 React 何时提交](foundations/05.md) | 定位失败发生在加载、状态更新还是渲染 |
| 三　共享页面 | [06 地址和视图](foundations/06.md) → [07 批注和样式](foundations/07.md) → [08 状态和订阅](foundations/08.md) | 写清 A 退出时谁删除什么，B 要留下什么 |

**停下来试一次**　在[双栏阅读器实验](reader-lab/README.md)里放行旧请求。只看页面没跳到第 99 章够不够？用宿主记录补一项证据。

## 第二阶段　不依赖现成引擎，设计一个宿主

| 模块 | 按顺序读 | 读完能做什么 |
| --- | --- | --- |
| 四　选型与协议 | [09 什么时候值得拆](architecture/09.md) → [10 两种框架的挂载协议](architecture/10.md) | 决定交付单元，定义占位、就绪、取消与释放 |
| 五　共存与交付 | [11 隔离与可恢复地址](architecture/11.md) → [12 失败恢复和版本回退](architecture/12.md) | 验证后退不丢进度，旧页面还能继续翻页 |

**先交设计再看实现**　完成[综合题的前五问](reference/practice/综合设计题.md#q1)。拿掉“独立发布”的需求，你还会坚持原来的架构吗？

## 第三阶段　沿实际操作读本地 MicroApp

| 模块 | 按顺序读 | 读完能做什么 |
| --- | --- | --- |
| 六　启动 | [13 从 renderApp 到挂载](microapp/13.md) → [14 资源从哪里执行](microapp/14.md) | 在一次白屏中找到最早未满足的条件 |
| 七　执行与归属 | [15 沙箱与原生模块](microapp/15.md) → [16 节点与 CSS](microapp/16.md) | 证明一次写入落在哪个对象，一条规则命中哪个节点 |
| 八　运行与退出 | [17 导航与恢复](microapp/17.md) → [18 消息与清理](microapp/18.md) | 从历史记录还原事件，用实际引用证明应用已退出 |

**验证设计**　做[第六问](reference/practice/综合设计题.md#q6)。挑出自己的协议中一条引擎没有直接保证的行为，写下函数、分支和反例。

### 框架源码与实验

**Freelog 选型**　[三种微前端方案的平台接入对比](framework-comparison/24-freelog-selection.md) · [8 组浏览器请求与本地补丁](framework-comparison/25-freelog-request-lab.md) · [资源网关与原生请求授权](framework-comparison/26-freelog-native-gateway.md)

**路由实测**　[qiankun 3 怎样给 Vue Router 和 React Router 各自一份 History](framework-comparison/27-qiankun-router-isolation.md) · [浏览器原生链接、表单、刷新与返回](framework-comparison/28-qiankun-native-navigation.md)

**DOM 与事件实测**　[从按钮找回宿主窗口，到 React Portal、Vue Teleport 和插件销毁](framework-comparison/29-qiankun-dom-ownership.md)

| 阅读入口 | 适合解决的问题 |
| --- | --- |
| [MicroApp · 从零推导两套沙盒](microapp/README.md) | [从两个插件抢进度开始](microapp/00-principles.md)，手写 [with](microapp/09-with-bindings.md) 和 [iframe](microapp/10-iframe-realm.md) 模型，再看[源码如何组装](microapp/01-sandbox.md)、[加载](microapp/02-source-and-cache.md)和[回收](microapp/03-instance-and-cleanup.md) |
| [qiankun 3.1.0 · 七篇教程](qiankun-v3/README.md) | 从[微前端架构](qiankun-v3/01-architecture/01-micro-frontends.md)和[沙盒验收](qiankun-v3/02-isolation/01-contract.md)开始，推导 [Classic](qiankun-v3/04-techniques/02-global-sandbox.md)、[ESM](qiankun-v3/04-techniques/03-esm-bindings.md)、[DOM](qiankun-v3/04-techniques/05-document-views.md) 和 [CSS](qiankun-v3/04-techniques/07-css-boundaries.md)，再[手写内核](qiankun-v3/05-build/01-registry.md)、[解释框架](qiankun-v3/06-qiankun/01-architecture.md)、[核对源码](qiankun-v3/07-source/01-entrypoints.md) |
| [两个框架逐项对照](framework-comparison/README.md) · [14 个场景实测](framework-comparison/03-browser-lab.md) | 用同一份阅读器区分实例、样式、缓存和迟到回调 |
| [JavaScript 沙盒逐行对照](framework-comparison/04-js-semantics.md) · [33 个场景实测](framework-comparison/05-js-lab.md) | 用小说与播客主题片段验证根节点、共享构造器和闭包归属 |
| [DOM 与 CSS 沙盒详细对照](framework-comparison/06-dom-css.md) · [75 个场景实测](framework-comparison/07-dom-css-lab.md) | 从 [MicroApp 节点归属](microapp/11-dom-ownership.md)与 [qiankun 插入点](qiankun-v3/06-qiankun/06-dom.md)追到弹层裁切、样式复挂和关窗后的残留 |
| [事件和副作用详细对照](framework-comparison/08-events-effects.md) · [108 个场景实测](framework-comparison/09-event-lab.md) | 从 [React 根委托](foundations/deep/react-events.md)和 [Vue 元素监听](foundations/deep/vue-events.md)追到观察器、旧 Promise 与跨实例订阅 |
| [异步上下文与资源所有权](framework-comparison/10-async-ownership.md) · [63 个场景实测](framework-comparison/11-async-lab.md) | 先排[原生微任务](foundations/deep/async-execution.md)，再拆 [Zone.js](foundations/deep/zone-js.md)，定位旧签约续办、插件并发与同代复挂 |
| [从浏览器查找名字开始](foundations/deep/sandbox-execution.md) · [Vite 开发与生产实验](framework-comparison/12-vite-lab.md) | 为什么窗口属性读 7，裸名却读 90？为什么能执行入口，却拿不到 mount？ |
| [qiankun 3 怎样重建 ESM 模块图](qiankun-v3/07-source/08-esm-publish.md) · [Vue 与 Vite 分块实验](qiankun-v3/05-build/07-integration.md) | 自己做一个加载器，追踪动态批注和两个阅读器，解释为什么 window 在循环回调中也有暂时性死区 |
| [三条沙盒路径的完整对照](framework-comparison/12-sandbox-principles.md) · [双插件实验室](framework-comparison/13-sandbox-lab.md) | 把同一对阅读器和播放器放进 MicroApp with、iframe 和 qiankun 3，分别检查变量、容器、模块状态与销毁 |
| [微前端路由从零推导](foundations/deep/microfrontend-routing.md) · [路由隔离对比](framework-comparison/14-routing.md) | 先实现两条返回路径，再分别读 [MicroApp](microapp/17-routing.md) 和 [qiankun 3](qiankun-v3/07-source/02-single-spa.md)，通过[主题和插件的 71 个场景](framework-comparison/15-routing-lab.md)检查前进、刷新和恢复 |
| [插件的虚拟 History 和 Location](foundations/deep/virtual-history.md) · [守卫与回滚](foundations/deep/router-guards.md) | 保留旧插件的浏览器路由，在 [MicroApp](microapp/18-virtual-history.md) 和 [qiankun 3](qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3) 上验证两份现成构建包，再看[接入对比](framework-comparison/16-virtual-history.md)和[实验记录](framework-comparison/17-virtual-history-lab.md)。 |
| [从 import 推导原生模块的运行环境](foundations/deep/native-esm.md) · [原生 ESM 路由隔离对比](framework-comparison/18-native-esm.md) | 分别检查 [MicroApp](microapp/19-native-esm.md) 和 [qiankun 3](qiankun-v3/06-qiankun/05-esm.md) 的加载链，再用[真实模块和路由实验](framework-comparison/19-native-esm-lab.md)验证静态依赖、动态分块、缓存和真实链接。 |
| [从一次普通点击推导浏览器导航](foundations/deep/native-navigation.md) · [Navigation API 对照](framework-comparison/20-native-navigation.md) | 分别看 [MicroApp 的真实文档](microapp/20-native-navigation.md) 和 [qiankun 3 的应用调度](qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3)，用[主题和插件实验](framework-comparison/21-native-navigation-lab.md)检查表单、刷新、跨文档和连续返回。 |
| [从四份读数推导原子提交](foundations/deep/precommit.md) · [路由器与浏览器提交时序对照](framework-comparison/22-precommit.md) | 在 [MicroApp](microapp/21-precommit.md) 和 [qiankun 3](qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3) 中追踪守卫、重入与取消，通过[逐事件和逐帧实验](framework-comparison/23-precommit-lab.md)区分地址、DOM 和历史何时可见。 |

## 第四阶段　接管 Freelog 运行时

| 模块 | 按顺序读 | 读完能做什么 |
| --- | --- | --- |
| 九　平台装配 | [19 主题与插件的实例身份](freelog/19.md) → [20 前端库加载](freelog/20.md) | 从展品和依赖追到控制器、文件地址与导出对象 |
| 十　变更判断 | [21 主题可读路由](freelog/21.md) → [22 登录回调](freelog/22.md) → [23 从故障到回退](freelog/23.md) | 判断该改哪一层，并证明浏览器用到了正确产物 |

**结课**　完成[第七问](reference/practice/综合设计题.md#q7)。给别人一份可独立复核的记录，包含失败输入、正常对照、首次偏差、影响范围与回退条件。

## 工作时按需翻查

- 想研究新方案，从[研究总目录](research/README.md)进入。也可以直接选一个方向，阅读[微前端基础与隔离](research/microfrontend/README.md)、[Freelog 运行时](research/runtime/README.md)或[可信渲染与音视频](research/trusted-rendering/README.md)。
- 遇到故障，从[症状与第一份证据](reference/README.md)进入。已知道函数名就查[源码职责索引](reference/13-术语与源码索引.md)。
- 想核对实验结论，查看[验证记录与适用范围](reference/validation.md)。教学宿主直接装配阅读器，真实节点由主应用装配主题，再由主题挂载插件。
- 准备维护这本手册，先看[课程设计与文件分工](reference/课程设计.md)。那里写明每个模块的输入、每个文件负责的问题，以及下一课会拿走什么。
