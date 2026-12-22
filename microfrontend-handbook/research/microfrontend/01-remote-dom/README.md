# 01 Worker 与 Remote DOM

[研究总目录](../../README.md) · [微前端基础与隔离](../README.md)

**Vue 和 React 在 Worker 里更新界面，谁持有真实 DOM？**

画出一次点击从浏览器到 Worker 再回到页面的路径。分别标出组件协议和原生 DOM 镜像在哪里处理事件、输入和样式。

## 阅读顺序

| 编号 | 原始轮次 | 阅读目标 | 正文与清单 | 实测与复核 |
| --- | --- | --- | --- | --- |
| 01 | 第 1 轮 | 三棵树与宿主职责 | [谁来画出页面](01-overview.md) | 对照三棵树 |
| 02 | 第 1 轮 | 追踪 Shopify 组件协议 | [源码追踪](02-remote-dom-protocol.md) | 追踪一次点击 |
| 03 | 第 1 轮 | 把 Vue 和 React 接入 Worker | [工程接入](03-framework-integration.md) | 检查构建与样式 |
| 04 | 第 1 轮 | 判断批处理的收益与限制 | [性能与失败输入](04-performance.md) | 比较三条路径 |
| 05 | 第 1 轮 | 复核两个框架的事件与更新 | [组件实验](05-component-lab.md) | 重建实验环境 |
| 06 | 第 2 轮 | 保留普通 HTML、SFC 和 JSX | [原生 DOM 镜像](06-native-dom.md) | [七组对照实验](06-native-dom.validation.md) |
| 07 | 第 3 轮 | 验证 Element Plus 和 Ant Design | [路由、动态样式、输入和弹窗的逐项撤除对照](07-ui-runtime.md) | [双项目实验](07-ui-runtime.validation.md) |
| 08 | 路线对照 | 选择平台架构 | [受控插件](08-controlled-plugins.md) | 比较表单、SVG 与同步操作 |
| 09 | 路线对照 | 选择平台架构 | [自由主题](09-free-themes.md) | 比较路由与凭据边界 |

[返回 · 微前端基础与隔离](../README.md) · [下一专题 · 同步布局测量](../02-layout-measurement/README.md)
