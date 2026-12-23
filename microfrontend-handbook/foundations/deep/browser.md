# 浏览器深读 · 一段脚本到底运行在哪里

[回到模块课](../01.md) · [回到退出课](../02.md) · [规范与实验范围](../../research/browser-evidence.md) · [原生异步执行](async-execution.md) · [Zone.js](zone-js.md)

拿到一段入口代码，先问三个问题。它按哪种语法解析？它能沿着什么引用找到宿主？当页面移除了挂载容器，谁还有机会重新调用它？

## 下载到同一段文本，执行方式能互换吗

设入口需要相邻的 `book.js`，并在顶层声明 `let chapter = 1`。把执行方式从原生模块换成“取文本再执行”，要分别检查四栏。

| 浏览器入口 | 顶层声明落点 | 顶层 this | 静态 import | 相对依赖的线索 |
| --- | --- | --- | --- | --- |
| 普通经典脚本 | 全局环境中的对象记录和声明记录 | 浏览器全局 this | 语法不接受 | 需按具体加载 API 确认 |
| 原生 JS 模块 | 模块自己的环境 | `undefined` | 模块图的一条边 | 看发起导入的模块 URL |
| `new Function(text)()` | 新函数的局部环境 | 非严格普通调用通常为全局 this | 按函数体解析，会报错 | 构造函数并未获得下载文本的原始 URL |

经典脚本顶层的普通 `var` 在常见新建全局绑定情形会创建全局对象属性。`let` 则可以在同一全局环境的后续脚本里被标识符读取，却未必出现在 `window` 上。因此只比较执行前后 `Object.keys(window)` 会漏掉词法声明、不可枚举属性和既有对象内部变化。

把 `text` 包在函数里也改变了变量的寿命和可见范围。`Function` 构造器生成的函数外层是构造器所属环境的全局作用域，不会自动闭包捕获调用点的局部变量。给函数传入一个名为 `window` 的参数，只能直接解释这个标识符的解析结果。换成 `document`、`globalThis` 或某个回调闭包，得重新追踪。

参照 [HTML 的脚本模型](https://html.spec.whatwg.org/multipage/webappapis.html) 和 [Function 构造器](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Function/Function)。这些关系用于读代码，实际入口还受页面脚本策略约束。

## 模块图有环时，绑定怎么先于值存在

在纸上建两个文件，指定从 `a.js` 开始求值。

```js
// a.js
import { readB } from './b.js'
export const a = 'A'
export const label = readB()

// b.js
import { a } from './a.js'
export function readB() { return a + 'B' }
```

1. 解析后知道 A 需要 B，B 也需要 A。链接阶段建立导入名与导出绑定的关系。两个文件能找到彼此，不代表已经有可读的字符串。
2. 从 A 进入 B 时，定义函数只保留将来读取 `a` 的路径。函数体尚未运行。
3. 回到 A，先给 `a` 初始化，再调用 `readB`，得到 `AB`。
4. 把 B 的函数改成顶层 `export const b = a + 'B'`，同时让 A 导入 `b` 并用它初始化 `label`。B 求值时立即读 `a`，它仍在暂时性死区，抛出 ReferenceError。把两个请求都提前下载完也无济于事。

还有一种等待不涉及环。若 B 在顶层 `await` 等待语言包，依赖 B 完成求值的 A 也要等。图中没有这条依赖的其他分支仍可能先执行。看到入口请求结束后没有挂载日志，可沿依赖图找首个未完成的异步求值。[模块求值规范](https://tc39.es/ecma262/multipage/ecmascript-language-scripts-and-modules.html#sec-module-semantics) · [顶层 await 的依赖顺序](https://v8.dev/features/top-level-await)

## 三种复用，各用什么证据判断

| 现象 | 观察对象 | 不能由它单独推出 |
| --- | --- | --- |
| 响应来自 HTTP 缓存 | Network 的状态与传输来源 | 两个调用拿到同一对象 |
| 重复导入拿到同一模块命名空间 | 同一环境中相同解析 URL 与模块类型，比较 `a === b` | 两次调用工厂会拿到同一状态 |
| 两个阅读器翻页同步 | 检查哪段代码持有可写状态，或是否有人广播 | 模块一定下载或执行了两遍 |

[计数实验](../../foundations-lab/app.mjs)只改变查询参数就能拿到第二个命名空间。给每次挂载都附上时间戳会让模块身份不断增加，且没有解决谁清理上一份实例的问题。用工厂的调用次数表达实例数量更容易核对。[动态导入与模块缓存](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/import)

<a id="environment"></a>

## 执行环境、节点和访问权限是三个问题

同源 iframe 提供一个很好的反例。把父页面创建的数组传给子窗口时，它仍指向父页面那份对象。

| 要判断的事 | 该看什么 | 一项可证伪的预测 |
| --- | --- | --- |
| 构造器来自哪里 | realm 中的内建对象 | 父数组通常不满足子窗口的 `instanceof Array`，`Array.isArray` 仍能识别 |
| 节点现在属于哪份文档 | `ownerDocument` 和插入后的实际父节点 | 一个脚本在子窗口执行，仍可能经授权引用操作父文档节点 |
| 能否直接读另一个窗口的 DOM | 文档的来源及浏览器施加的限制 | 单凭两个 realm 不同，不能推断 DOM 互不可见 |
| 在哪条执行线上排队 | agent 和事件循环 | 新增一个同源 iframe 不能保证繁重的同步计算不再阻塞父页面 |

Worker 适合把纯计算转交给独立执行环境，通常通过消息传数据。它不提供页面的 `document`，无法直接替代需要真实 DOM 的应用根。一个设计可以把全文索引放进 Worker，仍让页面上的两份阅读器负责真实渲染。

### 为什么转发所有属性仍会失败

```js
const host = { options: { color: 'black' } }
const writes = []
const proxy = new Proxy(host, {
  set(target, key, value) {
    writes.push(key)
    return Reflect.set(target, key, value)
  }
})
proxy.options.color = 'red'
```

预测结果为 `host.options.color === 'red'`，`writes.length === 0`。第一次读取 `options` 得到真实对象，第二次写入直接发生在它身上。若把最后一行改为 `proxy.options = { color: 'red' }`，会触发外层拦截。这也解释了为什么“记录顶层新增属性并在退出时删除”恢复不了原始颜色。

再看 `const select = document.querySelector`。单独调用 `select('body')` 可能因接收者不符合原生方法要求而失败。把方法绑定到真实 document 能恢复调用，却仍可能查到另一栏的节点。**能调用、查对范围、退出能回收**要分别验证。第 [15 课](../../microapp/15.md)追接收者，第 [16 课](../../microapp/16.md)追实际查询范围。

## 为什么退出后还有日志

在一次点击的同步处理里依次安排一个已兑现 Promise 的回调、一个零延迟定时器，然后同步关闭 A。正常情况下，本轮调用栈结束后会先运行微任务，再有机会执行定时器任务。关闭 A 只改变你显式管理的资源。

把已兑现 Promise 换成未返回的请求，结果就没有这项先后保证。微任务需要等 Promise 兑现后才会排入。此时画四个点比猜测延迟更有用。

```text
A₁ 发起工作 → 宿主使 A₁ 失效 → A₂ 获得容器 → A₁ 的 continuation 被唤醒
                                                    ↓
                                        检查旧 signal 与任务序号
```

如果宿主的监听集合仍保留旧回调，丢弃返回值只能避免一次错误提交。它仍然需要主动退订。沿[订阅课](../08.md)检查这个引用何时断开。

## 拿到源码、执行源码、读取结果

| 入口 | 先查什么 | 适合收集的证据 |
| --- | --- | --- |
| 跨源经典 script 标签 | 标签加载和脚本策略 | 元素的 load/error、异常和预期导出 |
| 原生模块 | 入口及依赖的 CORS、类型、解析与求值 | 最早报错的依赖 URL 与发起模块 |
| 宿主 fetch 文本再处理 | 响应是否可读、处理后以哪种语法执行 | fetch 结果、执行入口、异常位置 |

某个经典脚本可以加载，不足以证明页面能用 fetch 读取其跨源源码。读取成功也不能保证任意动态执行方式可用。协议、文件服务返回的响应和实际入口都要一起核对。参见 [CORS 指南](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS) 和[资源装载课](../../microapp/14.md)。
