# 01 资源加载、授权与会话

[研究总目录](../../README.md) · [Freelog 运行时](../README.md)

**展品换版、签约、登录与切换账号时，谁能继续读取资源？**

跟踪一次登录后继续购买的操作，区分资源版本、用户会话和授权状态。切换账号后，逐项检查动态分块、缓存与未完成的订单。

## 阅读顺序

| 编号 | 原始轮次 | 阅读目标 | 正文与清单 | 实测与复核 |
| --- | --- | --- | --- | --- |
| 01 | 第 23 轮 | 原样加载展品包，隔离同名文件并保留登录流程 | [同源资源网关与原生 ESM](01-resource-gateway.md) | [分块、CSS、前端库、撤权和登录回跳](01-resource-gateway.validation.md) |
| 02 | 第 24 轮 | 展品换版、签约、撤权与切换账号后如何恢复 | [真实授权链与实例生命周期](02-authorization-lifecycle.md) | [开发节点观测、异步依赖与双项目回归](02-authorization-lifecycle.validation.md) |
| 03 | 第 25 轮 | 版本固定后如何撤权、复用字节与切换加载器 | [不可变快照与服务端授权网关](03-immutable-snapshots.md) | [真实分块、通知补发、缓存与新旧共存](03-immutable-snapshots.validation.md) |
| 04 | 第 27 轮 | 登录后继续购买，换账号后隔离数据 | [会话、授权与订单的执行顺序](04-login-session.md) | [并发登录、私密节点、退出换号和交易验证](04-login-session.validation.md) |

[上一专题 · JavaScript 隔离与生命周期](../../microfrontend/05-javascript-sandbox/README.md) · [返回 · Freelog 运行时](../README.md) · [下一专题 · 运行时内核与 SDK](../02-runtime-kernel/README.md)
