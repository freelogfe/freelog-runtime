# 04 音视频管线与流式交付

[研究总目录](../../README.md) · [可信渲染与音视频](../README.md)

**如何让频谱、歌词、音画和分段授权共用一条可靠的时间线？**

任选一次跨段拖动，算出目标音频采样和视频帧，再检查切档、缓存回收与撤权。最后比较 WebCodecs、MSE 和原生播放各自的适用条件。

## 阅读顺序

| 编号 | 原始轮次 | 阅读目标 | 正文与清单 | 实测与复核 |
| --- | --- | --- | --- | --- |
| 01 | 第 40 轮 | 主线程错过鼓点时如何保持真实频谱、歌词和受控播放 | [AudioWorklet、Worker 与 GPU 管线](01-audio-pipeline.md) | [音画配对、短租失效与静音实测](01-audio-pipeline.validation.md) |
| 02 | 第 41 轮 | 拖到指定位置后应听到哪个采样、显示哪一帧 | [WebCodecs 自主解码与音频主时钟](02-webcodecs-player.md) | [换音与指示灯、连续拖动和撤权实测](02-webcodecs-player.validation.md) |
| 03 | 第 42 轮 | 从 90 分钟时间轴直接跳到第 3723 秒，怎样保持播放与授权连续 | [流式解复用、分段授权与自适应码率](03-adaptive-streaming.md) | [起播、切档、跨段定位与缓存回收](03-adaptive-streaming.validation.md) |
| 04 | 第 43 轮 | 同一批媒体段如何同时支持 HLS、DASH 和三种播放引擎 | [CMAF、分轨与生产交付架构](04-cmaf-hls-dash.md) | [六条播放路径与三个实际故障](04-cmaf-hls-dash.validation.md) |

[上一专题 · GPU 与独立渲染线程](../03-gpu-rendering/README.md) · [返回 · 可信渲染与音视频](../README.md) · [下一专题 · DRM 与受保护输出](../05-media-protection/README.md)
