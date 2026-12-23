# 14 同一个 Promise 唤醒两个插件，谁决定回调里的 window？

[qiankun 目录](README.md) · [上一篇 · 回收观察器和定时器](13-async-effects.md) · [下一篇 · 资源归属与整代终止](15-resource-ownership.md) · [异步实验](../framework-comparison/11-async-lab.md)

宿主只发起一次登录。左侧的书架和右侧的播放器都在等它。用户切换了左侧标签，新的书架已经打开，登录才成功。旧书架的 `await` 恢复后还记得自己处理哪本书吗？它读到的 `window` 属于谁？如果紧接着调用 `buy()`，谁有资格决定这次购买是否继续？

这三个问题分别要查**函数定义时的词法环境、读取属性时的对象、提交动作时的业务授权**。qiankun 3.1.0 能为前两项提供稳定的引用。第三项必须由持有业务资源的一方制定规则。本篇使用默认启用沙盒的 `loadMicroApp`，假定入口保留原生 async 函数，未注入自定义 Promise 或代码转换。

## 1. 先用一个共享结果把三种身份分开

把这段函数放进两个微应用各自的入口。`gate` 是宿主传给两边的同一个待决原生 Promise，`report` 只是同步地把参数收集进宿主数组。先不要用真实网络，宿主等两边都完成登记后才放行。

```js
function subscribe({ id, gate, report }) {
  window.panelId = id
  const view = window
  const read = stage => report(stage, id, view === window, view.panelId)

  gate.then(() => read('then'))
  void (async () => {
    await gate
    read('await')
    queueMicrotask(() => read('microtask'))
    setTimeout(() => read('timer'), 0)
  })()
}
```

假设两次冷启动分别得到独立的视图 VA、VB，调用顺序为 A、B，期间没有重挂。分析其中一个浏览器任务内的 `resolve(1)` 即可。此处只使用同 Realm 的原生 Promise、普通值和未打补丁的任务 API。

| 操作 | 在哪里发生 | 它能决定什么 |
| --- | --- | --- |
| 宿主创建 gate | 宿主代码 | 谁负责完成这次共享工作 |
| A 执行 subscribe | A 的入口 | A 的 read 捕获 A 的 id 和 VA。依次登记显式 then 与 await 续体 |
| B 执行 subscribe | B 的入口 | B 有另一份 read 和 VB，继续在同一个 gate 上登记 |
| 宿主 resolve | 宿主任务 | 将等待成功的反应依次排入队列。resolve 的调用位置不会把 VA 改成宿主窗口 |
| 队列往下走 | 浏览器微任务检查点 | 对上述四个反应，观察顺序为 A.then、A.await、B.then、B.await。两次 await 内追加的微任务随后依次执行 |
| 计时器有机会运行 | 后续任务 | 仍能读到捕获的引用。0 毫秒不保证何时得以执行 |

这里给出的是受控片段的**相对顺序推演**。真实应用还会插入渲染框架、加载器自己的任务。把 `resolve(1)` 换成传入 thenable，或者两边收到的 gate 是不同 SDK 包装过的 Promise，就应重新画队列。[PerformPromiseThen](https://tc39.es/ecma262/multipage/control-abstraction-objects.html#sec-performpromisethen) 记录的是逐次登记的反应。[HTML 微任务检查点](https://html.spec.whatwg.org/multipage/webappapis.html#perform-a-microtask-checkpoint)说明为什么回调追加的微任务会接在队尾。

换一个变量再推一次。宿主把自己定义的 `function readHost() { return window }` 也通过 props 传给 A，A 在 await 后调用它。函数体内的裸 `window` 仍沿宿主函数自己的环境查找。连 `readHost.call(view)` 也只能改变普通函数本次调用的 `this`，不能替换它解析名字的环境。由此可以解释两类故障。

- 把所属插件记在 gate 上，两名消费者必然争用一个值。要分别记录的是两次订阅。
- 把所属插件记在一个共享函数上，也无法区分同一个函数被谁订阅了几次。要把参数和释放方法留在每次订阅返回的独立记录中。

## 2. 经典脚本怎样把引用带过 await

### 从 HTML 入口跟到函数创建

1. [loader 取转换函数](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/index.ts#L63-L74)，把经典脚本源码交给 `transformClassicScript`。这是 HTML 管线中的源码转换。直接调用 [evaluateScript](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L176-L238) 还会自己创建脚本并等待加载事件，调试两种入口时断点不同。
2. [Compartment 构造器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L94-L106) 为本次求值生成宿主属性名，把 Membrane 的全局视图放在那里。[StandardSandbox](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/StandardSandbox.ts#L60-L75) 定义的 window、self、globalThis 返回该视图。
3. [prepareClassicScript](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L319-L330) 先运行 transforms，然后拼出包装。把内部名字缩短，只保留对本例有意义的两项解构，结构如下。

```js
// 示意生成物，浏览器按非严格经典脚本解析。__receiver 代指这一份脚本的访问键。
;(function (receiver) {
  if (!receiver) return
  ;(function () {
    with (this) {
      const { window, Promise } = this
      window.makeReader = function (id, gate) {
        return async function read() {
          await gate
          return [id, window.panelId]
        }
      }
    }
  }).call(receiver)
})(window.__receiver)
```

`read` 被创建时，词法查找路径已经确定。函数内部的 `id`、`gate` 来自 `makeReader` 的当次调用，`window` 则来自外围的解构绑定。执行到 `await gate` 时，浏览器保存这次执行要恢复的上下文。等结果就绪，再沿同一条环境链读取 `id` 和 `window`。**这里没有第二次执行包装，也不需要浏览器在恢复前查询当前应用名。**

`window.panelId` 还有第二次读取。先取出固定的视图引用，再对它执行一次属性访问。面对同一代复用的沙盒，引用相等完全可以与属性值改变同时成立。读到新值不代表 await 丢失了上下文。

### 同一行代码里的裸名字可能走三条路

| 表达式 | 从哪里取值 | 挂起后还会重新查什么 |
| --- | --- | --- |
| `const title = id` | 当前函数的参数或局部变量 | 保存的原始值沿局部绑定读取 |
| `window.panelId` | 包装时取得的视图 | 每次执行都查视图的 panelId |
| `setTimeout(fn, 0)` | 默认未列入经典脚本的提前解构项。没有更近的同名声明时，经 with 环境查找 | 执行此句时才查这个名字，可能经过 Membrane 的 has 和 get |
| `const later = setTimeout`，随后 `later(fn, 0)` | 第一次读取时拿到的函数 | 调用时走已保存的引用，后续替换属性不会更新 later |

对照 [ES2015 名单](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/globals.ts#L2-L55)、[默认提前绑定项](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L36-L40)、[宿主额外声明的名字](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L149-L163)与 [Membrane.get](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L215-L263)。`with` 引入的是一层[对象环境记录](https://tc39.es/ecma262/multipage/executable-code-and-execution-contexts.html#sec-object-environment-records)，查找可能受 `Symbol.unscopables` 影响。更近的局部绑定自然优先。

故障排查时，先把表达式拆到每一个**实际读取点**。例如已有 `const p = gate` 时，`p.then(...)` 读的是那个实例上的方法。只替换沙盒的 `window.Promise` 不会替换 p 上的 then。原生 then 创建派生 Promise 时仍会读取 p 的 constructor 和 `Symbol.species`。修改 p 所用的原型方法又是另一种干预。

## 3. ESM 走模块绑定，还有一层 import 的归属

模块按严格模式运行。[编译器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L183-L207)筛出引用过的候选名字，扣掉已有导入与随后确认的冲突项。[模块前缀](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L314-L346)把普通名字解构为 const，把合格的双下划线标志解构为可刷新的 let。用第一节的函数举例，忽略未使用的导入，结构大体是这样。

```js
// 结构示意，实际来源是本引擎生成的运行时模块 URL。
import { __qk_view, __qk_dynamic_import } from 'sandbox-runtime'
const { window, queueMicrotask, setTimeout } = __qk_view

export async function open(id, gate) {
  await gate
  const part = await __qk_dynamic_import('./panel.js', 'https://example.org/entry.js')
  return part.render(id, window.panelId)
}
```

这里有两条独立的引用链。

- **全局对象**。模块里的 window 常量指向该引擎的视图。`window.panelId` 同样在执行到该行时才读取。若使用裸 `setTimeout`，它可能已经在模块求值时解构，和经典脚本的读取时刻不同。
- **动态导入**。[重写器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L238-L251)给业务模块的 `import()` 补上来源模块 URL。[运行时模块](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L677-L695)借助登记令牌取得引擎实例，导出的函数闭包保存实例和请求凭据模式。即使从 B 的点击事件里调用 A 导出的 open，解析仍回到 A 的[动态导入方法](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1362-L1389)。两个插件同名，也可以持有不同的[引擎与登记令牌](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L365-L399)。

`credentialsKey` 在这里区分的是模块请求的 credentials 配置，如 `same-origin`。它不携带本轮挂载编号、当前登录账号或展品授权状态。把用户切换前后的请求都交给同一模块实例，仍须单独判断结果是否有效。

### 一个容易读错的名字，Promise

[globals.ts](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/globals.ts#L30-L57) 里 Promise 属于 `globalsInES2015`。搜索整个文件，另一个近似命中是 `PromiseRejectionEvent`。默认 [ESM 名单](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/esm-globals.ts#L42-L49)使用的是 `globalsInBrowser` 和额外的几个名字。两份名单的范围不同。

| 写法 | 经典脚本默认路径 | ESM 默认路径 |
| --- | --- | --- |
| `Promise.resolve(1)` | 读取包装作用域中提前取出的 Promise | 没有同名局部绑定时，裸 Promise 落到执行模块所在 Realm 的全局环境 |
| `window.Promise.resolve(1)` | 执行此句时从视图取属性 | 同样从视图取属性 |
| `await 1` | 走引擎的 Await 操作 | 同样走 Await 操作 |

通常前两行最终拿到的是同一个构造器。若应用稍后通过代理赋值、宿主中途更换全局 Promise，或者 [globals 配置](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L120-L138)把 Promise 加进模块解构集合，结果可能分叉。检验方法是在入口求值、mount、补丁安装后各记一次 `Promise === window.Promise` 和 `(async () => {})().constructor === Promise`。后一个表达式刻意不调用 `Promise.resolve`，用来观察原生 async 函数所返回对象的构造器。只看两个构造器的名字很容易误判。

### 顶层 await、返回的 Promise 和独立任务，框架到底等谁

假设 HTML 有显式标记的模块入口，分别把 `gate` 放在三个位置。下表假定没有额外超时和取消。

| 入口中做的事 | 被谁等待 | 此时宿主可能看到什么 |
| --- | --- | --- |
| 模块顶层 `await gate` | 默认 [moduleImporter](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L115-L120) 的原生 import 正在等模块求值完成 | 入口命名空间未交付，应用 mount 还进不去 |
| `async function mount() { await gate }` | [应用挂载链](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L541-L552)正在等 mount 的返回值 | 入口可用，mount 已进入，挂载仍未完成 |
| `async function mount() { void gate.then(draw) }` | mount 的返回值可以先成功，draw 所在的派生链独立结算 | 应用可以已挂好，甚至已退出，draw 才开始 |

沿着 [HTML 流结束后的模块分支](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/index.ts#L323-L362) → [封闭本批模块任务](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L476-L489) → [依文档顺序执行](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1284-L1318) → [交付入口](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1340-L1359) 读一遍。显式入口求值成功即可解决入口的 deferred，后面的其他模块还可能继续执行。没有显式入口时，才在这批模块走完后选择命名空间。经典脚本入口还可能与附带的模块脚本共存。**页面上有模块正在等待，不足以证明挂载也在等它。**

[executeModule](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1237-L1243) 在 await 前后检查引擎存活。对已进入模块内部的代码，这个检查只发生在模块把控制权交还给引擎之后。假如顶层 `await gate` 后马上调用一份已保存的宿主函数，再返回命名空间，后置检查无法撤回那次调用。要拦住它，检查点还须放到该宿主函数里。

## 4. Zone.js 安装在哪里，为什么影响同一份应用的结果

设宿主先加载 Zone.js，再加载 qiankun，最后在指定 Zone 内调用入口导出的测试函数。先按调用机制分组，再看[实测](../framework-comparison/11-async-lab.md)。

1. `Promise.resolve().then(fn)` 显式碰到 JS 可见的方法。若拿到 [ZoneAwarePromise](https://github.com/angular/angular/blob/e33444e2368926c4a7c00b7ab5277691c758b506/packages/zone.js/lib/common/promise.ts#L528-L552)，它有机会在登记时捕获 Zone、在调用时恢复。
2. `await 0` 遵循 [Await](https://tc39.es/ecma262/multipage/control-abstraction-objects.html#await)，使用 `PromiseResolve(%Promise%, arg)`，通过内部 `PerformPromiseThen` 挂上恢复逻辑。直接改写全局变量或一个可见的 then 方法，没有获得所有续体的统一入口。
3. `await gate` 若遇到不同构造器的 Promise 或普通 thenable，接纳过程可以调用可见的 then。观察到这次方法调用，只能说明值被接纳。还要在 await 后第一行重新采样，确认原生函数恢复时究竟看到了哪个 Zone。
4. 转译后的生成器可能显式调用 Promise 与 then。应核实最终部署的 JS。把源码中同样写着 async 的两条路径混进一个统计值，会把转译器的效果误归给沙盒。

下表对照 q-scope、q-esm、q-zone、q-esmzone 四组实验。Chrome 159 和 Edge 139 在各观察点的读数一致。宿主在加载 Zone.js 0.15.1 之前保存原生构造器 P。启用补丁时，两份应用在 alpha、beta 下登记，宿主在 resolver 下派发事件并解决用 P 创建的 gate。以下列出 alpha 的结果，beta 的对应登记点同理。

| 读数 | 默认经典脚本和 ESM | 宿主预装 Zone.js 后的两种入口 |
| --- | --- | --- |
| 裸 Promise 与 P 相同 | 是 | 否 |
| 原生 async 函数返回值的构造器与 P 相同 | 是 | 是 |
| gate.then、queueMicrotask、事件监听、计时器、观察器 | 没有 Zone | alpha |
| await 0、await gate、await Promise.resolve(1)、await 普通 thenable 之后 | 没有 Zone | `<root>` |
| 共享 gate 的两条 alpha 日志顺序 | gateThen → gateAwait | gateAwait → gateThen |

最后一行尤其值得注意。同一份代码中，显式 then 和原生 await 的先后关系也变化了。再看只保留四个操作的 q-order 和 q-orderzone，排除观察器和多应用干扰。

```js
Promise.resolve().then(() => mark('then1'))
void (async () => { await 0; mark('await0') })()
queueMicrotask(() => mark('micro'))
Promise.resolve().then(() => mark('then2'))
```

两款浏览器的默认顺序都是 `then1 → await0 → micro → then2`。预装之后都是 `then1 → micro → then2 → await0`。这个结果只覆盖本次版本、加载顺序与构建产物。它足以排除“全局装上这个补丁，就可以保证应用的微任务次序完全不变”的方案。若目标是保持既有语义，避免给整个宿主强制装补丁。

一个常见反例是在宿主用 `try/finally` 把 `currentApp` 设置为 A 并调用异步函数。同步返回 Promise 就恢复旧值，后面续体读不到 A。若延后到 Promise 最终完成才恢复，在 A 等待时，B 或宿主没有关系的任务也会读到 A。A、B 并发开始、按 A 再 B 的顺序结束时，又违反了栈的后进先出。Zone 可以改善它实际拦截到的路径的观测能力，但即使每次都观测准确，也没有回答“这一轮还允许执行购买吗”。详见[原生异步执行](../foundations/deep/async-execution.md)和 [Zone.js 的覆盖范围](../foundations/deep/zone-js.md)。

## 5. 真实插件里，一个请求号能解决什么

找一条所有回调都保留了正确词法环境，仍能把内容写错的路径。[Markdown 插件初始化](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【2】markdown-widget/src/views/index.vue#L51-L74)和[父应用的数据通知](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【2】markdown-widget/src/views/index.vue#L135-L149)都能启动 getContent。单次调用的[依赖替换与写入](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【2】markdown-widget/src/views/index.vue#L76-L114)依次经过以下步骤。

1. 当前调用自己保存 html、deps 和 promiseArr，同时启动每个依赖的请求。
2. `Promise.all(promiseArr)` 按输入位置交付结果，因此 `res[index]` 能与该次调用的 `deps[index]` 对应。`.then` 逐项修改这一次的 html。
3. `await` 等待的是 `.then` 返回的派生 Promise。回调完成后，函数才恢复并写 `data.content`。A、B 两次调用共享这个响应式对象。

让 A 先开始，B 随后开始。宿主先放行 B 的封面，等它完整返回，再放行 A。两次调用都成功，没有跨插件读错数据。**第一次调用仍能覆盖第二次调用的结果。**

| [实验](../framework-comparison/11-async-lab.md) | 首次交付 | 第二次交付 | 最终显示内容对应的请求 |
| --- | --- | --- | --- |
| q-markdown | 写入 B 和 urlB | 写入 A 和 urlA | A |
| q-markdownfix | 写入 B 和 urlB | 丢弃 A 和 urlA | B |

实验抽取了实际函数，替换依赖服务和最终写入点以控制时序，没有启动完整主题或访问付费资源。修正组仅为这一个内容显示位置加请求序号。下面给出组合挂载检查后的教学版。保留原来的 then 和 await，既不在外层再包一层 async，也不改变依赖请求的并发方式。

```js
function createReader(isCurrent, data) {
  let revision = 0
  return async function getContent(input) {
    const mine = ++revision
    if (!input.content) return
    let html = input.content
    const deps = input.deps
    await Promise.all(deps.map(dep => input.load(dep))).then(parts => {
      html = input.replace(html, deps, parts)
    })
    if (isCurrent() && mine === revision) data.content = html
  }
}
```

这里的 `input.replace` 必须是只计算结果的同步函数，若替换过程中已经修改共享状态，最后一次检查就太晚了。修正还有三个边界。

- **序号属于一个显示位置。** 两个并排的阅读器各自创建函数。若把 revision 放到整个应用的模块顶部，右侧翻页会误伤左侧。
- **丢弃结果不表示请求成功。** 依赖拒绝时仍沿原链拒绝，调用方要处理失败。若失败也要更新 UI，错误提示同样检查当前挂载和序号。一个依赖失败不会替你取消其他在途工作。
- **只在产品要求“最新选择覆盖旧选择”时使用。** [播客主题的声音列表](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/views/voice-list.vue#L64-L108)用 myLoading 限制并发，刷新时替换，翻页时追加，停用时移除滚动监听。对这种列表，若允许并发分页，需要区分查询批次和页号，按页合并，不能简单丢掉较早发起的页。停用后是否保留预取，还要看缓存策略。

下一篇回到登录的例子。即使请求号没变，左侧书架也可能已换成新一次挂载。要解决这个问题，还需要另一层身份。

[继续 · 谁能终止同名实例，谁能提交旧结果](15-resource-ownership.md)
