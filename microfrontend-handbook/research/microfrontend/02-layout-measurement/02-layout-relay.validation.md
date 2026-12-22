# 无隔离同步布局验收 · 两套应用、登录窗口与资源请求

[专题入口](README.md) · [通信实现](02-layout-relay.md) · [上一轮 14 项的判定规则](01-layout-bridge.validation.md)

后续第六轮继续用相同的两个应用，验证了[字段分组和读取预测](03-layout-performance.md)。若关心用户实际能少等多久，直接看[六轮计时与失败样本](03-layout-performance.validation.md)。

**结论**　用 Service Worker 转发专用 Worker 内的同步 XHR，两套应用的 P0 用例在 Chromium 136 和 153 都能通过。无需修改主题组件、添加隔离响应头或改变登录回调。实测打开部分浮层仍要多等几十至一百多毫秒。现阶段适宜在独立实验入口继续验证，不宜直接替换节点运行时。

## 1. 怎么保证对照成立

- 2026-12-16，Windows，Node 22.18，Vite 5.4.21，1200 × 840，DPR 1。Vue 3.5.34 + Element Plus 2.14.0，React 18.3.1 + Ant Design 5.20.6。对应应用的 10 个 dist 文件与上一轮 SHA-256 全部一致。
- 每个样本打开相同路由。`page` 在普通页面执行，`relay` 在 Worker 内按单节点中继同步读取，`prefetch` 增加最近节点预取。这三种方式均未设置 COOP 或 COEP。
- 逐项检查页面没有控制器、Worker 未跨源隔离且没有 SharedArrayBuffer、握手成功、发生真实测量、没有启动降级、HTTP 服务未收到测量 POST。若只是普通页能运行，不能计作 Worker 验收成功。
- 使用浏览器输入协议触发点击、悬停和滚轮。坐标与宽高容差 2 CSS px。检查面板打开、页面滚动 82 px 后的跟随、选中回写、关闭状态、排序、表头、内层滚动量和可见行。覆盖范围见[上一轮方法](01-layout-bridge.validation.md)。

| 场景 | 普通页面 | 单节点中继 | 多节点预取 |
| --- | ---: | ---: | ---: |
| Chromium 153.0.8010.12 主矩阵 | 14/14 | 14/14 | 14/14 |
| Chromium 136.0.7103.25 主矩阵 | 14/14 | 14/14 | 14/14 |
| Chromium 153 下边缘放置浮层 | 10/10 | 10/10 | 10/10 |

以下为 Chromium 153 各路径的同步测量请求次数，单元格中的数字分别对应单节点中继和多节点预取。握手没有计入。

| 组件 | Vue | React | 核心判定 |
| --- | ---: | ---: | --- |
| Select | 123 → 78 | 37 → 30 | 滚动后选中 Beta |
| Dropdown | 110 → 77 | 26 → 21 | 菜单位置随页面变化并执行命令 |
| Tooltip | 45 → 26 | 22 → 17 | 鼠标进入显示 Details，移出隐藏 |
| DatePicker | 79 → 41 | 26 → 21 | 选当月 15 日，日期完整回写 |
| Cascader | 144 → 101 | 36 → 27 | 逐级选中 Alpha/Alpha-One |
| Table | 30 → 23 | 57 → 46 | 60 行排序、纵向 370、表头和表体横向 105 |
| 虚拟表格 | 2 → 2 | 65 → 58 | 1,000 行，内层下滚 840 再回首行，外层不动 |

## 2. 统一登录的验证深度

上一轮隔离方案曾让父页提前读到 closed。本轮直接读取仓库中的 [loginWindow.ts](../../../../packages/freelog-runtime-core/src/structure/loginWindow.ts)、[eventOn.ts](../../../../packages/freelog-runtime-core/src/bridge/eventOn.ts)、[freelogFetch.ts](../../../../packages/freelog-runtime-core/src/structure/freelogFetch.ts) 及 [eventType.ts](../../../../packages/freelog-runtime-core/src/bridge/eventType.ts) 的结果常量。实验包 `build-fixture.mjs` 仅对本地副本替换导入和依赖，编译出的 `fixture-runtime.js` 由宿主测试按钮调用。真实业务源文件未改动。

**两个本机端口代表两个来源。** 它们共享主机名，测试 Cookie 可以跨端口使用。user 页面、当前用户接口、缓存用户、Cookie 读取器、展品元数据和环境 URL 都由本地夹具提供。没有访问真实账号。浏览器窗口、窗口引用、Cookie 存储和网络请求均使用真实浏览器机制。

1. 点击宿主测试按钮发起注册。真实开窗代码先打开空白页，清除 opener 后跳转到另一端口。保留 1,150 ms，跨过两个 500 ms 检查周期。
2. 同时检查浏览器目标列表中子页存在、父页 closed 为 false、没有提前完成、地址包含 autoClose=1。
3. 关闭注册页，模拟当前用户接口返回未登录。确认只完成一次取消，结果为 2。
4. 再打开登录窗口，重复检查。模拟 user 页面写入测试 Cookie 后关闭。跨源请求带上 Cookie，当前用户接口返回测试用户 7，确认只完成一次成功，结果为 0。

两套应用 × 三种执行方式 × 两个 Chromium 版本共 12 组均得到同一回调序列。**覆盖的是宿主开窗、回查和完成通知。** 没有跑线上 user 站点、主题 callLogin 到 UI 的全部桥接、微信回跳、Safari 弹窗拦截、真实子域的 Domain/SameSite 属性及第三方 Cookie 策略。

## 3. 资源路径与凭据

| 检查 | 实测结果 |
| --- | --- |
| 入口 JS、基础 CSS、懒加载 JS、路由 CSS | 主矩阵每次各一次。按 /assets/ 内路径和次数与普通页比较，不含启动脚本和 Service Worker 注册开销 |
| 相对 URL | fetch、new Request、XHR 保留页面基址与 version 查询参数 |
| 跨源资源 | 只在主文档加载的普通图片、样式和传统脚本均生效。跨源 ES 模块在文档与 Worker 内都能加载 |
| 登录凭据 | 允许凭据的 CORS 接口，include 和 XHR withCredentials 返回 signed，omit 返回 guest |
| 范围请求 | 请求 bytes=2-5，收到 206，响应内容 2345。只验证范围请求，没有完整播放媒体 |
| 文件服务 | 已有展品 ID 的地址保留 rev=9。缺少 ID 的地址按现有规则改到展品包路径，附带测试 Cookie |
| 测量端点 | 正常矩阵中服务器未观察到 `POST /_layout/read`。其他资源没有由中继代码代发 |

### 两个由实验层解决的问题

- **目录改变。** 禁用适配后，`fetch('relative.json?version=5')` 到了 `/_layout/relative.json?version=5`。new Request 和 XHR 同样走错目录。恢复字符串 URL 解析后，三者与普通页面一致。
- **重复加载。** 禁用 modulepreload 适配后，两个项目的 Editor 模块都被请求两次。恢复适配后，路由 JS 各一次。此做法会改变预加载时机，实际站点仍需核对首屏并发、相对资源和缓存命中。

### 一个原有的路径判断问题

[freelogFetch.ts](../../../../packages/freelog-runtime-core/src/structure/freelogFetch.ts) 通过完整 URL 的 includes 判断是否已有展品 ID。首次用短 ID 测试时出现过一次未重写，未保存当时动态端口的完整值，不能确定是端口命中。于是将主样本改为 420001，单独构造一个可重复的反例。

| 输入 | 本地服务看到的路径 |
| --- | --- |
| `/chunks/detail.js?rev=5` | `/v2/exhibits/420001/packages/chunks/detail.js`，重写只拼接 pathname，查询参数被丢弃 |
| `/chunks/detail.js?rev=420001` | `/chunks/detail.js?rev=420001`，仅查询参数含 ID 就跳过重写，夹具返回 404 |

这条 404 在普通页和两种中继模式都能复现，验收要求三者行为一致。线上是否失败取决于文件服务实际响应。建议作为独立问题核对路径段和查询参数保留规则。本轮未改变现有资源重写行为。

## 4. 能用和流畅之间还有多少距离

### 一次交互的等待

单独用 Chromium 153 对 Select、Cascader 各重复 3 次。从真实 pointerdown 开始，按动画帧采样，直到连续两次位置和宽高变化小于 1 px、透明度达到 0.9、面板中心可命中。表内取中位数，单位 ms。最后一列只在单独的本机端口用上一轮的隔离响应头做对照。

| 交互 | 普通页面 | 单节点中继 | 多节点预取 | 共享内存合并读取 |
| --- | ---: | ---: | ---: | ---: |
| Vue Select | 209 | 314 | 275 | 225 |
| Vue Cascader | 247 | 350 | 334 | 264 |
| React Select | 167 | 233 | 223 | 177 |
| React Cascader | 193 | 260 | 240 | 190 |

数值包含组件动画、样本等待和采样本身的影响。测试中还有其他浏览器任务并行。它不是 INP、真实首帧或生产基准。单节点方案比普通页面慢约 66–105 ms，预取后差距约为 47–87 ms。

### 主矩阵中的累计同步读取

| 浏览器与策略 | 同步请求 | Worker 累计读取 ms | 单次 P95 ms | 返回 JSON 字符总数 |
| --- | ---: | ---: | ---: | ---: |
| Chromium 153 单节点 | 802 | 1,667 | 3.1 | 1,001,440 |
| Chromium 153 预取 | 568 | 1,494 | 5.5 | 2,149,104 |
| Chromium 136 单节点 | 816 | 2,042 | 4.7 | 1,019,149 |
| Chromium 136 预取 | 577 | 1,513 | 4.1 | 2,212,200 |

按请求统计等待和解码时间，含加载、操作与关闭，不含启动握手。字符数统计响应文本长度，不等于外网流量或进程间实际字节数。153 上预取减少约 29% 往返，回包字符数增至约 2.15 倍，P95 反而变大。下一步应按真实重复读取关系挑选字段和节点，优先压缩样式数据。暂不建议对所有节点默认扩读。

## 5. 出错时能否保住已有路径

| 故障输入 | 实测 |
| --- | --- |
| CSP 使用 worker-src 'none' | 应用执行前改用普通页面，两套应用各验 Select 和虚拟表格，4/4 |
| 专用目录已有其他脚本注册 | 未请求新的 relay.js 或 mirror.js，4/4 按普通页完成 |
| 两个标签页共享同一注册，浏览器停止运行中的 Service Worker | 两个窗口分别打开 Select 和 DatePicker。两套应用的 4 个面板位置都匹配，未混入另一页的面板，测量端点无 HTTP 落地 |
| 刻意不回复测量 | 观察到 504 超时，Worker 主动关闭读取通道。未自动重放业务动作 |

实验包 `reports/main153.json` 与 `main136.json` 对应主矩阵，`edge.json` 对应边缘截图，`latency.json` 保存 48 次打开记录，`platform.json` 与 `platform136.json` 保存联测，`bare.json` 保存撤除资源适配结果。`fallback.json`、`restart.json`、`probes.json` 分别核对启动回退、多窗口及同步读写。

**生产边界**　当前没有覆盖 Firefox、Safari、iPhone 微信、真实 CDN、多个既有 PWA 注册更新、离线安装、长时间滚动和不受信任代码。进入节点试点前，至少需要在实际 HTTPS 测试域核对登录、资源响应和已有 Service Worker 策略，逐端确认不可用时保留原来的运行方式。
