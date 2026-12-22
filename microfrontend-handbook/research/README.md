# 微前端、运行时与可信渲染研究

[手册首页](../README.md) · [按问题查资料](../reference/README.md) · [按研究轮次回顾](../reference/课程设计.md#研究轮次)

这组研究可以从第 12 课后独立阅读。按下表选择问题，进入专题后按文件序号阅读。同号的设计、清单与实测可以对照查阅。

## 三条阅读路线

| 方向 | 适合解决的问题 |
| --- | --- |
| [微前端基础与隔离](microfrontend/README.md) | 从 Vue、React 的一段界面更新出发，追到布局测量、事件分发和实例退出。 |
| [Freelog 运行时](runtime/README.md) | 从展品加载到实例销毁，划清授权、SDK 和第三方代码的权限边界。 |
| [可信渲染与音视频](trusted-rendering/README.md) | 从小说翻页、频谱和字幕出发，区分主题可设计的界面与宿主保管的内容。 |

## 框架实现单独查阅

[MicroApp 本地分支](../microapp/README.md) · [qiankun 3.1.0](../qiankun-v3/README.md) · [实现对照与浏览器记录](../framework-comparison/README.md)

## 从具体问题进入

### [微前端基础与隔离](microfrontend/README.md)

| 专题 | 先想清楚的问题 |
| --- | --- |
| [01 Worker 与 Remote DOM](microfrontend/01-remote-dom/README.md) | Vue 和 React 在 Worker 里更新界面，谁持有真实 DOM？ |
| [02 同步布局测量](microfrontend/02-layout-measurement/README.md) | Worker 如何在同一次调用中拿到真实坐标？ |
| [03 高频交互与渲染调度](microfrontend/03-render-scheduling/README.md) | 同步请求变少后，为什么滑块和 Tooltip 仍可能不同步？ |
| [04 iframe、路由与跨窗口浮层](microfrontend/04-iframe-integration/README.md) | 如何让主题像普通网页一样导航，让插件浮层越过边界？ |
| [05 JavaScript 隔离与生命周期](microfrontend/05-javascript-sandbox/README.md) | 多个应用如何隔离全局状态、共享能力并在退出时回收资源？ |

### [Freelog 运行时](runtime/README.md)

| 专题 | 先想清楚的问题 |
| --- | --- |
| [01 资源加载、授权与会话](runtime/01-resource-authorization/README.md) | 展品换版、签约、登录与切换账号时，谁能继续读取资源？ |
| [02 运行时内核与 SDK](runtime/02-runtime-kernel/README.md) | 如果运行时可以按版本独立发布，内核还需要承担哪些职责？ |
| [03 安全隔离与信任模型](runtime/03-security-trust/README.md) | 第三方主题能操作界面时，哪些能力和内容仍应由平台保管？ |

### [可信渲染与音视频](trusted-rendering/README.md)

| 专题 | 先想清楚的问题 |
| --- | --- |
| [01 可信内容与声明式协议](trusted-rendering/01-rendering-protocol/README.md) | 如何让主题设计阅读和播放界面，同时让宿主保管原文与媒体？ |
| [02 场景图、交互与动画](trusted-rendering/02-scene-interaction/README.md) | 如何把图层、手势、状态和连续动画组合成可中断的交互？ |
| [03 GPU 与独立渲染线程](trusted-rendering/03-gpu-rendering/README.md) | 主线程繁忙时，谁负责绘制、输入预测和停止输出？ |
| [04 音视频管线与流式交付](trusted-rendering/04-media-pipeline/README.md) | 如何让频谱、歌词、音画和分段授权共用一条可靠的时间线？ |
| [05 DRM 与受保护输出](trusted-rendering/05-media-protection/README.md) | 如何选择多 DRM 路径，并在换钥、全屏或投送时控制授权？ |
| [06 内容生产与授权交付](trusted-rendering/06-content-delivery/README.md) | 如何从一次上传生成可复用密文，并在换版与撤权后安全回收？ |

## 如何使用这些结论

- **设计新运行时**　从[独立内核](runtime/02-runtime-kernel/04-independent-kernel.md)读到[信任模型](runtime/03-security-trust/01-trust-model.md)和[付费内容交付](runtime/03-security-trust/02-paid-content-delivery.md)。旧 SDK 兼容和迁移实验保留作历史对照。
- **复核一次实验**　先读同号的 `.md`，再看 `.validation.md` 的环境、输入与结果。`.inventory.md` 列出逐项接口。专题内按阅读顺序编号，研究轮次记录原始实验顺序。

## 基础技术资料

[浏览器](browser-evidence.md) · [Vite](vite-evidence.md) · [Vue](vue-evidence.md) · [React](react-evidence.md)
