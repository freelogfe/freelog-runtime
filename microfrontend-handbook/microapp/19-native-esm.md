# 19 MicroApp 中的原生 ESM，路由器到底在谁的窗口里运行

[模块环境和缓存原理](../foundations/deep/native-esm.md) · [上一课 · 虚拟 History 和 Location](18-virtual-history.md) · [qiankun 3](../qiankun-v3/06-qiankun/05-esm.md) · [方案对比](../framework-comparison/18-native-esm.md) · [真实项目验证](../framework-comparison/19-native-esm-lab.md)

想象分享插件首屏只有一个按钮，点开后才加载海报编辑器。你已经在按钮入口里确认 `history !== rawWindow.history`。编辑器保存后调用一次 `history.back()`，主题却从作品详情退回了首页。怎么定位？

先别改 back。请把断点移到**编辑器依赖第一次读 history 的那一行**。入口能读到局部对象，只能证明入口那段代码的执行环境。接下来分三次确认。

1. 谁把编辑器模块的 URL 交给浏览器？
2. 这个 URL 第一次求值时使用哪个窗口，第二个插件还能不能看到第一次的计数器？
3. 这个窗口上的 History 和 Location，分别有哪些操作还会移动真实历史？

本章使用本地 `packages/micro-app2` 的真实产物。选择 pure 模式，两个回环端口分别提供宿主与资源，iframe 载入与宿主同源的空文档。只在实验页内注册插件及记录器。下文的 28 个实验负责检查框架边界，和[主实验的真实项目](../framework-comparison/19-native-esm-lab.md)分开计数。

## 1. 用一份只有三层的程序重现

先不管 Vue、React，提取它们共同依赖的动作。入口导入一个保存窗口引用的共享模块，用户点击时加载一个面板，面板也导入同一个共享模块。下面按文件列出实验的核心逻辑，略去生命周期注册和采样。

```js
// shared.mjs
export const win = window
export const h = history
export const l = location
export let count = 0
export function step() { return ++count }
export const lazy = name => import('./' + name + '.mjs')
export const current = () => history
```

```js
// lazy.mjs
import * as ns from './shared.mjs'
export { ns }
export const h = history
```

```js
// entry.mjs
import * as shared from './shared.mjs'
import { count } from './shared.mjs'

export async function inspect() {
  const again = await import('./shared.mjs')
  const panel = await shared.lazy('lazy')
  const before = count
  shared.step()
  return [again === shared, panel.ns === shared, before, count]
}
```

在新文档里第一次调用，期待 `[true, true, 0, 1]`。这四个值的意义不同。

- 第一个 true 表明静态和动态导入拿到同一模块命名空间。
- 第二个 true 表明从懒加载模块沿另一条边回来，仍指向原模块。
- `0 → 1` 表明入口中导入的 count 能观察到共享模块更新。若把导入改成普通解构赋值，得到的数字快照就停在 0。

还有两个常被混淆的读取。`h` 固定在共享模块首次求值时。`current()` 每次调用都重新解析 history。就算入口后来收到一个新窗口，函数自己的词法环境也不会改到调用者那里。可以从 [ECMAScript 的模块执行过程](https://tc39.es/ecma262/multipage/ecmascript-language-scripts-and-modules.html#sec-source-text-module-record-execute-module)和[模块环境记录](https://tc39.es/ecma262/multipage/executable-code-and-execution-contexts.html#sec-module-environment-records)核对这些行为。

为了区分入口语法与后继依赖，实验还准备了一份普通 `entry.js`。它没有静态 import，先保存 window、history、location，再在函数里执行 `import(资源端绝对地址)`。两种入口最终都调用相同的 shared.mjs 和 lazy.mjs。

## 2. 第一个分岔，HTML 标了 module，框架会把它当作什么

### 2.1 先跟一次源码，再预测结果

读取[外部脚本信息](../../packages/micro-app2/src/source/scripts.ts#L178-L209)时，会记录标签的 module 和 defer 标志。真正决定求值方式的是 [isTypeModule](../../packages/micro-app2/src/source/scripts.ts#L42-L67)。把条件简写出来。

```js
const nativeModule = tagIsModule && (!useSandbox || iframe)
```

只考虑已经开启沙盒的分支。

| 入口 | MicroApp 交付方式 | 如何理解里面的 import |
| --- | --- | --- |
| with，普通脚本 | 宿主 Function 执行包装代码 | 动态 import 表达式合法，后续由浏览器加载 |
| with，外部模块标签 | 此处 nativeModule 为假，仍按包装脚本执行 | 含静态 import 的代码在解析阶段失败 |
| iframe，普通脚本 | 本轮在子文档执行经典包装，以形参传入窗口和地址代理 | 动态 import 仍进入浏览器的模块加载过程 |
| iframe，外部模块标签 | 插入带 src 的原生模块脚本 | 浏览器取得外部文件，链接依赖并求值 |
| iframe，内联模块标签 | 把处理后的源码赋给模块脚本的 textContent | 内联入口可以加工，外部依赖另行加载 |

`with-static` 验证第二行。[execScripts](../../packages/micro-app2/src/source/scripts.ts#L404-L438)取得外部文本，经过 [bindScope](../../packages/micro-app2/src/source/scripts.ts#L670-L686)，再走 [Function 构造](../../packages/micro-app2/src/source/scripts.ts#L70-L79)。浏览器报 `Cannot use import statement outside a module`，资源服务器没有收到 shared.mjs 请求。连图的第一条边都没有建立，此时排查 Vue 守卫毫无意义。

为什么动态 import 可以写在同一位置？它是能出现在普通脚本里的表达式。外层 `with` 能影响表达式执行时怎样取得参数，例如 `import(config.entry)` 里的 config。**浏览器加载的新模块不继承这段 with 的标识符解析环境。** 若要验证，把 shared.mjs 里的 window 作为导出值交回入口，直接比较引用。

### 2.2 在模块 loader 里加一行，为什么有时没用

本实验给 alpha 和 beta 分别注册 loader。每次处理入口都记下地址、是否有源码，并在返回文本之前加 `window.__via58 = true`。前置记录脚本 first.js 保持原样。

| 场景 | loader 看到的入口文本 | 入口实际读到标记 | loader 看到 shared 或 lazy 吗 |
| --- | --- | --- | --- |
| with-single | 有 | 有 | 没有 |
| frame-single | 有 | 有 | 没有 |
| esm-single | 空 | 没有 | 没有 |
| esm-inline | 有 | 有 | 没有 |

为什么外部模块出现了 loader 调用，返回值却没执行？关键在 [runScript](../../packages/micro-app2/src/source/scripts.ts#L488-L531)后面还有一层[决定脚本内容的逻辑](../../packages/micro-app2/src/source/scripts.ts#L621-L652)。

```text
外部原生模块   execScripts 跳过常规取源码
              → bindScope 仍可能调用 loader
              → 最终赋 script.src = address
              → 浏览器请求这个地址，执行响应内容

内联原生模块   bindScope 接收文本
              → 最终赋 script.textContent = 处理后的代码
              → 浏览器链接外部依赖
```

所以“看到了入口地址”“拿到了正文”“浏览器执行了返回文本”“覆盖了整张图”需要四份证据。动态创建 `<script>` 还有[另一条脚本元素处理链](../../packages/micro-app2/src/source/scripts.ts#L547-L589)。原生 `import()` 不需要应用向 DOM 插入脚本元素，拦截 appendChild 不会自动捕获这些边。

### 2.3 再换一次地址，观察是谁在解析相对路径

测试服务在资源端和宿主端都提供 shared.mjs，内容相同。除了使用资源端的绝对 URL，还让入口执行一次字面量 `import('./shared.mjs')`。两次调用的结果如下。

| 场景 | 相对导入落点 | 相对与绝对导入同一命名空间 | 绝对导入的模块与入口共用哪些对象 |
| --- | --- | --- | --- |
| with-single | 宿主 /shared.mjs | 否 | window、history、location 都不同 |
| frame-single | 资源端 /app/shared.mjs | 是 | 只有 history 相同 |
| esm-single | 资源端 /app/shared.mjs | 是 | 三个都相同 |

第一行用宿主构造的函数执行，包装中的 sourceURL 可以帮助调试，不能据此认定浏览器会把原资产地址作为模块基址。这个实验特意让两个 URL 都成功返回。如果宿主服务器只在根目录返回 index.html，首先出现的可能是 MIME 类型错误。如果宿主恰好有同名文件，表面上连一条错误也没有。

第二行中 MicroApp [默认给 iframe 设置 base](../../packages/micro-app2/src/sandbox/iframe/index.ts#L190-L196)，[拼接资源源站与当前代理路径](../../packages/micro-app2/src/sandbox/iframe/index.ts#L416-L430)。第三行是原生外部模块，依赖相对引用模块解析。本轮外部入口的 `import.meta.url` 指向资源端 /app/entry.mjs，内联入口则指向资源端 /app/。不要把这三类解析过程硬编码成同一套字符串拼接。另见 [HTML 对当前脚本及动态导入解析基址的规定](https://html.spec.whatwg.org/multipage/webappapis.html#active-script)。

## 3. 第二个分岔，缓存的是字节、函数，还是已经捕获窗口的模块

先做一个小推理。若把入口 URL 改成 `entry.mjs?instance=B`，入口内的 `./shared.mjs` 会自动变成 `shared.mjs?instance=B` 吗？按 URL 解析规则，相对文件路径会替换原文件名及原查询串。因此同一文档里的两个入口仍可能引用同一份依赖。

实验在 shared 中再导入 `./shared.mjs?rev=2`，然后从两份 shared 分别调用 `lazy('lazy')`。两条边先分开，再汇合。

```text
shared.mjs         ─┐
                    ├── lazy.mjs ──静态导入──→ shared.mjs
shared.mjs?rev=2   ─┘
```

主 shared 的计数器增至 1，带查询的副本仍为 0，且两边返回的 lazy 命名空间严格相等。**给入口增加版本参数只影响参与该次解析的键。** 依赖是否分离要看每条边解析出来的 URL 和使用的模块映射。可核对 [HTML 模块映射](https://html.spec.whatwg.org/multipage/webappapis.html#module-map)对 URL 和模块类型的定义。

### 3.1 同一个插件加载两次，究竟要清哪一层

| 层次 | 在哪里 | 可以复用什么 | 为什么可能出错 |
| --- | --- | --- | --- |
| 网络资源 | 浏览器、网关、CDN | 相同且授权允许复用的字节 | 看到没有网络请求，不能直接断定模块实例相同 |
| MicroApp 资源表 | [sourceCenter](../../packages/micro-app2/src/source/source_center.ts#L32-L63) 和 [appSpace](../../packages/micro-app2/src/source/scripts.ts#L178-L209) | 源码、包装结果及适用的编译结果 | [同代码会尝试复用函数](../../packages/micro-app2/src/source/scripts.ts#L87-L112)，将代次写死在包装结果里会留下旧引用 |
| 浏览器模块映射 | 这次加载所属的环境设置对象 | 同一模块实例、命名空间、顶层副作用 | 在同一宿主文档里删除 MicroApp 的应用记录，不会逐条清掉浏览器模块映射 |
| 业务引用 | 组件、SDK、宿主缓存及回调 | 已创建的路由器、闭包和监听 | 旧窗口已退出，宿主持有的引用仍可能保持可达 |

`pair` 先挂 alpha，保持它存活，再让 beta 加载相同资源。`reopen` 对 alpha 执行 `unmountApp('alpha', { destroy: true })`，随后同名重挂。两组中第二份入口都调用同一绝对 URL。表中“同一”指两个实例返回的共享模块命名空间严格相等。计数器为每一侧执行 step 后的值。

| 入口 | pair | reopen | 同一 URL 的 shared 请求次数，每组 |
| --- | --- | --- | --- |
| with 经典入口动态导入 | 同一，1 → 2 | 同一，1 → 2 | 1 |
| iframe 经典入口动态导入 | 不同，各自 1 | 不同，各自 1 | 2 |
| iframe 外部模块 | 不同，各自 1 | 不同，各自 1 | 2 |

服务统一返回 `Cache-Control: no-store`。实验不仅数请求，还比较模块命名空间、窗口、History、Location 和计数器。with 的两个实例最终都从宿主环境取得这份模块。iframe 两种入口虽然来自相同资产地址，求值发生在不同子文档。

回头看 [actionsForCompletelyDestroy](../../packages/micro-app2/src/create_app.ts#L583-L599) 和 [iframe 的 stop](../../packages/micro-app2/src/sandbox/iframe/index.ts#L208-L235)。删除应用表、删除内联脚本记录、移除子窗口是不同的动作。这里为了比较旧引用，实验器还特意保留了第一次返回的命名空间。结果能证明重挂是否拿到新对象，不能证明旧对象已被垃圾回收。普通隐藏、KeepAlive、未销毁的 UMD 恢复不在这组重建实验内。

## 4. 第三个分岔，模块已经独立，为什么主题的前进仍然丢了

先看 iframe 的安装顺序。[创建子窗口和补丁](../../packages/micro-app2/src/sandbox/iframe/index.ts#L92-L117)在业务脚本之前，[patchRouter](../../packages/micro-app2/src/sandbox/iframe/router.ts#L25-L71)则把几项能力放在不同对象上。

1. 取子窗口已有的原生 History，保存原始 replaceState，再把框架的方法赋到这个 History 上。
2. 用内部位置更新函数把子文档路径改到应用起点。
3. 另建一个 proxyLocation，交给需要代理的经典包装。原生模块直接读取子文档自己的 Location。

这解释了 frame-single 中的怪现象。入口比较的是经典包装的 window 和 location 形参，模块取得真实子窗口和它的原生 Location。两个入口却都读到同一份被修改过方法的 History。

### 用三种写法交叉确认

对 push 和 hash，先让宿主 H1 → H2，再退回 H1。调用 shared 模块最早保存的对象，最后做一次真实浏览器前进。

| 动作 | with 经典入口导入的模块 | iframe 经典或模块入口导入的模块 |
| --- | --- | --- |
| `h.pushState({x:8}, '', '/notes/8')` | 主题地址变为 /notes/8，H2 被截断。框架仍显示插件在 /app/ | 主题仍在 H1，子文档和框架都指向 /notes/8，前进能到 H2。但子 history.state 未读到 x=8 |
| `l.hash = 'panel'` | 宿主变成 H1#panel，H2 被截断 | 宿主看起来仍在 H1，子文档改为 /app/#panel。框架记录仍为 /app/，前进也回不到 H2 |

追 [createMicroHistory](../../packages/micro-app2/src/sandbox/router/history.ts#L53-L99)。pure 跳过写入宿主的那条分支，但在路径变化时还会更新子文档。[updateMicroLocation](../../packages/micro-app2/src/sandbox/router/location.ts#L346-L359)用原始 replaceState 和框架取得的 getMicroState 写入子文档。本轮没有一条局部栈把传入的 `{x:8}` 保存为独立条目。**能读到新路径，不意味着路由器稍后还能取回自己的 key 或 position。**

hash 例子也值得单独做。iframe 中原生 Location 按浏览器规则发起片段导航。子文档有自己的 URL，但它的导航参与顶层可遍历历史。两份浏览器记录中，操作前后 `history.length` 都没有变，CDP 却从 `[H1, H2]` 读到了 `[H1, H1]`。后一份 H1 对应子文档片段变化。参见 [HTML 的导航与会话历史模型](https://html.spec.whatwg.org/multipage/browsing-the-web.html#session-history)以及 [Location 的原生属性约束](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-location-interface)。

第三种写法是 `h.back()`。专门多预留一个宿主位置，以免一次返回离开实验文档。

```text
预置                  H1   [H2]   H3
模块调用 h.back()     [H1]   H2    H3
宿主调用 forward()     H1   [H2]   H3
```

三种入口的 `branch` 读数完全相同。with 的模块直接持有宿主 History。iframe 中要注意区分 back 与 go。框架对 iframe 的 go 明确转调 rawHistory.go，back 没有被这段代码覆盖，原生 back 仍可遍历公共历史。不能仅修 go 就宣称所有返回入口都已接通。

## 5. 要从底层补上这块，究竟应该在什么时候换什么

先写三行看起来只差一点的库代码。

```js
const h = history
const send = h.pushState.bind(h)
export const write1 = (...args) => history.pushState(...args)
export const write2 = (...args) => h.pushState(...args)
export const write3 = (...args) => send(...args)
```

第一行调用每次找全局对象。第二行每次从同一旧对象取方法。第三行已经把方法和接收者一起保存好了。用这三处观测点对照三种策略，局限就很具体。

### 5.1 在依赖求值前设置 history

`frame-early` 和 `esm-early` 都在 first.js 阶段，通过实验宿主对真实子窗口安装一个可识别的 history getter。记录器只收 push 和 state，不负责导航。结果如下。

| 取值点 | early 先安装 | late 等 shared 求值完成再安装 |
| --- | --- | --- |
| 入口保存的 h | 新对象 | 旧对象 |
| 入口此刻再读 history | 新对象 | 新对象 |
| shared 保存的 h | 新对象 | 旧对象 |
| shared 此刻再读 history | 新对象 | 新对象 |
| 之后才加载的 lazy 保存的 h | 新对象 | 新对象 |

在两种 early 里，新对象都收到 /notes/8 与 /notes/9 两次请求。但地址仍是 /app/，因为此处只验证访问路径。只有把写入、回放、state、地址镜像和监听放在同一个会话里，才够让真实路由库工作。

尤其不要把“先安装”理解成在 entry.mjs 里把初始化语句写在 import 上面。静态依赖已经先于入口主体求值。运行时可以在[框架初始化子窗口的阶段](../../packages/micro-app2/src/sandbox/iframe/index.ts#L98-L117)完成接入，再把**原来的**模块脚本放进文档。这样无需改写业务模块的静态声明或强制串行化本来可以并行的导入。

### 5.2 为什么晚换后连旧调用都可能报错

`frame-late` 和 `esm-late` 中，新读取能正常到达 /notes/9。旧对象调用 /notes/8 时发生以下错误。

```text
TypeError: Illegal invocation
  updateMicroLocation
  History.pushState
  Module.cachedPush
```

逐层看调用者。旧的子 History 上仍有框架的 pushState。它触发位置更新，位置更新里有一行[原始方法的调用](../../packages/micro-app2/src/sandbox/router/location.ts#L355-L359)。

```js
microAppWindow.rawReplaceState?.call(
  microAppWindow.history, getMicroState(appName), '', newLocation.href
)
```

这里保留了旧方法，却重新查了一次接收者。实验把后者换成了普通对象。浏览器要求原生 History 方法的接收者必须是合法 History，因而报错。底层若要改造，安装之初就应把原始方法和原始接收者结对保存，留给框架内部写镜像用。它不能再通过插件可见的全局 getter 反查自己。

### 5.3 保留 History 对象，改它的方法，可以挽救已加载模块吗

`frame-inplace` 和 `esm-inplace` 先让模块保存对象及绑定函数，再只替换子 History 上的 pushState。新方法暂时用原生 replaceState 写地址镜像，没有实现完整返回栈。故意先用根相对路径，再按子文档真实地址解析后重试。

| 顺序 | 调用 | 观察 |
| --- | --- | --- |
| 1 | write3 去 /notes/7 | 绑定函数仍走旧逻辑，框架记录更新到 /notes/7 |
| 2 | write2 去 /notes/8 | 已捕获的对象能看到新方法。直接用根相对地址出现 SecurityError，改用子文档同源绝对 URL 才成功 |
| 3 | write1 去 /notes/9 | 最终子文档 /notes/9，state.x 为 9，框架 current 仍在 /notes/7 |

这里有两个独立问题。其一，改方法无法追溯已经绑定的旧函数。其二，子文档的真实源是宿主端口，base 元素指向另一个资源端口。页面看似普通的 `/notes/8`，经文档基址解析可能属于另一个源。原生 History 不允许把当前文档改成那个源。

下面是仅用于**内部地址镜像**的示意，需要在框架改写原生方法之前执行。输入来自已提交并校验过的局部条目，真实子文档保持与宿主同源。遇到非法路径或写入失败，事务不能再向路由器谎报成功。

```js
function captureMirror(child) {
  const original = child.history
  const replace = original.replaceState.bind(original)
  const origin = child.location.origin
  return (path, state) => {
    const next = new URL(path, child.location.href)
    if (next.origin !== origin) throw new DOMException('跨源地址', 'SecurityError')
    replace(state, '', next.href)
  }
}
```

还必须统一维护框架 current、局部栈与通知。不能直接拿这个函数替换全部 pushState 然后宣布路由隔离完成。[上一课的局部会话](18-virtual-history.md)负责保留每个位置和补偿遍历，本节只解决原生模块读哪一个地址。

## 6. 顶层 await 又增加了一只时钟

即使每个模块都捕获了正确对象，运行时仍可能过早开放外部导航。在 entry.mjs 的顶层先等待一份由宿主控制的 Promise，等宿主手动放行才继续安装 window.mount 和 window.unmount。观察 `renderApp` 返回的 Promise 与业务接口可用的先后顺序。

| 顺序 | esm-tla 外部入口 | esm-inlinetla 内联入口 |
| --- | --- | --- |
| 1 | 入口等待答复 | renderApp 已完成 |
| 2 | renderApp 已完成 | 入口等待答复 |
| 3 | 宿主放行 | 宿主放行 |
| 4 | 入口恢复求值 | 入口恢复求值 |
| 5 | mount 交出业务接口 | mount 交出业务接口 |

这两份顺序是本轮采样，前两步相对顺序不作为跨浏览器契约。检查脚本要求两者都发生在放行之前。可以从 [模块脚本完成回调](../../packages/micro-app2/src/source/scripts.ts#L632-L647)及 [UMD 生命周期检查](../../packages/micro-app2/src/create_app.ts#L316-L344)看到原因。外部入口用脚本 load 处理完成计数，内联入口用延迟任务模拟。框架也考虑到了应用先进入 MOUNTED，稍后才识别到 mount 的情况。

运行时要分清三个状态。**环境已准备**要求在首个依赖求值前完成。**模块已完成求值**要等模块图自身的求值结果，普通脚本 load 信号不足以证明这一点。**路由器可以接收外部导航**还可能要等应用自己的初始化。已经有业务生命周期的插件可继续利用其完成信号。没有任何可观察信号的插件，运行时不能凭固定延时猜出异步初始化何时结束。

不要为等待顶层 await 而在每个模块前插一个异步前置任务。这样会改变依赖求值的可观察顺序。另一个看似便利的方案是强制把入口都改成 `import(url)`，但这会改变入口的发起方式和错误通道，不能当成对任意已有页面都无差别的替换。

## 7. 给本地 MicroApp 的具体落点

1. **识别交付格式。** 对真正的 ESM 图优先选择每实例独立的同源 iframe 文档。在 with 里只给入口套一层函数，无法接管已有的动态 import。即使入口是普通脚本，也要核对构建工具如何交付后续分块。
2. **在首次业务求值前完成接入。** 在 patchRouter 阶段保存原生方法和接收者，建立本实例的会话，接管 push、replace、go、back、forward 及对应的局部事件。让经典入口所见的代理地址、原生模块读取的真实子文档和框架 current 一起更新。
3. **保留浏览器自己的模块图。** 静态依赖顺序、实时绑定、模块缓存、动态表达式和顶层 await 交给浏览器。资源 URL 仍走合法的原始资源链，独立文档能隔开模块实例。不要把已求值的命名空间当作跨插件共享的字节缓存。
4. **区别临时隐藏和彻底销毁。** 恢复同一插件时可保留同一文档及路由栈。销毁时撤销路由能力、取消排队任务、移除监听、释放宿主缓存的引用，再重建文档。已经被模块保存的原生引用不能仅靠删除应用名自动撤销。
5. **给不能透明覆盖的操作单独列验收。** 原生 location.hash、文档跳转、链接默认行为、外部窗口引用都不保证经过局部 History。尤其是片段变化后再补救，宿主旧前进分支可能已经消失。不能把原生 Location 的不可重定义成员当普通配置项覆盖。

因此，**从运行时底层接住原有浏览器路由的关键，是最早的环境交付点和每个实例的原生模块环境**。能保留原生 ESM 的求值机制，不代表所有浏览器接口因此都失去导航能力。如何在保留应用源文件的条件下落到 Vue、React，见[真实应用矩阵](../framework-comparison/19-native-esm-lab.md)。

## 8. 复核 28 项补充实验

在实验包的 `micro` 目录运行。Chrome 159.0.8154.113、Edge 139.0.3405.102 各 28 个场景和 734 项读数断言，cases 深比较一致，两者均为 Chromium。使用 `packages/micro-app2/lib/index.esm.js`，SHA-256 为 `e2fbbef4c38ac26a4839f9fea0f0a03832dda81e7f6b73282e851282e72f1a36`。

```powershell
node check.cjs
$repo = 'D:/appinside/freelog-runtime'
node run.mjs $repo with-static with-pair esm-reopen esm-hash esm-late esm-inplace esm-tla
node check.cjs part-chrome-159.json
```

最后一行换成本机生成的记录名。用 `HANDBOOK_BROWSER` 指定浏览器，去掉场景名可完整重跑，完整运行会覆盖同名记录。两处回环端口和临时浏览器配置由脚本创建。

- 三种入口 with、frame、esm，各测 single、pair、reopen、push、hash、branch，共 18 组。pair 为两个已挂载实例共存，依次启动，没有测两个模块同时发起请求的竞态。
- 另有 with-static、esm-inline、两类 iframe 入口各自的 early、late、inplace，以及两条顶层 await 时间线，共 10 组。
- `run.mjs` 提供服务器和浏览器采样，`host.mjs` 实现 loader 标记、对象对照和真历史操作。`first.js` 是实验时提前交出子窗口的记录脚本。`entry.js` 与 `entry.mjs` 调用 `shared.mjs` 和 `lazy.mjs`。正式适配应在运行时内建立环境，业务插件不需要添加实验记录脚本。
- `loads` 是 loader 接触的地址，`network` 是服务器接到的请求，`apps` 记录身份比较与计数，`trace` 对照宿主、模块、框架三者的状态。`entries` 只保留本组相关顶层 URL，不能用它推断完整的子文档历史。停止采样的等待时间只是实验参数。

[接着读 qiankun 3 的同题分析](../qiankun-v3/06-qiankun/05-esm.md) · [回到模块环境基础](../foundations/deep/native-esm.md) · [两套框架的详细对比](../framework-comparison/18-native-esm.md)

[下一篇 · MicroApp 的原生链接、表单和刷新](20-native-navigation.md)
