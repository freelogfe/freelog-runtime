# 05 JavaScript 隔离与生命周期

[研究总目录](../../README.md) · [微前端基础与隔离](../README.md)

**多个应用如何隔离全局状态、共享能力并在退出时回收资源？**

对照 Proxy、同源 Window Realm 和跨站 iframe，分别解释对象身份、同步调用、权限和销毁后的引用。第三方权限设计继续读运行时的安全与信任专题。

**本地 MicroApp 的实现单列在框架目录。** [沿源码拆解两套沙盒](../../../microapp/01-sandbox.md)，再回看本目录的四个专题。

## 阅读顺序

| 编号 | 原始轮次 | 阅读目标 | 正文与清单 | 实测与复核 |
| --- | --- | --- | --- | --- |
| 01 | 第 19 轮 | 插件退出后回收后台任务，保留原生执行顺序 | [JavaScript 副作用与资源生命周期](01-side-effects.md) | [定时器、观察器、Fetch、WebSocket、Worker 与 Promise 实验](01-side-effects.validation.md) |
| 02 | 第 20 轮 | 不同应用隔离全局、原型、SDK 和模块状态 | [Proxy、Window Realm 与跨站 iframe](02-realm-isolation.md) | [双项目并行、文档换代与堆路径](02-realm-isolation.validation.md) |
| 03 | 第 21 轮 | 保留 freelogApp 调用写法和可观察行为 | [跨 Realm 通信与对象代理](03-realm-bridge.md) · [接口分类](03-realm-bridge.inventory.md) | [同步读、微任务、登录回调和对象回收](03-realm-bridge.validation.md) |
| 04 | 第 22 轮 | 给完整应用保留独立文档，并定位原沙盒残留 | [同源独立 Window Realm 运行时](04-window-runtime.md) | [ESM、DOM、同步 API 与销毁对照](04-window-runtime.validation.md) |

[上一专题 · iframe、路由与跨窗口浮层](../04-iframe-integration/README.md) · [返回 · 微前端基础与隔离](../README.md) · [框架源码 · MicroApp](../../../microapp/README.md)
