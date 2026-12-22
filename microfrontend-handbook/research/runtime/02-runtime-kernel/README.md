# 02 运行时内核与 SDK

[研究总目录](../../README.md) · [Freelog 运行时](../README.md)

**如果运行时可以按版本独立发布，内核还需要承担哪些职责？**

设计新内核可以先读 04。01–03 保留与 micro-app2 的对照、65 项旧 SDK 清单和实际主题接入记录，用于追溯当时的设计约束。

## 阅读顺序

| 编号 | 原始轮次 | 阅读目标 | 正文与清单 | 实测与复核 |
| --- | --- | --- | --- | --- |
| 01 | 第 26 轮 | 组装可运行的最小内核 | [架构决策、接口与源码阅读路径](01-minimal-kernel.md) | [双项目与 micro-app2 对照、组合故障和复现](01-minimal-kernel.validation.md) |
| 02 | 第 28 轮 | 旧主题能否沿用 freelogApp，权限怎样收回 | [SDK 兼容层设计](02-sdk-compatibility.md) · [65 项清单](02-sdk-compatibility.inventory.md) | [两套应用的调用、路由与回收对照](02-sdk-compatibility.validation.md) |
| 03 | 第 29 轮 | 节点已按主题选版，新内核应承担哪些职责 | [单版本内核与同版插件挂载](03-theme-migration.md) | [小说、音乐、播客与三款插件实测](03-theme-migration.validation.md) |
| 04 | 第 30 轮 | 允许重写入口与 SDK，怎样完全移除 micro-app2 | [独立内核与实例生命周期](04-independent-kernel.md) | [六个源码工程与两版浏览器实测](04-independent-kernel.validation.md) |

[上一专题 · 资源加载、授权与会话](../01-resource-authorization/README.md) · [返回 · Freelog 运行时](../README.md) · [下一专题 · 安全隔离与信任模型](../03-security-trust/README.md)
