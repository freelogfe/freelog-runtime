# 03 高频交互与渲染调度

[研究总目录](../../README.md) · [微前端基础与隔离](../README.md)

**同步请求变少后，为什么滑块和 Tooltip 仍可能不同步？**

沿着 585 次请求的来源追到剩余等待。比较指针、手柄、提示层的过点时间，再检查松手值和回调顺序。

## 阅读顺序

| 编号 | 原始轮次 | 阅读目标 | 正文与清单 | 实测与复核 |
| --- | --- | --- | --- | --- |
| 01 | 第 7 轮 | 找出滚动、拖拽、动画与鼠标跟随的瓶颈 | [从输入到画面的完整路径](01-high-frequency-input.md) | [双项目逐帧对照](01-high-frequency-input.validation.md) |
| 02 | 第 8 轮 | 减少 Tooltip 定位时同步等待 | [主线程布局事务](02-layout-transactions.md) | [滑块跟手、提示层偏差和回退对照](02-layout-transactions.validation.md) |
| 03 | 第 9 轮 | 追踪剩余 585 次同步请求 | [三个布局时点与输入快照](03-sync-waits.md) | [按请求来源复算收益和额外成本](03-sync-waits.validation.md) |
| 04 | 第 10 轮 | 让首次测量提前返回 | [主线程提交后的主动布局反馈](04-commit-feedback.md) | [约 150 次读取、过点延迟与执行顺序](04-commit-feedback.validation.md) |
| 05 | 第 11 轮 | 让手柄和提示层在同一帧过点 | [主线程与 Worker 的帧协同](05-frame-scheduling.md) | [过点时间、松手值和原生回调差异](05-frame-scheduling.validation.md) |
| 06 | 第 12 轮 | 消除跨线程输入积压 | [Window 原生渲染、独立计算与 JS 隔离](06-window-worker.md) | [双项目跟手体验、检索负载与执行顺序](06-window-worker.validation.md) |

[上一专题 · 同步布局测量](../02-layout-measurement/README.md) · [返回 · 微前端基础与隔离](../README.md) · [下一专题 · iframe、路由与跨窗口浮层](../04-iframe-integration/README.md)
