# 微前端基础与隔离

[研究总目录](../README.md) · [手册首页](../../README.md)

跟着滑块拖动和 Tooltip 定位，从 Worker 镜像读到原生窗口。再用弹窗与页面切换检查 DOM 归属，最后验证销毁时哪些任务仍在运行。

## 专题顺序

- [01 Worker 与 Remote DOM](01-remote-dom/README.md)　Vue 和 React 在 Worker 里更新界面，谁持有真实 DOM？
- [02 同步布局测量](02-layout-measurement/README.md)　Worker 如何在同一次调用中拿到真实坐标？
- [03 高频交互与渲染调度](03-render-scheduling/README.md)　同步请求变少后，为什么滑块和 Tooltip 仍可能不同步？
- [04 iframe、路由与跨窗口浮层](04-iframe-integration/README.md)　如何让主题像普通网页一样导航，让插件浮层越过边界？
- [05 JavaScript 隔离与生命周期](05-javascript-sandbox/README.md)　多个应用如何隔离全局状态、共享能力并在退出时回收资源？

## 按问题直达原文

### [01 Worker 与 Remote DOM](01-remote-dom/README.md)

- 想把 Vue、React 放进 Worker，读[Shopify Remote DOM 专题](01-remote-dom/01-overview.md)。从[原生 DOM 镜像实测](01-remote-dom/06-native-dom.md)比较[受控插件](01-remote-dom/08-controlled-plugins.md)和[自由主题](01-remote-dom/09-free-themes.md)的设计。
- 想知道真实组件库能否直接使用，读[Vue + Element Plus 与 React + Ant Design 双项目实验](01-remote-dom/07-ui-runtime.validation.md)，再看[运行时怎样处理路由、样式、表单与弹窗](01-remote-dom/07-ui-runtime.md)。

### [02 同步布局测量](02-layout-measurement/README.md)

- 想排查浮层错位、滚动失步或虚拟表格错行，读[14 条组件交互实测](02-layout-measurement/01-layout-bridge.validation.md)与[同步布局测量的实现和部署条件](02-layout-measurement/01-layout-bridge.md)。
- 节点需要保留跨源登录窗口和资源加载方式时，读[无跨源隔离的同步布局](02-layout-measurement/02-layout-relay.md)与[双项目联测](02-layout-measurement/02-layout-relay.validation.md)。
- 想减少 Worker 等待，又担心坐标过期或浮层闪动，读[读取预测和样式恢复](02-layout-measurement/03-layout-performance.md)与[六轮交互计时](02-layout-measurement/03-layout-performance.validation.md)。

### [03 高频交互与渲染调度](03-render-scheduling/README.md)

- 页面仍在刷新，指针却跟不上，读[连续交互的事件和布局路径](03-render-scheduling/01-high-frequency-input.md)与[滚动、拖拽、动画、鼠标实测](03-render-scheduling/01-high-frequency-input.validation.md)。
- 滑块提示层一边测量一边写样式时，读[主线程布局事务](03-render-scheduling/02-layout-transactions.md)和[双项目对照与反例](03-render-scheduling/02-layout-transactions.validation.md)。
- 想知道剩下的等待花在哪里，先[拆开 585 次同步请求](03-render-scheduling/03-sync-waits.md)，再[对照两套应用的实测结果](03-render-scheduling/03-sync-waits.validation.md)。
- 想继续消除首次读取的等待，读[主线程提交后的主动布局反馈](03-render-scheduling/04-commit-feedback.md)，再用[手柄与提示层过点延迟](03-render-scheduling/04-commit-feedback.validation.md)检查跟手体验。
- 手柄到了、数字还没到，读[主线程与 Worker 的帧协同](03-render-scheduling/05-frame-scheduling.md)，再用[两套项目的逐帧记录](03-render-scheduling/05-frame-scheduling.validation.md)检查松手值和脚本顺序。
- 想让高频输入留在浏览器原生路径，读[Window 渲染与独立计算](03-render-scheduling/06-window-worker.md)，对照[输入积压、沙盒与微任务顺序](03-render-scheduling/06-window-worker.validation.md)。

### [04 iframe、路由与跨窗口浮层](04-iframe-integration/README.md)

- 想把主题作为独立网页运行，读[跨站 iframe 的路由、尺寸与浮层](04-iframe-integration/01-iframe-integration.md)，再看[刷新后退、嵌套插件和登录资源实测](04-iframe-integration/01-iframe-integration.validation.md)。
- 想弄清点一次后退会发生什么，读[浏览器历史与路由虚拟化](04-iframe-integration/02-history-routing.md)，对照[主题刷新、插件历史、守卫和登录回跳实验](04-iframe-integration/02-history-routing.validation.md)。
- 想让下拉框和抽屉越过插件边界，读[跨窗口浮层设计](04-iframe-integration/03-overlay-boundary.md)，对照[五类组件的点击、键盘和悬停实验](04-iframe-integration/03-overlay-boundary.validation.md)。
- 想让浮层越界时仍能保留窄屏布局和窗口滚动，读[iframe 视口虚拟化](04-iframe-integration/04-viewport.md)，再核对[媒体查询、视口单位和滚动实测](04-iframe-integration/04-viewport.validation.md)。
- 菜单已经高亮，按回车却不提交，读[跨文档移动浮层](04-iframe-integration/05-document-migration.md)，再查[焦点、委托和组件重建实测](04-iframe-integration/05-document-migration.validation.md)。
- 切换页面后抽屉还在，或刷新后内存持续增长，读[DOM 所有权与生命周期](04-iframe-integration/06-dom-ownership.md)，再看[多插件、保活和堆快照对照](04-iframe-integration/06-dom-ownership.validation.md)。

### [05 JavaScript 隔离与生命周期](05-javascript-sandbox/README.md)

- 接手本地 MicroApp，先从[两套沙盒的执行路径](../../microapp/01-sandbox.md)追一次赋值与 DOM 查询，核对[17 组浏览器对照](../../microapp/01-sandbox.validation.md)。
- 页面已经退出，旧回调仍能写入或后台连接还在，读[JavaScript 副作用与资源归属](05-javascript-sandbox/01-side-effects.md)，再用[双项目实验](05-javascript-sandbox/01-side-effects.validation.md)检查执行顺序、服务端连接和旧文档引用。
- 两个应用共用 SDK、模块互相影响，或移除 iframe 后内存不降，读[JavaScript 执行环境与回收](05-javascript-sandbox/02-realm-isolation.md)，再看[Proxy、同源窗口与跨站 iframe 对照](05-javascript-sandbox/02-realm-isolation.validation.md)。
- 想知道 freelogApp 能否原样跨窗口调用，读[通信与对象代理](05-javascript-sandbox/03-realm-bridge.md)，用[接口清单](05-javascript-sandbox/03-realm-bridge.inventory.md)查方法，再核对[登录、订阅与对象身份](05-javascript-sandbox/03-realm-bridge.validation.md)。
- 想给完整主题保留原生文档，读[同源独立窗口架构](05-javascript-sandbox/04-window-runtime.md)，再用[双项目与 micro-app2 的对照](05-javascript-sandbox/04-window-runtime.validation.md)检查脚本顺序、DOM 归属和旧窗口回收。

### 框架实现

- [MicroApp](../../microapp/README.md) 的新版 HTML 仍配旧脚本，先追[加载、执行和缓存](../../microapp/02-source-and-cache.md)。
- [qiankun 3.1.0](../../qiankun-v3/README.md) 的入口、模块和沙盒各自如何工作，见[两个框架的实现对照](../../framework-comparison/README.md)。
- MicroApp 插件已关闭但后台仍在运行，对照[通信与退出路径](../../microapp/03-instance-and-cleanup.md)和[双浏览器实验记录](../../microapp/04-browser-lab.md)。

[研究总目录](../README.md) · [下一方向 · Freelog 运行时](../runtime/README.md)
