# Zone.js 能把插件身份带过原生 await 吗

[上一节 · 原生执行顺序](async-execution.md) · [实验 11](../../framework-comparison/11-async-lab.md) · [回到两个框架的设计取舍](../../framework-comparison/10-async-ownership.md)

**先看结论。** 在本次两个浏览器中，宿主安装 Zone.js 0.15.1 后，显式 `then` 能找回注册插件，原生 `await 0` 恢复时读到根区。更重要的是，前后混用能改变回调的可见顺序。因此，若 Freelog 的约束是保留原生执行顺序，不能把全局安装 Zone.js 作为默认实现。

本篇只讨论额外加载 Zone.js 的对照组。两个框架没有被修改。固定 [npm 发布物](https://registry.npmjs.org/zone.js/0.15.1) 的 `gitHead` 为 `e33444e2368926c4a7c00b7ab5277691c758b506`，在独立测试文档直接加载包内 `fesm2015/zone.js`。下文链接指向同提交 TypeScript 源码。

## 1. 先用三种身份理解 Zone

```js
const a = Zone.current.fork({ name: 'alpha' })
const b = Zone.current.fork({ name: 'beta' })
const resolver = Zone.current.fork({ name: 'resolver' })
const mark = label => console.log(label, Zone.current.name)
let finish
const shared = new Promise(ok => { finish = ok })

a.run(() => shared.then(() => mark('A')))
b.run(() => shared.then(() => mark('B')))
resolver.run(() => { mark('resolve'); finish(7) })
```

这里先创建 Promise，再分两次登记，最后由第三个区完成。读到的结果依次为 `resolve/resolver`、`A/alpha`、`B/beta`。可以用这些概念阅读源码。

| 名称 | 在这个例子里代表什么 | 生命周期 |
| --- | --- | --- |
| Zone | 一组继承属性和调度钩子的上下文，可以用 fork 派生 | 可以被任务持有，名称不会随界面自动失效 |
| 当前帧 | 当前同步调用链暂时进入哪一个区 | 进入时压入，退出时恢复 |
| ZoneTask | 记录调度来源、回调、所属区和调度状态的对象 | 由对应补丁创建或转入调度，可以是一次性或可重复 |
| ZoneDelegate | 连接本区及上层的拦截钩子 | 影响调度、调用、异常、任务计数等操作 |

[ZoneImpl.run](https://github.com/angular/angular/blob/e33444e2368926c4a7c00b7ab5277691c758b506/packages/zone.js/lib/zone-impl.ts#L890-L921) 保存当前帧，委托调用，在 `finally` 中恢复。`run` 返回 Promise 时，恢复动作已经发生。后续能回到 A 的原因还得继续往下追。

## 2. 顺着一个 then 跟到真正执行

1. [替换全局构造器](https://github.com/angular/angular/blob/e33444e2368926c4a7c00b7ab5277691c758b506/packages/zone.js/lib/common/promise.ts#L579-L614)。保留原生构造器，把全局 `Promise` 指向 `ZoneAwarePromise`。对可改写的原生原型还保存并替换 `then`。所以只缓存原始构造器再调用 `p.then`，仍可能走补丁。
2. [登记反应](https://github.com/angular/angular/blob/e33444e2368926c4a7c00b7ab5277691c758b506/packages/zone.js/lib/common/promise.ts#L535-L553)。读取当时的 `Zone.current`。若仍在等待，内部队列每组包含区、后继 Promise、成功回调和失败回调。若已经完成，直接进入下一步。
3. [安排回调](https://github.com/angular/angular/blob/e33444e2368926c4a7c00b7ab5277691c758b506/packages/zone.js/lib/common/promise.ts#L274-L324)。用登记时捕获的区调度微任务，运行相应分支，返回值或异常传给后继。即使 `resolve` 在 resolver 里，也没有把所有订阅者改成 resolver。
4. [执行任务](https://github.com/angular/angular/blob/e33444e2368926c4a7c00b7ab5277691c758b506/packages/zone.js/lib/zone-impl.ts#L924-L982)。`runTask` 建立任务及当前区，执行委托、维护状态并恢复上一个现场。一个区中再次调度的已接管 API 可以继续沿用这个区。

对原生 Promise 的公开 `then`，补丁使用保存的原方法把结果转到 `ZoneAwarePromise`，再向它登记调用者。多了中转，因此**身份能跟随和回调先后不变需要分开验收**。

## 3. 为什么两个队列会改顺序

把[上一节的四项实验](async-execution.md)放进 `a.run`。只留微任务，排除监听器、网络和定时器。记录 `order` 和 `orderzone` 的同一段代码。

| 执行位置 | 未安装 Zone.js | 只在宿主先安装 Zone.js |
| --- | --- | --- |
| 普通页面 | then1 → await0 → micro → then2 | then1 → micro → then2 → **await0** |
| MicroApp with | 同左列基线 | then1 → micro → then2 → **await0** |
| MicroApp iframe | 同左列基线 | then1 → await0 → micro → then2，宿主读数均为根区 |
| qiankun 经典入口 | 同左列基线 | then1 → micro → then2 → **await0** |

对前三个改变了顺序的环境，继续看 [nativeScheduleMicroTask、scheduleMicroTask、drainMicroTaskQueue](https://github.com/angular/angular/blob/e33444e2368926c4a7c00b7ab5277691c758b506/packages/zone.js/lib/zone-impl.ts#L1511-L1560) 和 [queueMicrotask 补丁](https://github.com/angular/angular/blob/e33444e2368926c4a7c00b7ab5277691c758b506/packages/zone.js/lib/common/queue-microtask.ts)。这里用 D 表示由 Zone 安排的一次排空。

| 同步动作 | 浏览器微任务队列中的相关项 | Zone 内部的相关项 |
| --- | --- | --- |
| 第一次被接管的 then | D | then1 |
| 原生 await 0 | D、await0 | then1 |
| 被接管的 queueMicrotask | D、await0 | then1、micro |
| 第二次 then | D、await0 | then1、micro、then2 |
| 浏览器开始执行 D | await0 等待 | 逐项执行，继续处理内部追加项 |
| D 返回 | 恢复 await0 | 空 |

这个推导限定在实验的入队条件。Zone 在最外层任务收尾也可以排空内部队列，不能把它理解成始终晚一个微任务。如果把 native await 提到第一行，排空任务的初始位置也会改变。

### 另一个更隐蔽的顺序变化

在 `scope` 和 `zone` 中，宿主同一栈先运行 A、B 的注册代码，随后从 resolver 对同一个宿主 EventTarget 执行 `dispatchEvent`。A 和 B 各有一个一次性监听。取出四个关键点。

```text
普通页面未装补丁      A.event → B.event → dispatch 返回 → A.then1
宿主装入 Zone.js     A.event → A.then1 → B.event → dispatch 返回
```

为什么异步工作到了两个监听器中间？[事件登记](https://github.com/angular/angular/blob/e33444e2368926c4a7c00b7ab5277691c758b506/packages/zone.js/lib/common/events.ts#L575-L640)时保存了区。[ZoneTask.invokeTask](https://github.com/angular/angular/blob/e33444e2368926c4a7c00b7ab5277691c758b506/packages/zone.js/lib/zone-impl.ts#L1433-L1449) 在最外层任务退出时会排空 Zone 队列。本例 A 的事件任务退出时，先前排好的工作就可以运行。浏览器的原生微任务检查点规则并没有改变。这里改变的是部分工作进入了另一个队列。

这对阅读器的影响很具体。若 A 监听先关闭遮罩、B 监听随后读共享选择状态，而 A 的微任务重置了选择，B 读到的可能已是新值。不能用“日志里最后两个回调都执行了”证明兼容。

## 4. 为什么 await、降级产物和跨窗口会分叉

实验在宿主安装前保存原始构造器 P、原始 then、timer 和 queueMicrotask。安装后这四处宿主引用都发生了变化。所有区名由同一个宿主函数读取，避免把两个窗口各自的全局变量混在一起。

| 在 A 的 run 里安排的操作 | 普通页面、with、qiankun 经典及 ESM | MicroApp iframe |
| --- | --- | --- |
| 同步段 | alpha | alpha |
| 应用自己的 `Promise.resolve().then`、`queueMicrotask`、定时器 | alpha | 根区 |
| 原生 `await 0`、`await Promise.resolve(1)`、`await 普通 thenable` | 根区 | 根区 |
| 同一份宿主原生 gate 上显式 `.then` | alpha | alpha |
| `await gate` | 根区 | 根区 |
| esbuild 降级后的 `await 0` | alpha | 根区 |
| 宿主 EventTarget 上的监听、样本里的 MutationObserver | alpha | alpha |

B 对应项读到 beta 或根区。对带补丁的 iframe，应用侧 `typeof window.Zone` 为 `undefined`。表中的“根区”是**宿主读数**，不能据此声称子窗口也安装了一套 Zone。观察器和事件路径还要看拿到哪个构造器和目标，详见 [浏览器入口](https://github.com/angular/angular/blob/e33444e2368926c4a7c00b7ab5277691c758b506/packages/zone.js/lib/browser/browser.ts#L40-L85)、[patchClass](https://github.com/angular/angular/blob/e33444e2368926c4a7c00b7ab5277691c758b506/packages/zone.js/lib/common/utils.ts#L322-L370)、[定时器](https://github.com/angular/angular/blob/e33444e2368926c4a7c00b7ab5277691c758b506/packages/zone.js/lib/common/timers.ts#L28-L115)与 [MicroApp 的实际分流](../../microapp/15-async-context.md)。

### 4.1 同一个宿主 gate，为什么显式 then 和 await 的先后反过来

gate 由提前保存的宿主原生 P 创建。先执行 `gate.then(callback)`，再在原生函数中执行 `await gate`。普通页面、with、qiankun 在未安装时先 then 后 await。安装后先 await 后 then。

- 显式调用经原型补丁。原生反应先把值送给包装 Promise，真正的用户回调还要等内部队列执行。
- 对本 Realm 的原生 gate，原生 await 直接登记自己的恢复反应。它可以在包装后的用户回调之前运行。
- iframe 的 await 还涉及跨 Realm 同化，本实验仍是 then 先行。详见[两步同化推演](async-execution.md)。

### 4.2 为什么转译能让一部分断点消失

用 esbuild 0.21.5 把 `async function lower(log) { await 0; log('lower') }` 单独编译到 es2016。查看实验包生成的 `lower.js`，会看到生成器和依赖当前作用域 `Promise`、显式 `then` 的辅助函数。多数测试组这个辅助函数正好走过补丁。原生 async 函数返回的 Promise 其构造器仍等于未替换前的 P，且不同于补丁后的全局 Promise。

不能据此建议对所有应用降级。Vite 入口、依赖预构建、远程模块、懒加载块和第三方 SDK 可能采用不同 target。即使全部可编译，也已更换执行路径。Angular 的[官方说明](https://angular.dev/guide/zoneless#why-use-zoneless)同样指出原生异步语法的覆盖局限。

## 5. 给运行时的判断

| 需求 | 可以选择的方式 | 不应据此假定 |
| --- | --- | --- |
| 找到 SDK 调用起点 | 在已知入口绑定只读追踪标记，必要时用隔离的 Zone 实验辅助定位 | 覆盖任意原生续体、第三方回调和其他窗口 |
| 统计已经接管的待执行工作 | 在对应区观察任务钩子，另外盘点未接管资源 | 任务数为零就没有可达闭包、缓存和旧句柄 |
| 拦截过期操作 | 宿主给每次挂载签发独立对象，在资源登记、提交、清理时核验 | 找回原区就自动获得当前权限 |
| 保持原有顺序 | 不全局接管 Promise、事件和微任务，能力入口同步校验，原样返回合法调用结果 | 引入补丁或把同步转发统一改成 async 仍然透明 |

**自测**　若 A 已销毁但一条原生回调仍打印 `alpha`，算成功吗？这只说明追踪标签存在。要继续查它调用了哪个能力，能力是否接受登记，旧清理是否会命中新对象。下一篇看[两个框架怎样处理这些边界](../../framework-comparison/10-async-ownership.md)。
