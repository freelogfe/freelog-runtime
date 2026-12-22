# MicroApp 与 qiankun 3.1.0 实现对照

[手册首页](../README.md) · [只读 MicroApp](../microapp/README.md) · [只读 qiankun](../qiankun-v3/README.md)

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

当前结论限定在 [MicroApp 本地分支与产物](../microapp/07-版本基线.md)及 [qiankun 固定提交](../qiankun-v3/README.md)。前三篇采用同一合成阅读器，后两篇增加沙盒包直调和真实主题片段。没有做完整产品性能排名或迁移决策。

[开始 · 一份应用的两次挂载](01-loading-and-lifecycle.md)
