# 15 旧句柄能关掉新页面吗？从 Generation 到资源所有权

[qiankun 目录](README.md) · [上一篇 · Promise 与模块环境](14-async-context.md) · [异步实验](../framework-comparison/11-async-lab.md) · [框架对比](../framework-comparison/10-async-ownership.md)

先看一道故障题。两个槽位同时打开同名播放器，左边保存旧句柄 A1。左边关闭、重开得到 A2，右边的 B1 一直在播放。此时旧代码又调用了一次 `A1.unload()`。A2 会不会一起关掉？

**如果左边上次只做了 unmount，且 A2 接手了 A1 的同一代，A2 会一起退出。如果 A1 已经完整 unload，A2 是新的一代，再调用旧句柄的 unload 就不会关掉 A2。** 这两种情况里，独立一代的 B1 都能继续工作。为什么同一个按钮、同一个名字、同一个 DOM 容器，会产生两种结果？

本篇分析 qiankun 3.1.0 手动 `loadMicroApp` 路径。先查框架负责的那部分，再把同一套推理用到 Freelog 的授权续办。`A1`、`A2`、`B1` 是本文为日志取的简写，分别对应 alpha1、alpha2、beta1。

## 1. 先分清五种身份

| 身份 | 何时分配 | 管什么 | 不能从中推断什么 |
| --- | --- | --- | --- |
| `name + entry` | 业务请求加载时 | 选择可复用的候选代 | 这次看到的是否仍是原来的应用副本 |
| `Generation` | 一次新 loadApp | 求值环境、模块图、一次 bootstrap、代内队列、终止信号 | 同一代的哪一次 mount 产生了结果 |
| `Instance` 与句柄 | 创建一次内部 parcel 时 | 挂载排队、进行中的框架操作、props、所属容器 | 同一句柄复挂前后用户意图是否相同 |
| 本轮挂载身份 | 建议宿主每次进入应用 mount 都新建 | 这一轮页面的订阅、请求提交权、SDK 入口 | 同轮连续两次搜索应显示哪一次 |
| 单次业务操作 | 用户选择、翻页、发起签约时 | 序号、展品版本、账户与授权条件等 | 整代是否可以安全销毁 |

前三层可对照 [Instance 和 Generation 定义](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L10-L74)。后两层是本文建议补上的业务信息。即使只复用同一个句柄，`h.unmount()` 后再执行 `h.mount()`，也需要新一轮挂载身份。反过来，空闲缓存自动淘汰后，保留的外层句柄还可能[换一个内部 cycle 冷启动](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L371-L397)。

### 为什么要把同名和同代分开

[findGeneration](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L164-L185) 在相同 name、entry 的候选中先找同一个容器，再看空闲或正在退出的代。A1 还在左边挂着时，右边 B1 不能把同一份沙盒同时挂过去，因而冷启另一代。A1 普通卸载之后，左边的 A2 可以重用 A1 的入口和全局视图。

```text
同名播放器，入口 URL 相同
  G左    A1 进入 → A1 普通卸载 → A2 进入 → A1.unload() 终止 G左
  G右        B1 进入 ───────────────────────────────────→ 继续挂载

换成整代退出
  G旧    A1 进入 → A1.unload() 结束 G旧 ──→ 重复卸载仍指向 G旧
  G新                                  A2 进入 ────────→ 继续挂载
```

[构造句柄](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L470-L504)时，闭包保存所选 generation。[卸载入口](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L627-L649)直接把这一代交给 unloadGeneration。它不再按 name 和元素重新寻找当下的应用。即便 A1 已通过 [retire](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L214-L224) 从活动集合移除，外部保存的 A1 仍然持有通往这一代的闭包。

另一个 API [unloadMicroApp(name)](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L345-L355) 则取调用时该名字下的**全部在册代的快照**，不再过滤 entry。左右播放器同名时，它可能两边都关。已从列表逐出、仍在异步清理的那一代，不能靠再次按名调用来等待。需要等待原终止操作返回的 Promise。

进一步对照仓库测试。[同代排队的兄弟一起终止](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/__tests__/loadMicroApp.test.ts#L742-L756)，[按名称终止与不同代独立终止](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/__tests__/loadMicroApp.test.ts#L774-L809)。这些是上游已有用例。下面的浏览器记录另外验证了跨 Promise 的副作用。

## 2. 逐项解释同名并发实验

[第 53 轮实验](../framework-comparison/11-async-lab.md)在 Chrome 159 和 Edge 139 运行。每次 mount 都向视图写 `window.__stamp53 = id`，对同一宿主 gate 分别登记 then 和 await。宿主另发给每轮一份 publish 函数，内部检查槽位目前是否还持有分配这份函数时的对象。旧轮退出时，该对象先从宿主登记表移除。

| 观察点 | q-warm | q-twins | q-cold |
| --- | --- | --- | --- |
| 左右应用 | 异名 | 同名、同入口、不同容器 | 异名 |
| A1 交出左槽 | unmount | unmount | unload |
| gate 放行时 A1 的 then 和 await 读取旧视图 | 都读到 A2 | 都读到 A2 | 都抛 TypeError |
| A1 用保存的 publish 提交 | denied | denied | denied |
| B1 的读取与提交 | 都是 B1 | 都是 B1 | 都是 B1 |
| 调用旧 A1.unload 后 A2 的状态 | NOT_LOADED | NOT_LOADED | MOUNTED |
| 同一时刻 B1 的状态 | MOUNTED | MOUNTED | MOUNTED |

**对照方法**　warm 与 twins 只改变右边应用的命名和入口，隔离仍然成立。warm 与 cold 只改变左边交接方式，旧视图和旧句柄的行为都改变。cold 的右边仍是异名，因此“同名双开再冷换左侧”的组合属于源码推演，表中没有把它算作独立实测。

这里的 denied 来自测试宿主的身份比较。调用旧 publish 函数这一步本身是成功的。若函数里直接用槽名查出当前实例并替它写页面，A1 就能借用 A2 的位置。这也是为什么用 `window.__stamp53` 当作提交凭据很危险。A1 已能从共享视图里读到 A2 的值。

### 多出的一条监听从哪来

warm 和 twins 还有一项相同的异常。共享 gate 放行后，三条 then 链各自执行 `window.addEventListener('late53', 新回调)`。第一次派发，A1、B1、A2 都收到。等待 A1.unload 完成，再次派发，**B1 和已退出的 A2 都收到**。

| 时刻 | G左 当前挂载的 late53 数组 | 宿主窗口中属于左侧的回调 |
| --- | --- | --- |
| A1 已退出，A2 装好监听补丁 | 空 | 空 |
| A1 的 then 恢复，重新读取同代 window 上的 add | [A1] | A1 |
| A2 的 then 恢复，登记不同函数 | [A1, A2] | A1、A2 |
| free 遍历索引 0，删除 A1 | [A2] | A2 |
| 遍历准备走索引 1，数组已缩短，随后清 Map | 表清空 | A2 |

[新补丁每次创建 Map](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L75-L87)。[free 的 forEach](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L89-L107)调用当前 remove，[removeCacheListener](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L32-L47) 又从遍历中的数组 splice。先有跨挂载的晚登记，才有同一数组里的两条记录。随后原地删除跳过第二项，最后清表把这项的线索也删了。B1 属于仍在运行的 G右，继续收到事件符合预期。cold 的第二次派发也有 A2，但那时 A2 仍挂着，两条相同的日志对应不同结论。

修复需要分两步。清理已有记录时，先固定待删集合，按实际登记的 listener 和 capture 调用底层移除。新增登记时，让每轮得到的函数在调用入口验证这一轮是否仍有效。只改遍历可以防止退出后残留，阻止不了 A1 在 A2 正常运行期间新增监听。反过来，只改登记也修不了合法的两个不同监听在释放时跳项。参见[第 12 篇](12-event-listeners.md)的 once、signal 和回调身份分析。

## 3. 已经 NOT_LOADED，为什么 mount 还没返回

q-pending 特意设置两个独立闸门。mount 内部先启动等待业务 gate 的 then 和 await，随后通知宿主自己已进入，再等待 mountGate。宿主收到通知就撤销发布权并调用 unload。运行记录如下，顺序比毫秒数更有意义。

```text
A1        进入 mount，发起两条独立任务，等待 mountGate
宿主      调用 unload
宿主      对外 mountPromise 拒绝，code = app-unloaded
宿主      取 getStatus() 得到 NOT_LOADED
宿主      放行 mountGate
A1        业务 mount 执行到末尾
A1        业务 unmount 执行
宿主      unload 完成，此时才放行业务 gate
A1        then 和 await 仍进入。读取旧视图报 TypeError，publish 拒绝提交
```

解释顺序的关键是找到两条外观相似、生命周期却不同的 Promise。

| 读源码时要找的对象 | 它在等什么 |
| --- | --- |
| [内部 parcel.mountPromise](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L561-L569) | 内部初始操作，连进入的 bootstrap 也在这条链上。它被 track 放进 operations |
| [交给调用方的 mountPromise](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L578-L582) | `untilStopped(parcel.mountPromise, signal)` 可以因停止信号提早拒绝。getStatus 也优先检查同一信号 |
| [handle.unload 的结果](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L281-L342) | 等内部登记的操作结算，尝试 unmount，再执行整代 dispose。它看不到 mount 内自行分出去的两条任务 |

### 第一步　看停止信号到底取消了哪一层

[untilStopped](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L204-L212) 使用 [withAbortSignal](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/utils.ts#L51-L59)。后者创建一个新 Promise，信号到来就拒绝新 Promise。原 Promise 上安装的 then 仍在那里，等原操作结束时再走清理。`observed` 在原对象上另挂一条内部拒绝处理，再返回原对象，所以外部依旧能接到拒绝。这个内部观察动作会影响未处理拒绝的诊断，不能据此断言原操作没有出错。

[unloadGeneration 开头](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L281-L288)先从候选代中移除自己，再分别发出 stopped 和 loading 两条信号。前者使外部等待、同代前任等待尽快结束，后者沿 [loadApp 的信号转接](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L102-L111)到达容器等待、资源下载和入口写入等框架操作。**拒绝等待、停止 I/O、阻止提交是三个不同动作。**

### 第二步　判断某个 Promise 有没有进入等待集合

[track](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L226-L236) 把操作记进 `Map<Promise, boolean>`，成功和失败都删除记录。布尔值标明失败是否作为清理失败报告。几个入口的行为不同。

1. [公开 mount、unmount 请求](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L246-L261)用 `instance.lifecycle.then(run, run)` 串行接在同一句柄的前一个请求后。错误分支也会调 run。前一个请求失败不会自动废掉后面所有请求。
2. [代内排队](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L519-L549)等前任的 done。停止时，仍在排队的实例可以跳过实际应用 mount。已经调用进入业务 mount 的实例要等返回。框架在后续挂载步骤发现中止时，可以把内部挂载收成空操作，再通过单独的卸载链释放占用。
3. [update](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L627-L644)也会被 track。进入前要检查状态，失败时会触发终止这一代。不要把 update 当成自动排在下一次 mount 后的普通变更。可核对[更新与终止相遇的单元测试](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/__tests__/loadMicroApp.test.ts#L912-L932)。
4. 业务另起 `void load().then(render)`，没有把它接进返回链，track 无从知道。反过来，若 mount 返回的 Promise 要等一个只有 unmount 才会发出的信号，就形成等待环。

实际诊断等待环时，在业务 mount 的每一个 await 前后记录“谁能放行”。[默认超时配置](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/applications/timeouts.ts#L22-L48)和[超时分支](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/applications/timeouts.ts#L139-L149)显示，默认超时可以只记录错误并继续等待。`loadTimeout` 管的是[入口加载阶段](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L352-L374)。它无法强制一个已运行的业务函数返回。可行的做法是宿主在提出退出请求时先给自己控制的独占工作发取消信号，让应用能主动结束，再等待框架卸载。单纯加 `Promise.race` 超时后就转交真实容器，会重新引入旧操作覆盖新页面的风险。

### 第三步　从“删除”追到最后一条引用

[整代收尾](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L290-L339) 用 allSettled 等登记的操作，尝试卸载仍为 MOUNTED 的 parcel，在 finally 调 dispose 并清理仍被跟踪的实例和代字段。终止时的错误会沿返回值报告。清表本身不保证所有外部引用已经消失。

| 删除、撤销或中止的位置 | 确实发生的事 | 仍可能存在的对象 |
| --- | --- | --- |
| [evict](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L119-L125) | 从候选数组及空闲缓存移除该代 | 外部句柄、已进入的函数、仍持有的容器 |
| [loadApp.dispose](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L151-L185) | 中止资源操作、释放沙盒、使缓存失效，仅清理仍由本代初始化的容器并释放占用 | 业务自己取得的 DOM、SDK 和未登记的异步操作 |
| [Compartment.dispose](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L275-L293) | 删除脚本接收者、取消待完成的直接经典求值、关闭引擎和 Membrane | 已经开始运行的函数及其词法绑定 |
| [ESM 引擎清表](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L575-L610) | 注销实例令牌、释放 URL、清模块与描述符表、拒绝仍在等的入口 | 外部保留的导出函数和它捕获的普通对象 |
| [Membrane.dispose](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L388-L397) | 撤销全局代理，清修改记录 | 早前取出的普通函数、宿主真实对象与已登记监听 |

例子是宿主在退出前缓存了三个导出函数。对一个只拼字符串的纯函数，调用过程根本没有触碰旧代理。对读取 `window.title` 的函数，当它经过[已撤销的代理](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy/revocable)再取属性，会抛 TypeError。对调用转写后的动态 import 的函数，[动态导入入口](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1373-L1389)会执行 [assertAlive](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L622-L626)，在该引擎已关闭的条件下返回以 `compartment-disposed` 拒绝的 Promise。这是三个函数的源码推演，与上表 q-cold 的实测项分开。

排查内存时，先沿 `宿主监听表 → 回调 → 闭包 → 旧组件` 或 `宿主持有的 pending Promise → 等待反应 → 旧页面状态` 找保留链。仅有一个未完成的 Promise 并不能证明泄漏，还要确认存在可达的持有者。浏览器实验测到了退出后仍能调用的函数，没有测量堆占用，也不能推出某一代的全部对象永久无法回收。

## 4. 真正能复用的底层机制，看看框架怎样管理共享下载

两个应用同时请求同一个脚本。A 已退出，B 正在读取响应体，C 此刻才发起相同请求。应该让 B 断流吗？C 应当加入原下载，还是发起新连接？这个问题比“当前执行的是哪个应用”多了一个维度，**每个消费者什么时候取得和放弃资源**。

[makeFetchCacheable](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/fetch-utils/makeFetchCacheable.ts#L50-L87) 的实现值得单独学习。[loadApp](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L102-L111) 为普通资产和模块源码分别创建带信号的包装。包装之间仍可共享同一运行时副本里的响应池。分开观察下列对象。

| 数据结构 | 用途 |
| --- | --- |
| pool 中的 `{ promise, lease }` | 同一缓存项共享底层请求。普通资产池上限 50，模块源码池上限 512 |
| 每个包装的 owner Symbol | 同一包装的多次调用可以属于同一所有者。名字相同的两个包装仍然是不同所有者 |
| `lease.owners` 与底层 controller | 记录这笔下载还有哪些包装持有，最后一个放弃才中止底层传输 |
| 每个包装的 leases、inFlight、epoch | 分别管理接触过的下载、尚在使用的次数和本轮失效信号。计数可以处理同一所有者的多次读取 |

按代码手算同一个键 K 的变化。

1. A 发请求，缓存未命中，创建下载 L1。B 命中后，L1 的 owners 为 {A, B}。每次调用都有自己的等待和返回分支。见[查找、创建和登记](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/fetch-utils/makeFetchCacheable.ts#L210-L254)。
2. 响应到达后，每个调用者读自己的 clone。[deliver](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/fetch-utils/makeFetchCacheable.ts#L121-L158) 从第一次读取开始跟踪分支，将本轮信号和调用者信号关联到本次读取。单独取消某次请求与卸载整个包装，影响范围不同。
3. A 的包装 [invalidate](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/fetch-utils/makeFetchCacheable.ts#L192-L208)。若 K 仍对应 L1，先删除该缓存项，随后中止 A 的等待和读取，释放 A。B 还持有 L1，已有分支能继续。此时**查不到缓存和下载仍在进行可以同时成立**。
4. C 此时才请求 K，假设期间没有其他人写入，就创建 L2。等 B 退出，不能凭 K 删除 C 的 L2。[isCached](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/fetch-utils/makeFetchCacheable.ts#L75-L88) 还会比较 lease 对象本身，防止旧资源释放时删除新资源。

可在仓库中核对[旧包装不能删除新缓存项](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/fetch-utils/__tests__/makeFetchCacheable.test.ts#L243-L258)与[多个持有者的下载中止条件](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/fetch-utils/__tests__/makeFetchCacheable.test.ts#L307-L351)。这里按源码和已有断言解释，没有重跑该测试套件。

两个应用共享一次登录也适合这种拆法。平台拥有登录流程，每轮页面拥有一份等待记录。退出 A 时只归还 A 的记录。若没有消费者了，是否关掉登录页，还需独立的产品规则。购买更需要单独处理，客户端放弃显示不代表服务端交易已经撤销。

注意两个适用边界。[缓存键](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/fetch-utils/makeFetchCacheable.ts#L10-L34) 取的是 URL 与有效 credentials 模式，没有把用户身份、Cookie 内容和授权版本一起放进去。不要照搬到付费正文和账号相关数据上。另一个边界是[传给沙盒与模块加载器的 fetch](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L240-L263) 只覆盖接入它们的资源链。业务自己调用的 `window.fetch`、SDK 内网络请求和 WebSocket，要分别找创建者与取消入口。

## 5. 真实授权队列里，为什么清空 Map 后旧页面还会继续

[小说阅读器](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/screens/reader/reader.tsx#L186-L220)的 getAuth 先等待 `freelogApp.addAuth(id, { immediate: true })`，返回状态为 0 时调用 getContent。后者还会查授权状态、读取展品并设置内容。getAuth 没有返回这次 getContent 的 Promise。只等 getAuth 完成，无法证明内容已经加载或写入组件。

顺着本地运行时的同一提交看下去。

1. [bindName](https://github.com/freelogfe/freelog-runtime/blob/b2e916b2982a95b35eff625212dc6459be21deaf/packages/freelog-runtime-core/src/structure/widget.ts#L344-L357) 返回一个代理。读函数时拿到闭包，调用时把名字放在原有实参前并直接返回底层结果。函数可以跨过 await 保存名字。名字本身无法证明仍为同一次挂载。
2. [addAuth](https://github.com/freelogfe/freelog-runtime/blob/b2e916b2982a95b35eff625212dc6459be21deaf/packages/freelog-runtime-core/src/bridge/index.ts#L45-L76) 按展品 ID 取得回调数组，每次调用各自加入 resolve、options 和 widgetName。因此这条路径有**一条共享业务记录、多个独立等待者**。它不同于[上一篇](14-async-context.md)为推导顺序而使用的同一个 gate。
3. [endEvent 成功分支](https://github.com/freelogfe/freelog-runtime/blob/b2e916b2982a95b35eff625212dc6459be21deaf/packages/freelog-runtime-core/src/bridge/index.ts#L103-L131) 逐项 resolve，然后删除这条记录。调用栈返回后，已经安排的续体才能继续。此时查到 `eventMap.size === 0` 完全正常。反过来，[单独 clearEvent](https://github.com/freelogfe/freelog-runtime/blob/b2e916b2982a95b35eff625212dc6459be21deaf/packages/freelog-runtime-core/src/bridge/index.ts#L93-L97) 只清表并更新 UI，不会代替每个 resolve 完成等待。

[实验 q-auth 和 q-authguard](../framework-comparison/11-async-lab.md)把真实 getAuth、bindName、授权排队和结束逻辑放进受控环境，用 book 代替实际展品，替换最终内容入口。A1 和 B1 都排队。A1 终止，A2 挂入，然后宿主完成授权。

| 日志位置 | q-auth 按槽位找当前对象 | q-authguard 验证等待者自己的对象 |
| --- | --- | --- |
| 结束授权，记录剩余队列长度 | 0 | 0 |
| A1 的 getContent 恢复后尝试提交 | 指到了 A2 | denied |
| B1 的 getContent 恢复后尝试提交 | B1 | B1 |

这验证了两种交付策略的差别。实验没有真实签约，也没有证明线上 React 的旧 setState 会直接修改新组件。实际架构中还要核对组件是否复用、SDK 是否转发给当前槽位，以及发出请求时是否仍有授权。**回调来自 A1 这个事实可以准确保留，结果仍然可能交给错误的对象。**

## 6. 如何在宿主补上最后一层，同时保留原生执行顺序

先选定边界。平台能控制的是自己交出去的函数和自己登记的资源。让每轮 mount 得到独立 SDK 视图，宿主保留 close。不要把固定的全局 SDK 属性改成“永远转发给当前轮”，旧代码重新读取就会取得新权限。

下面是宿主侧最小教学模型。slot 用短字符串标识，每个槽位同一时刻只接受一轮，正常交接时先关闭旧轮再打开新轮。`own` 只接收同步清理函数，`write` 是宿主内部同步写入。`publish` 返回布尔值是这里自定义的交付协议，不改变既有 SDK 函数的返回类型。

```js
const live = new Map()

function openRound(slot, write) {
  if (live.has(slot)) throw new Error('slot still occupied')
  const owner = {}
  const controller = new AbortController()
  const releases = new Set()
  const current = () => live.get(slot) === owner
  live.set(slot, owner)

  function own(dispose) {
    let done = false
    function release() {
      if (done) return
      done = true
      releases.delete(release)
      dispose()
    }
    if (current()) releases.add(release)
    else release()
    return release
  }

  function publish(value) {
    if (!current()) return false
    write(value)
    return true
  }

  function close() {
    if (!current()) return
    live.delete(slot)
    write = null
    const pending = Array.from(releases).reverse()
    releases.clear()
    controller.abort()
    const errors = []
    for (const release of pending) {
      try { release() } catch (error) { errors.push(error) }
    }
    if (errors.length) throw new AggregateError(errors, 'cleanup failed')
  }

  return { api: { own, publish, signal: controller.signal }, close }
}
```

读这段代码时，重点看几个先后关系。

- 先撤销身份再发 abort。同步的 abort 监听如果重入 own，刚申请的资源会立刻释放。各个 release 各自幂等，某一项清理失败也会继续走完剩余项。异步清理另建应用明确等待的收尾过程。不要让异步释放悄悄跑在这个同步清单里。
- close 先比较对象身份。旧 close 再被调用时不会删掉新轮，和前面 L1 不能删除 L2 的判断一样。清空 write 可以切断旧 publish 到页面写入函数的一条引用链。每个清理函数也必须捕获自己申请时的具体资源，避免清理时按槽名重新查找。
- 在最后一次异步等待之后、实际副作用之前检查。若 write 又启动网络或调回不受控制的业务代码，下一处写入仍要重查。账户切换、展品版本变化和授权撤销也要使相关交付凭据失效。宿主应只给应用场景所需的具体操作，避免顺手交出能直接跳过检查的底层对象。
- 独占请求可以使用本轮 signal，共享请求只登记本轮的取消订阅。一个等待者失效时，按已有协议让它得到明确的取消结果或继续等待并禁止过期提交。直接删掉唯一的 resolve，可能让调用者永久等不到结果。
- 预期保留的登录与交易归宿主管理，页面退出只终止页面级观察。若产品明确要求新页面接续，按操作 ID、账户和授权条件重新领取结果。不要凭应用名字相同自动转交。

接入 qiankun 时还有一个细节。[bootstrap 只接收该代的静态身份](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L75-L79)，[应用 mount 使用当次 props 和容器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L541-L549)。复用句柄时，props 可能仍是旧对象。可以让宿主控制的接入层在每次挂载入口生成视图，只将这一轮的 api 交给业务。分配工厂和 close 留在宿主，避免旧调用者自行领取新一轮。宿主触发退出时先撤销本轮提交权，再请求卸载。挂载失败、主动终止和意外退出都应有幂等兜底。关闭一轮不应随手执行整个 generation 的 unload。

### 保留 JavaScript 语义的验收条件

| 验收动作 | 期望结果 |
| --- | --- |
| 原接口同步返回对象或同步抛错 | 活动期间仍原样返回或抛出。代理可直接 `Reflect.apply`，不要统一改成 async 包装 |
| 原接口返回 Promise p | 若契约要求保留身份，返回的仍为 p。不要为登记资源改成返回 `p.finally(...)`，也不要全局吞掉拒绝 |
| A1 退出，A2 接管，再放行旧 then、await、finally | 结算按原生规则继续。A1 的新提交被拒绝，A2 的状态不被删除 |
| A1 和 B1 等同一资源，A1 退出 | B1 仍可完成。独占资源结束，共享资源仅扣减 A1 的持有记录 |
| 同一轮两次翻页，先完成后一次 | 按页面策略检查序号，见[Markdown 的反序交付](14-async-context.md) |

底层可统一的是资源登记、释放、代际校验和共享工作分配。原生 Promise 的任意续体、第三方库私有闭包和已经发出的裸 DOM 引用没有统一撤销入口。要求业务 JavaScript 原样执行时，最可靠的控制点是最终交付资源、写入宿主和变更授权的那几处函数。若第三方代码还可以直接接触宿主对象，这套模型用于管理协作式生命周期，不能单独充当恶意代码的安全边界。

[对照两个框架的所有权设计](../framework-comparison/10-async-ownership.md) · [核对浏览器实验](../framework-comparison/11-async-lab.md)
