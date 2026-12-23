# 05 JavaScript 沙盒实验记录与复跑说明

[框架对照](README.md) · [先读现象与解释](04-js-semantics.md) · [上一轮基线](03-browser-lab.md)

第 50 轮有 33 个场景，Chrome 和 Edge 各运行一遍，共 66 份记录，718 项断言。断言核对的是本版行为，包含预期发生的拒绝、残留和错选根节点。两个浏览器同属 Chromium 家族。**数字不能解释为 718 项功能都没有问题。**

## 1. 先把实验分层

| 层次 | 场景 | 用到哪些真实实现 |
| --- | --- | --- |
| 沙盒包直调 | q-core、q-modules、q-fail、q-probe | 独立打包 packages/sandbox，直接调用 Compartment 和 StandardSandbox。没有外层 loadApp 的资源缓存和重试 |
| 引擎整链 | 作用域、事件、绑定、菱形图、循环图 | 真实 renderApp 或 loadMicroApp，受控同源页面、外部脚本和原生浏览器 |
| 项目片段 | novel、root、private、shared | 两套引擎真实挂载，Git 固定版本提取主题函数。观察器替代完整 ReactDOM、VueRouter、store 与平台 SDK |
| 补充源码 | Markdown、评论插件 | 阅读源码和依赖位置，本轮没有启动完整插件 |

`with-` 和 `iframe-` 表示本地 MicroApp 两条路径，`q-` 表示 qiankun。每个场景使用一次新文档。应用在同场景中复挂时保留宿主。记录服务端路径、业务标记、内外窗口身份、挂载次数和最终响应。浏览器 console、未捕获异常、实验自身失败分别记录。本次没有意外错误，预期的模块初始化失败由样本捕获。

## 2. 场景索引

| 编号 | 记录键 | 改变的条件 | 可独立检查的结果 |
| --- | --- | --- | --- |
| 01–04 | with-scope、with-local、iframe-scope、q-scope | 经典脚本默认配置，对一项预置作用域 | 仅 with-scope 改变宿主原有的 shelf50。四组的显式 title50 写入均未改变宿主值 |
| 05–07 | with-event、iframe-event、q-event | 每个类型用一个回调，各自设置默认、capture、once | 两条 MicroApp 路径在普通卸载后仍收到 capture，复挂后 once 又收到一次。qiankun 本组无残留 |
| 08–10 | with-clean、iframe-clean、q-clean | 加入同一函数与匹配选项的显式移除 | 普通卸载、无重新登记的复挂、完整退出均无旧监听响应 |
| 11 | q-core | 分开执行 transform、evaluate、inactive、active、dispose | transform 只交出字符串。普通 set 锁定后返回 true 但值没变，撤销后旧代理读取抛 TypeError |
| 12 | q-modules | 预取、准备、并发导入、变更 credentials、切实例 | 请求器累计次数 1、1、1、2、3，业务求值 0、0、1、2、3 |
| 13 | q-fail | 首次原路径返回 503，两次同址导入，改查询参数，再用新实例重试 | 同一代两次都收到首个失败，只有一次原路径请求。换键与换实例均成功 |
| 14 | q-probe | 源码主动声明 document，记录生成的模块头 | 两次探测、一次发布，业务只执行一次。终止后被跟踪的模块 URL 剩 0 个 |
| 15–17 | q-binding、q-config、iframe-binding | 写普通配置名、双下划线标志和动态新名，另将标志预置进 globals | qiankun 的标志可由同步刷新改为快照。iframe ESM 中本例三个裸读都取得新值 |
| 18–19 | q-graph、iframe-graph | 菱形静态依赖、并发动态导入、查询参数分叉、复挂与重开 | 两侧与动态导入共享原 store，第二个版本独立。三次挂载的初值 0、1、0 |
| 20–21 | q-cycle、iframe-cycle | A、B 相互静态引用，运行时调用函数读取 | 都返回 ABA。qiankun 的宿主文档生成一个映射条目 |
| 22–23 | q-tdz、iframe-tdz | 把读取移到依赖模块的顶层初始化 | 都捕获 ReferenceError。qiankun 同样有一条映射 |
| 24–27 | with-novel、iframe-novel、q-novel、q-root | 两个同名 root，先按原片段查 ID，再按容器查 | q-novel 的 B 挂载与退出都选到 A。q-root 两处选择恢复正确 |
| 28–30 | with-private、iframe-private、q-private | 播客片段使用各自的 Router 构造器 | 始终调用 A，三次提交均归 A |
| 31–33 | with-shared、iframe-shared、q-shared | 只改为共用同一构造器 | 始终调用 A，提交归属依次 A、B、B，最后一次发生在 B 退出后 |

编号是阅读顺序，实际记录按键访问。

## 3. 如何看懂原始数据

### with-scope 和 q-scope

`trace` 中 scope 对象的字段按以下含义读取。

- `strict` 依次为普通函数的 this 是否 undefined、函数内部显式严格时是否 undefined、顶层 this 是否等于 window。四个经典场景都为 false、true、true。
- `receiver` 三行分别对应成员调用、裸调用、取到局部后调用。每行依次比较 this 与 window、globalThis、undefined。with 的裸调用是三个 false，qiankun 经典裸调用是 true、true、false。
- `clock` 先看写入同一脚本的 Date 身份，再看第二份脚本。`check` 先从子应用判断宿主数组，再反向判断，最后走 Array.isArray。
- `snap.host` 记录宿主的 shelf50、title50、显式应用字段类型和原始 Date 名。需要和子侧的 enter、after 对读。

### q-binding 和 q-graph

`binding.before / after / deleted` 各有六项。依次是普通名、标志名、运行时新名，每一对都按裸读和成员读排列。q-binding 写完为 `["old","new","new","new",null,"new"]`。q-config 只改配置，第三个值变成 old。

`graph.before` 是左右两边读取的值。`after` 为左右读数、动态命名空间的当前值、早先保存的数字。所以首次为 `[1,1,1,0]`，同代复挂为 `[2,2,2,1]`。`same` 和 `lazy` 比较 await 后的对象身份。`stores` 包含原 URL 和带版本 URL 的两次求值。

### 项目片段

`render / remove` 的三个字段为发起应用、节点初次观察所属的容器、调用时 isConnected。观察器用 WeakMap 记下节点引用，已断开的旧节点仍能与第一次选择的对象匹配。`commit` 给出实际进入的 store，`drop` 标记应用退出顺序。

[小说源码](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/index.js#L10-L18)取第 10 至 18 行，只把 JSX 参数换为 null，保留选择节点和挂卸调用。q-root 额外改成接受 container，从本次容器查询。[播客源码](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/main.js#L23-L41)取第 23 至 41 行，保留两项原型修改。片段直接从版本库读取，未改原工作树。

## 4. 构建与复核

| 项目 | 版本与输入 |
| --- | --- |
| MicroApp | 运行时现有 `packages/micro-app2/lib/index.esm.js`，源码基线见[版本说明](../microapp/07-版本基线.md) |
| qiankun | [本地 v3.1.0](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/package.json)，提交 `0a4121cda4af4608729dadc83c2c4a879cd4513e`，另打包 [sandbox 包](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/index.ts) |
| 工具链 | Node 22.18、esbuild 0.21.5，生产常量与第三方锁文件核对方式沿用[第 49 轮](03-browser-lab.md) |
| 浏览器 | Chrome 159.0.8154.110，Edge 139.0.3405.102，headless，1440 × 1080 |
| 主题 | freelog-sample-themes 提交 `fd4fe48a303d93e1d940f63add5f6936a78c4b3c` |
| 插件源码 | freelog-sample-widget 提交 `abde96ac68ea69f0137cd404c89a8a797bcc7ae0` |

本次执行字节的 SHA-256 如下。打包路径等变化可能改变摘要。

```text
MicroApp  e2fbbef4c38ac26a4839f9fea0f0a03832dda81e7f6b73282e851282e72f1a36
qiankun   4afc60644f4b759349f877810dfefa4b0d672ca163103515bc5325b63ca51f72
sandbox   eb2e30cc81a5b882a798a91b9e50d7d05423f461aeb20d878cd98dbee3823852
```

独立交付的 `javascript-sandbox-lab.zip` 含两份 JSON、构建与运行脚本和离线结果页。解压后 `node check.mjs` 只读核对。运行 `node run.mjs D:/appinside/freelog-runtime q-core q-probe` 可在先完成实验构建后单独复测两个场景。完整采集需固定版本的主题仓库，详见附件说明。

本次实验没有运行整套小说、播客页面，也没有连接真实登录、授权和付费资源服务。没有对 WebKit、Firefox、线上 CSP、完整应用性能或 GC 后留存做结论。没有改动两个框架或应用实现。

[返回实现对照](04-js-semantics.md) · [MicroApp 专题](../microapp/README.md) · [qiankun 专题](../qiankun-v3/README.md) · [下一篇 · DOM 与 CSS 沙盒](06-dom-css.md)
