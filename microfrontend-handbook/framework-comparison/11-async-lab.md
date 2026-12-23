# 11 异步上下文与资源所有权的 63 个实验

[对照目录](README.md) · [设计结论](10-async-ownership.md) · [原生基线](../foundations/deep/async-execution.md) · [Zone.js 源码](../foundations/deep/zone-js.md)

**每款浏览器 63 个场景、877 项行为断言，共 126 份记录、1,754 项断言。** 本次两份 `cases` 逐项相同，未捕获页面错误和浏览器错误均为空。撤销后的预期 TypeError 在探针内捕获。断言包括已知的串读、过期操作和残留，全部满足只代表复现结果与记录相符。

## 1. 怎样读一行证据

`trace` 每行依次是挂载标签、动作、可选值。A1、B1、A2 在原始记录中为 alpha1、beta1、alpha2。标签来自挂载时保留的闭包，**不靠被测的临时应用名、window 或 Zone 推断**。`host` 是宿主。`snap` 保存构造器、队列、句柄状态等补充观察。`network` 仅列实验服务器记录的应用请求，未统计全部浏览器流量。

| 比较组 | 启动路径 | 普通退出 | 完整退出 |
| --- | --- | --- | --- |
| native | 普通页面直接执行入口和钩子，共用宿主 window | 调 unmount 并移除容器内容 | 相同操作，刻意不模拟沙盒 |
| with | 本地 MicroApp renderApp，UMD 钩子 | unmountApp，destroy 为 false | destroy 为 true |
| iframe | 同上，启用 iframe，指定同源空白执行文档 | 同上 | 同上 |
| q | qiankun 3.1.0 loadMicroApp，默认标准沙盒 | 句柄 unmount | 句柄 unload |

每个场景使用新文档。容器为 main 和 aside，A 先于 B。测试主动保留若干闭包和宿主引用，用于观察旧函数能做什么。这里无法据此推算生产堆大小、GC 时间或恶意代码的隔离强度。除 q-esm 和 q-esmzone 使用模块入口外，框架组均为经典脚本。

| 场景后缀 | 每个浏览器的数量 | 刻意改变的变量 |
| --- | ---: | --- |
| order、orderzone | 8 | 只改变宿主是否预装 Zone.js，剔除事件和计时器干扰 |
| scope、zone、q-esm、q-esmzone | 10 | 插件区、完成者、原生与降级、经典与模块 |
| realm | 4 | 同一函数分别等待本地或宿主的已兑现 Promise |
| lookup | 2 | 仅 MicroApp，缓存方法与现场方法，在同一个恢复栈中重入 B |
| warm、cold 及各自的 guard | 16 | 同名再挂载，旧回调登记前是否检查身份 |
| q-twins、q-twinsguard、q-pending | 3 | 同名双容器和挂载期间终止 |
| auth、authguard | 8 | 同一授权完成后如何定位消费者 |
| markdown、markdownfix | 8 | 同一次挂载中按相反顺序交付两份依赖 |
| native-stack、ticket、tap、lease | 4 | 原生反例和受控清理模型 |

## 2. 第一组，执行顺序和上下文是两列

### 四项最小序列

先 `Promise.resolve().then`，再启动 `await 0`，再 `queueMicrotask`，最后第二个已兑现 Promise 的 then。同步段结束后，宿主记录 returned。下面只列 returned 之后的四项。

| 环境 | order | orderzone |
| --- | --- | --- |
| native | then1 → await0 → micro → then2 | then1 → micro → then2 → await0 |
| with | then1 → await0 → micro → then2 | then1 → micro → then2 → await0 |
| iframe | then1 → await0 → micro → then2 | then1 → await0 → micro → then2 |
| q | then1 → await0 → micro → then2 | then1 → micro → then2 → await0 |

### 同一异步源，两个订阅者，第三方完成

宿主在加载补丁前保存 P。用 `new P` 建一份 gate。A、B 先后在自己的 run 里登记，resolver 先同步派发一次宿主事件，再放行 gate。未装补丁的 scope 和 q-esm 不创建区，区名以短横线表示。每次都由**同一个宿主函数**取当前区。表内展示 A，B 的对应值为 beta。

| A 的探针 | native-zone、with-zone、q-zone、q-esmzone | iframe-zone |
| --- | --- | --- |
| 同步开始和结束 | alpha | alpha |
| 应用本地 then1、micro、then2、lower、timer | alpha | 根区 |
| await0、awaitP、thenable 的调用及 awaitObj | 根区 | 根区 |
| 宿主目标上的事件、样本里的观察器 | alpha | alpha |
| gateThen、gateAwait | alpha、根区 | alpha、根区 |
| 同一 gate 的两项先后 | gateAwait → gateThen | gateThen → gateAwait |
| A 的 then1 相对 B 的 event | 更早 | 更晚 |

未加载时这五种执行位置都先 gateThen 后 gateAwait，A 的 then1 都在 B 的 event 之后。`lower` 是 esbuild 只将一个 `await 0` 函数降级到 es2016 的结果，其余探针保留原生语法。`identity` 五个值依次为全局 Promise 是否等于 P、原生 async 返回物构造器是否等于当前全局 Promise、是否等于 P、应用内 `typeof window.Zone`、当前公开 then 是否等于宿主补丁前原方法。原理详见 [Zone.js 两个排队位置](../foundations/deep/zone-js.md)。

### 两个容易相互混淆的实验

1. **realm** 完全不装补丁。先启动 await，再排 q1，q1 内排 q2，q2 内排 q3。仅 iframe 等宿主 P 时原生 async 返回物与输入构造器不同，顺序为 q1、q2、resume、q3。其他七个输入均为 resume、q1、q2、q3。[逐步出队](../foundations/deep/async-execution.md)可解释这个差异。
2. **lookup** 也不装补丁。A 缓存 document 查询、body 查询、创建节点方法，恢复后重入 B。依次记录 A 缓存查询、B 现场查询、A 缓存 body 查询、A 缓存 document 查询、A 缓存创建的节点标记、A 现场查询。with 为 **A B B B A A**，iframe 为 **A B B A A A**。首项的 A 也可能来自文档顺序。真正区分两组的是第四项。[查询补丁和调用栈](../microapp/15-async-context.md)解释为什么重入后读取不同。

## 3. 第二组，关掉 A，再从旧回调登记资源

按下列顺序可在应用里缩小这类故障。不要用随机网络延迟代替闸门。

1. A1、B1 各登记一份同一宿主 gate 的 then 和 await。每轮 mount 写入窗口标记。每个挂载都有一个由宿主签发的对象，`publish` 闭包持有原对象。
2. 先让 A1 的对象失效，再完成普通退出或完整退出，启动 A2。B1 保留。此时才完成 gate。
3. 恢复时分别记录读取窗口标记和 `publish` 的结果。在 then 内另外尝试用现场 `window.addEventListener` 登记一个新函数，三个监听类型相同。guard 只在登记前检查一次本轮身份。
4. 宿主派发一次。MicroApp 完整关闭 A2，原生移除 A2 内容，qiankun **再调旧 A1 句柄的 unload**。宿主记录 afterStop，派发第二次。B1 始终应该响应。

| 场景 | A1 读标记 | A1 登记 | 第一次响应 | 第二次响应 | 加 guard 后的第二次 |
| --- | --- | --- | --- | --- | --- |
| native-warm、cold | A2 | 返回 | A1 B1 A2 | A1 B1 A2 | B1 A2 |
| with-warm | A2 | 返回 | A1 B1 A2 | B1 | B1 |
| with-cold | 无 | 返回 | A1 B1 A2 | **A1 B1** | B1 |
| iframe-warm | A2 | 返回 | A1 B1 A2 | B1 | B1 |
| iframe-cold | A1 | 返回 | B1 A2 | B1 | B1 |
| q-warm、q-twins | A2 | 返回 | A1 B1 A2 | **B1 A2** | B1 |
| q-cold | TypeError | TypeError | B1 A2 | B1 A2 | B1 A2 |

- 所有组 A1 的 then 与 await 均执行到 `publish`，都得到 denied。B1 和 A2 提交到各自对象。原生共享窗口下连 B1 的窗口标记也读为 A2，其自身的提交仍然正确。所有 guard 的第一次响应都是 B1、A2。
- guard 没有跳过旧回调，阻止的是 A1 申请新监听。登记正常返回不能证明在宿主窗口登记成功。两次派发只观测调用，不等于检测所有保留引用。
- q-twins 让左右采用相同应用名和入口，不同容器用 props 中的 slot 区分。q-warm 和 q-twins 最后 A2、B1 的状态分别为 NOT_LOADED、MOUNTED，因此 A2 回调属于残留。q-cold 两边均为 MOUNTED，第二次 A2 回调符合预期。两行表面完全一样，要读 `snap.afterOld` 才能判断。详见 [实例复用与清理顺序](../qiankun-v3/07-source/11-effects-and-review.md)。
- 对于 MicroApp，当前窗口标记、代理存活、旧资源是否参加宿主派发分开看。[完整销毁和重建](../microapp/16-resource-ownership.md)给出了释放入口和补登记路径。

### q-pending 用两道闸门区分等待范围

在 mount 内另起未返回的工作，然后等待挂载闸门。进入后立即请求 unload。先看对外状态，再放行 mount，等 unload 完成才放行独立工作。

```text
enter → mountPromise 拒绝 app-unloaded → 状态 NOT_LOADED
→ 放行 mount → mountExit → 应用 unmount → unload 完成
→ 放行独立工作 → then → 尝试登记 → await
```

最后三步重新访问代理均得到 TypeError，两项保存的提交入口均拒绝旧对象。探针捕获错误后继续记录。对外状态变化早于应用代码退出，生命周期清理完成早于脱离该流程的工作恢复。

## 4. 第三组，固定提交中的真实函数

### 授权队列和小说续办

- 从 [小说 reader.tsx](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/screens/reader/reader.tsx#L211-L215) 取 getAuth。对照 [bindName](../../packages/freelog-runtime-core/src/structure/widget.ts#L344-L357)、[bridge](../../packages/freelog-runtime-core/src/bridge/index.ts#L8-L162) 和 [状态常量](../../packages/freelog-runtime-core/src/bridge/eventType.ts)。构建脚本从 Git 取指定行，保留原来的等待及分支，UI 未注册。
- A1、B1 同时调用，`snap.queue` 为 alpha、beta。完整关闭 A1 后打开 A2。手动传给 endEvent 一次 SUCCESS，当前同步栈中表大小为 0。两个消费者均调用 getContent，最后都完成。auth 的目标探针依次为 A2、B1，authguard 为 denied、B1。**变化只在模拟内容入口**。四个环境结果一致。
- 这是抽取函数的组合测试。绑定和队列在宿主，测试入口在各自沙盒。不含登录跳转、线上权限判断、付费传输、完整 React 生命周期。

### Markdown 插件的逆序更新

从 [index.vue](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【2】markdown-widget/src/views/index.vue#L59-L114) 取 getContent。用相同 setup 状态模拟两次输入，走 HTML 与一项图片依赖的分支。先给 B 返回 urlB，再给 A 返回 urlA。四个环境都记录写 B、写 A。markdownfix 在抽取副本的发起点递增请求号，在 `data.content` 赋值前检查，变为写 B、丢弃 A。HTML 中的实际地址也做了断言。未运行整个 Vue 项目，未修改插件。

## 5. 第四组，排除框架干扰

| 原生页 | 观测 | 验证的问题 |
| --- | --- | --- |
| native-stack | 交叉等待 A 读 B、B 读空，最后残留 A。同步 finally 版本两者读空，局部参数分别保留 A、B | 任一共享变量难以表示重叠的异步调用 |
| native-ticket | 同步代理保留 this、参数、原 Promise、同步抛出的对象。异步包裹返回不同 Promise。direct → micro → async | 可观察语义还包括身份和错误通道 |
| native-tap | 公开 then 计数 1。getter → then → await → thenable → micro → adopted | 区分公开调用和原生内部反应 |
| native-lease | abort 时重入申请立即回收，存量释放读到已关闭，迟到申请也释放，B 仍完成。A 的 finally 执行且捕获原拒因。正常返回值 7，登记剩余 0 | 不取消共享 Promise 也能控制资源入口 |

MicroApp 专篇的 EventCenter、前端库模拟和两个框架的教学模型另行验证，未纳入上面 63 个浏览器场景。

## 6. 复现与版本

Chrome 159.0.8154.113、Edge 139.0.3405.102 都是 Chromium，headless，1440 × 1080，独立临时用户目录。Node 22.18.0，esbuild 0.21.5。以下为本次输入的 SHA-256，构建环境不同可能导致输出字节变化。

| 文件 | SHA-256 |
| --- | --- |
| `packages/micro-app2/lib/index.esm.js` | `e2fbbef4c38ac26a4839f9fea0f0a03832dda81e7f6b73282e851282e72f1a36` |
| [qiankun 3.1.0 源码](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/package.json)构建的测试包 | `4afc60644f4b759349f877810dfefa4b0d672ca163103515bc5325b63ca51f72` |
| [Zone.js 0.15.1](https://registry.npmjs.org/zone.js/0.15.1) 的 `fesm2015/zone.js` | `1c16d16b956ec9d106372105ddabbdd13a7b905b1e138365051f60e3d54872cf` |

配套离线对照页可浏览 11 组时间线和每个场景的原始 JSON。实验包单独提供，未写入运行时。解压到独立目录后，先用已有记录验证，无需联网。

```powershell
node check.mjs
node report.cjs
```

重新采集需本地运行时仓库、已构建的 MicroApp、仓库现有 esbuild、仓库内的 qiankun 独立检出、同级的两个示例仓库和本机 Chromium。构建时按锁文件和固定校验值核对临时依赖归档。只复跑最能区分方案的几项可用下列命令。

```powershell
$repo = "D:/appinside/freelog-runtime"
node build.cjs $repo
node run.mjs $repo with-lookup iframe-realm q-twins q-twinsguard q-pending q-authguard native-orderzone
node check.mjs part-chrome-159.json
```

文件名按实际浏览器调整。去掉场景参数可重跑整组。环境变量 `HANDBOOK_BROWSER` 可指定另一浏览器。完整运行会覆盖该版本的结果文件。优先查看 `trace` 和 `snap`，再核对 `console` 与 `errors`。浏览器能力、调度实现或框架版本改变时应重新分析差异，不能把这些快照当成所有实现的标准要求。

[下一篇 · 从两个插件推导三条沙盒路径](12-sandbox-principles.md) · [返回比较与设计判断](10-async-ownership.md) · [回到专题总目录](README.md)
