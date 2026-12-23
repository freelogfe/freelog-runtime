# D3 严格模块中怎样提供应用自己的全局视图

[七篇目录](../README.md)　/　D 篇　隔离方案及其实现原理　/　4 节

把输入换成一个真实模块。它导入排版工具，导出翻页函数，另有一个功能开关。我们想让 A 和 B 各自读取自己的 page，并让应用更新开关后，之前注册的回调也读到新值。以下文件是教学协议，按每个实例一份运行时模块思考。

<a id="d3-1"></a>

## D3.1 排除不成立的方案

先修　[D2.3 裸标识符](02-global-sandbox.md#d2-3)　·　[C5.1 脚本和模块两种语法目标](../03-browser/05-module-records.md#c5-1)

先看转换前的整个 `reader.js`，假设工具模块只导出 `export const format = n => '第' + n + '页'`。

```js
import { format } from './format.js'
export const next = () => format(++window.page)
export const canNote = () => __NOTES__
export const peek = () => page
```

把这份文本逐一交给四种程序，故障位置不同。

| 尝试 | 第一次失效的位置 |
| --- | --- |
| 在模块外层加 with | 模块默认严格，解析 with 即报 SyntaxError |
| 用普通函数包住全部内容 | 静态 import、export 失去模块顶层位置，函数体无法解析 |
| 用改变了 this 的函数调用 `import(url)` | 发起导入的调用成功，但新模块的顶层 this 仍是 undefined，外部环境不继承调用者 |
| 只给模块提供局部 window | next 可能已经正确，另两个回调的裸名依旧沿模块的外层查找 |

还有一种看似通用的办法，把 page 全部替换成 `window.page`。第一行使用页码的表达式立刻变成 `window.window.page`，更危险的是遇到同名参数会把合法声明改坏。想保留模块语法，就应先考虑模块本来就能理解的局部绑定。

<a id="d3-2"></a>

## D3.2 运行时模块

先修　[D3.1 排除不成立的方案](#d3-1)　·　[C5.4 求值与读取](../03-browser/05-module-records.md#c5-4)

练习页为左栏生成 `runtime-A.js`。这里用最简单的普通对象代表视图，开关的写入只允许走一个入口，这样可以清楚观察刷新逻辑。正式运行时可把对象换成代理。

```js
// runtime-A.js
export const view = { page: 7, __NOTES__: false }
export let enabled = view.__NOTES__
export function setNotes(value) {
  view.__NOTES__ = value
  enabled = value
}
```

转换后的整个 `reader-A.js` 如下。为了对照读取时机，保留原来的三个导出，再加一个只读快照。

```js
import { format } from './format.js'
import { view as window, enabled as __NOTES__ } from './runtime-A.js'
const first = window.page
export const next = () => format(++window.page)
export const canNote = () => __NOTES__
export const peek = () => window.page
export const snapshot = () => first
```

这里有三种不同处理。window 是导入别名，始终指向同一个对象。peek 用了显式成员访问，每次执行都重新读 page。原来的裸名 page 必须确认是目标自由引用后才这样改，不能改动同名的局部变量。开关通过导入别名观察运行时的可变导出 enabled。first 只是求值当时的一个数字。

把两个文件和 format.js 放在同一目录，从另一个模块运行。

```js
import * as A from './reader-A.js'
import { setNotes, view } from './runtime-A.js'
console.log(A.peek(), A.canNote())
setNotes(true)
console.log(A.next(), A.peek(), A.snapshot(), A.canNote())
view.__NOTES__ = false
console.log(view.__NOTES__, A.canNote())
```

结果是 `7 false`、`第8页 8 7 true`、`false true`。最后一行是故意留下的缺陷。改写的是对象属性，用户绕过了 setNotes，模块导出的 enabled 没收到更新。若由代理负责通知，需要覆盖约定的 set、删除与定义属性路径，且撤销时释放订阅。另一种方案是让所有开关读取显式访问 `window.__NOTES__`。后者少了订阅成本，代价是要准确识别每一次引用及其读写语义。

为 B 生成独立的 runtime-B 和 reader-B，初始值 42，修改导入路径。只换 reader 文件但仍导入 runtime-A，两个模块又会指向同一个对象。

<a id="d3-3"></a>

## D3.3 处理重名

先修　[D3.2 运行时模块](#d3-2)　·　[C6.2 环内初始化](../03-browser/06-module-graphs.md#c6-2)

处理候选名字时要知道自己能回答到哪一层。

```js
import { view as window } from './mock.js'
const title = 'window'
function render(page) {
  return { page, label: window.page, title }
}
export const current = () => page
```

字符串 window 纯粹是文字。`view as window` 创建了模块顶层绑定 window，不能再给该模块注入同名 const。render 形参只覆盖函数内的 page，简写属性既有键又有值，点号右侧的 page 是属性名。最后一行的 page 则可能需要注入。

- 词法扫描能跳过大量显然无关的内容，先找值得处理的候选名。它本身未必能证明某次出现是自由引用。
- 建立语法树和作用域表，可以标清哪个声明覆盖哪次使用，再重写选中的表达式。成本包括语法支持、表达式上下文、源码坐标维护和每个分块的解析时间。
- 若只想尝试注入一份顶层声明，可以先构造不会执行原正文的探测模块，交给浏览器检查是否重名。它能发现某些重复声明，不能保证识别每个局部变量的真实用途，更不能证明注入后取值时机不变。

在示例中强行加 `const window = view` 会和导入别名冲突。反过来，因为 render 有参数 page 就把整个模块的 page 都排除，也会漏掉 current。

<a id="d3-4"></a>

## D3.4 时序风险

先修　[D3.3 处理重名](#d3-3)

考虑一个静态环。a 导入 b，b 导入 a 的函数并在顶层立即调用。原本 a 的函数直接读全局窗口，改写后变成这样。

```js
// a.js
import './b.js'
import { view } from './runtime-A.js'
const window = view
export function read() { return window.page }
```

```js
// b.js
import { read } from './a.js'
console.log(read())
```

从 a 进入。链接阶段 read 已经可调用，但 a 的 `const window` 尚未初始化。b 在 a 执行正文前调用 read，命中暂时性死区。把 const 的文本挪到文件第一行仍不保证成功，静态依赖先于模块正文求值。

一种修改是让独立的运行时先成为 a 的首个静态依赖，并直接用 `import { view as window }`。只要运行时能在进入 b 之前独立初始化，read 就能沿导入绑定读到 view。另一种是让 b 只导出稍后才调用的函数。两种修法改变的分别是依赖初始化顺序和取值时刻。

### 本章验收

三个回归点缺一不可。A.next 后 A 为 8，使用独立运行时的 B 仍为 42。导入已有 window 时不增加同名局部声明。把 read 放回环内早调用的位置，验证新增的局部声明是否引入 ReferenceError。只有第一项通过，还不能声称改写保持了原有语义。

---

[← D2 从快照到 with 与 Proxy，怎样改变名字的去向](02-global-sandbox.md)　·　[七篇目录](../README.md)　·　[D4 怎样为每个实例建立一张可执行的模块图 →](04-esm-linker.md)
