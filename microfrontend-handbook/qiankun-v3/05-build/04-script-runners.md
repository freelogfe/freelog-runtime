# E4 给同一内核接入两种 JS 执行器

[七篇目录](../README.md)　/　E 篇　从零组装微前端内核　/　4 节

先把 [app.mjs](lab/app.mjs) 的 import 语句和浏览器 Network 里最终收到的代码并排。选择“源码模块”时，浏览器能看到 store 与 label 之间的环。选择“Vite Classic”时，函数可能已经合并进一个普通脚本。业务写法相同，宿主要介入的地方不同。

本章的完整实现是 [runners.mjs](lab/runners.mjs)。输入只允许本实验自己编写和构建的文件。先做两栏互不串页，再用反例检查哪些行为没有得到隔离。

<a id="e4-1"></a>

## E4.1 普通脚本

先修　[E3.3 执行和导出](03-entry-loader.md#e3-3)　·　[D2.3 裸标识符](../04-techniques/02-global-sandbox.md#d2-3)

先创建一个空原型对象作为私有存储，写入应用的 document 和初始页码。代理读取私有值，读不到才问宿主。把 window、self、globalThis 都指回同一个代理，保证 `window.window === self`。getComputedStyle 需要正确的调用接收者，因此把绑定后的函数提前保存。只代理外层不会复制 SDK 或内建对象。

再把真实 Classic 产物抽象成这样。

```js
var Reader = (function () {
  let n = window.page
  return { read: () => n, turn: () => { window.page = ++n } }
})()
```

用普通函数构造一个非严格的外层，把这段脚本文本放入 with，最后返回内部声明的 Reader。下面可以直接在实验控制台运行。

```js
const { globals } = await import('/runners.mjs')
const A = globals({}, 7), B = globals({}, 42)
const factory = Function('view', [
  'with (view) {',
  '  var Reader = { turn: () => ++page, inspect: () => [window.page, this.page] }',
  '  return Reader',
  '}'
].join('\n'))
const first = factory.call(A, A)
const second = factory.call(B, B)
first.turn()
console.log(window.page, first.inspect(), second.inspect()) // 90 [8,8] [42,42]
```

裸名 page 走 with 的名字查找。私有对象预先存在 page，默认 has 判断成立，再经 get 和 set 完成自增。window 首先作为名字被查到，接着 window.page 读对象属性。箭头函数保留了外层 call 指定的 this。这三条路径恰好到同一个值，理由各异。

去掉私有 page 再试一次，裸名可能退回宿主，而显式的 window.page 仍然先走代理。这个教学对象也只处理了一个需要绑定的原生方法。get 的兜底、显式写入、新裸名、不可配置属性和已经缓存的函数都要按 B2 分别检验。调用 Function 还受页面内容安全策略约束。

<a id="e4-2"></a>

## E4.2 模块转换

先修　[E4.1 普通脚本](#e4-1)　·　[D3.3 处理重名](../04-techniques/03-esm-bindings.md#d3-3)

把静态 import 原样塞进上面的函数会在解析时失败。模块要留给浏览器按模块语法解析。现在不包正文，改为在每份代码的开头加一行真正的静态导入。

```js
// 下面的地址只是便于阅读的短名
import { world as window, world as self, world as globalThis,
         doc as document } from 'blob:runtime-A'
```

运行时辅助模块从实例专属的临时登记项取出代理，导出 world 与 doc。它自己不注入同一行，否则也会遮住寻找真实登记项所需的 globalThis。整栏各模块拿到同一代理，另一栏使用另一份辅助模块。**未注入的裸名仍然遵守模块自身的名字查找。** 把 store 里的 window.page 改为裸 page，不会自动得到 Classic 的 with 行为。

接下来要改依赖地址。实验服务器复用仓库已有的 es-module-lexer 的 JS 版本。给 parse 一份代码，它返回与模块语法有关的区间。实际操作按原始偏移从后向前替换，前面的坐标才不会因为后面的字符串变长而移动。

| 输入片段 | 改写对象 | 最容易写错的地方 |
| --- | --- | --- |
| `import { x } from './m.js'` | s 到 e 的说明符内容 | 外层引号仍在 |
| `export { x } from './m.js'` | 也要重定向到本栏依赖 | 漏掉它会把某条边连回旧图 |
| `import('./notes.mjs')` | 替换整个字面量表达式 | 新内容要带引号 |
| `import.meta.url` | 换成该文件原始响应 URL 的字符串 | 不能把 Blob 地址交给原始相对路径计算 |

为避免假装覆盖所有语法，实验明确拒绝非字面量动态导入、未解析的包名和带属性导入。给文件自己声明 `const window = 1` 会和头部导入重名，链接前就会失败。F5 与 G7 将研究真实框架怎样处理冲突。

<a id="e4-3"></a>

## E4.3 发布依赖图

先修　[E4.2 模块转换](#e4-2)　·　[D4.4 运行中扩图](../04-techniques/04-esm-linker.md#d4-4)

按源码入口第一次打开 A 的顺序手算。每个 URL 先放一个记录到 graph，之后才读依赖。

```text
app     → store → label → store（已登记，尚无 Blob，先记为 T）
                  label 内容引用 T，先生成地址 L
          store 内容引用 L，生成地址 S，登记 T → S
app     → widgets 生成地址 W
app     ⇢ notes 引用已发布的 S，生成地址 N
app 内容引用 S、W、N，生成地址 M
向当前文档提交 T → S，随后 import(M)
```

只有访问到正在构造的祖先时才需临时说明符。子文件先拿到一个能写进文本的名字，等父文件有了最终 Blob 地址，再通过 import map 把名字指回去。B 的 graph、临时名字和 Blob 都重新分配。这个实现按深度优先逐个走，概念简单却牺牲并行度，真正并发的实现需要区分“该节点已发现”和“整棵子树已完成”。

注意虚线。为了缩小例子，这里提前抓取了字面量动态依赖并分配地址。真正执行 `import('./notes.mjs')` 时才让浏览器求值批注模块。因此这里懒的是求值，网络字节已被准备。Classic 采用 inlineDynamicImports，构建器还可能把批注顶层初始化提早。对比要看运行记录，不要把同样的按钮当成相同的加载时机。

import map 一旦合并，删除 script 节点不能注销映射。清理会撤销我们持有的 Blob URL、删除窗口登记，浏览器已加载的模块记录仍可能存在。不断换新名字也有长期成本。

<a id="e4-4"></a>

## E4.4 交付生命周期

先修　[E4.3 发布依赖图](#e4-3)

Classic 从约定变量取 Reader，ESM 从命名空间取 create。两者都返回含 create 的对象。传入本次上下文后必须能取得 mount 和 unmount。工厂输出错误立即进入 E2 的失败清理。

不要在模块改写失败时悄悄运行原始脚本。那样开发者只看到页面亮了，实际运行环境和访问范围却已经改变。本书的失败样例包括非法导入、缺失 create、同名绑定和不支持多次映射。对同一份生产包，先看构建器有没有消除原始循环再决定它是否需要映射。

### 本章验收

打开三个入口各做一遍。A 翻页后 H/A/B 为 90、8、42。两栏分别打开批注，读取自己的 8 和 42。A 第二次打开批注，检查 `[data-action=text]` 上的 data-evaluations 仍为 1。最后换成重复注入 window 的故障模块，确认报告显式错误。能分别解释下载、求值和读取次数，这次实验才算完成。

---

[← E3 把独立页面接进内核](03-entry-loader.md)　·　[七篇目录](../README.md)　·　[E5 让真实页面能同时承载两份应用 →](05-dom-and-css.md)
