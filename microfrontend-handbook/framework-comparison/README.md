# MicroApp、Remote DOM 与 qiankun 3.1.0 对照

[手册首页](../README.md) · [只读 MicroApp](../microapp/README.md) · [只读 qiankun](../qiankun-v3/README.md)

**为 Freelog 选型**　先读 [24　三条路线与平台职责](24-freelog-selection.md)，再看 [25　8 组文件请求对照](25-freelog-request-lab.md) 和 [26　资源网关如何处理浏览器原生请求](26-freelog-native-gateway.md)。前 23 篇聚焦两套应用加载框架，Remote DOM 的组件协议与镜像实验见[独立专题](../research/microfrontend/01-remote-dom/README.md)。

先用[四个浏览器实验](../foundations/deep/sandbox-execution.md)分清名字、属性、模块和窗口。再从同一场进度冲突推导 [MicroApp](../microapp/00-principles.md) 和 [qiankun 3](../qiankun-v3/01-architecture/01-micro-frontends.md)。最后[预测三种沙盒的读数](12-sandbox-principles.md)，[换成 Vite 实际产物复核](12-vite-lab.md)。

**关掉阅读器再打开，谁负责决定哪些东西可以沿用？** 这个问题比单独比较 Proxy 和 iframe 更能解释两套框架的差异。

- 本地 MicroApp 从自定义元素和格式化的应用名出发，把资源、执行环境、容器、虚拟路由、数据通道组织到应用周围。普通挂载、UMD 钩子和 KeepAlive 决定哪些状态保留。
- 本地 qiankun 由 single-spa 调度应用或 parcel。手动加载进一步区分一代已求值的应用、操作句柄和容器占用。模块图、样式作用域和缓存各有自己的标识。
- 两边都可以让脚本操作宿主文档里的真实节点。JS 属性隔离、DOM 查询范围、CSS 命中范围、退出后资源回收要各自验证。

## 按问题阅读

| 顺序 | 主题 | 读完能回答 |
| --- | --- | --- |
| 01 | [同一应用从加载到退出](01-loading-and-lifecycle.md) | 实例复用、版本缓存、时序、路由、通信和失败恢复怎样不同？ |
| 02 | [沙盒、模块、DOM 与样式逐层比较](02-isolation.md) | 同一行代码为什么在三个执行路径得到不同结果？ |
| 03 | [双浏览器实测与复核方法](03-browser-lab.md) | 哪些差异已经复现？哪几个结论仍须扩大验证？ |
| 04 | [JavaScript 执行语义与真实主题片段](04-js-semantics.md) | 同一行代码的接收者、变量来源和闭包归属如何改变？ |
| 05 | [33 个沙盒场景的复核记录](05-js-lab.md) | 怎样逐项核对单独沙盒、真实装载和项目片段的证据？ |
| 06 | [DOM 与 CSS 沙盒、真实弹层与回收](06-dom-css.md) | 为什么有样式却点不到，能点却没样式？为什么关闭后还会报错？ |
| 07 | [75 个 DOM 与 CSS 场景](07-dom-css-lab.md) | 如何同时检查原生父节点、计算样式、浏览器坐标输入、复挂和文档监听？ |
| 08 | [事件与副作用的完整对照](08-events-effects.md) | 哪些回调来自框架、组件或浏览器？旧任务为什么能进入新页面？ |
| 09 | [108 个事件与资源实验](09-event-lab.md) | 怎样分别验证派发次数、浏览器登记、观察器队列与迟到写入？ |
| 10 | [异步上下文与资源所有权](10-async-ownership.md) | 不改原生执行顺序，能在哪些边界避免旧结果进入新应用？ |
| 11 | [63 个异步实验](11-async-lab.md) | 如何区分 Zone 传播、跨窗口同化、晚登记、同代卸载和请求竞态？ |
| 12 | [同一行代码为什么有三个答案](12-sandbox-principles.md) | 为什么 qiankun 经典脚本里读到 7 的裸名，换成 ESM 后会跟着宿主从 90 变到 91？ |
| 12 实验 | [Vite 开发、生产和热更新](12-vite-lab.md) | 手工补 entry 为什么救不回 mount？为什么样式已经生效却没有热更新连接？ |
| 13 | [双插件实验的 33 个场景](13-sandbox-lab.md) | 如何用同一份代码验证属性、对象、模块与容器的归属？ |
| 14 | [普通主题 URL 与插件独立返回](14-routing.md) | 同一页的 React 和 Vue 路由库为何会冲突？为什么地址不变也能丢失前进目标？ |
| 15 | [71 个路由实验](15-routing-lab.md) | 对照小说、播客、音乐与 Markdown 插件，怎样同时查浏览器游标、实际画面和状态？ |
| 16 | [让现有浏览器路由只移动插件](16-virtual-history.md) | 两个框架能在哪里替换 History、Location 和事件？什么情况下必须限制接入？ |
| 17 | [74 组虚拟历史实验](17-virtual-history-lab.md) | 从小说书架和 Markdown 现成包追到异步拒绝、前进分支和销毁后的旧引用。 |
| 18 | [原生模块与全局绑定](18-native-esm.md) | 对比 MicroApp、qiankun 3、实例模块图和独立文档，如何兼顾语言语义和路由归属？ |
| 19 | [60 组 ESM 与历史实验](19-native-esm-lab.md) | 如何追踪实际模块、路由库、原生锚点、退出回调和公共前进记录？ |
| 20 | [Navigation API 与浏览器原生导航](20-native-navigation.md) | 如何确定真正的目标窗口，哪些操作可以保留主题的前进分支和插件的原路由语义？ |
| 21 | [156 组主实验与 22 组提交前重定向实验](21-native-navigation-lab.md) | 请求方法、画面、返回守卫、浏览器记录和原始 Promise 能否同时正确？ |
| 22 | [路由器与浏览器的提交边界](22-precommit.md) | 怎样避免组件先更新，哪些观察者仍可读到中间值，补偿应如何判断归属？ |
| 23 | [守卫、并发与帧实验](23-precommit-lab.md) | 如何复现五套路由、三份真实构建与两套微前端框架的 304 组结果？ |
| 24 | [Freelog 选型与平台职责](24-freelog-selection.md) | 普通门户与主题插件平台有何差异？除了资源请求，哪些逻辑要留在宿主？ |
| 25 | [8 组文件请求与路径实验](25-freelog-request-lab.md) | 对照 MicroApp 的实际补丁，哪些文件进入加载器，哪些可用 qiankun 的公开接口处理？ |
| 26 | [Freelog 资源网关与浏览器原生请求](26-freelog-native-gateway.md) | 背景图、字体、图片、Worker 与音视频如何寻址、验权和停止交付？ |
| 27 | [qiankun 3 的 History 与 Location 虚拟化](27-qiankun-router-isolation.md) | Vue Router 和 React Router 都使用浏览器模式，怎样让主题使用真实地址、插件独立返回？ |
| 28 | [qiankun 3 的浏览器原生导航隔离](28-qiankun-native-navigation.md) | 链接、表单和刷新为什么绕过 History？怎样只重建一个插件，并保留主题的真实前进记录？ |
| 29 | [qiankun 3 的 DOM 所有权与事件隔离](29-qiankun-dom-ownership.md) | 浮层离开插件以后，谁的窗口、谁的监听、谁来回收？为什么 React 和 Vue 的父级读数不同？ |

## 一张表选择断点

| 最早出错的动作 | 本地 MicroApp | qiankun v3.1.0 |
| --- | --- | --- |
| 打开应用 | [renderApp](../../packages/micro-app2/src/micro_app.ts) → [元素连接](../../packages/micro-app2/src/micro_app_element.ts) | [按路由注册](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/registerMicroApps.ts) 或 [手动加载](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts) |
| 第二个实例等待 | [应用表](../../packages/micro-app2/src/app_manager.ts)、同名实例状态 | [选代](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L159)、[容器占用](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/containerOccupancy.ts) |
| 入口已返回却没显示 | [HTML 装载](../../packages/micro-app2/src/source/loader/html.ts) 与 [资源汇合](../../packages/micro-app2/src/create_app.ts) | [流式写 DOM](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/index.ts)、[入口导出](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L687) |
| 换版后仍拿旧代码 | [sourceCenter](../../packages/micro-app2/src/source/source_center.ts) | [响应缓存](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/fetch-utils/makeFetchCacheable.ts)、[空闲实例](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/idleInstanceCache.ts) |
| 经典全局变量变了 | [with](../../packages/micro-app2/src/sandbox/with/window.ts)、[iframe](../../packages/micro-app2/src/sandbox/iframe/window.ts) | [Compartment](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts)、[Membrane](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts) |
| import 地址或行为异常 | [isTypeModule](../../packages/micro-app2/src/source/scripts.ts) | [模块改写](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts)、[图发布](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1164) |
| 菜单落错地方 | [节点补丁](../../packages/micro-app2/src/source/patch.ts) | [document 代理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts)、[插入点](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts) |
| 其他实例也被染色 | [选择器作用域](../../packages/micro-app2/src/sandbox/scoped_css.ts) | [作用域根](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/container.ts)、[规则转换](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/style.ts) |
| 后退跳错页 | [虚拟历史](../../packages/micro-app2/src/sandbox/router/history.ts) | [真实导航监听](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/navigation/navigation-events.ts)、[活动规则](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/applications/apps.ts) |
| 数据没有更新 | [EventCenter](../../packages/micro-app2/src/interact/event_center.ts) | [更新操作](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L357)、子应用 update |
| 窗口关闭仍有回调 | [CreateApp](../../packages/micro-app2/src/create_app.ts)、[环境释放](../../packages/micro-app2/src/sandbox/with/index.ts) | [插件释放](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L403)、[整代终止](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L281) |

## 落回 Freelog 之前先明确三件事

1. **主题和插件对地址栏的需求不同。** 要给主题原生路径，又要让插件不制造额外后退记录，得先确定 URL 归属和插件内部导航策略。单独替换加载器不会产生这份策略。
2. **一次挂载有多种身份。** 展品版本决定字节，授权上下文决定能否交付，执行实例决定闭包，挂载次数决定这次回调还能否提交，容器决定写到哪里，样式根决定谁会被影响。只用应用名无法代表全部关系。
3. **不要把兼容沙盒当作第三方权限系统。** 两边的样本都能收到宿主传入的函数，部分路径能拿到相同的可变对象。要约束不受信任的应用，另读[运行时安全与信任研究](../research/runtime/README.md)。

当前结论限定在 [MicroApp 本地分支与产物](../microapp/07-版本基线.md)及 [qiankun 固定提交](../qiankun-v3/README.md)。前三篇采用同一合成阅读器，04 至 05 增加沙盒包直调和真实主题片段。06 至 07 用真实 React、Vue、小说与插件提示函数继续追踪 DOM 与 CSS。08 至 09 复核事件传播、异步归属与完整退出。10 至 11 从原生微任务与 Zone.js 追到多插件并发、真实签约队列与正文更新。12 至 13 以同一对插件比对作用域、DOM 与模块缓存。14 至 15 检查主题路由表、插件返回和深链刷新。16 至 17 保留应用的浏览器路由，验证按实例分配的虚拟历史与守卫补偿。18 至 19 继续跟踪原生模块、全局捕获和文档导航。20 至 21 从插件点击追到浏览器提交、服务端收到的表单和连续返回。22 至 23 检查原子提交、并发回滚与帧采样。没有做完整产品性能排名或迁移决策。

[开始 · 一份应用的两次挂载](01-loading-and-lifecycle.md)
