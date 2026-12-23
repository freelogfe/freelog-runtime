# 15 同一段 await，为什么查到了另一个插件的节点

[MicroApp 专题目录](README.md) · [上一篇 · 观察器与异步归属](14-async-effects.md) · [下一篇 · 资源所有权](16-resource-ownership.md) · [第 53 轮实验](../framework-comparison/11-async-lab.md)

两个插件都把列表写成了 `<ul class="tracks">`。A 在挂载时保存两个方法，数据返回后调用它们。

```js
const find = document.querySelector.bind(document)
const make = document.createElement.bind(document)

async function render(pending) {
  const text = await pending
  const list = find('.tracks')
  const item = make('li')
  item.textContent = text
  list?.appendChild(item)
}
```

断点停在最后一行。`item.__MICRO_APP_NAME__` 明明是 A，`list` 却可能来自 B。两个方法都绑过 `this`，运行的也是 A 写的函数。差别在哪里？

先把最后一行暂时去掉，只比对查询结果、创建结果和实际容器。节点插入还有一次路由判断，过早插入会掩盖读错节点的第一现场。本文沿用本地 `packages/micro-app2`，以同页并存的经典脚本为主。上一章追踪“回调还会不会到”，本章从一次回调内部追踪“它用什么信息选择目标”。

## 1. 四份信息在不同的时间确定

| 时间 | 能确定什么 | 在例子中如何确认 |
| --- | --- | --- |
| 函数创建 | 函数的 Realm、外层词法环境和捕获的对象 | `render` 在哪一套内置对象中创建，`find` 和 `make` 实际指向什么函数 |
| 登记后续操作 | 哪个 Promise 接收了哪些处理步骤 | 同一宿主请求可以同时唤醒 A 和 B，作业可在不同时间登记 |
| 函数恢复或被调用 | 当前函数、局部变量、接收者和此刻可读的共享状态 | `text` 属于这次调用，模块里的临时应用名可能已被覆盖 |
| 使用资源 | 哪条记录允许更新哪个容器 | A 第一次和第二次挂载即使同名，也可能拥有不同的写入权 |

JavaScript 负责恢复函数的执行状态。MicroApp 需要另行决定“哪次挂载的哪个容器”。只用一个 `currentAppName`，无法同时回答四个问题。

### 先定位执行窗口

看 [getEffectWindow 和 code2Function](../../packages/micro-app2/src/source/scripts.ts#L70-L79)、[编译缓存](../../packages/micro-app2/src/source/scripts.ts#L87-L113) 和 [bindScope](../../packages/micro-app2/src/source/scripts.ts#L670-L702)。非内联路径需要新编译时，由目标窗口的 Function 构造函数创建包装。内联与模块还要看[脚本节点走向](../../packages/micro-app2/src/source/scripts.ts#L508-L531)。排查时直接在待测脚本里创建原生 async 函数，避免把宿主定义好再传进来的函数当成子应用函数。

- **with**。经典包装进入 `with (proxyWindow.__MICRO_APP_WINDOW__)`，把 `document` 作为函数实参带进来。每个应用的 [document 属性](../../packages/micro-app2/src/sandbox/with/document.ts#L29-L54)返回自己的 Proxy。正常的宿主编译路径下，A 和 B 共享宿主内置对象，仍有各自的词法绑定。特别注意 [GLOBAL_CACHED_KEY](../../packages/micro-app2/src/constants.ts#L60-L68) 注释举了 Promise 的例子，当前字符串实际含有 document、Date，没有 Promise。裸名 Promise 如何解析要看本地绑定、with 目标和外层环境。
- **iframe**。经典包装传入代理窗口和 location，执行文档拥有自己的内置对象。读取 body、调用文档查询和创建元素分别经过不同的补丁。宿主传入的闭包仍在创建它的 Realm 中执行。把闭包作为 `window.fn()` 调用只会影响接收者。详细的窗口关系见[第 10 篇](10-iframe-realm.md)。

原生 `async function` 的返回值可以做一个诊断。把下列函数**在子应用脚本里定义**，由宿主传入一个已兑现的原生 Promise 及宿主原始构造器。这里假定没有转译 async，也没有修改 constructor 属性。

```js
function inspect(hostPromise, HostPromise) {
  const NativeHere = (async () => {})().constructor
  return {
    sameRealmPromise: NativeHere === HostPromise,
    visibleBindingMatches: Promise === NativeHere,
    reused: NativeHere.resolve(hostPromise) === hostPromise,
    passesInstanceof: hostPromise instanceof NativeHere,
  }
}
```

`reused` 检查能否原样复用这个 Promise。`passesInstanceof` 可能被 [iframe 的 Symbol.hasInstance 补丁](../../packages/micro-app2/src/sandbox/iframe/window.ts#L84-L102)影响。看到它为 true，不能据此预言 `await` 的调度。`visibleBindingMatches` 则能帮助发现全局 Promise 已被库替换的情况。

## 2. 一次 await 在队列里走了几步

假设宿主和同源执行窗口可以同步互调，输入是已经成功兑现为普通值的原生 Promise。把以下代码分别放进两条沙盒路径，`out` 用宿主提供的普通数组。每次只跑一组，在下一次任务中看数组。

```js
function trace(input, out) {
  async function read() {
    out.push('start')
    await input
    out.push('resume')
  }
  read()
  queueMicrotask(() => {
    out.push('q1')
    queueMicrotask(() => {
      out.push('q2')
      queueMicrotask(() => out.push('q3'))
    })
  })
  out.push('end')
}
```

`q2` 由 `q1` 排入，`q3` 由 `q2` 排入。如果同一栈内一次排完三个探针，读到的相对顺序会不同。这里先按规范推演，最多只能据此预测未打补丁、没有别的业务插队时这几个标记的相对顺序。

| 输入 | 可见记录 | 原因 |
| --- | --- | --- |
| 同构造器且可复用 | `start → end → resume → q1 → q2 → q3` | 进入 await 时可以直接给已兑现 Promise 登记恢复步骤 |
| 另一个窗口的原生 Promise，构造器不同 | `start → end → q1 → q2 → resume → q3` | 先把外来的结果接到本地 Promise，再恢复等待者 |

[realm 组](../framework-comparison/11-async-lab.md)只记录四个微任务标记。Chrome 159、Edge 139 中，with 等待本地或宿主输入、iframe 等待本地输入，都先记录 resume。只有 iframe 等待宿主输入时，返回 Promise 与输入的构造器不同，记录为 `q1 → q2 → resume → q3`。这一组没有开启 Zone.js。

逐步展开第二行。记 T 为调用外部 then 的作业，F 为把外部兑现值交给本地 resolve 的反应，R 为 async 恢复。表中只列出与本例有关的步骤。

| 刚执行完 | 微任务队列，从左到右 |
| --- | --- |
| 同步栈结束 | T，q1 |
| T 调用了外部已兑现 Promise 的 then | q1，F |
| q1 | F，q2 |
| F 使本地 Promise 兑现 | q2，R |
| q2 | R，q3 |
| R | q3 |

[Await](https://tc39.es/ecma262/multipage/control-abstraction-objects.html#await) 用当前执行环境的内置 `%Promise%` 调用 [PromiseResolve](https://tc39.es/ecma262/multipage/control-abstraction-objects.html#sec-promise-resolve)。当输入带有 Promise 内部槽并且读取的 constructor 与目标构造器相同时，可以复用原对象。否则走新的 Promise 的 resolve 流程。遇到可调用的 then 时，读取属性和[排队调用 then](https://tc39.es/ecma262/multipage/control-abstraction-objects.html#sec-newpromiseresolvethenablejob)是两步。then 的 getter 可以同步产生副作用，函数体稍后才被调用。

这解释了三个容易混淆的现象。

1. `await 0` 仍会让出当前执行栈。`await pending` 的恢复时间还取决于 pending 何时兑现。不能把上表套到真实网络耗时上。
2. 同样由宿主实现的 SDK，如果直接返回宿主 Promise，with 里的等待者与 iframe 里的等待者可能和旁边的微任务交错得不一样。把 SDK 入口统一包成 `async (...args) => await original(...args)` 会换掉返回对象，原本同步返回或同步抛错的 API 也会变化。
3. 另一窗口没有给这次操作分配独占的任务队列。[HTML 的微任务检查点](https://html.spec.whatwg.org/multipage/webappapis.html#perform-a-microtask-checkpoint)持续处理队列中包括新加入的微任务。[MicroApp 的 defer 和 macro](../../packages/micro-app2/src/libs/utils.ts#L238-L254)分别使用 Promise 和定时器。用后者“等上下文恢复”会跨到另一项任务，输入、绘制等可能已经发生。不同任务源之间也没有可依赖的统一先后顺序。

详细的原生基线见[执行上下文与任务队列](../foundations/deep/async-execution.md)。对照框架实测时要先核对输入、打印点和探针入队方式。

## 3. 查找和创建为什么会分叉

`bind(document)` 保存接收者。要判断是否也保存应用归属，需要把方法拆到最后一次读变量的地方。

| A 取出并保存的入口 | with 调用时 | iframe 调用时 |
| --- | --- | --- |
| `document.createElement` | [专用闭包](../../packages/micro-app2/src/sandbox/with/document.ts#L80-L95)持有 A 的名字 | [执行窗口原型方法](../../packages/micro-app2/src/sandbox/iframe/document.ts#L85-L100)持有 A 的名字，仍需要正确的文档接收者 |
| `document.querySelector` | [代理 get](../../packages/micro-app2/src/sandbox/with/document.ts#L222-L236)先设置临时名，普通方法再[绑定真实文档](../../packages/micro-app2/src/sandbox/bind_function.ts#L20-L53)。以后调用缓存函数直接进入[宿主文档查询补丁](../../packages/micro-app2/src/source/patch.ts#L702-L716)，现场读临时名 | [文档查询实现](../../packages/micro-app2/src/sandbox/iframe/document.ts#L117-L153)在调用时使用闭包中的 A 查应用表。普通选择器在容器找不到时可回查执行文档 |
| `document.body.querySelector` | 保存的是共享 body 上的方法与接收者 | [读取 body](../../packages/micro-app2/src/sandbox/iframe/document.ts#L294-L306)会设置 iframe 临时名，交出的仍是共享 body |
| 保存在当前挂载内部的普通列表容器 `root.querySelector` | 查询起点是具体节点 | 同左，仍需确认 root 属于当前挂载 |

最后两行的分界在 [getElementQueryTarget](../../packages/micro-app2/src/source/patch.ts#L458-L471)。只有真实 head 或 body 命中特殊分支。若两类临时名同时存在，优先取 iframe 那个。即使 with 的 A 刚读了代理属性，也不能据此推断共享 body 会选择 A。

### 把一个异步问题缩小成同步重入

给 A、B 各放一个 `.node53`，通过不同的 `data-key` 区分。A 的容器排在前面。待应用稳定后，在 A 恢复的同一个同步片段里执行下面的调用。`touchB` 是 B 先前交出的函数，内部现场查询 `.node53` 并返回标记。两个应用先用相同沙盒模式。

```js
const savedQuery = document.querySelector.bind(document)
const savedBodyQuery = document.body.querySelector.bind(document.body)
const savedCreate = document.createElement.bind(document)
const owner = node => node?.getAttribute('data-key')

async function sample(gate, touchB) {
  await gate
  const first = owner(savedQuery('.node53'))
  const peer = touchB()
  const body = owner(savedBodyQuery('.node53'))
  const doc = owner(savedQuery('.node53'))
  const made = savedCreate('li').__MICRO_APP_NAME__
  const fresh = owner(document.querySelector('.node53'))
  return {first, peer, body, doc, made, fresh}
}
```

[lookup 实测](../framework-comparison/11-async-lab.md)如下，A 为 alpha，B 为 beta。上方片段保留了六次取值顺序。

| 沙盒 | A 缓存查询首次 | B 现场查询 | A 缓存 body | A 缓存文档 | A 创建 | A 现场查询 |
| --- | --- | --- | --- | --- | --- | --- |
| with | A | B | **B** | **B** | A | A |
| iframe | A | B | **B** | A | A | A |

首次读到 A 不能单独证明作用域生效。A 恰好排在宿主树前面，无作用域查询也可能先命中它。真正有区分力的是中间两列。顺序很关键。iframe 缓存的文档查询执行时会顺手把 iframe 临时名设回 A，若先算 doc，后算 body，第二次查询的证据已被第一次改变。调试时也应先写入局部变量，最后统一输出，避免读取 `window.console` 等属性改变现场。

再去掉 `await gate`，保持相同的同步嵌套，问题依然成立。主要原因在 [两个临时名字和清空操作](../../packages/micro-app2/src/libs/utils.ts#L445-L511)。

- 同步嵌套 A → B → 返回 A。B 写入后没有一个与函数返回对应的恢复动作。
- 交错微任务。A 写名并排队清空，B 随后在同一栈内写名。先前 A 排入的清空仍会执行，而且没有检查值是否已属于 B。
- 显式让位。子应用调用 [microApp.dispatch](../../packages/micro-app2/src/interact/index.ts#L231-L249) 或 with 的 [microFetch](../../packages/micro-app2/src/sandbox/request.ts#L20-L38) 会主动清临时作用域，避免宿主操作误入插件。这也不会销毁已经持有的 A 文档工厂。

因此有两个独立的修正点。框架控制的文档查询方法可以像 createElement 一样在创建时明确绑定应用，再按实例校验目标。对共享 body 已经交出去的函数，若 A 和 B 保存的是同一个入口、相同接收者，参数也相同，单靠读取调用现场没有足够信息判别。要么在交出 API 前保留来源，要么改用实例根节点。把真实 body 换成另一个对象还会影响身份比较、浏览器原生方法的接收者检查和事件目标，不能宣称完全透明。

## 4. 真正的多插件并发，一次微任务可以处理三个提交

即使有人能给**每个微任务**准确贴一个应用名，MicroApp 内部也有一个反例。宿主同时通知 A、B，然后再次更新 A。三个调用可能只排入一次微任务，而这一次微任务内部会运行两份不同的业务代码。

从宿主 [setData](../../packages/micro-app2/src/interact/index.ts#L148-L160) 和子应用 [addDataListener](../../packages/micro-app2/src/interact/index.ts#L203-L210) 出发，二者通过同方向的事件名连到 EventCenter。为便于看清调度，下面直接以 A、B 为事件名，省去名称拼接。

1. [dispatch](../../packages/micro-app2/src/interact/event_center.ts#L168-L198)把后续数据浅合并进 `tempData`，同名字段以后一次为准。
2. [enqueue](../../packages/micro-app2/src/interact/event_center.ts#L23-L50)按名字合并队列，保留各次 `nextStep`。队列长度第一次到 1 时才排 `defer(this.process)`。
3. [process](../../packages/micro-app2/src/interact/event_center.ts#L53-L82)取走队列和步骤表，换上新表。处理每个名字时再从 `eventList` 取数据和当前监听器，清掉临时数据和 force。满足强制或浅比较变化时，依次调用监听器、可选的 datachange 转发、各个 nextStep。
4. `f(eventInfo.data)` 直接调用监听器。真值返回被收进数组，async 函数返回的 Promise 也原样放入。这里没有等待 Promise 兑现。`nextStep` 表示本次分发已经调用过监听器，不能推导出列表已刷新、图片已加载或下一帧已绘制。

### 用本地原类复现三个结果

在仓库根用 Node 22.18 的 ES 模块执行以下两段，放在同一模块内。第一段只在内存里去类型，拼入本地用到的工具函数。行范围对应本文源文件，若以后文件发生移动，按函数名调整。合法输入不触发日志错误分支。实验不依赖浏览器 DOM，也未替换 Promise。

```js
import { stripTypeScriptTypes } from 'node:module'
import { readFileSync } from 'node:fs'
const read = (file, a, b) =>
  readFileSync('packages/micro-app2/src/' + file + '.ts', 'utf8')
    .split(/\r?\n/).slice(a - 1, b).join('\n')
const code = [
  read('libs/utils', 35, 78), read('libs/utils', 243, 245),
  'const logError = console.error', read('interact/event_center', 5)
].join('\n')
const {default: Center} = await import(
  'data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(code))
)
```

```js
async function replay(mode) {
  const trace = [], c = new Center()
  let p
  c.on('A', async ({n}) => {
    trace.push('A' + n)
    if (mode === 'reenter') c.dispatch('B', {n: 8}, () => trace.push('afterB8'))
    await 0
    trace.push('A-resume')
  })
  c.on('B', ({n}) => { trace.push('B' + n) })
  c.dispatch('A', {n: 1}, rs => {
    p = rs[0]
    trace.push('afterA1:' + (p instanceof Promise))
  })
  c.dispatch('B', {n: 7}, () => trace.push('afterB7'))
  c.dispatch('A', {n: 2}, rs => trace.push('afterA2:' + (rs[0] === p)))
  if (mode === 'clear') {
    c.clearData('B')
    c.off('B')
    c.on('B', ({n}) => trace.push('newB' + n))
  }
  await new Promise(resolve => setImmediate(resolve))
  console.log(mode, trace)
}
for (const mode of ['baseline', 'reenter', 'clear']) await replay(mode)
```

本地三组记录都有前缀 `A2 → afterA1:true → afterA2:true`，尾部均为 `A-resume`。两次 afterA 拿到的是同一个尚未完成的 Promise。中间部分如下。

| 组别 | 两次 afterA 之后、A 恢复之前 | 解释 |
| --- | --- | --- |
| baseline | `B7 → afterB7` | A 合并成一次回调，B 的同步部分先于 A 的恢复 |
| reenter | `B8 → afterB7 → B8 → afterB8` | 原批次排到了 B，A 又向下一批写 B。两批步骤表独立，共用的数据记录发生变化 |
| clear | `newB7 → afterB7` | 已清过旧数据、换过监听器，排队中的数据仍送到了新监听器 |

**为什么重入会出现两次 B8？** A 在本批处理 B 前又提交了 8，B 的 `tempData` 从 7 变成 8，且新的 B 步骤已排入下一批。本批第一次处理 B 就读到 8，调用旧的 afterB7。下一批处理 B 时，临时数据已被本批取走。[isEqual](../../packages/micro-app2/src/interact/event_center.ts#L88-L101) 对空的新数据返回 false，随后 `tempData || eventInfo.data` 保留了 8，又触发回调。这是特定的重入顺序，普通的连续两次 setData 不会自动得到同样结果。

**为什么清掉后还能收到 7？** [off 和 clearData](../../packages/micro-app2/src/interact/event_center.ts#L138-L165)分别操作回调集合和已提交数据。实验先注册了监听器，B7 存在 `tempData` 里。两个清理动作都没有撤掉队列和临时数据。下一次 process 再取集合时已经换成新函数。这个测试验证了数据中心的边界条件，不能推出每次浏览器重挂都会刚好赶上这个窗口。

修正时需要先定义交付规则。若消息是“当前应用的最新主题色”，新挂载读取最新值可能符合预期。若消息是“第一代插件的购买完成回执”，即使名字相同也不能给第二代。分别维护可复用状态和带接收实例的单次回执。若要改成每批冻结数据，还需把重入前后业务顺序列为显式兼容性变更。给整个 `process` 套上 A 的上下文，会把 B 一并标错。

## 5. Zone.js 能保住哪一段

把上一节的回调分成“谁注册监听器”“谁首先排了 process”“谁让 Promise 兑现”。三者可以分属三个应用。先做更小的验证，宿主安装 [Zone.js 0.15.1](https://www.npmjs.com/package/zone.js/v/0.15.1)，A、B 在各自区域注册，第三个区域 `resolver` 放行同一个宿主原生 gate。通过宿主函数读 `Zone.current.name`，不要求每个窗口都能直接读到 Zone。

| [zone 组](../framework-comparison/11-async-lab.md)中的观察点 | with | iframe |
| --- | --- | --- |
| 初始同步段 | 各自注册区 | 各自注册区 |
| 子应用 `Promise.resolve().then`、`queueMicrotask`、定时器 | 各自注册区 | 宿主根区 |
| 宿主原生 `gate.then` | 各自注册区 | 各自注册区 |
| 原生 `await 0`、`await gate`、`await Promise.resolve(1)` 的后续语句 | 宿主根区 | 宿主根区 |
| 监听宿主 EventTarget、经映射的 MutationObserver | 各自注册区 | 各自注册区 |

再看仅保留四个操作的 order / orderzone 对照。在两个浏览器中，with 原先记录 `then1 → await0 → micro → then2`，装入宿主 Zone 后变成 `then1 → micro → then2 → await0`。iframe 两次都保持第一种顺序。即使业务从来不读区域名称，只要依赖这四行对同一变量的读写先后，也能感知 with 这次变化。

“宿主根区”是读取宿主诊断函数的结果，不表示 iframe 函数已经搬到了宿主执行。对照[同一版本的 Zone.js 源码](https://github.com/angular/angular/blob/e33444e2368926c4a7c00b7ab5277691c758b506/packages/zone.js/lib/common/promise.ts#L535-L614)和发行包即可追到具体位置。 `fesm2015/zone.js` 第 2713–2734 行，在 then 时保存 `Zone.current`，兑现时通过 `scheduleResolveOrReject` 调度。第 2763–2800 行替换全局 Promise，并给原生 then 安装补丁。宿主 gate 来自安装前保存的构造器，也会受原型补丁影响。

原生 await 走规范内部的 `PerformPromiseThen`，对于可直接复用的原生对象，不需要调用你改写的公开 `.then`。等待外来对象时，即便同化过程调用了某个公开 then，也只证明那一步经过拦截，无法保证最终恢复的函数处于原注册区。iframe 的 Promise 与队列入口又来自另一窗口。观察器能跟随注册区，和它[被转交到宿主](../../packages/micro-app2/src/sandbox/iframe/special_key.ts#L1-L21)有关。

在 with 模式尤其要留意 [defer](../../packages/micro-app2/src/libs/utils.ts#L243-L245) 自己也会读 Promise。若宿主装了全局补丁，变动可同时波及业务调度和清临时名的时机。把每个窗口都装一遍 Zone 仍不能让它自动知道哪个 SDK 回执可交给下一次挂载。补丁怎样影响相对顺序，以及转译产物为什么表现不同，见 [Zone.js 单独实验](../foundations/deep/zone-js.md)。

## 6. 从哪一层修，可以保持原生执行顺序

| 需要解决的事情 | 可以放在框架底层的动作 | 仍需保留的边界 |
| --- | --- | --- |
| 宿主同步调用 A，A 又调用 B | 在受控入口保存旧值、同步调用、finally 恢复，原样返回结果 | 返回 Promise 就恢复，不能一直占着全局变量直到 settle |
| 同一 Promise 被 A、B 同时使用 | 为每个订阅单独留住实例令牌，宿主完成一次公共工作 | 不给共享 Promise 或共享函数对象贴一个唯一应用名 |
| await 后查询宿主容器 | 为每个实例创建带目标根与有效性检查的查询入口 | 不从共享 body、最后一次访问的窗口或调用栈字符串反推业务所有者 |
| 旧回调已经在执行 | 在写入点核验实例和操作序号 | 不吞用户 then，不把拒绝改为成功，不跳过 finally |

严格到不改变原有 JavaScript 的执行语义时，最容易做对的是**让引擎照常运行，用明确绑定的入口决定资源归属**。它覆盖运行时能控制的调用。已经交出去的宿主原始对象、第三方内部缓存、动态读取的同名资源，需要逐项确认是否还能收回。

[下一篇](16-resource-ownership.md)继续沿着 Freelog 的插件装载和前端库加载路径，定位“登记之前就退出了”“销毁后又登记了”“同一代里的旧请求最后回来”三个时间窗口。框架间差异见[对比篇](../framework-comparison/10-async-ownership.md)。
