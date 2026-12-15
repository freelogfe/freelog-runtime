# 查资料

[课程首页](../README.md) · [完整源码索引](13-术语与源码索引.md) · [课程设计与文件分工](课程设计.md)

## 先确定最早出错的地方

| 看到了什么 | 第一份证据 | 找到之后 |
| --- | --- | --- |
| 入口返回 200，点下一章没动 | 第一个失败的 JS 或 CSS 的 Initiator | [缺样式实验](../reader-lab/README.md) · [构建深读](../foundations/deep/vite.md) |
| 新 A 出现了旧章节 | 哪一代发出、谁放行、谁写回 | [旧请求复盘](practice/旧请求复盘.md) · [同名控制器](../freelog/19.md) |
| 数据变了，页面没变 | 当时读了哪个响应式值，哪个根完成了提交 | [Vue 更新](../foundations/deep/vue.md) · [React 提交](../foundations/deep/react.md) |
| 手动插入脚本后拿不到库导出 | 节点标记、最终脚本位置、读取导出的窗口 | [DOM 插入](../microapp/16.md) · [前端库](../freelog/20.md) |
| 按一次后退却请求两次 | 恢复前后的两个位置、完整 state、实际收到事件的应用 | [导航回放](../labs/routing.md) · [节点策略](../freelog/21.md) |
| 已登录，某个插件没收到通知 | 文档是否重建、有哪些待完成调用、哪组监听被执行 | [回调时序](../freelog/22.md) |
| 已改源码，浏览器还在跑旧版 | 消费者入口和最终下载的产物 | [补丁验证](../freelog/23.md) · [维护与发布](maintenance/维护与发布.md) |

其他现象查[排障表](maintenance/按症状排障.md)。每次先保留一个失败样本和一个只改变一项条件的正常样本。

## 做一项具体工作

| 我现在要做什么 | 对应资料 |
| --- | --- |
| 查执行环境或构建器的细节 | [浏览器与模块](../foundations/deep/browser.md) · [Vite](../foundations/deep/vite.md) · [Webpack 与 Federation](../foundations/deep/webpack.md) |
| 给设计做评审 | [评审单与反例](design/架构评审.md) · [设计与实现对照](design/设计与实现对照.md) |
| 第一次接入节点 | [平台对象与启动流程](platform/平台对象与启动流程.md) · [插件接入示例](platform/插件接入示例.md) |
| 检查自己是否掌握 | [六道诊断题与最小沙箱](00-学习路线与浏览器基础.md) · [自测与答案](practice/自测与答案.md) · [分阶段综合题](practice/综合设计题.md) |
| 核实当前实现 | [版本基线](maintenance/版本基线.md) · [本地源码清单](../sources.json) · [技术栈清单](../technical-sources.json) · [验证记录](validation.md) |

## 选哪个实验

| 想验证的因果关系 | 实验材料 | 已有结果能证明的范围 |
| --- | --- | --- |
| 去掉宿主后，浏览器或框架是否仍有该行为 | [底层实验记录](practice/底层实验记录.md) · 4319 | 模块身份、组件根、事件与原生 History |
| 同一个阅读动作交给不同适配器会怎样 | [双栏阅读器](../reader-lab/README.md) · 4320 | 独立 Vue、手写宿主两套适配器、引擎 iframe 路径及故障样本 |
| 哪条引擎分支改变了行为 | [引擎实验矩阵](practice/引擎实验矩阵.md) · 4318 | 经典脚本、消息合并、隐藏与重挂。路由另看[回放记录](../labs/routing.md) |

## 核对版本与历史

外部资料按[浏览器](../research/browser-evidence.md)、[Vite](../research/vite-evidence.md)、[Vue](../research/vue-evidence.md)、[React](../research/react-evidence.md)分别记录。实际观测对应各自报告中的版本。较早的数据只用于追溯，见[历史验证](../history/VALIDATION.md)和[旧版修订说明](../history/REVISION-PLAN.md)。
