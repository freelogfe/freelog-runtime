# 给浏览器一行代码，它怎么知道该用谁的 window

[MicroApp 原理课](../../microapp/00-principles.md) · [qiankun 3 原理课](../../qiankun-v3/01-architecture/01-micro-frontends.md) · [把两个框架放到同一张图上](../../framework-comparison/12-sandbox-principles.md)

先只用浏览器。你需要能回答一个很具体的问题。

```js
const read = () => [progress55, window.progress55]
```

如果页面上只出现过一次 `window.progress55 = 7`，两个数通常相同。为什么把这行放进某个 Vite 模块，再由主应用加载，两个数会分别变成 90 和 7？如果写出第二个插件，哪一个数会跟着变？

下面四次实验只换一个条件。可以在自己新开的本地空白页分别运行。后一段不依赖前一段。先猜结果，运行后再看解释。

## 1. 同一个拼写，可能做了两种完全不同的操作

### 实验一　先把 window 改成普通变量名

```js
(() => {
  const progress55 = 90
  function makeReader(window) {
    const read = () => [progress55, window.progress55]
    return read
  }

  const a = { progress55: 7 }
  const b = { progress55: 42 }
  const read = makeReader(a)
  console.log(read.call(b))
  a.progress55 = 8
  console.log(read())
})()
```

结果依次是 `[90, 7]` 和 `[90, 8]`。逐步执行第一行箭头函数。

1. 引擎遇到左边的 progress55。这是一个**标识符**。先在当前函数的环境找，没找到，沿创建函数时保存的外层环境继续找，最后读到 90。
2. 引擎遇到右边的 window。这也是标识符。用同一规则找到 makeReader 的参数，参数值是 a。
3. 点号右边的 progress55 只提供属性名。引擎在 a 上执行一次属性读取，不再按第一步找同名变量。
4. `read.call(b)` 没有重新创建 read，也没有给它换一组外层变量。箭头函数还会沿用外层 this。即使改成普通函数，只要表达式里没有使用 this，给调用换接收者也不会改掉上面两次名字查找。

```text
progress55           找名字 progress55 ──────────────→ 90
window.progress55    找名字 window → 对象 a → 读属性 → 7
this.progress55      先确定这次函数用哪个 this → 读属性
```

浏览器里的全局环境让部分全局属性也能作为裸名使用，这会让前两条路径看起来像同一件事。经典脚本顶层的 let、const 可以在全局声明环境里有名字而不成为 window 的普通属性。模块顶层声明还有自己的模块环境。**一个名字可读、一个属性存在、两者指向同一处，分别需要证明。**

### 赋值比读取多一步

```js
window.player.volume = 3
```

先解析 window，再读 player，最后把 volume 写到取出来的那个对象上。即使第一步给 A 和 B 的是两个不同代理，只要第二步交付了同一个 player，最后一步还是在修改同一个播放器。代理的 set 甚至可能一次也没有被调用。

这就是为什么共享 SDK、Vue 的响应式对象、React 使用的外部 store 要另外核对引用。运行时若决定主动共享对象，就需要明确哪些字段允许共同修改。

## 2. 给 window 套 Proxy，能接住左边的名字吗

### 实验二　先旁听代理，再改查找顺序

在允许动态函数的本地实验页运行。这个模型只接收写死的表达式，不要把不可信输入拼进 Function。

```js
(() => {
  const trace = []
  const view = new Proxy({ progress55: 7 }, {
    has(target, name) {
      trace.push('has ' + String(name))
      return Reflect.has(target, name)
    },
    get(target, name, receiver) {
      if (typeof name === 'string') trace.push('get ' + name)
      return Reflect.get(target, name, receiver)
    }
  })
  const first = Function('window', 'progress55',
    'return [progress55, window.progress55]')
  const second = Function('window', 'progress55',
    'with (window) { return [progress55, window.progress55] }')

  console.log(first(view, 90), trace.splice(0))
  console.log(second(view, 90), trace.splice(0))
  delete view.progress55
  console.log(second(view, 90), trace.splice(0))
})()
```

| 运行 | 实际值 | 先走哪一步 |
| --- | --- | --- |
| first | [90, 7] | 左边直接读参数，右边调用一次 get |
| second | [7, 7] | 左边先询问 has progress55，找到后再取值。右边先问 has window，找不到便使用外面的 window 参数 |
| 删除后再运行 second | [90, undefined] | 左边询问后继续到参数，右边仍然在 view 上读取，那里已经没有该属性 |

**为什么用 has 而不能只靠 get？** 比较 `{ progress55: undefined }` 与 `{}`。读取都得到 undefined。前者有这个名字，后者允许继续向外查找。引擎必须在取值前决定这一次引用归谁，尤其是下一步可能要给它赋值。

with 在当前环境链中插入一层与对象关联的环境记录。普通属性和继承来的属性都可能命中。若对象通过 Symbol.unscopables 把某名字标记为不参与，查找还会继续。上面的日志特意省去了 Symbol 读取。想看引擎的全部询问，把 get 里的条件删除即可。

### 到底是谁保存了沙盒的作用域

在 with 内部**创建**的函数能保存这层环境。先在外面定义好函数，再到 with 内部调用，改变的是调用表达式查找函数的路径，已有函数体仍沿创建时的环境执行。这一点解释了外部 SDK、事件回调和异步 import 的很多差异。

还要注意声明层的位置。`with (view) { (function () { var x = 1 })() }` 的 x 在内层函数声明。把括号反过来，`(function () { with (view) { var x = 1 } })()` 中 var 仍归函数，执行初始化写入时却先经过对象环境。下一课用两种真实框架的结果验算这个差别。

## 3. 外面包了一层函数，为什么依赖却还是读宿主

### 实验三　让一个真正的模块穿过函数边界

在支持 Blob 模块的本地页面执行。先猜两次 window.label 是否相同，再猜模块中的 window === globalThis 和第二次 step() 的结果。

```js
(async () => {
  const source = [
    'let n = 0',
    'export const step = () => ++n',
    'export const info = () => [window === globalThis, import.meta.url]'
  ].join('\n')
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
  try {
    async function start(window) {
      const mod = await import(url)
      return [window.label, mod.info()[0], mod.step(), mod]
    }
    const a = await start({ label: 'A' })
    const b = await start({ label: 'B' })
    console.log(a.slice(0, 3), b.slice(0, 3), a[3] === b[3])
  } finally {
    URL.revokeObjectURL(url)
  }
})()
```

预期读数为 `['A', true, 1]`、`['B', true, 2]` 和 true。模块既没拿到 A 的 window 参数，也没拿到 B 的。第二次导入时，模块顶层的 n 没有重置。

拆成三件事就容易理解。

1. **建立依赖关系。** import(url) 在 start 中计算目标地址。动态导入可以出现在普通函数中，静态 import 声明则要求模块顶层语法位置。
2. **建立模块环境。** 引擎为目标模块建立自己的绑定。模块里的自由名字不会沿调用它的 start 的参数表查找。import 语句也没有一个让调用者传入“自定义全局对象”的参数。
3. **复用模块身份。** 本例只有一份文档，同一个解析后 URL 和模块类型命中了同一个模块记录。两个调用获得同一个命名空间，step 关闭在同一份 n 上。

换一个 Blob URL 可以得到另一份 n。只做这一步，模块里的 window 仍然是同一页的真实窗口。反过来，只把入口的 window 变成两个对象，共享模块的 n 仍只有一份。题目要求两处都隔离。

### 为什么不能把模块拼进 with

静态导入需要先建立模块依赖关系，函数体不接受静态 import 声明。即便换成真正的模块入口，模块自动使用严格模式，with 在这种语法下又不合法。把 import 改写成 await import(...) 能绕开第一项语法限制，但可能改变初始化顺序、循环依赖和实时绑定，而且实验三刚证明了它也不会继承参数。

于是有两条路线。给不同插件创建不同的浏览器执行环境，或者在同一环境里为各插件生成能独立链接的模块图，并给每个需要的模块提供它应使用的局部变量。前者要回答 DOM 怎么显示，后者要回答静态依赖、动态依赖和资源 URL 怎样一直走对。

## 4. 新开一个 iframe，解决的是哪几个问题

### 实验四　把两个函数交叉使用

```js
(() => {
  const frame = document.createElement('iframe')
  document.body.appendChild(frame)
  try {
    const child = frame.contentWindow
    const fromChild = child.Array.of(1, 2)
    child.hostRead = () => Array
    console.log([
      child.Array === Array,
      child.hostRead() === Array,
      fromChild instanceof Array,
      Array.isArray(fromChild)
    ])
  } finally {
    frame.remove()
  }
})()
```

结果为 `[false, true, false, true]`。这次子窗口有自己的一组内建对象，数组的原型链中没有宿主的 Array.prototype。宿主创建的 hostRead 被赋给子窗口后，函数体里的 Array 仍来自宿主。跨 Realm 检查数组用 Array.isArray 能识别它的数组身份。

这里把几个经常一起出现的概念拆开。

| 名称 | 它决定什么 | 不由它保证什么 |
| --- | --- | --- |
| 词法环境 | 一个名字向外能找到哪些绑定 | 被读到的对象是否与另一个应用共享 |
| Realm | 这段代码对应的全局环境、内建对象等 | 同源窗口间不能互相传递引用 |
| 浏览器模块映射 | 在该文档或 Worker 的加载环境内，哪些 URL 和模块类型复用记录 | 不同文档一定各下载一次网络资源 |
| Document 和节点树 | 查询、插入、事件传播和部分默认动作的真实范围 | 插到这棵树上的回调一定在相同 Realm 创建 |

浏览器实现还包含 WindowProxy 等对象。框架的 JS Proxy、浏览器自己的 WindowProxy、另一个 Realm 是三个不同概念。同源 iframe 足以让本例得到不同 Array，但同源双方仍能主动读取对方暴露的对象。这里讲的是应用之间的运行隔离，不能拿来承诺恶意代码无法接触宿主。

## 5. 现在再请 Vite 出场

Vite 是开发服务器与构建工具，ESM 是语言和宿主共同实现的模块机制。一个 Vite 项目在开发时可由多个原生模块组成，生产时可合并成几个 ESM 分块，也可以选用库模式输出 IIFE。浏览器处理的是收到的文本和入口类型。

请用以下五问判断一个新插件。

1. 浏览器收到的是经典脚本、模块还是两者混合？函数包装还能解析它吗？
2. 对每个文件，window、document 和业务裸名分别在哪个环境中解析？
3. 两个入口静态和动态导入的 clock 是否指向同一份状态？实测 tick 严格相等吗？
4. 模块运行后，谁把 mount 交给宿主？构建结果里还保留着导出吗？
5. 如果 CSS 已经显示，是否也真的收到了 Vite 的热更新？关闭 A 后 B 的节点还在吗？

顺序阅读 [MicroApp 的设计推导](../../microapp/00-principles.md)、[qiankun 3 的设计推导](../../qiankun-v3/01-architecture/01-micro-frontends.md)、[同题逐步推演](../../framework-comparison/12-sandbox-principles.md)，然后在 [Vite 实验](../../framework-comparison/12-vite-lab.md)对照实际产物。只想知道为什么开发时能加载、发布后无法挂载，可以直接读最后一篇。

### 原理依据

名字查找与 with 可核对 [ECMAScript 环境记录](https://tc39.es/ecma262/multipage/executable-code-and-execution-contexts.html#sec-environment-records)及 [with 语句](https://tc39.es/ecma262/multipage/ecmascript-language-statements-and-declarations.html#sec-with-statement)。模块部分可核对 [ECMAScript 模块](https://tc39.es/ecma262/multipage/ecmascript-language-scripts-and-modules.html#sec-modules)和 [HTML 模块映射](https://html.spec.whatwg.org/multipage/webappapis.html#module-map)。构建物另见 [Vite 开发机制](https://vite.dev/guide/why.html)、[生产构建](https://vite.dev/guide/build.html)。
