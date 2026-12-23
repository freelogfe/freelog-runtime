# 04 同一个播放器开两次，为什么连进度都共享了

[原理导读](00-principles.md) · [经典脚本](03-sandbox.md) · [代理与执行环境](07-compartment-membrane.md) · [下一步 · 模块内的名字](08-module-bindings.md)

打开两个音乐插件。左边 A 在听歌，右边 B 暂停。点一下左边的“下一拍”，右边的进度也走了一拍。把两块 DOM 完全隔开，问题依然存在。给两个窗口分别准备一个 Proxy，再试一次，还是会发生。

先问一句，**进度存在哪里？** 如果它存在 `window.beat`，就去查两次属性访问的目标。如果它存在某个模块顶层的 `let beat`，读写都可以完全不经过 window。此时要查的是两份代码究竟在读哪一份模块。

这节课我们只解决一个问题。**怎样让一个播放器里的控制条和歌词共用同一份进度，同时让两个播放器互不影响？** 先用原生 JavaScript 把错误做出来，逐个修正。最后再看 qiankun 采用了哪些相同的原理。

## 1. 先把播放器缩到三个文件

```js
// clock.js
export let beat = 0
export function next() { beat++ }
export function owner() { return window.deckName }
```

```js
// lyrics.js
import { beat, owner } from './clock.js'
export const line = () => [beat, owner()]
```

```js
// entry.js
import { beat, next, owner } from './clock.js'
const start = beat

export async function bootstrap() {}
export async function mount({ tag, expose }) {
  window.deckName = tag
  expose({
    next,
    read: () => [beat, owner(), start],
    lyrics: async () => (await import('./lyrics.js')).line()
  })
}
export async function unmount() {}
```

三个文件就是全部插件逻辑。`beat` 代表模块内状态，`deckName` 代表全局属性。`start` 是特意留下的对照。`expose` 把操作函数交给外部，便于观察结果，实际项目可以把这些操作接到按钮上。

把三个文件放进同一静态站点目录，在同目录页面的 `<script type="module">` 里运行下面这段。每换一次实验都刷新文档，避免上一组模块记录干扰。例子只在自己的实验页写入测试属性。

```js
window.deckName = 'H'
const slots = {}
for (const tag of ['A', 'B']) {
  const app = await import('./entry.js')
  await app.mount({ tag, expose: api => { slots[tag] = api } })
}

const { A, B } = slots
A.next()
console.log(A.next === B.next)
console.log(A.read(), B.read(), window.deckName)
console.log(await A.lyrics(), await B.lyrics())
```

先写下你的预测，再对照 Chrome 和 Edge 的实际读数。

```text
true
[1, 'B', 0]   [1, 'B', 0]   B
[1, 'B']      [1, 'B']
```

为什么调用两次 mount，连 `next` 函数都是同一个？为什么同一行读取的 `beat` 是 1，`start` 还是 0？又为什么 A 的 `owner()` 也读到 B？这三个现象需要三条不同的规则来解释。

## 2. 浏览器是怎样得到这个结果的

### 2.1 函数调用两次，模块顶层只执行一次

把播放器换成普通函数就容易看清楚了。

```js
function makeClock() {
  let beat = 0
  return { next: () => ++beat, read: () => beat }
}
const shared = makeClock()
const a = shared
const b = shared
a.next()
console.log(b.read())  // 1
```

如果写成 `const a = makeClock(), b = makeClock()`，就有两个独立的局部变量。两次得到相同功能的函数，背后却各自引用一份存储。

ES 模块也有自己的环境，顶层 `let beat` 存放在这份环境里。区别在于**谁决定创建几份环境**。在同一文档中，浏览器会按解析后的 URL 和模块类型维护[模块映射表](https://html.spec.whatwg.org/multipage/webappapis.html#module-map)。这例子两次都导入同一 URL 的 JavaScript，第一次建立、链接并求值的模块可以被后一次复用。第二次调用的是已导出的 mount，不会再执行 `let beat = 0`。

可以用两句反问区分三个动作。

- 如果 HTTP 返回头指定 `Cache-Control: no-store`，再调一次 mount 会重置进度吗？不会。网络缓存管响应字节。模块实例保存的是运行后形成的状态。上面的实验就用了 no-store。
- 如果两个模块恰好返回一模一样的源代码，它们就共享变量吗？也不一定。两个独立的模块身份可以分别建立环境。后面就利用这一点。

如果你可以改业务，最简单的解法是把每个播放器自己的状态放在 mount 创建的对象中，将它传给控制条和歌词。微前端框架要面对的难题是第三方模块可能已经把状态放在文件顶层，宿主只拿到打包产物。

### 2.2 import 读的是当前绑定，普通赋值读的是当时的值

浏览器需要先**链接**，再**求值**。以这组不含循环的文件为例。

1. 解析 entry，找到静态依赖 clock，知道要导入 beat、next、owner。
2. 链接时，给 entry 中名为 beat 的导入建立一条通往 clock 中相应导出绑定的关系。此时可以先确定“去哪里读”，不要求已经拿到数字。
3. 求值时先执行 clock，初始化 beat 为 0，再执行 entry 中的 `const start = beat`。这条赋值把当时读到的数字 0 存进 entry 自己的 start。
4. A 执行 next，clock 中的 beat 变为 1。entry 通过导入绑定再读时得到 1，start 依然是 0。歌词晚一些加载，若它导入相同的 clock，就能读到 1。

```text
entry 里的 beat ─────────┐
                        ├─→ clock 环境里唯一的 beat    0 → 1
lyrics 里的 beat ────────┘
entry 里的 start ──────────→ entry 自己保存的数字       0
```

这就是[实时绑定](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/import)的含义。导入者能看到导出方改变值，却不能直接给导入名重新赋值。规范里的关键操作是 [CreateImportBinding](https://tc39.es/ecma262/#sec-createimportbinding)。如果直接把导入改写成 `const { beat } = clock`，数字会在解构时固定。读者能从这个反例推断出为什么框架希望保留浏览器的原生链接能力。

### 2.3 窗口属性走另一条路

`owner` 是在 clock 中创建的。执行它时先在函数局部查找 `window`，再查创建它的模块环境，最后才到外层全局环境。当前模块没有声明 window，两个插件就都拿到了宿主窗口。B 的 mount 最后写入 B，A 和 B 的 owner 因而都返回 B。

注意 **A.read 调用 owner 并不会把 A 的作用域传给 owner**。JavaScript 按函数的定义位置查找外层名字。这个规则还能解释下一节中一个很容易漏掉的错误。

## 3. 从经典脚本的 with 走到模块自己的局部变量

上一课可以把经典脚本放进一个允许 `with` 的非严格包装函数，使代码查找裸名字时有机会经过代理。照搬到 ES 模块，会在执行前遇到两个障碍。

| 独立交给浏览器作为模块解析的源码 | 为什么还没运行就失败 |
| --- | --- |
| `with ({}) {}` | [模块总按严格模式解析](https://tc39.es/ecma262/#sec-strict-mode-code)，[严格模式禁止 with](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/with) |
| `function f() { import { beat } from './clock.js' }` | 静态导入声明必须在模块顶层，普通函数体里不能放 |
| `function f() { export const n = 1 }` | 导出声明也必须在模块顶层 |

这三段独立模块在两款测试浏览器中都得到 SyntaxError。换成 `import()` 当然能在函数体里调用，但它会异步返回模块命名空间，不能直接替代原本链接时建立的静态导入关系。给那个调用套一个 with，加载出来的模块也不会自动继承调用者的词法作用域。

**换一个角度。** 既然查找 window 时先经过自己的模块环境，能不能就在这个环境中提供同名变量？

```js
// env.js，仅作教学，用普通对象模拟每个应用拿到的全局视图
export const view = {}
```

```js
// 写在本实例 entry.js 的模块顶层，原业务代码前
import { view as window } from './env.js?A'
```

此时 entry 中的 `window.deckName = tag` 先命中模块里的 window，写入 A 的 view。无需改变语言，浏览器本来就会先选取更近的绑定。

接着问，A 调用 `owner()` 会得到 A 吗？**只修改入口就会得到 H。** 在 clock 里定义的 owner 仍然按 clock 自己的环境查找。入口这边虽然没有再覆盖宿主，依赖却依然在读宿主。要让它改从 A 读取，clock 这份代码也得能找到 A 的 view。

还有第二个问题。假如 A 与 B 共用同一份 clock 模块环境，它的局部 window 到底应该指向谁？固定为 A 会让 B 也读 A，固定为 B 反过来同样出错。仅仅给入口选择正确的代理，无法修正一份已经被共享的模块内部状态。

## 4. 自己推导出一张按实例区分的模块图

先约定 **一个应用里相同依赖要合并，两个独立应用的可变依赖要分开**。我们可以用查询参数手工模拟模块身份。这里假定静态服务器对带参数的文件照常返回 JS，下面的修改都在实验副本中完成。

### 第一次尝试，只给入口换 URL

把加载改成 `import('./entry.js?' + tag)`，让入口 A 和 B 的 URL 不同。用浏览器的 URL 解析器算一下两条静态导入。

```js
new URL('./clock.js', 'https://example.org/p/entry.js?A').href
new URL('./clock.js', 'https://example.org/p/entry.js?B').href
// 两次都是 https://example.org/p/clock.js
```

查询参数没有沿文件路径传递。两个入口有了各自的 start，读写的 beat 仍在同一个 clock 中。实验里 `A.next === B.next` 依然为 true。

### 第二次尝试，把分开的身份传到每个依赖

A 的源码中，入口和歌词对 clock 的静态引用都指向 `./clock.js?A`，入口动态导入改成 `import('./lyrics.js?A')`。B 做相同的调整，把 A 换成 B。此时 A.next 只会改变 A 的 beat。若仍然用真实 window，A 的 owner 还会读 B。至此已经能分清两个方向，**变量存储是否独立**和**外部对象是否独立**。

### 第三次尝试，让每个模块同时拿到正确的视图

A 侧 entry 和 clock 开头都加上 `import { view as window } from './env.js?A'`。B 侧都引用 `./env.js?B`。两份 env 各自执行一次 `export const view = {}`。歌词只通过 clock 中的函数读名字，自身没有访问 window，无需加这行。

```mermaid
flowchart LR
  subgraph A["左侧播放器"]
    AE["entry A"] --> AC["clock A · beat 1"]
    AE -. "点击" .-> AL["lyrics A"]
    AL --> AC
    AE --> AV["view A"]
    AC --> AV
  end
  subgraph B["右侧播放器"]
    BE["entry B"] --> BC["clock B · beat 0"]
    BE -. "点击" .-> BL["lyrics B"]
    BL --> BC
    BE --> BV["view B"]
    BC --> BV
  end
```

看这张图，最容易想错的是“隔离得越多越好”。如果每次遇到一条 import 就无条件生成新 URL，A 的歌词会读到一份刚初始化的 clock。**左图内部必须有两条线汇到同一个 clock，左右两图的 clock 却要分开。**

### 故意漏掉懒加载，再验一次

去掉上一步入口动态导入的参数，让它加载原始 lyrics，原始 lyrics 仍导入原始 clock。控制条看起来都正常。点击打开歌词时，浏览器会首次加载第三份 `clock.js`，它的 beat 还在 0，owner 仍读宿主 H。只测首屏就完全看不见这个问题。

## 5. 验证推导，然后换成真正的 qiankun

每组独立页面。宿主先设 H，依次挂 A、B，只让 A 走一拍，再读取两个控制条、两个歌词和宿主属性。表中 `1A` 表示一拍、读到 A。所有控制条的 start 均为 0，省去这一列。

| 单独运行的版本 | A / B 控制条 | A / B 歌词 | 宿主 | 两侧 next 为同一函数 |
| --- | --- | --- | --- | --- |
| 原生，相同入口 | 1B / 1B | 1B / 1B | B | 是 |
| 只区分入口 URL | 1B / 1B | 1B / 1B | B | 是 |
| 区分整图 URL，保留真实 window | 1B / 0B | 1B / 0B | B | 否 |
| 区分入口 URL，只给入口注入各自的 window | 1H / 1H | 1H / 1H | H | 是 |
| 静态图和视图都正确，漏掉懒加载 | 1A / 0B | **0H / 0H** | H | 否 |
| 教学改写完整 | 1A / 0B | 1A / 0B | H | 否 |
| qiankun 3.1.0，三个原始业务文件 | 1A / 0B | 1A / 0B | H | 否 |

最后一行撤掉所有手写的 `?A`、`?B` 和 env 模块。让同一个 HTML 入口包含 `<script type="module" entry src="/plugin/entry.js"></script>`，宿主使用两个空容器。下面是替换第 1 节加载循环的代码，`loadMicroApp` 来自本地固定版的 qiankun 入口。

```js
const handles = {}
for (const tag of ['A', 'B']) {
  const handle = loadMicroApp({
    name: 'deck',
    entry: location.origin + '/plugin/',
    container: document.querySelector(tag === 'A' ? 'main' : 'aside'),
    props: { tag, expose: api => { slots[tag] = api } }
  }, {})
  await handle.mountPromise
  handles[tag] = handle
}
```

两边同时存活，名字、入口都相同，容器不同。实测应用服务器只收到各一次 entry、clock、lyrics 的源码请求，两个 next 函数仍然不同。完整终止 A 后，B.read 仍为 `[0, 'B', 0]`。通过函数引用和可变状态交叉验证，才能看出**源码请求可以复用，运行状态可以独立**。

测试使用本地 HTTP 服务、Chrome 159.0.8154.113 和 Edge 139.0.3405.102 的无界面模式。七组播放器加一组三个语法反例，两边记录一致。前六组为受控的模块源码替换，最后一组调用从仓库固定提交构建的 loadMicroApp。没有启动完整播放器、音频解码或 Vite 开发服务器。结论针对这组普通 JS 模块。加载代复用、宿主主动共享的对象、带类型资源需要另行判断。

## 6. qiankun 如何自动完成刚才的手工改写

现在才需要翻源码。把第 4 节的 `?A` 和 `?B` 拿掉，想象服务器只能提供一份原始文件，里面每一条导入都写死了路径。框架既不能要求服务器替自己改文件，也不想自己实现一套 JS 解释器。剩下的办法是拿到原文，在浏览器执行之前生成这一实例专用的模块。

### 6.1 谁把代理交给模块

教学版 env 只导出一个空对象，显然无法直接运行真实应用。框架生成的[运行时模块](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L677-L695)通过已登记的实例取出全局视图，还导出地址解析、动态导入和更新通知函数。这把[上一课的代理](07-compartment-membrane.md)与浏览器的模块系统接在了一起。

下列是 A 的入口改写示意。为便于辨读，把不透明的地址缩短成 `blob:…`，省掉没有用到的辅助变量。对照最初的三个文件，只看新增和换掉的几处。

```js
import { __qk_view, __qk_dynamic_import } from 'blob:…/runtime-A'
const { window } = __qk_view
const __qk_import_meta = { url: 'https://example.org/plugin/entry.js' }

import { beat, next, owner } from 'blob:…/clock-A'
const start = beat
export async function mount({ tag, expose }) {
  window.deckName = tag
  expose({
    next,
    read: () => [beat, owner(), start],
    lyrics: async () =>
      (await __qk_dynamic_import('./lyrics.js', __qk_import_meta.url)).line()
  })
}
```

这里同时发生了三件事。

1. `window` 是模块级局部变量，值是视图提供的窗口代理。业务读写这个变量的属性时才会经过代理。clock 使用 window，也要在自己的模块里建立对应绑定。
2. `beat` 仍是标准静态 import。框架换掉引用地址，浏览器继续维护 beat 和 clock 的实时关系。这个名字没有变成 `const { beat } = ...`。
3. `import('./lyrics.js')` 直到点击时才执行。被改写的辅助函数拿着**原始入口 URL**去解析相对路径，再让相同实例处理后续模块。直接对 Blob 地址解析 `./lyrics.js` 得不到原服务器上的相邻文件。

[全局候选集](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/globals.ts)和[模块候选过滤](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/esm-globals.ts)决定哪些裸名字可能被注入。[编译](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L97-L204)识别静态引用、再导出、普通动态导入和 import.meta。[组装](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L309-L376)生成头部。遇到业务自己声明的同名变量，必须处理重复声明，否则代码在执行前就会失败。相关[探测与重建](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1047)及普通变量、特殊标志的不同结果，留到 [08 的单变量实验](08-module-bindings.md) 深入。

### 6.2 每个模块需要两个地址

原地址 `https://example.org/plugin/clock.js` 回答“从哪里取源码、相对路径基于哪里”。发布地址 `blob:…/clock-A` 回答“让浏览器把哪一份重写后的正文当作模块加载”。同一份原文可以发布为不同的执行地址，浏览器自然建立不同的模块身份。

A 的引擎内部也需要一张表。在普通源码加载路径，[ensureModule](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L820-L867) 以凭据上下文和完整标识组织创建任务，先把进行中的 Promise 存起来。这样入口和歌词即使同时要 clock，也能等待同一份结果。B 的独立引擎有自己的表。这个键与第 2 节的浏览器模块映射表属于不同层次。

**为什么还要管循环依赖？** Blob URL 要在正文确定后才能创建。无环时先发布 clock，拿到 URL 后填到 entry 中，再发布 entry 即可。如果两个文件互相导入，先做哪个都缺一个地址。[publishGraph](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1164-L1217)会把互相可达的节点分组，能直接写 URL 的边直接写，尚无 URL 的回边先写实例专属的临时标识，拿齐实际地址后用 import map 补齐。这样浏览器仍可按标准方式建立循环绑定。

映射只解决“连到哪里”。如果 B 在模块顶层过早读取 A 尚未初始化的变量，链接正确也会抛 ReferenceError。可对照[仓库用例](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/e2e/tests/esm-sandbox.spec.ts#L191)与 [09 的循环、暂时性死区实测](09-module-graph.md)。

### 6.3 谁来执行改写后的文件

原始 `<script type="module">` 一旦被浏览器原样执行，顶层副作用就已经发生，之后再补代理来不及。因此[模块标签接管](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/module.ts#L79)在前。外链借助不活动文档和 adoptNode 处理，保留原始标签与 src。内联取正文后清空。文档内的模块[先登记](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L428)，流结束后按文档次序驱动，动态新增的模块标签有单独的求值入口。

[准备与执行](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1228-L1242)在收集、探测、发布之后，把入口的最终地址交给模块导入器。对普通源码模块，浏览器继续负责静态链接、依赖求值、命名空间和实时绑定。qiankun 负责准备浏览器最终看到的源码、执行地址和视图。**这条路径不需要给每个应用创建一个执行用 iframe。**

还有三条边界要分开验收。

- 应用声明的 import map 由[应用侧解析表](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L402)处理。框架为循环图生成的映射另有用途。普通无环 JS 图可以直接连接 Blob 地址。
- [带类型的静态与动态导入](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L131-L167)有不同处理。静态带类型引用可通过映射交给浏览器按原地址加载。某些带属性的动态导入保留原写法，Blob 上的相对地址可能失效。
- [isRuntimeCompatible](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/utils.ts#L69)通过不能证明所有图和部署策略可用。要让生产入口、懒加载、循环图在实际脚本策略下分别运行一次。

## 7. 用刚才的原理解释计时器为什么停不下来

```js
export async function mount() {
  window.setInterval(tickA, 20)
  setInterval(tickB, 20)
}
```

[全局候选集](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/globals.ts) 包含 setInterval 和 addEventListener。[重写器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L327) 给普通候选生成 const 解构，对部分双下划线标志生成可更新绑定并订阅变化。下列等价示意省略冲突探测。

```js
// T0，模块求值时
const { window, setInterval } = view
// T1，框架在挂载阶段把 view.setInterval 换为可登记的包装函数
// T2，业务 mount 运行
window.setInterval(tickA, 20) // T2 才从代理上取属性
setInterval(tickB, 20)        // T0 已经保存了函数引用
```

两行在业务上都写在 mount 内，**函数的取得时刻不同**。经典脚本中裸名字在这个样本里经过运行时查找，模块里却可能已提前绑定。晚装的补丁无法改掉用户代码已经持有的函数引用。模块导入的 live binding 和框架另外注入的 const 也有不同语义。

[实测 q-esm 与 q-clean](../framework-comparison/03-browser-lab.md) 观察到 A 停止，B 在 unmount 乃至 unload 后仍增加。单独给一个事件注册裸 addEventListener 也会残留。业务保存 ID 和函数引用，在 unmount 对称释放后，两种计时器和监听都停止。这个实验控制了函数写法和清理方式，没有证明所有打包产物都会命中同一改写。

若从框架层改进，可研究更早安装稳定的转发函数，并让它按当前实例阶段登记资源。需要额外验证函数身份、this、重挂、旧闭包、显式 clear 及多个实例，尤其要防止旧回调被登记到新一代。此处是候选设计，未经实现验证。

## 8. 回到 Vite 应用，先判断哪一层丢了东西

播放器的手写入口直接导出了 bootstrap、mount、unmount。真实 Vue 或 React 项目通常通过 [Vite 的 HTML 入口](https://vite.dev/guide/build.html)构建。下面两段代码都能让 main 模块执行，但入口本身能交出的东西不同。

```js
// 方案一，入口只请求执行 main
import './main.js'
```

```js
// 方案二，入口把 main 中的三个命名导出继续交给使用者
export { bootstrap, mount, unmount } from './main.js'
```

假设 main 正确导出三个函数，方案一的入口仍然没有这三个导出。于是你会看到 main 顶层的日志，宿主却拿不到 mount。此时继续修改 Proxy 不会改变入口命名空间。

查 [qiankun 的 Vite 插件](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/bundler-plugin/src/vite/index.ts#L55-L149)，就能理解为什么它需要处理应用 HTML 构建的入口签名。只有一个来源时补再导出并处理默认值，多个来源时按文档顺序寻找第一组完整的生命周期，避免混合无关模块的导出。构建后的 HTML 还需要定位对应的模块脚本。开发入口与生产入口分别核对。

| 现象 | 第一件事 | 下一步 |
| --- | --- | --- |
| main 打过日志但应用未挂载 | 检查 dist 的 HTML 实际引用哪个 chunk | 核对那个 chunk 的命名空间或默认导出是否具备三个函数。[Webpack 的全局库路径](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/bundler-plugin/src/webpack/index.ts#L83)另外检查窗口导出 |
| 首屏正确，歌词面板读错数据 | 对照入口和懒加载块实际引用的 clock | 核对原始基准 URL、实例、凭据上下文、最终发布地址。开发时还要注意 [Vite 客户端替身](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1003)和 import.meta 的兼容字段 |
| 同一播放器重开后进度没重置 | 确认复用的是模块还是组件根 | [Vue](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/examples/vue/src/main.ts#L21) 和 [React](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/examples/react/src/main.tsx#L33) 都要对本次容器创建和释放 UI 根。重建组件不会自动重跑模块顶层 |
| 终止后旧函数仍能返回数字 | 找最后持有函数的是谁 | [引擎 dispose](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L575) 清理记录并撤销所持 URL，不会追溯抹掉宿主保存的函数闭包 |

**合上源码后再答一次。** A 的控制条走到 1，A 的歌词还是 0，先查同一应用里是不是出现了两份 clock。A 的控制条走到 1，B 也走到 1，先查两个应用是否共用了 clock。进度都正确，A 却显示 B 的名字，先去看**定义 owner 的那个模块**从哪里取得 window。能分别解释这三种故障，才把模块身份、实时绑定和全局视图分开了。

[原理主线 · 05 菜单与共享文档](05-dom-css.md) · [源码专题 08 · 模块绑定](08-module-bindings.md) · [源码专题 09 · 模块图、循环依赖和重试](09-module-graph.md)
