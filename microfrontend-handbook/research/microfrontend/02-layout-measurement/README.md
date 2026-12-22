# 02 同步布局测量

[研究总目录](../../README.md) · [微前端基础与隔离](../README.md)

**Worker 如何在同一次调用中拿到真实坐标？**

用一个刚改完样式就读取坐标的例子，解释哪些读请求能复用，哪些必须等待。再检查开窗登录和资源加载所依赖的部署条件。

## 阅读顺序

| 编号 | 原始轮次 | 阅读目标 | 正文与清单 | 实测与复核 |
| --- | --- | --- | --- | --- |
| 01 | 第 4 轮 | 理解同步布局测量 | [读写顺序、滚轮、性能和开窗限制](01-layout-bridge.md) | [14 条交互路径](01-layout-bridge.validation.md) |
| 02 | 第 5 轮 | 保持节点页面现有跨源策略 | [专用 Worker 与 Service Worker 协作](02-layout-relay.md) | [登录窗口、资源、故障和延迟验收](02-layout-relay.validation.md) |
| 03 | 第 6 轮 | 优化无隔离同步测量 | [预测下一次读取并处理临时定位](03-layout-performance.md) | [交互计时、失效反例与压力测试](03-layout-performance.validation.md) |

[上一专题 · Worker 与 Remote DOM](../01-remote-dom/README.md) · [返回 · 微前端基础与隔离](../README.md) · [下一专题 · 高频交互与渲染调度](../03-render-scheduling/README.md)
