# Freelog 运行时

[研究总目录](../README.md) · [手册首页](../../README.md)

先追踪一份展品如何随版本和账号切换，再看内核如何挂载应用、收回能力。设计新版本时优先读独立内核和信任模型。

## 专题顺序

- [01 资源加载、授权与会话](01-resource-authorization/README.md)　展品换版、签约、登录与切换账号时，谁能继续读取资源？
- [02 运行时内核与 SDK](02-runtime-kernel/README.md)　如果运行时可以按版本独立发布，内核还需要承担哪些职责？
- [03 安全隔离与信任模型](03-security-trust/README.md)　第三方主题能操作界面时，哪些能力和内容仍应由平台保管？

## 按问题直达原文

### [01 资源加载、授权与会话](01-resource-authorization/README.md)

- 想让原 Vite 产物按展品和依赖取文件，读[同源资源网关与原生 ESM](01-resource-authorization/01-resource-gateway.md)，再核对[双项目分块、前端库、撤权与登录回跳](01-resource-authorization/01-resource-gateway.validation.md)。
- 想知道签约后何时重载、换号时怎样回收，读[真实授权链与实例生命周期](01-resource-authorization/02-authorization-lifecycle.md)，再看[开发节点观测和双项目对照](01-resource-authorization/02-authorization-lifecycle.validation.md)。
- 想让展示版本切换时的分块仍然一致，读[不可变资源快照与服务端授权网关](01-resource-authorization/03-immutable-snapshots.md)，再看[撤权补发、缓存与新旧共存实验](01-resource-authorization/03-immutable-snapshots.validation.md)。
- 登录回调里有异步购买，先看[登录与授权切换的设计](01-resource-authorization/04-login-session.md)，再用[并发登录、私密节点与换号实测](01-resource-authorization/04-login-session.validation.md)判断哪些操作能够延续。

### [02 运行时内核与 SDK](02-runtime-kernel/README.md)

- 想从零读懂下一代运行时，先看[最小内核的边界、流程与源码](02-runtime-kernel/01-minimal-kernel.md)，再按[双项目和 micro-app2 对照](02-runtime-kernel/01-minimal-kernel.validation.md)检查哪些行为可以迁移。
- 想知道旧主题能否直接接入新内核，先查[freelogApp 兼容层设计](02-runtime-kernel/02-sdk-compatibility.md)，再看[65 个成员](02-runtime-kernel/02-sdk-compatibility.inventory.md)和[两套项目的实测差异](02-runtime-kernel/02-sdk-compatibility.validation.md)。
- 设计新版本运行时，先看[节点选版与同版插件挂载](02-runtime-kernel/03-theme-migration.md)，再核对[小说、音乐、播客和三款插件的真实构建实验](02-runtime-kernel/03-theme-migration.validation.md)。
- 如果允许改造主题与插件，从[脱离 micro-app2 的独立内核和新 SDK](02-runtime-kernel/04-independent-kernel.md)开始，再看[六个工程改造后的验证结果](02-runtime-kernel/04-independent-kernel.validation.md)。

### [03 安全隔离与信任模型](03-security-trust/README.md)

- 接入第三方主题和插件前，先确定[跨站隔离、信任模型和同步 SDK 的边界](03-security-trust/01-trust-model.md)，再核对[浏览器与授权网关的拒绝路径](03-security-trust/01-trust-model.validation.md)。
- 想让主题自己设计阅读器和播放器，又不向它交付付费内容，先看[付费资源的安全交付](03-security-trust/02-paid-content-delivery.md)，再看[正文、音频、视频与撤权实测](03-security-trust/02-paid-content-delivery.validation.md)。

[上一方向 · 微前端基础与隔离](../microfrontend/README.md) · [研究总目录](../README.md) · [下一方向 · 可信渲染与音视频](../trusted-rendering/README.md)
