# 03 安全隔离与信任模型

[研究总目录](../../README.md) · [Freelog 运行时](../README.md)

**第三方主题能操作界面时，哪些能力和内容仍应由平台保管？**

以小说正文和播放器为例，分别列出主题可读的数据、可请求的动作、宿主保留的内容，以及授权失效后要停止的输出。

## 阅读顺序

| 编号 | 原始轮次 | 阅读目标 | 正文与清单 | 实测与复核 |
| --- | --- | --- | --- | --- |
| 01 | 第 31 轮 | 第三方应用如何隔离，哪些 SDK 能力仍可同步 | [跨站执行与信任模型](01-trust-model.md) | [窗口、端口与网关权限实测](01-trust-model.validation.md) |
| 02 | 第 32 轮 | 如何保留阅读与播放界面，又不向第三方交付原文和媒体 | [付费资源的安全交付](02-paid-content-delivery.md) | [六个工程的内容隔离与撤权实测](02-paid-content-delivery.validation.md) |

[上一专题 · 运行时内核与 SDK](../02-runtime-kernel/README.md) · [返回 · Freelog 运行时](../README.md) · [下一专题 · 可信内容与声明式协议](../../trusted-rendering/01-rendering-protocol/README.md)
