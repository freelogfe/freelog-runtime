# 查资料

[课程首页](../README.md) · [完整源码索引](13-术语与源码索引.md) · [课程设计与文件分工](课程设计.md)

## 按框架读源码

- [MicroApp](../microapp/README.md) 从[双插件冲突](../microapp/00-principles.md)推导 [with](../microapp/09-with-bindings.md) 和 [iframe](../microapp/10-iframe-realm.md)，再查源码、加载、生命周期、第 13 至 18 课和分支维护。
- [qiankun 3.1.0](../qiankun-v3/README.md) 先用[两份应用的进度冲突](../qiankun-v3/02-isolation/01-contract.md)推导 JS 沙盒，再进入模块、文档和装卸流程。
- [横向对照](../framework-comparison/README.md) 按问题查两边的断点，[浏览器实验](../framework-comparison/03-browser-lab.md)记录 14 个场景的输入和输出。 [三条沙盒路径](../framework-comparison/12-sandbox-principles.md)与[复核步骤](../framework-comparison/13-sandbox-lab.md)共用一对插件。
- [路由隔离](../foundations/deep/microfrontend-routing.md) 从浏览器行为到 [MicroApp](../microapp/17-routing.md) 和 [qiankun](../qiankun-v3/07-source/02-single-spa.md)，最后读[双框架比较](../framework-comparison/14-routing.md)和[实验记录](../framework-comparison/15-routing-lab.md)。
- [插件虚拟历史](../foundations/deep/virtual-history.md) 从[守卫如何回退](../foundations/deep/router-guards.md)读到 [MicroApp](../microapp/18-virtual-history.md)、[qiankun 3](../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3)，最后看[实现对照](../framework-comparison/16-virtual-history.md)和[整包验证](../framework-comparison/17-virtual-history-lab.md)。
- [原生 ESM](../foundations/deep/native-esm.md) 从静态依赖和作用域出发，分别追踪 [MicroApp](../microapp/19-native-esm.md)、[qiankun 3](../qiankun-v3/06-qiankun/05-esm.md)，再读[架构比较](../framework-comparison/18-native-esm.md)和[实验复核](../framework-comparison/19-native-esm-lab.md)。
- [Navigation API](../foundations/deep/native-navigation.md) 从链接、表单与返回手势推导浏览器的权限。分别读 [MicroApp](../microapp/20-native-navigation.md) 和 [qiankun 3](../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3)，再核对[隔离方案](../framework-comparison/20-native-navigation.md)与[实测记录](../framework-comparison/21-native-navigation-lab.md)。
- [precommitHandler 与原子提交](../foundations/deep/precommit.md) 从真实 URL、路由、组件和局部栈的可见性出发。对照 [MicroApp](../microapp/21-precommit.md)、[qiankun 3](../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3)、[路由器适配](../framework-comparison/22-precommit.md)和[实验记录](../framework-comparison/23-precommit-lab.md)。
- [沙盒执行原理](../foundations/deep/sandbox-execution.md)从四个浏览器实验开始。单独推导 [MicroApp](../microapp/00-principles.md) 和 [qiankun](../qiankun-v3/01-architecture/01-micro-frontends.md)，再[对比读数](../framework-comparison/12-sandbox-principles.md)和 [Vite 交付物](../framework-comparison/12-vite-lab.md)。
- [qiankun 3 模块内的名字](../qiankun-v3/04-techniques/03-esm-bindings.md)和[模块图的设计推导](../qiankun-v3/04-techniques/04-esm-linker.md)可结合[Vue 阅读器与 Vite 分块实验](../qiankun-v3/05-build/07-integration.md)复核。
- [JavaScript 沙盒深读](../framework-comparison/04-js-semantics.md) 逐行对照 with、iframe、Compartment、Membrane 与 ESM，[33 个场景](../framework-comparison/05-js-lab.md)包括小说与播客主题片段。
- [DOM 与 CSS 沙盒深读](../framework-comparison/06-dom-css.md) 从节点插入、样式和裁切追到退出后的文档监听，[75 个场景](../framework-comparison/07-dom-css-lab.md)使用真实 React Portal 和 Vue Teleport。
- [事件与副作用](../framework-comparison/08-events-effects.md) 区分 [React 委托](../foundations/deep/react-events.md)和 [Vue 监听](../foundations/deep/vue-events.md)，[108 个场景](../framework-comparison/09-event-lab.md)核对卸载和复挂。
- [异步上下文与资源所有权](../framework-comparison/10-async-ownership.md) 从[原生 await](../foundations/deep/async-execution.md)和 [Zone.js](../foundations/deep/zone-js.md) 追到[同名复挂、签约续办和逆序响应](../framework-comparison/11-async-lab.md)。

## 先确定最早出错的地方

| 看到了什么 | 第一份证据 | 找到之后 |
| --- | --- | --- |
| 入口返回 200，点下一章没动 | 第一个失败的 JS 或 CSS 的 Initiator | [缺样式实验](../reader-lab/README.md) · [构建深读](../foundations/deep/vite.md) |
| 新 A 出现了旧章节 | 哪一代发出、谁放行、谁写回 | [旧请求复盘](practice/旧请求复盘.md) · [同名控制器](../freelog/19.md) |
| 数据变了，页面没变 | 当时读了哪个响应式值，哪个根完成了提交 | [Vue 更新](../foundations/deep/vue.md) · [React 提交](../foundations/deep/react.md) |
| 手动插入脚本后拿不到库导出 | 节点标记、最终脚本位置、读取导出的窗口 | [DOM 插入](../microapp/16.md) · [前端库](../freelog/20.md) |
| 按一次后退却请求两次 | 恢复前后的两个位置、完整 state、实际收到事件的应用 | [导航回放](../labs/routing.md) · [节点策略](../freelog/21.md) |
| 已登录，某个插件没收到通知 | 文档是否重建、有哪些待完成调用、哪组监听被执行 | [回调时序](../freelog/22.md) |
| 已改源码，浏览器还在跑旧版 | 消费者入口和最终下载的产物 | [补丁验证](../freelog/23.md) · [维护与发布](../microapp/08-维护与发布.md) |

其他现象查[排障表](maintenance/按症状排障.md)。每次先保留一个失败样本和一个只改变一项条件的正常样本。

## 做一项具体工作

| 我现在要做什么 | 对应资料 |
| --- | --- |
| 查执行环境或构建器的细节 | [浏览器与模块](../foundations/deep/browser.md) · [Vite](../foundations/deep/vite.md) · [Webpack 与 Federation](../foundations/deep/webpack.md) |
| 给设计做评审 | [评审单与反例](design/架构评审.md) · [设计与实现对照](../microapp/05-设计与实现对照.md) |
| 第一次接入节点 | [平台对象与启动流程](platform/平台对象与启动流程.md) · [插件接入示例](platform/插件接入示例.md) |
| 检查自己是否掌握 | [六道诊断题与最小沙箱](00-学习路线与浏览器基础.md) · [自测与答案](practice/自测与答案.md) · [分阶段综合题](practice/综合设计题.md) |
| 核实当前实现 | [版本基线](../microapp/07-版本基线.md) · [本地源码清单](../sources.json) · [技术栈清单](../technical-sources.json) · [验证记录](validation.md) |

## 按研究问题查资料

从[研究总目录](../research/README.md)按专题学习，或在下表直接定位设计与实测。

### [微前端基础与隔离](../research/microfrontend/README.md)

| 我现在要做什么 | 对应资料 |
| --- | --- |
| 评估把 UI 逻辑移入 Worker | [Remote DOM 源码路径](../research/microfrontend/01-remote-dom/02-remote-dom-protocol.md) · [Vue 和 React 接入](../research/microfrontend/01-remote-dom/03-framework-integration.md) · [性能与兼容性](../research/microfrontend/01-remote-dom/04-performance.md) |
| 希望照常写原生标签 | [原生 DOM 镜像](../research/microfrontend/01-remote-dom/06-native-dom.md) · [七组实验](../research/microfrontend/01-remote-dom/06-native-dom.validation.md) · [受控插件](../research/microfrontend/01-remote-dom/08-controlled-plugins.md) · [自由主题](../research/microfrontend/01-remote-dom/09-free-themes.md) |
| 判断组件库在 Worker 内能跑到哪一步 | [两份 Vite 站点](../research/microfrontend/01-remote-dom/07-ui-runtime.validation.md) · [13 组环境开关](../research/microfrontend/01-remote-dom/07-ui-runtime.md) |
| 核对浮层与表格的布局测量 | [14 条组件路径](../research/microfrontend/02-layout-measurement/01-layout-bridge.validation.md) · [同步读取与跨源隔离](../research/microfrontend/02-layout-measurement/01-layout-bridge.md) |
| 无法启用跨源隔离时评估同步布局 | [Service Worker 中继](../research/microfrontend/02-layout-measurement/02-layout-relay.md) · [登录与资源验收](../research/microfrontend/02-layout-measurement/02-layout-relay.validation.md) |
| 减少同步等待并检查陈旧坐标 | [按组取值与依赖预测](../research/microfrontend/02-layout-measurement/03-layout-performance.md) · [六轮计时和异常样本](../research/microfrontend/02-layout-measurement/03-layout-performance.validation.md) |
| 排查连续交互卡顿和松手值错误 | [输入、调度、测量和提交](../research/microfrontend/03-render-scheduling/01-high-frequency-input.md) · [逐帧数据与复核方法](../research/microfrontend/03-render-scheduling/01-high-frequency-input.validation.md) |
| 处理提示层跨线程反复读写 | [主线程布局事务的推导](../research/microfrontend/03-render-scheduling/02-layout-transactions.md) · [滑块、提示层和回退验证](../research/microfrontend/03-render-scheduling/02-layout-transactions.validation.md) |
| 判断同步等待能否继续消除 | [585 次请求的来源](../research/microfrontend/03-render-scheduling/03-sync-waits.md) · [合并、补取与失效实测](../research/microfrontend/03-render-scheduling/03-sync-waits.validation.md) |
| 提前测量能否赶上首次读取 | [主线程提交后的反馈协议](../research/microfrontend/03-render-scheduling/04-commit-feedback.md) · [跟手体验与执行顺序反例](../research/microfrontend/03-render-scheduling/04-commit-feedback.validation.md) |
| 手柄和 Tooltip 为什么差两帧 | [两端帧调度与显示修正](../research/microfrontend/03-render-scheduling/05-frame-scheduling.md) · [过点拆解、松手与原生 Worker 对照](../research/microfrontend/03-render-scheduling/05-frame-scheduling.validation.md) |
| 输入积压时，哪些代码值得移到 Worker | [原生窗口、独立计算与隔离边界](../research/microfrontend/03-render-scheduling/06-window-worker.md) · [两种负载和微任务顺序实验](../research/microfrontend/03-render-scheduling/06-window-worker.validation.md) |
| 跨站主题如何接近普通页面，哪些交互仍有差异 | [路由与跨窗口协作设计](../research/microfrontend/04-iframe-integration/01-iframe-integration.md) · [两套应用的 17 组场景](../research/microfrontend/04-iframe-integration/01-iframe-integration.validation.md) |
| 同一个编辑页，为什么刷新后退会丢失草稿 | [浏览器历史与路由虚拟化](../research/microfrontend/04-iframe-integration/02-history-routing.md) · [29 组历史与守卫对照](../research/microfrontend/04-iframe-integration/02-history-routing.validation.md) |
| 日期面板被插件裁掉，扩大窗口后又挡住宿主按钮 | [窗口尺寸与命中裁剪](../research/microfrontend/04-iframe-integration/03-overlay-boundary.md) · [五类浮层交互实测](../research/microfrontend/04-iframe-integration/03-overlay-boundary.validation.md) |
| 日历可以展开了，为什么插件变成了桌面布局 | [小视口与同源浮层窗口](../research/microfrontend/04-iframe-integration/04-viewport.md) · [CSS、JS 与滚动读数](../research/microfrontend/04-iframe-integration/04-viewport.validation.md) |
| 浮层移出去后键盘失效，返回页面还有旧遮罩 | [节点归属、焦点与事件委托](../research/microfrontend/04-iframe-integration/05-document-migration.md) · [菜单按键和销毁重建对照](../research/microfrontend/04-iframe-integration/05-document-migration.validation.md) |
| 保活页面的弹窗丢失，或旧文档一直无法释放 | [实例、文档与浮层的生命周期](../research/microfrontend/04-iframe-integration/06-dom-ownership.md) · [内存探针和堆快照](../research/microfrontend/04-iframe-integration/06-dom-ownership.validation.md) |
| 计时器停了却仍占内存，旧 Promise 覆盖新页面 | [JavaScript 资源归属与退出](../research/microfrontend/05-javascript-sandbox/01-side-effects.md) · [回调顺序、连接与请求对照](../research/microfrontend/05-javascript-sandbox/01-side-effects.validation.md) |
| MicroApp 的 with、iframe、inline 和 Shadow DOM 各管什么 | [沿一次赋值读源码](../microapp/01-sandbox.md) · [17 组对照与 ShadowRoot 报错定位](../microapp/01-sandbox.validation.md) |
| 同名插件换版后继续收到旧消息，或卸载后计时器仍在运行 | [MicroApp 加载与退出](../microapp/README.md) · [复核 25 组场景](../microapp/04-browser-lab.md) |
| 全局名已隔离，SDK、原型和模块状态仍互相影响 | [执行环境与 Window Realm](../research/microfrontend/05-javascript-sandbox/02-realm-isolation.md) · [两套项目并行与回收实测](../research/microfrontend/05-javascript-sandbox/02-realm-isolation.validation.md) |
| 跨窗口调用后，判断、回调顺序或对象相等性改变 | [跨 Realm 桥接](../research/microfrontend/05-javascript-sandbox/03-realm-bridge.md) · [65 项成员索引](../research/microfrontend/05-javascript-sandbox/03-realm-bridge.inventory.md) · [实测记录](../research/microfrontend/05-javascript-sandbox/03-realm-bridge.validation.md) |
| iframe 已移除，旧文档仍存活或宿主 instanceof 递归 | [同源独立窗口架构](../research/microfrontend/05-javascript-sandbox/04-window-runtime.md) · [本地 micro-app2 对照与堆路径](../research/microfrontend/05-javascript-sandbox/04-window-runtime.validation.md) |

### [Freelog 运行时](../research/runtime/README.md)

| 我现在要做什么 | 对应资料 |
| --- | --- |
| 同名资源串包、JS 重复执行，或签约后模块重试失败 | [同源资源分流和版本图](../research/runtime/01-resource-authorization/01-resource-gateway.md) · [ESM、前端库、授权与登录实验](../research/runtime/01-resource-authorization/01-resource-gateway.validation.md) |
| 展品更新混装、旧签约回调误结算、换号残留或库依赖串用 | [授权链和实例的生命周期](../research/runtime/01-resource-authorization/02-authorization-lifecycle.md) · [真实只读与双框架实验](../research/runtime/01-resource-authorization/02-authorization-lifecycle.validation.md) |
| 热更新混版、通知丢失、缓存命中后撤权或加载器回退 | [不可变快照与服务端授权网关](../research/runtime/01-resource-authorization/03-immutable-snapshots.md) · [分块、存储与真实 micro-app2 共存实验](../research/runtime/01-resource-authorization/03-immutable-snapshots.validation.md) |
| 从多轮实验收敛出可运行的内核，判断旧引擎能否替换 | [内核架构和源码阅读顺序](../research/runtime/02-runtime-kernel/01-minimal-kernel.md) · [双项目、双引擎和组合故障验证](../research/runtime/02-runtime-kernel/01-minimal-kernel.validation.md) |
| 登录后购买中断、签约面板争用、退出换号 | [会话与授权协调](../research/runtime/01-resource-authorization/04-login-session.md) · [续办、私密节点与交易边界验证](../research/runtime/01-resource-authorization/04-login-session.validation.md) |
| SDK 兼容、成员缺失、实例权限与回退 | [兼容层设计](../research/runtime/02-runtime-kernel/02-sdk-compatibility.md) · [65 项清单](../research/runtime/02-runtime-kernel/02-sdk-compatibility.inventory.md) · [双项目核对](../research/runtime/02-runtime-kernel/02-sdk-compatibility.validation.md) |
| 节点选版、同版插件挂载与登录回跳 | [单版本内核设计](../research/runtime/02-runtime-kernel/03-theme-migration.md) · [六份构建实测](../research/runtime/02-runtime-kernel/03-theme-migration.validation.md) |
| 独立内核、SDK 与业务源码改造 | [从阅读器理解实例树](../research/runtime/02-runtime-kernel/04-independent-kernel.md) · [六个工程的浏览器验证](../research/runtime/02-runtime-kernel/04-independent-kernel.validation.md) |
| 第三方应用能读取什么，谁有权签约 | [跨站隔离与信任模型](../research/runtime/03-security-trust/01-trust-model.md) · [窗口、权限与同步快照实测](../research/runtime/03-security-trust/01-trust-model.validation.md) |
| 主题能否自定义播放器，又看不到付费资源 | [付费内容的交付边界](../research/runtime/03-security-trust/02-paid-content-delivery.md) · [正文、音视频与撤权实测](../research/runtime/03-security-trust/02-paid-content-delivery.validation.md) |

### [可信渲染与音视频](../research/trusted-rendering/README.md)

| 我现在要做什么 | 对应资料 |
| --- | --- |
| 如何保留批注、翻页、频谱、歌词、字幕和弹幕 | [可信内容渲染器设计](../research/trusted-rendering/01-rendering-protocol/01-trusted-renderer.md) · [交互、全屏与媒体时钟实测](../research/trusted-rendering/01-rendering-protocol/01-trusted-renderer.validation.md) |
| 如何开放受保护区域的设计能力 | [声明式可信渲染协议](../research/trusted-rendering/01-rendering-protocol/02-declarative-protocol.md) · [设计台与跨站热更新实测](../research/trusted-rendering/01-rendering-protocol/02-declarative-protocol.validation.md) |
| 如何把私有信号安全地绑定到自定义图层 | [场景图与数据绑定](../research/trusted-rendering/02-scene-interaction/01-scene-graph.md) · [像素取样与跨站实测](../research/trusted-rendering/02-scene-interaction/01-scene-graph.validation.md) |
| 怎么让手势驱动图层并保护正文和媒体 | [声明式交互与状态机](../research/trusted-rendering/02-scene-interaction/02-interaction-state-machine.md) · [触摸、鼠标与键盘实测](../research/trusted-rendering/02-scene-interaction/02-interaction-state-machine.validation.md) |
| 翻页如何接手、回弹和倒放，拖动如何衡量跟手程度 | [动画编排与物理引擎](../research/trusted-rendering/02-scene-interaction/03-motion-engine.md) · [卷页、播放器与连续输入实测](../research/trusted-rendering/02-scene-interaction/03-motion-engine.validation.md) |
| GPU 卷页怎样保护正文，何时可以把动画交给浏览器合成 | [可信 GPU 渲染架构](../research/trusted-rendering/03-gpu-rendering/01-gpu-renderer.md) · [帧调度、画质和设备失效实测](../research/trusted-rendering/03-gpu-rendering/01-gpu-renderer.validation.md) |
| 主线程被占满时，卷页、频谱与撤权怎样独立推进 | [可信渲染线程与主线程解耦](../research/trusted-rendering/03-gpu-rendering/02-worker-renderer.md) · [高频输入、插件隔离与撤权实测](../research/trusted-rendering/03-gpu-rendering/02-worker-renderer.validation.md) |
| 页面忙等期间频谱与歌词怎样更新，撤权如何独立停音 | [AudioWorklet、Worker 与 GPU](../research/trusted-rendering/04-media-pipeline/01-audio-pipeline.md) · [音画标记与下游静音实测](../research/trusted-rendering/04-media-pipeline/01-audio-pipeline.validation.md) |
| 逐帧定位时音画怎样对齐，静默断供和主动撤权差多久 | [自主媒体解码](../research/trusted-rendering/04-media-pipeline/02-webcodecs-player.md) · [换音与画面逐点核对](../research/trusted-rendering/04-media-pipeline/02-webcodecs-player.validation.md) |
| 长视频起播、换清晰度和撤权后的半段数据怎样处理 | [流式播放器](../research/trusted-rendering/04-media-pipeline/03-adaptive-streaming.md) · [弱网和长时间轴实测](../research/trusted-rendering/04-media-pipeline/03-adaptive-streaming.validation.md) |
| 同一份分轨媒体如何支持多种播放器，哪些交互能交给主题 | [CMAF、HLS 与 DASH](../research/trusted-rendering/04-media-pipeline/04-cmaf-hls-dash.md) · [六条播放路径对照](../research/trusted-rendering/04-media-pipeline/04-cmaf-hls-dash.validation.md) |
| 终端明文保护、许可续期、全屏和投送分别由谁负责 | [DRM、EME 与可信渲染](../research/trusted-rendering/05-media-protection/01-drm-eme-cdm.md) · [18 组浏览器验证](../research/trusted-rendering/05-media-protection/01-drm-eme-cdm.validation.md) |
| 选择多 DRM 交付路径，定位密钥轮换时的卡顿 | [多 DRM 生产接入](../research/trusted-rendering/05-media-protection/02-multi-drm.md)和[跨端能力与换钥实测](../research/trusted-rendering/05-media-protection/02-multi-drm.validation.md) |
| 设计作品上传后的生产任务、分发、授权与回收 | [内容生产与授权交付平台](../research/trusted-rendering/06-content-delivery/01-content-platform.md) · [转码、换版与回收实测](../research/trusted-rendering/06-content-delivery/01-content-platform.validation.md) |

## 选哪个实验

| 想验证的因果关系 | 实验材料 | 已有结果能证明的范围 |
| --- | --- | --- |
| 去掉宿主后，浏览器或框架是否仍有该行为 | [底层实验记录](practice/底层实验记录.md) · 4319 | 模块身份、组件根、事件与原生 History |
| 同一个阅读动作交给不同适配器会怎样 | [双栏阅读器](../reader-lab/README.md) · 4320 | 独立 Vue、手写宿主两套适配器、引擎 iframe 路径及故障样本 |
| 哪条引擎分支改变了行为 | [引擎实验矩阵](../microapp/06-引擎实验矩阵.md) · 4318 | 经典脚本、消息合并、隐藏与重挂。路由另看[回放记录](../labs/routing.md) |

## 核对版本与历史

外部资料按[浏览器](../research/browser-evidence.md)、[Vite](../research/vite-evidence.md)、[Vue](../research/vue-evidence.md)、[React](../research/react-evidence.md)分别记录。实际观测对应各自报告中的版本。较早的数据只用于追溯，见[历史验证](../history/VALIDATION.md)和[旧版修订说明](../history/REVISION-PLAN.md)。
