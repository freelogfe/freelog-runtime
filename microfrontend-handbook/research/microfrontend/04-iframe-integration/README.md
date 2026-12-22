# 04 iframe、路由与跨窗口浮层

[研究总目录](../../README.md) · [微前端基础与隔离](../README.md)

**如何让主题像普通网页一样导航，让插件浮层越过边界？**

选一个嵌套插件里的 Select，依次检查浏览器返回、滚动定位、键盘焦点、关闭与卸载。记录每一步由哪个文档接收事件。

## 阅读顺序

| 编号 | 原始轮次 | 阅读目标 | 正文与清单 | 实测与复核 |
| --- | --- | --- | --- | --- |
| 01 | 第 13 轮 | 让跨站 iframe 接近普通页面 | [主题路由、动态高度、浮层与嵌套协议](01-iframe-integration.md) | [两版 Chromium、双项目及登录资源回归](01-iframe-integration.validation.md) |
| 02 | 第 14 轮 | 让主题和插件各自正确处理返回 | [浏览器历史、状态快照与守卫补偿](02-history-routing.md) | [刷新后退、登录回跳与鉴权对照](02-history-routing.validation.md) |
| 03 | 第 15 轮 | 让插件浮层越过槽位并保留原生操作 | [窗口扩展、命中裁剪与焦点归属](03-overlay-boundary.md) | [五类组件、三层嵌套与悬停反例](03-overlay-boundary.validation.md) |
| 04 | 第 16 轮 | 让应用保留原视口，同时把浮层放到外面 | [双窗口分工与文档边界](04-viewport.md) | [媒体查询、滚动和键盘对照](04-viewport.validation.md) |
| 05 | 第 17 轮 | 浮层换了文档，仍保留键盘、事件和卸载行为 | [DOM 迁移与事件兼容机制](05-document-migration.md) | [焦点轨迹、委托与组件重建](05-document-migration.validation.md) |
| 06 | 第 18 轮 | 多插件与缓存页面共存，避免误删和泄漏 | [DOM 所有权与生命周期](06-dom-ownership.md) | [嵌套弹窗、异步退出与堆快照](06-dom-ownership.validation.md) |

[上一专题 · 高频交互与渲染调度](../03-render-scheduling/README.md) · [返回 · 微前端基础与隔离](../README.md) · [下一专题 · JavaScript 隔离与生命周期](../05-javascript-sandbox/README.md)
