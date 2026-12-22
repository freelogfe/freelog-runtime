# 可信渲染与音视频

[研究总目录](../README.md) · [手册首页](../../README.md)

先确定主题可以声明哪些视觉和交互规则，再看宿主怎样绘制、解码和控制输出。只关心播放交付时，可以直接从音视频管线开始。

## 专题顺序

- [01 可信内容与声明式协议](01-rendering-protocol/README.md)　如何让主题设计阅读和播放界面，同时让宿主保管原文与媒体？
- [02 场景图、交互与动画](02-scene-interaction/README.md)　如何把图层、手势、状态和连续动画组合成可中断的交互？
- [03 GPU 与独立渲染线程](03-gpu-rendering/README.md)　主线程繁忙时，谁负责绘制、输入预测和停止输出？
- [04 音视频管线与流式交付](04-media-pipeline/README.md)　如何让频谱、歌词、音画和分段授权共用一条可靠的时间线？
- [05 DRM 与受保护输出](05-media-protection/README.md)　进入系统全屏或投送到其他设备后，谁负责许可和撤权？
- [06 内容生产与授权交付](06-content-delivery/README.md)　一次上传如何跨节点复用，撤权与旧版本回收怎样互不干扰？

## 按问题直达原文

### [01 可信内容与声明式协议](01-rendering-protocol/README.md)

- 如果还需要分页批注、实时频谱、同步歌词、字幕、弹幕与全屏，继续读[可信内容渲染器](01-rendering-protocol/01-trusted-renderer.md)和[交互与媒体时钟实测](01-rendering-protocol/01-trusted-renderer.validation.md)。
- 想让主题自己画频谱、编排翻页和字幕动画，读[声明式可信渲染协议](01-rendering-protocol/02-declarative-protocol.md)，再用[设计台与真实主题实测](01-rendering-protocol/02-declarative-protocol.validation.md)检查自定义边界。

### [02 场景图、交互与动画](02-scene-interaction/README.md)

- 要组合多个图层、遮罩和渐变，读[场景图与数据绑定](02-scene-interaction/01-scene-graph.md)。用[像素取样与跨站实测](02-scene-interaction/01-scene-graph.validation.md)判断哪些能力必须由宿主保留。
- 想让开发者定义拖动、点按和悬停效果，读[声明式交互与状态机](02-scene-interaction/02-interaction-state-machine.md)，对照[六种交互的真实工程实测](02-scene-interaction/02-interaction-state-machine.validation.md)区分预览、提交和取消。
- 想让翻页和播放器可以中途反悔，读[声明式动画编排与物理引擎](02-scene-interaction/03-motion-engine.md)，再用[连续拖动和卷页实测](02-scene-interaction/03-motion-engine.validation.md)区分输入、绘制和业务提交。

### [03 GPU 与独立渲染线程](03-gpu-rendering/README.md)

- 想知道卷页和频谱该交给谁绘制，读[可信 GPU 渲染架构](03-gpu-rendering/01-gpu-renderer.md)，对照[三种后端与合成线程实测](03-gpu-rendering/01-gpu-renderer.validation.md)区分输入、绘制和呈现。
- 想知道页面卡住时卷页能否继续、撤权何时生效，读[可信渲染线程与主线程解耦](03-gpu-rendering/02-worker-renderer.md)，再看[三类主题的阻塞与输入预测实测](03-gpu-rendering/02-worker-renderer.validation.md)。

### [04 音视频管线与流式交付](04-media-pipeline/README.md)

- 想验证页面阻塞时还能否听到新鼓点、看到歌词换行，以及撤权多久才能停音，读[可信音视频管线](04-media-pipeline/01-audio-pipeline.md)和[频谱、音画偏移与独立停音实测](04-media-pipeline/01-audio-pipeline.validation.md)。
- 想知道拖到 2.35427 秒时如何选帧、裁切音频与同时撤权，读[WebCodecs 自主解码与音频主时钟](04-media-pipeline/02-webcodecs-player.md)和[换音、拖动与停止实测](04-media-pipeline/02-webcodecs-player.validation.md)。
- 想验证长视频如何边收边播、跨段定位和清空付费缓存，读[流式解复用与分段授权](04-media-pipeline/03-adaptive-streaming.md)和[弱网、切档与缓存实测](04-media-pipeline/03-adaptive-streaming.validation.md)。
- 想知道同一份付费视频怎样用 HLS 和 DASH 交付，读[标准媒体封装与引擎选择](04-media-pipeline/04-cmaf-hls-dash.md)和[六条播放路径实测](04-media-pipeline/04-cmaf-hls-dash.validation.md)。

### [05 DRM 与受保护输出](05-media-protection/README.md)

- 想知道付费内容如何接入 EME、全屏与设备投送，读[DRM 与可信渲染架构](05-media-protection/01-drm-eme-cdm.md)和[许可、输出与接管实测](05-media-protection/01-drm-eme-cdm.validation.md)。
- 要让一份展品覆盖 Widevine、FairPlay 和 PlayReady，先看[许可证网关与轮换设计](05-media-protection/02-multi-drm.md)和[换钥卡顿对照](05-media-protection/02-multi-drm.validation.md)。

### [06 内容生产与授权交付](06-content-delivery/README.md)

- 从[上传、生产、授权与回收](06-content-delivery/01-content-platform.md)划分平台和主题职责，再用[六个工程的可复现实验](06-content-delivery/01-content-platform.validation.md)复核转码、加密与密文缓存。

[上一方向 · Freelog 运行时](../runtime/README.md) · [研究总目录](../README.md)
