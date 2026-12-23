# C4 代码在何时、哪套环境里运行

[七篇目录](../README.md)　/　C 篇　浏览器和前端基础　/　4 节

书架把左栏的“下一页”交给事件系统。挂载时用第一版接口，用户点击之前宿主换了接口，点击之后左栏又被关闭。翻页函数究竟用哪一版？要看三次选择，代码按哪种语法执行，函数创建时关联了哪个环境，以及取出接口发生在等待之前还是之后。

<a id="c4-1"></a>

## C4.1 脚本编译入口

先修　[C2.4 函数与闭包](02-bindings.md#c2-4)

下面的代码只使用自己写的固定字符串，在允许动态编译的空白实验页运行。

```js
(() => {
  const readerLocal = 7
  const code = 'typeof readerLocal'
  console.log(eval(code), (0, eval)(code), Function('return ' + code)())
  console.log((() => readerLocal)())
})()
```

若页面没有同名全局，先输出三个字符串 `number undefined undefined`，再输出数字 7。直接 eval 的特殊语义要求调用表达式以 eval 这个名字解析到原生 eval。它能在调用处的词法环境中执行。逗号表达式取得函数值再调用，走间接 eval 的全局环境。Function 构造的是新函数体，外层来自构造器所属的全局环境，不会把构造位置当作闭包外层。最后的箭头函数在当前代码中创建，才能关联到 readerLocal。

| 启动方式 | 谁决定语法与外层 | 容易忽略的差别 |
| --- | --- | --- |
| 普通 script，内联或 src 外链 | 浏览器按 Script 执行，使用文档的全局环境 | 创建 script 元素的函数参数不会成为脚本变量 |
| `type="module"`，内联或外链 | 按 Module 链接，使用模块环境 | 默认严格，静态声明必须在模块顶层 |
| 直接或间接 eval | 以脚本代码求值，直接调用可继承调用处的严格性和词法环境 | 直接严格 eval 中的 var 也不会作为调用者的新 var 留下 |
| Function | 解析参数列表和函数体 | 允许 return，不能直接放静态 import |
| Blob URL | 只提供取得字节的地址 | 交给普通 script 还是 import 决定最终语法 |

策略上也要分开。内容安全策略 CSP 可以分别约束内联代码、外链来源、Blob 脚本和动态字符串编译。允许某个带 nonce 的 script 不等于允许它调用 Function 编译任意字符串。排查时查看被拒绝的具体资源和指令，不要通过关闭生产策略验证。

<a id="c4-2"></a>

## C4.2 with 的语言机制

先修　[C4.1 脚本编译入口](#c4-1)　·　[C3.2 原型和接收者](03-object-operations.md#c3-2)

能否给名字查找加一层临时对象，同时保留函数创建位置？以下函数体由 Function 独立解析，外层测试页可以是模块。

```js
(() => {
  const make = Function('box', 'page', `
    const earlier = () => page
    with (box) {
      return [earlier, () => page, () => box.page]
    }
  `)
  const A = { page: 7 }
  const readers = make(A, 90)
  const show = () => console.log(readers.map(f => f()))
  show()
  A.page++
  A[Symbol.unscopables] = { page: true }
  show()
  delete A[Symbol.unscopables]
  show()
})()
```

依次得到 `[90, 7, 7]`、`[90, 90, 8]`、`[90, 8, 8]`。第一支函数创建得早，定义处没有 with。第二支在块内创建，外层保留了一份**对象环境记录**，其中的绑定对象是 A，再外面才是参数 page。第三支先解析 box，在本例中 A 没有 box 属性，查到参数后直接取 A.page。

观察第二支函数的每一次访问。进入 with 会把新的对象环境记录连到原词法环境，退出时恢复原环境。闭包持有的那条链仍然有效。查询 page 时，记录的 HasBinding 先调用绑定对象的 `[[HasProperty]]`，会考虑继承属性。若存在，再取 `Symbol.unscopables`。当它是对象且其中 page 对应的值转成布尔为真，就当本层没有这个名字，继续向外。只有命中本层才会通过对象取值。显式属性访问没有这项排除规则。

如果 A 恰好新增 box 属性，第三支的第一步也可能变，因为 box 本身是个裸名。这正是 with 难以静态分析的地方。严格函数和原生模块在语法分析阶段就禁止 with，甚至不用等到执行这行。

<a id="c4-3"></a>

## C4.3 任务和微任务

先修　[C4.2 with 的语言机制](#c4-2)

下面只改变取函数引用的时刻。执行结果不依赖网络快慢。

```js
;(async () => {
  const A = { page: 7, report: n => 'old:' + n }
  const saved = A.report
  const log = []
  async function turn() {
    log.push('start')
    await 0
    log.push(saved(++A.page), A.report(A.page))
  }
  const done = turn()
  queueMicrotask(() => log.push('queued'))
  A.report = n => 'new:' + n
  log.push('closed')
  await done
  console.log(log)
})()
```

得到 `['start', 'closed', 'old:8', 'new:8', 'queued']`。调用 turn 立即运行到 await。即使等待的是数字，后半段也通过 Promise 反应任务恢复。它先于后面那次 queueMicrotask 排队。主流程继续同步换掉接口，记录 closed。当前脚本栈退出，浏览器进行微任务检查，turn 恢复，先调用已保存的函数，再从 A 重新取属性。turn 完成时，外层等待 done 的继续任务排在 queued 之后。

把 `const saved = A.report` 移到 `await 0` 后面，两次都读到新版接口。反过来，若把换接口的代码也放进随后注册的微任务，turn 恢复时会先读到旧接口。决定结果的是入队条件和读取时刻。

定时器到期后要等浏览器选择相应任务，不能抢在当前同步代码中间执行。requestAnimationFrame 面向渲染机会，后台页面可能很久没有回调。浏览器不承诺每跑完一个任务就绘制一帧，也不能用零毫秒定时器推断它与下一帧谁必然先到。不断续排的微任务还可能拖延两者。

<a id="c4-4"></a>

## C4.4 引用为什么还活着

先修　[C4.3 任务和微任务](#c4-3)　·　[B5.1 事件与时间](../02-isolation/05-resources-and-trust.md#b5-1)

如果关闭时只做 `container.replaceChildren()`，至少要检查下面几条可能存在的引用链。

```text
运行中的窗口 → 事件目标上的监听记录 → 回调 → A 的闭包
微任务队列 → Promise 反应 → 等待中的继续执行 → 已取出的 saved
仍有活动的计时器或连接 → 用户回调 → 旧节点与状态
宿主保存的观察器 → 回调或尚待处理的记录 → 相关对象
```

逐条判断比数 DOM 节点可靠。移除对应监听，停止计时器和动画帧，按需断开观察器、关闭连接或中止请求。已经排队的回调还可能需要检查本次挂载是否仍有效。WeakMap 可以避免缓存单独强留键，不能替你取消计时器。无外部强引用的对象环也可能被回收，回收时刻却由引擎决定，不能让它承担及时停止播放之类的职责。

### 本章验收

把 earlier 移进 with 创建，它就和第二支函数一样随排除表改变。把 saved 挪到等待之后才读取，日志变为两次 new:8。前一处改变词法环境，后一处改变属性读取时间。仅仅清空左栏，两处都不会自动改变。

---

[← C3 代理到底能观察到哪些操作](03-object-operations.md)　·　[七篇目录](../README.md)　·　[C5 ESM 的导入到底绑定到了什么 →](05-module-records.md)
