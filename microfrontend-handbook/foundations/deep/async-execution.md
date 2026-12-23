# 一次 await 之后，浏览器还记得什么

[手册首页](../../README.md) · [浏览器原理](browser.md) · [下一篇 · Zone.js](zone-js.md) · [复现实验](../../framework-comparison/11-async-lab.md)

先把沙盒拿掉。小说主题和评论插件同时请求同一份授权，用户关闭小说，又重新打开。授权稍后成功。下面三件事会同时成立。

1. 旧阅读器的函数知道自己当时在读哪本书。
2. 它拿着的共享对象，可能已经指向新阅读器。
3. 弹窗和授权请求仍然有人需要，关闭旧阅读器不能顺手取消另一位订阅者。

理解异步归属，要能从一段代码中分别指出**执行到哪里、引用指向哪里、谁还有权操作那里**。本篇按浏览器机制推演，最后再加上插件生命周期。

## 1. 在第一行 await 画一道线

```js
function makeReader(instance, registry) {
  return async function open(bookId, permission) {
    const book = bookId
    const result = await permission
    if (result.ok) registry.get(instance.name).show(book)
  }
}
```

| 在暂停点保留的东西 | 恢复时怎样取得 | 是否保证仍属于第一次挂载 |
| --- | --- | --- |
| 参数 `bookId` 和常量 `book` | 这次调用的词法绑定。传入字符串时仍是原值 | 记得书号，无法证明页面仍存在 |
| 外层参数 `instance` | 闭包持有原引用 | 原对象还在，其可变字段可能已更新 |
| `registry` | 闭包持有同一张表 | 查表发生在恢复后，可能得到同名新值 |
| 返回值或抛出的原因 | Promise 反应以正常或异常完成恢复暂停的函数 | 完成动作的调用者可以是另一插件或宿主 |
| `window`、`document`、裸变量 | 取决于创建函数时的环境、作用域链、全局对象或框架代理 | 代理可能被复用、替换内部目标或撤销 |

一次调用会建立执行上下文。执行到 `await` 时，规范描述了如何暂停当前上下文、退出正在执行的栈，以后用成功值或异常重新进入。它保留恢复函数所需的状态。同步调用者早已返回，宿主临时设置的全局变量也可以被其他调用改写。见 [ECMAScript 执行上下文](https://tc39.es/ecma262/#sec-execution-contexts)和 [Await](https://tc39.es/ecma262/#await)。

**第一道练习**　把 `const target = registry.get(instance.name)` 提到 `await` 前有何变化？会一直拿旧对象，避免按名查到新对象。但它也可能引用已分离的 DOM、被撤销的代理，或者内部仍按名字转发的 SDK。还要审查 `show` 最后一跳。

## 2. Promise 的创建者、订阅者与完成者

```js
let finish
const shared = new Promise(resolve => { finish = resolve })
const left  = shared.then(value => drawA(value))
const right = shared.then(value => drawB(value))
finish('ok')
```

1. executor 当场执行。`finish` 是这份 Promise 的解决函数。
2. 每次 `then` 都独立登记一组反应，并通常创建自己的后继 Promise。`left` 失败并不自动阻止 `right`。同步派发的手写回调数组未必有这个性质。
3. 对这个普通字符串，第一次成功解决会触发已登记的反应，按登记顺序安排相应作业。`finish` 返回时两次绘制仍未执行。若解决值本身是 thenable，还要经历采用它的结果的过程，已解决和已敲定可能不在同一时刻。
4. 每个反应执行时，回调的正常返回、抛错以及返回另一个 Promise 都影响各自后继。用 `catch` 吞掉错误、无条件提前返回或用新 Promise 包装，都会影响调用者能观察到的行为。

直接查 [PerformPromiseThen](https://tc39.es/ecma262/#sec-performpromisethen)、[反应作业](https://tc39.es/ecma262/#sec-newpromisereactionjob)和 [解决函数](https://tc39.es/ecma262/#sec-promise-resolve-functions)。即使把 `shared` 标成“宿主”，它的两个订阅仍属于不同消费者。把标签改成最后调用 `then` 的插件也会弄丢另一个。需要归属的是**各次订阅及其产生的资源**。

## 3. 自己排一次队

先预测下面四个标记的先后。只在未安装补丁的普通浏览器脚本中运行。

```js
const trace = []
const mark = x => trace.push(x)
Promise.resolve().then(() => mark('then1'))
void (async () => { await 0; mark('await0') })()
queueMicrotask(() => mark('micro'))
Promise.resolve().then(() => mark('then2'))
mark('end')
setTimeout(() => console.log(trace), 0)
```

| 同一段同步代码中的动作 | 动作后等待的微任务，左边先执行 |
| --- | --- |
| 对已兑现 Promise 登记回调 | then1 |
| `await 0`，把 0 转成已兑现的本 Realm Promise，再登记恢复动作 | then1 → await0 |
| 显式请求微任务 | then1 → await0 → micro |
| 第二个已兑现 Promise | then1 → await0 → micro → then2 |
| 写入 end | 队列尚未开始排空，数组里只有 end |

在 `native-order` 中，宿主也在四项之前记录到了同步返回。这里的 Promise 作业通过 [HTML 的 HostEnqueuePromiseJob](https://html.spec.whatwg.org/multipage/webappapis.html#hostenqueuepromisejob) 接到浏览器微任务。到达[微任务检查点](https://html.spec.whatwg.org/multipage/webappapis.html#perform-a-microtask-checkpoint)后，依次取出最早入队的微任务，新加入的也会在这轮继续处理。一个不停追加自己的微任务可以拖延绘制和输入。

几个容易推错的地方。

- 给**尚未完成**的 Promise 登记反应时，只保存反应。真正入队的时刻取决于完成时间。后请求先返回完全符合语义。
- 浏览器有多种任务来源。计时器、网络、消息不能合并成一条按注册时间全局排序的 FIFO。`requestAnimationFrame` 属于渲染更新过程，不能拿来代替微任务检查点。观察器投递还受[通知合并规则](https://dom.spec.whatwg.org/#notify-mutation-observers)影响。
- `dispatchEvent` 在当前栈中同步调用监听。由脚本主动派发并在外层仍有 JS 调用栈，与用户输入触发的浏览器回调边界要分开看。检查点也会出现在[清理脚本或回调](https://html.spec.whatwg.org/multipage/webappapis.html#clean-up-after-running-script)等时机。只记“每个宏任务后一次”会误诊重入。
- `queueMicrotask(f)` 中未捕获异常按宿主的异常报告处理。`Promise.resolve().then(f)` 的异常会拒绝后继 Promise。随意互换会改变错误通道。

## 4. 为什么拦了 then 还看不全 await

`Await(value)` 在当前规范中用 `PromiseResolve(%Promise%, value)`，再用内部操作 `PerformPromiseThen` 安装恢复反应。`%Promise%` 是相应 Realm 的内建对象。给 `window.Promise` 重新赋值不会直接替换这个内部引用。

| 输入 | 同化路径 | 读取公开的 `then` 吗 |
| --- | --- | --- |
| `0` | 以本 Realm 内建 Promise 接受普通值 | 不需要 |
| 原生 Promise 且读出的 `constructor` 与该内建构造器相同 | `PromiseResolve` 直接返回它 | 安装恢复反应不需要 |
| 普通对象含可调用的 `then` | 解决函数同步读属性，另排作业调用它 | 会，读取和调用分开 |
| 另一个窗口的普通原生 Promise | 通常构造器不同，要经同化进入本地 Promise | 会经过对方的公开方法，不能推出能拦截最终恢复 |

判断条件见 [PromiseResolve](https://tc39.es/ecma262/#sec-promise-resolve) 与 [NewPromiseResolveThenableJob](https://tc39.es/ecma262/#sec-newpromiseresolvethenablejob)。判断时会取 `constructor`，自定义 getter、子类、代理都可能让路径或错误发生变化。不能只靠 `instanceof` 推断。

**实测 native-tap**　在独立页面暂时给原生 `Promise.prototype.then` 加计数，原样转发。对同一个已兑现 Promise 先调一次显式 `then`，再做一次原生 `await`。另加一个带 getter 的普通 thenable，最后用 `queueMicrotask` 放标记。计数为 **1**，记录如下。

```text
getter → then → await → thenable → micro → adopted
```

`getter` 在当前栈执行。`thenable` 是稍后调用拿到的函数，它调用解决函数时 `micro` 已在队中，`adopted` 排在其后。实验在完成本轮检测后恢复原方法。这个计数只能说明被测路径经过公开方法的次数。

## 5. 仅仅换一下 Promise 来自哪个窗口

同源 iframe 里执行下面的函数。传入的都是**已经兑现**的 Promise。`q1` 到 `q3` 逐次嵌套，不能提前把三项一次排完。

```js
function compare(p) {
  const out = []
  void (async () => { await p; out.push('resume') })()
  queueMicrotask(() => {
    out.push('q1')
    queueMicrotask(() => {
      out.push('q2')
      queueMicrotask(() => { out.push('q3'); console.log(out) })
    })
  })
}
compare(Promise.resolve(1))
// 第二次单独运行，使用 parent.Promise.resolve(1)
```

| 场景 | 本地 Promise | 宿主 Promise |
| --- | --- | --- |
| 无沙盒、MicroApp with、qiankun 经典入口 | resume → q1 → q2 → q3 | resume → q1 → q2 → q3 |
| MicroApp iframe | resume → q1 → q2 → q3 | **q1 → q2 → resume → q3** |

后者怎么多出两步？按队头逐项走一遍。此处 P 是宿主已经兑现的 Promise，L 是在子窗口中用于等待的本地 Promise。

```text
起点                 [调用 P.then 的作业, q1]
调用 P.then 后       [q1, 把 P 的值交给 L 的反应]
执行 q1 后           [把 P 的值交给 L 的反应, q2]
L 兑现后             [q2, 恢复 await]
执行 q2 后           [恢复 await, q3]
```

这个差异不需要网络、定时器或两个独立线程。本次同源可同步互访的 Window 共享事件循环，各自的内建构造器仍然不同。详见 [HTML 的 agent 与事件循环](https://html.spec.whatwg.org/multipage/webappapis.html#agents-and-agent-clusters)。给每个 SDK 返回值统一做一遍 `Promise.resolve` 或异步桥接，可能把调用者从左列移到右列。

## 6. 两种看似自然的 currentApp 写法，分别输在哪里

```js
let current = null
async function run(name, gate) {
  const before = current
  current = name
  try {
    await gate
    record(name, current)
  } finally {
    current = before
  }
}
```

按 A 开始、B 开始、A 先完成、B 再完成执行。`native-stack` 得到以下过程。

| 动作 | 保存的 before | 读取 current | 恢复后 |
| --- | --- | --- | --- |
| A 挂起 | 空 | — | 仍为 A |
| B 挂起 | A | — | 仍为 B |
| A 先恢复 | 空 | B | 空 |
| B 再恢复 | A | 空 | A |

两个等待区间可以交叉，栈只能按相反次序退出。把 `run` 改成普通函数，`try { return fn() } finally { current = before }` 可以正确处理同步嵌套和同步异常。两个续体再读取时都为空，闭包参数仍准确保留 A、B。那正是同步动态作用域能做到的范围。

### 转发也有语义成本

```js
function enter(owner, fn) {
  return function (...args) {
    const previous = current
    current = owner
    try { return Reflect.apply(fn, this, args) }
    finally { current = previous }
  }
}
```

`native-ticket` 中保存了接收者、参数、同步抛出的原错误对象、原 Promise 引用，离开时立即恢复。将返回同一 Promise 的代理改成 `async` 后，外层 Promise 身份改变，回调顺序从直接路径先执行，变成 `direct → micro → async`。普通包装也会改变函数身份、元数据和构造调用能力，事件移除要另存映射。把它限制在自有的普通函数接口，避免承诺任意对象透明转发。

## 7. 如果浏览器原生支持 AsyncContext

[TC39 AsyncContext 提案](https://github.com/tc39/proposal-async-context)及[草案算法](https://tc39.es/proposal-async-context/)在核对时标注 Stage 2。两款实测浏览器在加载任何框架前 `typeof globalThis.AsyncContext` 均为 `undefined`。这只描述本次环境。Node 的 [AsyncLocalStorage.run](https://nodejs.org/api/async_context.html#asynclocalstoragerunstore-callback-args) 是另一种宿主提供的能力。

如果有原生的上下文变量和快照，诊断代码可沿被支持的异步边界取回调用链标签。自建队列把 20 个回调合并进一次 flush 时，仍要说明捕获的是首个调度者还是逐个订阅者。跨消息端口也要显式定义消息的关联与验证。即使每次都能取回 A，A 仍可能已经过期。

**读完应能判断**　追踪“这段代码起于谁”可以靠执行上下文传播，决定“现在可写哪里”需要宿主检查有效实例，决定“同一页哪次响应应显示”需要业务规则。继续看 [Zone.js 逐层追踪](zone-js.md)、[MicroApp](../../microapp/15-async-context.md)、[qiankun](../../qiankun-v3/04-techniques/09-effects.md)和[统一对照](../../framework-comparison/10-async-ownership.md)。
