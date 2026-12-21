# 微前端手册 · 从双栏阅读器到 Freelog 运行时

同一本书打开两栏。B 翻到第 2 章，A 打开批注并发出请求。关闭 A 后，用原来的名字重新打开它。旧请求终于带着第 99 章回来了。

**这时谁还能改页面？** 从这里出发，你会画出浏览器里的对象关系，独立设计一个能容纳 Vue 和 React 的宿主，再拿自己的设计去检查本地 MicroApp，最后处理 Freelog 节点上的真实问题。

**[从第 01 课开始 →](foundations/01.md)**　每课沿页尾进入下一课。读到“深读”时可以直接跳过，主线所需的推导都留在正文。

全书分为四个阶段、十个模块、二十三课。[查看模块与文件的完整设计](reference/课程设计.md)可以先了解每课的输入、推导和交付物。

## 第一阶段　先弄清浏览器里发生了什么

| 模块 | 按顺序读 | 读完能做什么 |
| --- | --- | --- |
| 一　代码与实例 | [01 同一入口，两份进度](foundations/01.md) → [02 已经退出的 A](foundations/02.md) | 画出模块、实例和迟到请求之间的引用 |
| 二　一次翻页 | [03 Vite 发出哪些请求](foundations/03.md) → [04 Vue 何时更新](foundations/04.md) → [05 React 何时提交](foundations/05.md) | 定位失败发生在加载、状态更新还是渲染 |
| 三　共享页面 | [06 地址和视图](foundations/06.md) → [07 批注和样式](foundations/07.md) → [08 状态和订阅](foundations/08.md) | 写清 A 退出时谁删除什么，B 要留下什么 |

**停下来试一次**　在[双栏阅读器实验](reader-lab/README.md)里放行旧请求。只看页面没跳到第 99 章够不够？用宿主记录补一项证据。

## 第二阶段　不依赖现成引擎，设计一个宿主

| 模块 | 按顺序读 | 读完能做什么 |
| --- | --- | --- |
| 四　选型与协议 | [09 什么时候值得拆](architecture/09.md) → [10 两种框架的挂载协议](architecture/10.md) | 决定交付单元，定义占位、就绪、取消与释放 |
| 五　共存与交付 | [11 隔离与可恢复地址](architecture/11.md) → [12 失败恢复和版本回退](architecture/12.md) | 验证后退不丢进度，旧页面还能继续翻页 |

**先交设计再看实现**　完成[综合题的前五问](reference/practice/综合设计题.md#q1)。拿掉“独立发布”的需求，你还会坚持原来的架构吗？

## 第三阶段　沿实际操作读本地 MicroApp

| 模块 | 按顺序读 | 读完能做什么 |
| --- | --- | --- |
| 六　启动 | [13 从 renderApp 到挂载](microapp/13.md) → [14 资源从哪里执行](microapp/14.md) | 在一次白屏中找到最早未满足的条件 |
| 七　执行与归属 | [15 沙箱与原生模块](microapp/15.md) → [16 节点与 CSS](microapp/16.md) | 证明一次写入落在哪个对象，一条规则命中哪个节点 |
| 八　运行与退出 | [17 导航与恢复](microapp/17.md) → [18 消息与清理](microapp/18.md) | 从历史记录还原事件，用实际引用证明应用已退出 |

**验证设计**　做[第六问](reference/practice/综合设计题.md#q6)。挑出自己的协议中一条引擎没有直接保证的行为，写下函数、分支和反例。

## 第四阶段　接管 Freelog 运行时

| 模块 | 按顺序读 | 读完能做什么 |
| --- | --- | --- |
| 九　平台装配 | [19 主题与插件的实例身份](freelog/19.md) → [20 前端库加载](freelog/20.md) | 从展品和依赖追到控制器、文件地址与导出对象 |
| 十　变更判断 | [21 主题可读路由](freelog/21.md) → [22 登录回调](freelog/22.md) → [23 从故障到回退](freelog/23.md) | 判断该改哪一层，并证明浏览器用到了正确产物 |

**结课**　完成[第七问](reference/practice/综合设计题.md#q7)。给别人一份可独立复核的记录，包含失败输入、正常对照、首次偏差、影响范围与回退条件。

## 工作时按需翻查

- 想把 Vue、React 放进 Worker，读[Shopify Remote DOM 专题](research/remote-dom/README.md)。从[原生 DOM 镜像实测](research/remote-dom/native-dom.md)比较[受控插件](research/remote-dom/plugins.md)和[自由主题](research/remote-dom/themes.md)的设计。
- 想知道真实组件库能否直接使用，读[Vue + Element Plus 与 React + Ant Design 双项目实验](research/remote-dom/ui-projects.md)，再看[运行时怎样处理路由、样式、表单与弹窗](research/remote-dom/ui-runtime.md)。
- 想排查浮层错位、滚动失步或虚拟表格错行，读[14 条组件交互实测](research/remote-dom/p0-layout.md)与[同步布局测量的实现和部署条件](research/remote-dom/layout-bridge.md)。
- 节点需要保留跨源登录窗口和资源加载方式时，读[无跨源隔离的同步布局](research/remote-dom/layout-relay.md)与[双项目联测](research/remote-dom/relay-validation.md)。
- 想减少 Worker 等待，又担心坐标过期或浮层闪动，读[读取预测和样式恢复](research/remote-dom/layout-performance.md)与[六轮交互计时](research/remote-dom/layout-results.md)。
- 页面仍在刷新，指针却跟不上，读[连续交互的事件和布局路径](research/remote-dom/high-frequency.md)与[滚动、拖拽、动画、鼠标实测](research/remote-dom/motion-results.md)。
- 滑块提示层一边测量一边写样式时，读[主线程布局事务](research/remote-dom/layout-transactions.md)和[双项目对照与反例](research/remote-dom/transaction-results.md)。
- 想知道剩下的等待花在哪里，先[拆开 585 次同步请求](research/remote-dom/sync-waits.md)，再[对照两套应用的实测结果](research/remote-dom/wait-results.md)。
- 想继续消除首次读取的等待，读[主线程提交后的主动布局反馈](research/remote-dom/commit-feedback.md)，再用[手柄与提示层过点延迟](research/remote-dom/feedback-results.md)检查跟手体验。
- 手柄到了、数字还没到，读[主线程与 Worker 的帧协同](research/remote-dom/frame-scheduling.md)，再用[两套项目的逐帧记录](research/remote-dom/frame-results.md)检查松手值和脚本顺序。
- 想让高频输入留在浏览器原生路径，读[Window 渲染与独立计算](research/remote-dom/window-worker.md)，对照[输入积压、沙盒与微任务顺序](research/remote-dom/queue-results.md)。
- 想把主题作为独立网页运行，读[跨站 iframe 的路由、尺寸与浮层](research/remote-dom/iframe-integration.md)，再看[刷新后退、嵌套插件和登录资源实测](research/remote-dom/iframe-results.md)。
- 想弄清点一次后退会发生什么，读[浏览器历史与路由虚拟化](research/remote-dom/history-routing.md)，对照[主题刷新、插件历史、守卫和登录回跳实验](research/remote-dom/history-results.md)。
- 想让下拉框和抽屉越过插件边界，读[跨窗口浮层设计](research/remote-dom/layer-boundary.md)，对照[五类组件的点击、键盘和悬停实验](research/remote-dom/layer-results.md)。
- 想让浮层越界时仍能保留窄屏布局和窗口滚动，读[iframe 视口虚拟化](research/remote-dom/viewport-design.md)，再核对[媒体查询、视口单位和滚动实测](research/remote-dom/viewport-results.md)。
- 菜单已经高亮，按回车却不提交，读[跨文档移动浮层](research/remote-dom/document-migration.md)，再查[焦点、委托和组件重建实测](research/remote-dom/document-results.md)。
- 切换页面后抽屉还在，或刷新后内存持续增长，读[DOM 所有权与生命周期](research/remote-dom/ownership-design.md)，再看[多插件、保活和堆快照对照](research/remote-dom/ownership-results.md)。
- 页面已经退出，旧回调仍能写入或后台连接还在，读[JavaScript 副作用与资源归属](research/remote-dom/effects-design.md)，再用[双项目实验](research/remote-dom/effects-results.md)检查执行顺序、服务端连接和旧文档引用。
- 两个应用共用 SDK、模块互相影响，或移除 iframe 后内存不降，读[JavaScript 执行环境与回收](research/remote-dom/realm-design.md)，再看[Proxy、同源窗口与跨站 iframe 对照](research/remote-dom/realm-results.md)。
- 想知道 freelogApp 能否原样跨窗口调用，读[通信与对象代理](research/remote-dom/bridge-design.md)，用[接口清单](research/remote-dom/bridge-inventory.md)查方法，再核对[登录、订阅与对象身份](research/remote-dom/bridge-results.md)。
- 想给完整主题保留原生文档，读[同源独立窗口架构](research/remote-dom/window-design.md)，再用[双项目与 micro-app2 的对照](research/remote-dom/window-results.md)检查脚本顺序、DOM 归属和旧窗口回收。
- 想让原 Vite 产物按展品和依赖取文件，读[同源资源网关与原生 ESM](research/remote-dom/gateway-design.md)，再核对[双项目分块、前端库、撤权与登录回跳](research/remote-dom/gateway-results.md)。
- 想知道签约后何时重载、换号时怎样回收，读[真实授权链与实例生命周期](research/remote-dom/chain-design.md)，再看[开发节点观测和双项目对照](research/remote-dom/chain-results.md)。
- 想让展示版本切换时的分块仍然一致，读[不可变资源快照与服务端授权网关](research/remote-dom/snapshot-design.md)，再看[撤权补发、缓存与新旧共存实验](research/remote-dom/snapshot-results.md)。
- 想从零读懂下一代运行时，先看[最小内核的边界、流程与源码](research/remote-dom/kernel-design.md)，再按[双项目和 micro-app2 对照](research/remote-dom/kernel-results.md)检查哪些行为可以迁移。
- 登录回调里有异步购买，先看[登录与授权切换的设计](research/remote-dom/session-design.md)，再用[并发登录、私密节点与换号实测](research/remote-dom/session-results.md)判断哪些操作能够延续。
- 想知道旧主题能否直接接入新内核，先查[freelogApp 兼容层设计](research/remote-dom/sdk-design.md)，再看[65 个成员](research/remote-dom/sdk-inventory.md)和[两套项目的实测差异](research/remote-dom/sdk-results.md)。
- 设计新版本运行时，先看[节点选版与同版插件挂载](research/remote-dom/migration-design.md)，再核对[小说、音乐、播客和三款插件的真实构建实验](research/remote-dom/migration-results.md)。
- 如果允许改造主题与插件，从[脱离 micro-app2 的独立内核和新 SDK](research/remote-dom/independent-design.md)开始，再看[六个工程改造后的验证结果](research/remote-dom/independent-results.md)。
- 接入第三方主题和插件前，先确定[跨站隔离、信任模型和同步 SDK 的边界](research/remote-dom/trust-design.md)，再核对[浏览器与授权网关的拒绝路径](research/remote-dom/trust-results.md)。
- 想让主题自己设计阅读器和播放器，又不向它交付付费内容，先看[付费资源的安全交付](research/remote-dom/delivery-design.md)，再看[正文、音频、视频与撤权实测](research/remote-dom/delivery-results.md)。
- 遇到故障，从[症状与第一份证据](reference/README.md)进入。已知道函数名就查[源码职责索引](reference/13-术语与源码索引.md)。
- 想核对实验结论，查看[验证记录与适用范围](reference/validation.md)。教学宿主直接装配阅读器，真实节点由主应用装配主题，再由主题挂载插件。
- 准备维护这本手册，先看[课程设计与文件分工](reference/课程设计.md)。那里写明每个模块的输入、每个文件负责的问题，以及下一课会拿走什么。
