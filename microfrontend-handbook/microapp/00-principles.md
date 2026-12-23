# 00 从两个插件抢进度，推导 MicroApp 的 with 和 iframe 沙盒

[学习地图](README.md) · [浏览器如何执行脚本](../foundations/deep/sandbox-execution.md) · [三种沙盒对照](../framework-comparison/12-sandbox-principles.md)

请你维护一页书架。书架 H 自己把滚动位置 90 存在 `window.progress55`。左边的 reader 读到第 7 章，右边的 player 播到第 42 秒。两份插件恰好也把进度存在这个属性里。

阅读器和播放器还要从同一个 URL 加载计时代码。阅读器会给有声章节显示同步文本，播放器会显示歌词。这里用同一个歌词面板模拟两者。调整阅读器的计时器不能影响播放器，但每个面板必须看到自己那一边最新的时间。

先试着设计一个运行时。验收时按这个顺序操作。

1. 打开 reader，写 7。再打开 player，写 42。**此时回头再问 reader**，三方应分别读出 7、42、90。
2. reader 的时钟走一格。打开两边的歌词面板，左边主面板和歌词都应读到 1，右边都应读到 0。
3. 关掉 reader。player 的按钮还在，点一次能从 42 走到 43，宿主仍是 90。

第一问需要弄清一个名字怎么找到对象。第二问需要弄清模块状态存在哪里。第三问要问谁占用了页面节点、谁还握着回调。**能隔开第一项的办法，可能完全没碰到第二项。**

先做实验，再看框架。下文标有“动手”的代码分别放进独立空白 HTML 的 body 末尾，用普通 `<script>` 运行。通过本地 HTTP 服务打开，查看控制台。只使用示例中的固定文本，实验页需要允许内联脚本、Function 构造与 Blob 模块。不需要安装任何微前端框架。

本章的五个动手实验与一次语法实验已在 Chrome 159、Edge 139 中逐段运行并核对控制台读数。它们用最少的浏览器机制解释现象。第 7 节再和本地框架的真实执行路径核对。

## 1. 第一种设计，每人一个容器

### 动手一　把脚本真的放进两个容器

```js
window.progress55 = 90

function openPanel(tag, value) {
  const root = document.createElement(tag)
  document.body.append(root)
  const script = document.createElement('script')
  script.textContent = `
    window.progress55 = ${value}
    window.read55 = () => window.progress55
  `
  root.append(script)
  return { root, read: window.read55 }
}

const reader = openPanel('main', 7)
const player = openPanel('aside', 42)
console.log(reader.read(), player.read(), window.progress55)
reader.root.remove()
console.log(reader.read())
```

最后读到 **42、42、42**，移除 main 再读仍是 **42**。注意 reader.read 和 player.read 确实是两个函数。每次 openPanel 都取出了当时的函数引用，第二次赋值没有替换第一份引用。两个函数却会读同一个地方。

```text
元素关系                              函数执行时的读取关系

document                             reader.read ─┐
├─ main  → script A                               ├→ 同一个 window → progress55
└─ aside → script B                  player.read ─┘
```

浏览器执行经典脚本时，决定全局环境的是脚本运行的文档。求值 `window` 时，引擎没有沿 script 的父元素往上找 main 或 aside。把两个 script 分别放进两个 ShadowRoot，同样不会因此多出两套全局变量。

再想一个补救办法。reader 启动前记住 90，player 启动前记住 7，退出时各自还原。现在先关 reader，它把 90 写回去，仍在播放的 player 突然跳到了 90。再关 player，书架的位置变成 7。即使严格倒序退出能还原最后的 90，也无法让同时运行的两个函数读出两个值。

到这里可以确定，必须在**每一次读取发生时**分清它属于哪个插件。

## 2. 第二种设计，让同一个单词找到不同的对象

### 动手二　只换函数参数

```js
window.progress55 = 90

function start(window, value) {
  window.progress55 = value
  return () => [window.progress55, progress55, this.progress55]
}

const left = {}
const right = {}
const reader = start.call(left, left, 7)
const player = start.call(right, right, 42)
console.log(reader(), player(), window.progress55)
```

两边分别得到 `[7, 90, 7]` 和 `[42, 90, 42]`，宿主仍是 90。三种看似等价的写法，实际要问引擎三道不同的问题。

1. `window.progress55` 中，先求出名字 window 对应的值。最近的同名绑定是函数形参，reader 得到 left。然后才在 left 上读属性 progress55。
2. `progress55` 自己就是名字。函数没有这个形参或局部声明，沿函数创建时的外层环境继续找。在本例空白页面中，最终找到宿主窗口的属性 90。
3. `this.progress55` 先取 this。这里返回的箭头函数沿用外层 start 调用时的 this。第一次 call 给了 left，第二次给了 right。如果只传参数、没控制调用者，这一列未必正确。

返回函数很久以后再调用，仍能取到对应的参数，因为闭包保留了创建它的环境。反过来，假设作者已经在宿主创建了 `function read() { return window.progress55 }`，之后运行 `read.call(left)`，只能影响普通函数这一次的 this。原有的 window 仍从 read 创建时的外层环境解析。

这解释了运行时为什么关心**何时拿到代码**。手里有尚未求值的文本，可以把函数建在选定的位置。手里只有已执行过的组件导出，简单换一次 this 很难搬走它的闭包。

### 要是插件还用浏览器原有的 API 呢

空对象 left 没有 fetch、document、location。复制整个宿主窗口会遇到访问器、对象身份、只读属性与原生方法的接收者限制。更自然的办法是制作一个按需取值的窗口视图。

```text
读取 window.x   →  本地有 x 吗  →  有，返回本地值
                              →  没有，按规则从宿主借
写入 window.x   →  本地保存，记录该实例写过的键
```

Proxy 可以实现这种读写策略。可它只在代码**确实碰到代理对象**时参与。动手二中间那一列压根没有经过形参 window。给这个形参换上代理，中间的 90 也不会自己变成 7。

## 3. 第三种设计，能不能让普通名字也先问插件

假设只允许在入口的外围插入代码。你可以给每个已知名字增加一个函数形参，但插件随时可能写出你没预料到的名字。还有一种语言机制可以让**一个对象的属性参与名字查找**，即经典脚本里的 with。

先在脑中执行 `with (local) { read = () => progress55 }`。假设 read 已经在外面声明，local 没有 read。

1. 进入 with 时，在当前作用域链上增加一层对象环境，背后是 local。
2. 箭头函数在这里创建，保存当前环境。退出 with 后，这个函数仍能沿原来的链查找。
3. 真正调用 read 时，才去问 local 有没有 progress55。若有且未被 `Symbol.unscopables` 排除，就从 local 取。否则继续向外走。
4. 删除 local.progress55 再读一次，结果就可能变化。闭包保留的是查找路径，数值每次重新取。

这里的“有”很重要。`{ progress55: undefined }` 和 `{}` 都能读出 undefined，但前者可以让名字查找在这里停下，后者会让它继续走。原型链上存在的键也要考虑。

### 动手三　把两种机制装在一起，先故意漏一个键

下面是一个可运行的教学模型。T 是当前实例存放属性的对象，P 是插件看到的窗口代理。这里只模拟一个普通数据键和清理记录。真实 DOM、原生 API、属性描述符和特殊名单暂不加入。

```js
function openPlugin(value, mode, reserve) {
  const T = Object.create(null)
  if (reserve) T.progress55 = undefined
  const written = new Set()
  const P = new Proxy(T, {
    get(target, key) {
      if (key in target || (reserve && key === 'progress55')) return target[key]
      return window[key]
    },
    set(target, key, next) {
      written.add(key)
      target[key] = next
      return true
    }
  })
  T.window = P

  const assignment = mode === 'bare'
    ? 'progress55 = value'
    : 'window.progress55 = value'
  const run = new Function('T', 'P', 'value', `
    with (T) {
      return (function (window) {
        ${assignment}
        return () => [progress55, window.progress55]
      }).call(P, window)
    }
  `)
  const read = run(T, P, value)
  return {
    read,
    close() {
      for (const key of written) delete T[key]
    }
  }
}

for (const reserve of [false, true]) {
  for (const mode of ['bare', 'member']) {
    window.progress55 = 90
    const reader = openPlugin(7, mode, reserve)
    const player = openPlugin(42, mode, reserve)
    console.log(mode, reserve, reader.read(), player.read(), window.progress55)
    reader.close()
    console.log('旧读函数', reader.read())
  }
}
```

这段程序把固定的两种业务写法放入同一个包装函数。Function 构造出来的外层函数不能直接捕获 openPlugin 的局部变量，所以 T、P、value 是明确传给它的。内层函数才是在 with 里面创建的。调用位置的 window 从 T.window 取到 P，随后成为业务函数的形参。

现在暂时不要看输出。拿一张纸，只跟踪 reader 的第一次写入。

```text
写法一  progress55 = value
        当前函数没声明 progress55
          ↓
        with 问的是 T 自己
          ├─ 没有这个键 → 继续向外 → 本例宿主有这个键 → 修改宿主
          └─ 有这个键   → 直接修改 T，不经过 P.set

写法二  window.progress55 = value
        参数 window 已是 P → 调用 P.set → 写入 T，同时登记这个键
```

这里最容易推错的一步是把 `with (T)` 看成 `with (P)`。两者即使最终把值放进同一份 T，经过的拦截点仍然不同。若把 with 的对象换成 P，并给 P 添加 has 规则，就能改变普通名字的查找范围。它也可能遮住包装器自己要用的名字。因此要先画出真实层次，不能只凭“有 Proxy”推断结果。

| 写法 | 启动前预置键 | 两者启动后 reader 读数 | player 读数 | H | 关 reader 后调用保留的 reader.read |
| --- | --- | --- | --- | ---: | --- |
| bare | 否 | [42, 42] | [42, 42] | 42 | [42, 42] |
| member | 否 | [7, 7] | [42, 42] | 90 | [90, 90] |
| bare | 是 | [7, 7] | [42, 42] | 90 | [7, 7] |
| member | 是 | [7, 7] | [42, 42] | 90 | [90, undefined] |

最后一格值得自己推一遍。member 写入经过代理，关掉 reader 时删掉 T 的属性。旧函数中的裸名再次解析，T 已经没有这个键，继续向外得到 90。属性读取仍须经过 P，P 知道这个名字被保留给本地使用，因此不去宿主借，得到 undefined。上一行直接写 T，written 没有记录，清理时留下了 7。

本地 MicroApp 的 `scopeProperties` 体现了这种预置思路。这个例子还提醒我们，隔离是否有效至少要测两次，运行时测一次，清理后再测一次。

### 先找出模型的三个边界

- 把赋值改成 `var progress55 = value`。声明进入业务函数，读裸名先找到函数绑定。对于无预置的空 T，`window.progress55` 仍可能借到 90。把经典脚本包成函数会改变顶层声明的归属。
- 给宿主设置 `window.settings = { volume: 8 }`，让插件执行 `window.settings.volume = 3`。P 上发生一次对 settings 的读取，随后的写入发生在同一个 settings 对象上。两个窗口代理可以完全不同，音量仍然联动。
- `with` 不能出现在严格模式代码中。外层非严格包装可以包含一份独立的严格函数，但原生模块本身按严格模式解析。更关键的是，静态 import 和 export 需要模块顶层语法。下面会把这个限制单独拆开。

目前的方案在同一个浏览器执行环境中改变了名字的查找路线。另一个方向是干脆为每个插件准备一个独立的全局环境。

## 4. 第四种设计，把代码交给另一套全局环境

### 动手四　代码在哪个窗口创建，真的有区别吗

```js
window.progress55 = 90

function createPanel(value) {
  const frame = document.createElement('iframe')
  frame.hidden = true
  document.body.append(frame)
  const child = frame.contentWindow
  const script = child.document.createElement('script')
  script.textContent = `
    window.progress55 = ${value}
    window.read55 = () => [progress55, window.progress55, Array]
  `
  child.document.body.append(script)
  return { frame, child, read: child.read55 }
}

const reader = createPanel(7)
const player = createPanel(42)
function inHost() { return [this.progress55, progress55, Array] }
const x = inHost.call(reader.child)
console.log(x[0], x[1], x[2] === Array)
console.log(reader.read()[0], player.read()[1], window.progress55)
console.log(reader.read()[2] === player.read()[2])

const output = reader.child.document.createElement('span')
output.textContent = '第 7 章'
document.body.append(output)
console.log(output.ownerDocument === document)
reader.frame.remove()
console.log(output.isConnected, player.read()[0])
player.frame.remove()
output.remove()
```

把第二节的 this 实验再做了一遍，结果是 `7、90、true`。父函数即使被要求以子窗口为 this 执行，裸名 progress55 和 Array 依然属于父函数原来的环境。只有把脚本交给子文档解析，创建出来的 read55 才会在自己的窗口里查找。两边读取结果是 `7、42、90`，两个 Array 构造器的全等比较为 false。

浏览器给两个同源子文档各自建立了一套全局环境和内建对象。在 JavaScript 规范里，这些与代码执行相关的对象归属于各自的 **Realm**。这里比较 Array 的身份，比只比较两个 window 更有区分度。前面的 Proxy 模型同样能给出两个不同的 window，却仍然可以共用一个 Array。

有三个经常一起出现的误解。

- **同源就会共用变量吗？** 同源允许我们访问子文档。每个子文档仍有自己的全局环境。若主动把同一份 settings 交给两边，两个插件仍能修改同一个对象。
- **iframe 有自己的 Realm，就一定有独立线程吗？** Realm 决定这一组代码的全局环境和内建对象，不能据此承诺调度或性能隔离。
- **删掉 iframe 是否就清空了界面？** 本次 output 由子文档创建，随后插入宿主 body。浏览器将节点移入宿主文档，ownerDocument 检查为 true。删除创建它的 iframe 后，最后一行仍然得到 `true、42`。输出节点连在宿主上，播放器也仍然存在。

### 为什么 MicroApp 已经有 iframe，还要再做一层代理

若愿意把整个应用显示在一个可见 iframe 里，绝大部分 DOM 操作天然留在子文档。代价是子页面有自己的视口，播放器菜单、阅读器弹层和宿主的布局要跨窗口协调。

本地 MicroApp 采取了另一种分工。它把执行应用代码的同源 iframe 隐藏起来，把实际可见的界面放进宿主容器。于是“在哪里运行”和“在哪里显示”必须分别解决。

```mermaid
flowchart TD
  H["宿主页面"] --> R["主区域中的 reader 容器"]
  H --> P["侧栏中的 player 容器"]
  H --> I["隐藏的 reader 子文档"]
  H --> J["隐藏的 player 子文档"]
  I --> A["reader 的全局环境、内建对象、模块"]
  J --> B["player 的全局环境、内建对象、模块"]
  A -->|带 reader 归属的 DOM 操作| R
  B -->|带 player 归属的 DOM 操作| P
```

设两份 HTML 都有 `<div class="spot"></div>`。让 player 执行 `document.querySelector('.spot')`。如果完全使用隐藏子文档的默认查询，未必找得到真正显示的播放器。如果一律改成宿主 document 查询，最先匹配的又可能是左边的 reader。可行的办法是让查询知道当前实例，在 player 对应的容器里找。动态创建元素、插入样式、弹层挂到 body 时还要延续这个归属。

窗口也有类似需求。例如宿主希望插件导航时使用插件的路由策略。对于经典脚本，仍能用函数形参提供窗口代理和地址代理。对于真正的模块，能不能沿用相同的手法？这正是下一步的分界线。

## 5. 换成 Vite，为什么入口能打开，歌词却可能串到另一边

### 5.1 先看交付物，Vite 项目可能给运行时什么

Vite 是开发与构建工具。ESM 是 JavaScript 的模块机制。开发时 Vite 服务会处理源文件并让浏览器加载模块。生产构建可能把多个源文件合进一个文件，也可能继续生成静态导入和按需分块。若另行构建成自执行的经典脚本，入口又会走另一条路径。仅凭 package.json 中有 vite 无法判断沙盒怎么执行应用。

把构建出的文件名简化，假设交付物包含下列三个模块。reader 和 player 的入口位于不同目录，后者把赋值改成 42。两份入口都由对应目录的 `<script type="module" src="./entry.js">` 启动。

```js
// /reader/entry.js
import { tick, measure } from '../lib/clock.js'
window.progress55 = 7
window.controls55 = {
  tick,
  measure,
  lyrics: () => import('../lib/lyrics.js')
}
```

```js
// /lib/clock.js
let count = 0
export const tick = () => ++count
export const measure = () => [count, window.progress55]
```

```js
// /lib/lyrics.js
import { measure } from './clock.js'
export const readLyric = () => measure()
```

这里的两个数字故意分别来自两处。**count 住在 clock 的模块环境里，progress55 住在 clock 查到的窗口上。** 换窗口、换入口、换模块身份各自能影响哪一个数？

### 5.2 先做一次语法实验

```js
try {
  new Function("import { tick } from './clock.js'")
} catch (error) {
  console.log(error.name) // SyntaxError
}
const dynamic = new Function('url', 'return import(url)')
console.log(typeof dynamic) // function，还没有发请求
```

静态 import 要在链接阶段建立依赖关系，语法要求它出现在模块顶层。把它放进 Function 构造出的函数体，解析阶段就失败了。即使外围完全没有 with，结果也一样。改用 type=module 标签，却仍在模块正文里插入 with，又会触发严格模式的语法限制。两道限制要分开排查。

`import(url)` 是表达式，普通函数可以调用。它发起模块加载时，url 这个参数按当前函数的规则取得。**但将来在 clock.js 中执行的代码有自己的模块环境**，它没有继承调用者的 window 形参或 with 环境。把入口改到能执行动态 import，不能保证依赖拿到同一个窗口视图。

### 5.3 动手五　让两个窗口真正加载同一个模块

为了只靠一页 HTML 就能试验，下面用 Blob URL 代替三个资源文件。三份模块均用完整 URL 引用依赖，跳过相对路径解析和 Vite 开发服务器的差异。第一轮两个入口都交给宿主文档，第二轮使用两个同源 iframe。两轮复用相同的资源 URL。

```js
async function testModules() {
  const urls = []
  function file(code) {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    urls.push(url)
    return JSON.stringify(url)
  }
  const clock = file(`
    let count = 0
    export const tick = () => ++count
    export const measure = () => [count, window.progress55]
  `)
  const lyrics = file(`
    import { measure } from ${clock}
    export const readLyric = () => measure()
  `)
  const entry = value => JSON.parse(file(`
    import { tick, measure } from ${clock}
    window.progress55 = ${value}
    export { tick, measure }
    export const lyrics = () => import(${lyrics})
  `))
  const a = entry(7)
  const b = entry(42)
  async function compare(loadA, loadB) {
    const reader = await loadA(a)
    const player = await loadB(b)
    reader.tick()
    const left = await reader.lyrics()
    const right = await player.lyrics()
    console.log(reader.tick === player.tick, reader.measure(), player.measure())
    console.log(left.readLyric(), right.readLyric(), window.progress55)
  }

  const frames = []
  function newLoader() {
    const frame = document.createElement('iframe')
    frame.hidden = true
    document.body.append(frame)
    frames.push(frame)
    const doc = frame.contentDocument
    const script = doc.createElement('script')
    script.textContent = 'window.load55 = url => import(url)'
    doc.body.append(script)
    return frame.contentWindow.load55
  }
  try {
    window.progress55 = 90
    await compare(url => import(url), url => import(url))
    window.progress55 = 90
    await compare(newLoader(), newLoader())
  } finally {
    for (const frame of frames) frame.remove()
    for (const url of urls) URL.revokeObjectURL(url)
  }
}
testModules().catch(console.error)
```

| 入口所在文档 | 两边 tick 全等 | reader 主面板与歌词 | player 主面板与歌词 | 宿主 |
| --- | --- | --- | --- | ---: |
| 同一个宿主 | true | [1, 42] | [1, 42] | 42 |
| 各自的同源 iframe | false | [1, 7] | [0, 42] | 90 |

第一轮 reader 和 player 的入口 URL 已经不同，为何最后还拿到同一个 tick？在浏览器的同一份模块映射里，模块请求 URL 和模块类型相同，两条依赖路径汇合成同一模块记录。模块顶层的 count 也只有一份。reader 调用 tick，player 的 measure 自然能读到 1。同时两个入口也写了同一个窗口，后写入的 42 覆盖了 7。

第二轮两个子文档分别建立模块映射。同一个 clock URL 在两边各有一份状态。每边内部，歌词沿自己的静态导入回到该边已有的 clock，因而同一插件里的两个面板又是同步的。这就是所需的**实例之间分开，实例内部复用**。

给入口加查询参数只会改变这个入口的 URL。假如本节最初的两个真实文件都引用 `../lib/clock.js`，入口查询串不会自动传播给这个相对路径。网络面板里的请求次数还会受到 HTTP 缓存影响。判断是否共享模块，要比较函数或命名空间身份，再实际修改一次模块内部状态，交叉读取。

### 5.4 给 MicroApp 装载一个项目时怎样选

| 交付内容 | 本地默认 with | 本地 iframe |
| --- | --- | --- |
| 普通经典脚本 | 在宿主环境中包装，with 负责部分名字，window 形参收到 P | 经典包装在子窗口执行，window、self、global、location 走形参 |
| 入口保留静态 import | 模块标签未让它自动进入原生模块路径，本例在函数体解析时失败 | 外部模块交给子文档的原生模块脚本，依赖由浏览器链接 |
| 经典入口里调用动态 import | 语法可用，模块仍可能落在宿主环境并跨实例复用 | 模块使用子文档的环境，无法继承经典包装函数里的 window 代理 |
| 原生模块里的 window | 不能从经典包装的形参推导它 | 直接来自子窗口全局环境。已经安装到子窗口和原型上的补丁仍可能生效 |

表中条件是本地开启沙盒，未用其他工具预先消除模块语法。关闭沙盒另有原生模块路径，同时放弃对应的 JS 沙盒能力。不能据此建议所有 Vite 项目都关闭沙盒。

还有一层资源问题。外部模块若最终依靠 `script.src` 执行，浏览器读取的是该 URL 返回的内容。即使 MicroApp 某个 loader 看到了入口地址，也未必取得源码，更不保证替换文本进入了模块图。随后由 import 引用的文件不需要逐个创建 script 元素。宿主只补丁 appendChild，通常看不到这些依赖的加载过程。

再看一个容易漏掉的真实例子。Freelog 主分享插件的生产 HTML 只引用了一个 JS。假设静态依赖全都合并了，普通函数能解析它吗？包中还留着 `new URL(图片名, import.meta.url)`。这个表达式在模块里为图片提供基准地址，普通函数解析到 import.meta 就会报错。实测 with 在这里停住，iframe 则显示了 Album 61，点击关闭回调了一次。**数 JS 文件解决不了语法判定问题。**

因此，检查 Vite 接入要分开验证开发和生产。先看 index.html 和实际 JS 的语法，再核对模块地址、分块加载和全局对象。用一次懒加载确认代码确实到达目标实例。样式、资源基址、跨源响应、热更新和挂载生命周期仍需独立验收。可以接着做[真实 Vite 验证](../framework-comparison/12-vite-lab.md)。

## 6. 关掉 reader 后，什么应该消失

回到章节开头。读写隔开、计时一致，仍不能宣布成功。关掉 reader 后，player 应继续播放。如果一个菜单在 reader 的根里，那棵根一删，player 可能照常计时，菜单却没了。反过来，reader 里创建的按钮如果被挂在宿主 body，删掉 reader 的容器，按钮可能还在。

要解决这两个问题，运行时必须知道每一种东西的实际去向。

| 操作 | 决定归属的时刻 | 退出时真正要检查什么 |
| --- | --- | --- |
| 写全局属性 | 写入时经过的对象与代理 | 是否记录了该键，是否误删了宿主或其他插件的状态 |
| 插入弹层和样式 | 选择目标节点并实际插入时 | 宿主里是否还有该实例的节点，另一个容器是否仍完整 |
| 监听、计时、订阅 | 注册时拿到的实际目标、函数和取消手段 | 能否只移除这个实例的登记，保活恢复后是否重复 |
| 传给宿主的回调 | 持有引用时 | 旧闭包还可不可达，晚到的结果还能否修改当前界面 |
| 原生模块 | 模块第一次进入其加载环境时 | 同一文档重新挂载是否复用旧状态，宿主是否仍持有旧导出 |

卸载、隐藏保活、销毁要分别测试。保活可能需要保存订阅以便恢复，完整销毁还要切断对旧实例的引用。旧函数被实验者故意保存后仍能执行，只能证明那条引用仍能用，无法单凭这次调用断定发生了内存泄漏。

再给两个方向各留一个反例。with 里若直接把宿主的对象传进来，属性代理不会自动接管它的嵌套写入。同源 iframe 即使隔开了内建对象，也允许双方在同源规则下直接使用对方的引用。两者都适合协调合作的应用。第三方代码能否接触用户账户、付费内容和平台能力，另见[信任模型研究](../research/runtime/README.md)。

## 7. 最后打开源码，检验刚才的推论

这一步只核对**本地** `packages/micro-app2`。包标记为 [@micro-zoe/micro-app 1.0.0-rc.8](../../packages/micro-app2/package.json#L2-L7)，仓库还带有本地改动。不要把其他发行版的示例直接当作这里的执行结果。具体范围见[版本基线](07-版本基线.md)。

### 7.1 真实 with 究竟包住了谁

把本地生成的代码省略到只剩窗口、文档和调用位置。T 代表实例对象，P 代表其代理。

```text
外层取得 P
  with (P.__MICRO_APP_WINDOW__)       ← 此属性拿到 T
    (function (window, document, …) {
       用户经典脚本
    }).call(P, window, document, …)   ← 右侧参数在 with 里求值，window 得到 P
```

核对 [包装的位置](../../packages/micro-app2/src/source/scripts.ts#L670-L685)、[真实形参表](../../packages/micro-app2/src/constants.ts#L68)和 [T 的自引用](../../packages/micro-app2/src/sandbox/with/index.ts#L253-L265)。再看[如何把 window 等属性指向 P](../../packages/micro-app2/src/sandbox/with/index.ts#L401-L424)。可以逐个指出动手三中 T、P、函数形参和 this 的对应物。

接下来只追踪一个普通键。先看[启动时预置属性](../../packages/micro-app2/src/sandbox/with/index.ts#L526-L537)，再看[代理读写与登记](../../packages/micro-app2/src/sandbox/with/window.ts#L90-L147)和[停止时的删除条件](../../packages/micro-app2/src/sandbox/with/index.ts#L207-L223)。真实框架还处理特殊属性、回退、方法绑定和逃逸规则。教学模型的四行结果仅针对 progress55。用[双插件浏览器记录](../framework-comparison/13-sandbox-lab.md)复核，表中 null 是探针记录空值时做的转换。

### 7.2 真实 iframe 把什么留在了子文档

[构造与安装顺序](../../packages/micro-app2/src/sandbox/iframe/index.ts#L96-L144)能看到隐藏 iframe、子窗口及 document、element 等补丁。再读[窗口代理的适用范围](../../packages/micro-app2/src/sandbox/iframe/window.ts#L147-L198)和[按应用名查询节点](../../packages/micro-app2/src/sandbox/iframe/document.ts#L117-L170)。分别核对函数在哪创建、window 从哪取、可见节点最后属于哪棵树。只看公开的 ownerDocument 容易漏掉[元素访问器本身的处理](../../packages/micro-app2/src/sandbox/iframe/element.ts#L153-L191)。

### 7.3 真实模块到底由谁求值

先把[原生模块判定](../../packages/micro-app2/src/source/scripts.ts#L42-L45)写成一行。

```js
const nativeModule = tagIsModule && (!useSandbox || iframe)
```

沿两条路从头走到最后，不要停在判定函数。

- **外部原生模块**经过[延迟脚本处理](../../packages/micro-app2/src/source/scripts.ts#L404-L417)，再看[写入 module 与 src](../../packages/micro-app2/src/source/scripts.ts#L621-L652)和[脚本实际插入位置](../../packages/micro-app2/src/source/scripts.ts#L508-L531)。外部脚本由浏览器加载，内联模块才直接使用处理后的文本。
- **普通包装脚本**先看[何时需要包装](../../packages/micro-app2/src/source/scripts.ts#L133-L140)，再看[哪一个窗口提供 Function](../../packages/micro-app2/src/source/scripts.ts#L70-L79)。普通非内联执行还会尝试[复用已解析函数](../../packages/micro-app2/src/source/scripts.ts#L81-L113)。若走内联执行则要看脚本元素插到哪里。复用一次函数编译结果与复用一个已经求值的模块实例是不同问题。

上一组[原生模块实测](19-native-esm.md)中，两个 with 经典入口动态导入同一个绝对地址，各调用一次递增函数，分别得到 1、2。两个 iframe 实例分别得到 1、1。结合动手五的两个读数，可以判断差异来自哪个模块环境，而无须猜测网络缓存。

## 8. 一道不需要源码的毕业题

有人说，给入口加 `?instance=player`，再把插件的 window 代理一遍，两个插件就会各有一份计时器。你可以用三步反驳或验证。

1. 写出两个入口里的相对导入分别解析成什么 URL。它们可能都指向同一份 clock。
2. 问浏览器用的是同一份模块映射还是两份。若是同一份，窗口代理无法替模块创建第二个 count。
3. 切换到两个子文档后，再查歌词回读、真实挂载容器和退出后的引用。计时器独立无法替你证明这些部分也正确。

继续按自己最容易算错的地方阅读。

- 普通名字为什么落回宿主，见 [09 手写 with 模型](09-with-bindings.md)。
- 父子窗口的对象、函数和 DOM 怎样跨界，见 [10 手写 iframe 模型](10-iframe-realm.md)。
- 把两个模型拼回真正的执行器，见 [01 沙盒组装](01-sandbox.md)、[02 加载与缓存](02-source-and-cache.md)、[03 实例与清理](03-instance-and-cleanup.md)。
- 改成同一个宿主 Realm，又要保留原生模块语法，应当把隔离放在哪里？带着这道题读 [qiankun 3 的推导](../qiankun-v3/01-architecture/01-micro-frontends.md)，再看[三条路径的统一对比](../framework-comparison/12-sandbox-principles.md)。

规范核对可从 [ECMAScript 的对象环境记录](https://tc39.es/ecma262/multipage/executable-code-and-execution-contexts.html#sec-object-environment-records)、[with 的限制](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/with)、[浏览器的 WindowProxy](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-windowproxy-exotic-object)、[HTML 的模块映射](https://html.spec.whatwg.org/multipage/webappapis.html#module-map)及 [Vite 的原生 ESM 与热更新](https://vite.dev/guide/features)开始。
