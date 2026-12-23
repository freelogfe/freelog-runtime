# 从一个 import 推到一整张模块图，插件为什么会读到主题的地址

[上一课 · 局部历史](virtual-history.md) · [守卫与回滚](router-guards.md) · [MicroApp 实验](../../microapp/19-native-esm.md) · [qiankun 3 实验](../../qiankun-v3/06-qiankun/05-esm.md) · [两种接入架构](../../framework-comparison/18-native-esm.md)

假设我们已经给插件 A 做好一份 history。它的每次 push 都写进 A 的数组，返回时也只通知 A。眼下只剩一个问题。路由库究竟会不会用上这份对象？

拿一台普通浏览器就能重现关键问题。先做三个小实验，再回到框架源码。读完后你应该能在动手改加载器之前判断，**哪份模块在什么时候取得了哪个对象，下一次 import 还会不会再做一次选择。**

## 1. 第一个错误直觉，在入口第一行交出虚拟窗口就够了

在本地 HTTP 静态目录放三个文件。浏览器需要按 JavaScript 的 MIME 类型返回 mjs。

```html
<!-- index.html -->
<!doctype html>
<pre id="result"></pre>
<script type="module" src="./entry.mjs"></script>
```

```js
// tool.mjs
export const atBirth = globalThis.panel58?.location.pathname ?? '还没安装'
export const saved = location
export const later = () => location.pathname
export let visits = 0
export function visit() { visits++ }
```

```js
// entry.mjs
globalThis.panel58 = { location: { pathname: '/plugin' } }
const location = globalThis.panel58.location

import * as tool from './tool.mjs'
tool.visit()
const next = await import('./tool.mjs')
const other = await import('./tool.mjs?v=2')
document.querySelector('#result').textContent = JSON.stringify({
  entry: location.pathname, atBirth: tool.atBirth,
  sameObject: tool.saved === location,
  later: tool.later(), reuse: next === tool,
  visits: next.visits, separate: other !== tool, fresh: other.atBirth
}, null, 2)
```

从 `/index.html` 打开，用纸先填结果。

| 观测 | 实际值 | 最容易误判的地方 |
| --- | --- | --- |
| entry | /plugin | 局部声明确实能遮蔽浏览器提供的同名绑定 |
| atBirth | 还没安装 | 静态依赖先求值，写在 import 之前的入口语句此时尚未运行 |
| sameObject | false | 导入方的局部声明不会变成依赖的外层作用域 |
| later | /index.html | 函数回到定义它的模块中查找名字。调用者刚好有一个 location 不影响它 |
| reuse、visits | true、1 | 第二次导入同一模块拿到同一个命名空间，导出的可变绑定仍在更新 |
| separate、fresh | true、/plugin | 另一 URL 的模块重新执行，这时能看到已经装好的 panel58。它自己裸读的 location 依旧来自文档 |

把静态 import 移到第一行，结果不变。再把它换成 `const tool = await import('./tool.mjs')`，并保留在赋值之后。此时 atBirth 变成 /plugin，sameObject 仍是 false。**先后顺序和名字从哪里查是两件独立的事。** 上述实验只加一个教学属性，没有修改真实地址。

## 2. 把浏览器的工作拆成四步

```mermaid
flowchart LR
  E["entry.mjs"] --> R["解析说明符和导入属性"]
  R --> M["按环境、URL、类型查模块映射"]
  M --> L["获取并解析依赖，连接导入和导出"]
  L --> V["求值依赖与入口，可能等待顶层 await"]
  V --> C["函数保留定义时的环境"]
  C --> D["稍后执行 import(expression)"]
  D --> R
```

1. **解析位置。** 先找发起导入的脚本或模块。相对说明符通常以这份模块的基准 URL 为准。import map 可以重定向解析。URL 的查询、片段与路径规范化会影响身份。
2. **查找与获取。** 浏览器的环境设置对象维护 module map。能命中已有模块就不必再创建同一份模块脚本。并行获取也能协调。不同模块可以并行下载，网络响应顺序不能用来推断顶层语句顺序。
3. **链接。** 为导入建立通向导出绑定的关系。比如 `import { visits }` 每次读都能看到导出方后续的自增。随手把 namespace 解构成局部数字就会改变行为。循环图先建立连接，读取尚未初始化的词法绑定仍会抛 ReferenceError。
4. **求值。** 对无环静态依赖，本例 tool 先于入口主体。遇到顶层 await，相应依赖路径上的父模块要等待，其他分支可能继续。动态 import 返回 Promise，完成时才能依赖它导出的值。不要把所有模块串成一个队列，或者在标签插入后就宣布路由准备完成。

规范分工见 [ECMAScript 的模块记录、链接和求值](https://tc39.es/ecma262/multipage/ecmascript-language-scripts-and-modules.html#sec-cyclic-module-records)、[HostLoadImportedModule](https://tc39.es/ecma262/multipage/ecmascript-language-scripts-and-modules.html#sec-hostloadimportedmodule) 与 [HTML 的模块脚本获取](https://html.spec.whatwg.org/multipage/webappapis.html#fetch-a-single-module-script)。语言定义绑定和执行，浏览器负责 URL、文档环境及获取策略。

### 为什么 Proxy 包住 import 也无效

把模块和函数所在的位置画出来。只画本例关心的外层环境。

```text
entry 的主体  →  entry 的模块环境（声明了 location） ──┐
                                                     ├→ 同一全局环境
tool.later()  →  函数环境 → tool 的模块环境 ──────────┘
```

[NewModuleEnvironment](https://tc39.es/ecma262/multipage/executable-code-and-execution-contexts.html#sec-newmoduleenvironment) 接收外层全局环境。浏览器在对应的 Realm 中建立模块记录。URL 决定加载目标，**下载 JS 的域名不能选择 window**。宿主文档跨源请求了某插件模块，只要成功装载，普通页面模块仍在发起它的文档环境中运行。

普通脚本的 `with(proxy)` 影响其语句中的标识符解析。它可以影响动态 import 参数表达式里某些变量的取值。被加载模块不会继承这个 with。模块自带严格模式，不能把模块正文直接塞进 with 或普通 Function，再期待静态 import、顶层 await 和 import.meta 仍然成立。浏览器提供的 `import(specifier, options)` 没有传入任意全局对象的标准选项。

### 什么时候提前安装才有用

在 iframe 的第一段启动代码中保存真实接口、安装局部历史，然后调用由**子窗口脚本自己定义**的 `() => import('./entry.mjs')`。这样静态依赖求值时也能看到已经安装的能力。若宿主先在自己模块内定义导入函数，再把它挂到子窗口上调用，函数所属环境不会随接收者一起迁移。

还有一个常见错误。把业务入口写成与初始化模块并列的静态依赖，而初始化模块先 await 远端配置。此时业务分支可以在配置到达前开始执行。使用明确的先后依赖，或者在初始化完成后才发起业务图加载。若顶层模块本来依赖文档解析时机，额外异步启动会改变可观察的时点，也要验收。

## 3. 第二个实验，把实例号放进入口 URL

假设两个插件共用同一个页面，静态依赖都是 `./tool.mjs`。同时请求下表两行。先用 URL 的规则手算。

| 导入者 | 解析后的静态依赖 |
| --- | --- |
| /g/entry.mjs?instance=A | /g/tool.mjs |
| /g/entry.mjs?instance=B | /g/tool.mjs |
| /g/A/entry.mjs | /g/A/tool.mjs |
| /g/B/entry.mjs | /g/B/tool.mjs |
| /g/A/entry.mjs 和 /g/B/entry.mjs 同时引用 /vendor/router.mjs | /vendor/router.mjs |

**入口重跑，不代表依赖重跑。** 假设 tool 顶层执行一次 `const h = history`，A、B 共用这份 tool。只要 h 是普通的固定对象，后来的 B 就不会获得第二次初始化机会。把全局变量 latest 改成 B，又会让 A 的迟到回调写向 B。没有输入能告诉这个共享函数它应该属于哪位调用者。

### 分清四种复用

| 层次 | 可以比较什么 | 典型误判 |
| --- | --- | --- |
| 网络、HTTP 缓存、运行时源码缓存 | 请求次数，字节，响应摘要 | 一次下载只能有一个实例 |
| 浏览器 module map | 环境内请求 URL 与模块类型 | Cache-Control: no-store 会重新执行已导入的模块 |
| 模块执行结果 | namespace 身份，导出对象，计数器，求值异常 | 再次调用 import 就一定会重试失败的顶层代码 |
| 微前端实例与生命周期缓存 | 当前容器、模块图、路由对象、挂载代次 | DOM 被清空时，所有闭包和模块就都释放了 |

[HTML 的 module map](https://html.spec.whatwg.org/multipage/webappapis.html#module-map) 按 URL 和模块类型区分，作用范围由相应设置对象限定。URL 是解析和规范化后的值，`./a/../tool.mjs` 和 `./tool.mjs` 可以命中同一项。改变查询或片段可以创建新模块身份，片段并不会作为 HTTP 路径发给服务器。重定向还涉及请求 URL 与响应 URL 的区别，后者会影响相对依赖的基准。不同 iframe 文档可使用同一个 URL 并各自求值。两个同源 iframe 仍有能力互相持有引用。

在实测 `module-map` 中，`entry.mjs?b` 得到新入口和旧 shared，进入另一目录后才拿到不同 shared。两个目录仍然共用同一个全局。`mirror-novel-pair` 则让两个子文档使用相同入口 URL，命名空间、依赖、history 均分开。两组都关闭了 HTTP 缓存复用。

同一模块求值时主动抛出的 Error，重复导入可以收到同一错误对象。实验 `bad.mjs` 检查这一点。网络失败、解析失败与求值失败分属不同阶段，不能把它推广到所有错误。浏览器没有按任意模块键逐个清空当前文档 module map 的常规应用接口。参看 [import() 的缓存与错误说明](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/import#module_namespace_object)。持续生成随机版本会不断制造新身份，生命周期应由挂载代次和资源快照驱动。

## 4. 第三个实验，同一个 location 可以从几条路读到

先不要翻实现。设想用语法树把自由变量 location 改写为 view.location。把下表各行标成「能命中」「还需接管其他对象」「语义会变」。

| 业务代码 | 运行时必须处理什么 |
| --- | --- |
| `location.pathname`、`window.location` | 自由名和明确的成员访问分别解析。局部形参、同名 import 不能改写 |
| `const { history } = window` | 取得对象时就决定身份。以后换掉 window.history，旧引用不会更新 |
| `const { pathname } = location` | 保存的是那一刻的字符串。不能把普通解构变成永远读取最新值的 getter |
| `const record = { location }` | 改写简写属性时还要保留键名 location |
| `document.location`、`node.ownerDocument.defaultView` | 替换了 document 视图仍可能从原生节点回到真实文档 |
| `eval('location')`、`Function('return location')()` | 运行时生成的源码不经过文件转换。直接 eval 还能看到调用点的词法环境 |
| `location = '/other'`、`location.hash = '#p'` | 向全局属性赋值与向对象的成员写值是不同路径。词法常量、形参和 Window 的 setter 行为不同 |
| `history instanceof History`、`e.target === window` | 人工对象与独立 EventTarget 会改变结果。原型、接收者和浏览器内部槽都可能参与检查 |

[Window 与 Location 的定义](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-location-interface)对多个关键属性有不可随意覆盖的限制。若改写所有源文件，依然需要面对真实节点、原生导航、模块外部交付的对象与动态生成的代码。若只替换 history，却让 location 继续读旧地址，守卫返回时又会出错。

这就导出两个可比较的方向。

1. **改变执行环境。** 让每个插件有独立文档。保留真实 Location，通过子文档的原生 replaceState 镜像当前项，另存局部历史。在浏览器允许的地方处理片段导航。模块链接仍交给浏览器。
2. **改变自由名的绑定。** 让浏览器继续执行变换后的模块图。每个需要窗口的模块都获得所属实例的接口。必须处理静态、动态和图外依赖，以及局部遮蔽、循环、顶层 await 和 URL 身份。

两种路线都要决定哪些变化属于产品要求。完全保持浏览器原来所有可观察行为，同时要求一个本会新增公共历史的调用不再新增公共历史，这两个条件本身冲突。可以优先保留 JavaScript 的执行与绑定规则，再明确哪些浏览器导航行为由运行时接管。

## 5. 把 import map 放在正确的位置

```html
<script type="importmap">
{
  "imports": { "#shared": "/common/shared.mjs" },
  "scopes": {
    "/g/a/": { "#shared": "/g/a/shared.mjs" },
    "/g/b/": { "#shared": "/g/b/shared.mjs" }
  }
}
</script>
```

同一个 `import '#shared'` 会根据发起导入的模块地址选择不同目标。若二者都进入 `/common/router.mjs`，再从该文件里导入 #shared，匹配时用的是 common 下的地址，无法推回最初来自 a 还是 b。`import.meta.resolve('#shared')` 可以观察解析结果，不能证明文件存在或已经执行。

在应用解析依赖前安装映射。后加的映射还受已有映射和已解析说明符限制，不能当作清空模块缓存或重绑现有模块的命令。参看 [HTML 导入映射](https://html.spec.whatwg.org/multipage/webappapis.html#import-maps) 与 [import.meta.resolve](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/import.meta/resolve)。本轮主实验让静态导入、拼接路径、URL 对象与带空 options 的导入汇合到同一模块，再额外导入一份不经过实例目录的绝对路径，验证哪些引用真正一致。

## 6. 读框架源码前，先作六个预测

- 同一份模块源码，作为 with 中的动态依赖和子窗口里的原生模块分别执行，哪个窗口是它的全局？
- loader 看到了入口标签，它也见到静态依赖、计算出的动态说明符和懒加载视图了吗？
- 改变入口查询能否让两套插件各有一个只执行一次的计数器？
- 动态导入加上空对象后，命名空间和相对路径是否保持？
- 若用户点击真实锚点，没有任何一行 JS 主动写 history，谁负责保护主题的前进项？
- 卸载以后重新打开同一容器，闭包里保存的旧 history 是继续使用、已撤销，还是重新分配？

先在 [MicroApp 的三条加载路径](../../microapp/19-native-esm.md)中核对第一、二题，再读 [qiankun 3 的模块图与缓存](../../qiankun-v3/06-qiankun/05-esm.md)。最后看[架构比较](../../framework-comparison/18-native-esm.md)和[实测记录](../../framework-comparison/19-native-esm-lab.md)。

下一课从[一次未被脚本接管的普通点击](native-navigation.md)继续，看看浏览器接下来做了什么。
