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
| 评估把 UI 逻辑移入 Worker | [Remote DOM 源码路径](../research/remote-dom/protocol.md) · [Vue 和 React 接入](../research/remote-dom/integration.md) · [性能与兼容性](../research/remote-dom/measurements.md) |
| 希望照常写原生标签 | [原生 DOM 镜像](../research/remote-dom/native-dom.md) · [七组实验](../research/remote-dom/native-lab.md) · [受控插件](../research/remote-dom/plugins.md) · [自由主题](../research/remote-dom/themes.md) |
| 判断组件库在 Worker 内能跑到哪一步 | [两份 Vite 站点](../research/remote-dom/ui-projects.md) · [13 组环境开关](../research/remote-dom/ui-runtime.md) |
| 核对浮层与表格的布局测量 | [14 条组件路径](../research/remote-dom/p0-layout.md) · [同步读取与跨源隔离](../research/remote-dom/layout-bridge.md) |
| 无法启用跨源隔离时评估同步布局 | [Service Worker 中继](../research/remote-dom/layout-relay.md) · [登录与资源验收](../research/remote-dom/relay-validation.md) |
| 减少同步等待并检查陈旧坐标 | [按组取值与依赖预测](../research/remote-dom/layout-performance.md) · [六轮计时和异常样本](../research/remote-dom/layout-results.md) |
| 排查连续交互卡顿和松手值错误 | [输入、调度、测量和提交](../research/remote-dom/high-frequency.md) · [逐帧数据与复核方法](../research/remote-dom/motion-results.md) |
| 处理提示层跨线程反复读写 | [主线程布局事务的推导](../research/remote-dom/layout-transactions.md) · [滑块、提示层和回退验证](../research/remote-dom/transaction-results.md) |
| 判断同步等待能否继续消除 | [585 次请求的来源](../research/remote-dom/sync-waits.md) · [合并、补取与失效实测](../research/remote-dom/wait-results.md) |
| 提前测量能否赶上首次读取 | [主线程提交后的反馈协议](../research/remote-dom/commit-feedback.md) · [跟手体验与执行顺序反例](../research/remote-dom/feedback-results.md) |
| 手柄和 Tooltip 为什么差两帧 | [两端帧调度与显示修正](../research/remote-dom/frame-scheduling.md) · [过点拆解、松手与原生 Worker 对照](../research/remote-dom/frame-results.md) |
| 输入积压时，哪些代码值得移到 Worker | [原生窗口、独立计算与隔离边界](../research/remote-dom/window-worker.md) · [两种负载和微任务顺序实验](../research/remote-dom/queue-results.md) |
| 跨站主题如何接近普通页面，哪些交互仍有差异 | [路由与跨窗口协作设计](../research/remote-dom/iframe-integration.md) · [两套应用的 17 组场景](../research/remote-dom/iframe-results.md) |
| 同一个编辑页，为什么刷新后退会丢失草稿 | [浏览器历史与路由虚拟化](../research/remote-dom/history-routing.md) · [29 组历史与守卫对照](../research/remote-dom/history-results.md) |
| 日期面板被插件裁掉，扩大窗口后又挡住宿主按钮 | [窗口尺寸与命中裁剪](../research/remote-dom/layer-boundary.md) · [五类浮层交互实测](../research/remote-dom/layer-results.md) |
| 日历可以展开了，为什么插件变成了桌面布局 | [小视口与同源浮层窗口](../research/remote-dom/viewport-design.md) · [CSS、JS 与滚动读数](../research/remote-dom/viewport-results.md) |
| 浮层移出去后键盘失效，返回页面还有旧遮罩 | [节点归属、焦点与事件委托](../research/remote-dom/document-migration.md) · [菜单按键和销毁重建对照](../research/remote-dom/document-results.md) |
| 保活页面的弹窗丢失，或旧文档一直无法释放 | [实例、文档与浮层的生命周期](../research/remote-dom/ownership-design.md) · [内存探针和堆快照](../research/remote-dom/ownership-results.md) |
| 计时器停了却仍占内存，旧 Promise 覆盖新页面 | [JavaScript 资源归属与退出](../research/remote-dom/effects-design.md) · [回调顺序、连接与请求对照](../research/remote-dom/effects-results.md) |
| 全局名已隔离，SDK、原型和模块状态仍互相影响 | [执行环境与 Window Realm](../research/remote-dom/realm-design.md) · [两套项目并行与回收实测](../research/remote-dom/realm-results.md) |
| 跨窗口调用后，判断、回调顺序或对象相等性改变 | [跨 Realm 桥接](../research/remote-dom/bridge-design.md) · [65 项成员索引](../research/remote-dom/bridge-inventory.md) · [实测记录](../research/remote-dom/bridge-results.md) |
| iframe 已移除，旧文档仍存活或宿主 instanceof 递归 | [同源独立窗口架构](../research/remote-dom/window-design.md) · [本地 micro-app2 对照与堆路径](../research/remote-dom/window-results.md) |
| 同名资源串包、JS 重复执行，或签约后模块重试失败 | [同源资源分流和版本图](../research/remote-dom/gateway-design.md) · [ESM、前端库、授权与登录实验](../research/remote-dom/gateway-results.md) |
| 展品更新混装、旧签约回调误结算、换号残留或库依赖串用 | [授权链和实例的生命周期](../research/remote-dom/chain-design.md) · [真实只读与双框架实验](../research/remote-dom/chain-results.md) |
| 热更新混版、通知丢失、缓存命中后撤权或加载器回退 | [不可变快照与服务端授权网关](../research/remote-dom/snapshot-design.md) · [分块、存储与真实 micro-app2 共存实验](../research/remote-dom/snapshot-results.md) |
| 从多轮实验收敛出可运行的内核，判断旧引擎能否替换 | [内核架构和源码阅读顺序](../research/remote-dom/kernel-design.md) · [双项目、双引擎和组合故障验证](../research/remote-dom/kernel-results.md) |
| 登录后购买中断、签约面板争用、退出换号 | [会话与授权协调](../research/remote-dom/session-design.md) · [续办、私密节点与交易边界验证](../research/remote-dom/session-results.md) |
| SDK 兼容、成员缺失、实例权限与回退 | [兼容层设计](../research/remote-dom/sdk-design.md) · [65 项清单](../research/remote-dom/sdk-inventory.md) · [双项目核对](../research/remote-dom/sdk-results.md) |
| 节点选版、同版插件挂载与登录回跳 | [单版本内核设计](../research/remote-dom/migration-design.md) · [六份构建实测](../research/remote-dom/migration-results.md) |
| 独立内核、SDK 与业务源码改造 | [从阅读器理解实例树](../research/remote-dom/independent-design.md) · [六个工程的浏览器验证](../research/remote-dom/independent-results.md) |
| 第三方应用能读取什么，谁有权签约 | [跨站隔离与信任模型](../research/remote-dom/trust-design.md) · [窗口、权限与同步快照实测](../research/remote-dom/trust-results.md) |
| 主题能否自定义播放器，又看不到付费资源 | [付费内容的交付边界](../research/remote-dom/delivery-design.md) · [正文、音视频与撤权实测](../research/remote-dom/delivery-results.md) |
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
