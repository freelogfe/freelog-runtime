# G7 一个 Vite 文件如何变成可执行的沙盒模块

[七篇目录](../README.md)　/　G 篇　qiankun 3.1.0 源码验证与维护　/　4 节

给引擎一份 Vite 可以直接交给浏览器的 JS 模块。故意让导入别名叫 document，局部变量叫 location，再放入一个真正需要代理的 window。若把三个词全解构进模块，前两个都会导致重复声明。若只改 window，开关和批注模块又会失去本栏环境。本章按本地 3.1.0 重写器实际输出核对六份中间结果。未写全的源码路径均在 `packages/shared/src/esm-sandbox/`。

<a id="g7-1"></a>

## G7.1 语法扫描

先修　[G6.1 对象创建](06-classic-sandbox.md#g6-1)　·　[F5.2 名字策略](../06-qiankun/05-esm.md#f5-2)

**第一份，原文。** 取 URL `https://book.test/r/m.js`，不额外注入 page。以下七行用 LF 换行，第一行前无空白。

```js
import { read as document } from './s.js'
export { next } from './s.js'
const location = 'left'
window.runs = (window.runs || 0) + 1
export const read = () => [document(), location, page, __NOTES__]
export const lazy = () => import('./p.js')
export const here = import.meta.url
```

**第二份，坐标。** `lexer.ts` 第 6–15 行使用 es-module-lexer 的纯 JS 入口。`rewrite.ts` 第 97–118 行先分离末尾 sourceMappingURL，再取得 imports。用从零开始、含起点而不含终点的区间读取本例结果。

| 语法 | [ss,se) | [s,e) | d | 编辑哪段 |
| --- | --- | --- | --- | --- |
| 静态导入 | [0,41) | [34,40) | -1 | 两个引号之间的 ./s.js |
| 转导出 | [42,71) | [64,70) | -1 | 同一个说明符的第二次出现 |
| 动态导入 | [225,241) | [232,240) | 231 | 整个调用，231 是左括号位置，参数保留引号 |
| import.meta | [262,273) | [262,273) | -2 | 只换 import.meta，保留后面的 .url |

判读方法是把原文存为字符串 source，手算 `source.slice(34, 40)` 和 `source.slice(232, 240)`。前者没有引号，后者有。若对两种导入都只替换 s 到 e，动态导入会丢掉表达式本身的语法，还会继续从 Blob 地址解析相对路径。

**第三份，候选。** `identifier-scan.ts` 第 23–79 行用词形匹配找到 `[document, location, window, __NOTES__]`，顺序按首次出现。它并未给每个词建立作用域。`obj.location` 的属性名，甚至注释中的 window，也可能成为候选。不要把这张表读成“本模块有哪些自由变量”。

`import-bindings.ts` 第 14–76 行对真正的 import 语句另做一次处理，跳过注释，区分默认导入、星号和花括号，`read as document` 留下最后那个本地名 document。转导出不引入本地 next。于是 `rewrite.ts` 第 183–207 行得到两组结果。

```text
candidateDestructured = [location, window]
candidateLiveBindings = [__NOTES__]
```

基础集合来自 `packages/sandbox/src/core/esm-globals.ts` 第 16–49 行，去掉了 innerWidth 等会变化的属性。Compartment 把显式注入键也加入基础集合。普通 page 没有入选。双下划线形式另有排除规则，内部前缀和部分原型访问器被剔除。若名字已在基础集合，优先归入常量组。

<a id="g7-2"></a>

## G7.2 编辑模型

先修　[G7.1 语法扫描](#g7-1)

静态依赖为什么先留空？此时还不知道子模块最后分到的 Blob 地址，甚至不知道它会不会指回当前模块。`rewrite.ts` 第 112–180、209–303 行把编辑分成三类。

1. 普通静态导入、转导出。deps 用集合，只剩一个 S。depRefs 记录位置，必须是 `[S, S]`。bodyParts 有三段，第一段到第一个左引号为止，第二段从第一个右引号到第二个左引号，第三段是余文。将三段与两个地址交错拼接，才能把两处都连对。
2. 固定文字替换。import.meta 换成本地对象名。`import data from './x.json' with { type: 'json' }` 会保留属性，说明符先写成合成名并进入 typedDeps，后面映射回原地址。带对象选项的动态导入在这个分支外保留原生调用，若仍用相对地址，可能无法相对 Blob 解析。
3. 普通动态导入。把整个调用作为父区间，内部还可能有别的编辑。按起点升序、同起点终点降序排序，用栈建立包含关系。前一项完全结束就出栈，子项只覆盖一部分父区间却越过末端会报 module-rewrite-invalid。

手算一条嵌套表达式。设 D 是生成的动态导入函数，U 是原始 m.js 的地址。

```text
import((await import('./choice.js')).file)
先处理子区间               D('./choice.js', U)
放回父调用的参数          (await D('./choice.js', U)).file
再处理父区间         D((await D('./choice.js', U)).file, U)
```

这里两次调用都出现在 m.js 中，所以都带 U。若先把父调用整段换掉，子调用很容易被原样复制过去，运行时将从错误的基址加载 choice。

<a id="g7-3"></a>

## G7.3 冲突探测

先修　[G7.2 编辑模型](#g7-2)

**第四份，排除表。** `engine.ts` 第 887–945 行保存原文和编译结构，普通源码的 code 暂为空。mayCollide 在第 1040–1045 行调用 `identifier-scan.ts` 第 150 行起的快速检查。本例 location 可能与顶部声明冲突，进入探测。

第 1033–1087 行的做法值得逐步看。框架想借浏览器的解析器发现错误，却不能为了试验执行一遍 `window.runs++`。

1. 在待测文本之前加一条无法解析的合成模块导入，并将运行时指向探测名。生成临时 Blob，用原生 import 尝试加载。
2. 解析这份文本时，原有 `const location` 与新解构中的 location 冲突。重复声明在加载依赖之前就能发现。第 128–142 行从几种引擎错误文案里提取名字，确认在本次注入集合中，才加入 `excludedNames[cacheKey] = {location}`。
3. 第 1089–1110 行利用编译结构重组，保留业务声明。第二次解析通过，但缺失的探测依赖阻止链接完成，正文没有机会执行。遇到无法识别的错误会停止重试，正式加载依然可能报错，探测成功标记不等于程序无误。
4. 每轮 finally 撤销临时地址。若两张图同时走到这个模块，它们等待同一个 probePromise，直到冲突排除和重建一起完成。一方不能抢先发布旧文本。

还有反方向的误差。若模块只有某个嵌套函数内部声明 `const __NOTES__`，同时模块顶层也要读外部同名开关，粗略的已声明名字扫描可能把它从整个模块的候选中剔除。没有注入就没有重名错误，后续重试无法恢复漏掉的绑定。

<a id="g7-4"></a>

## G7.4 拼装运行时

先修　[G7.3 冲突探测](#g7-3)

**第五份，头部。** `rewrite.ts` 第 309–349 行在排除 location 后实际插入五行。这里将运行时地址缩写为 blob:aR，将热更新占位对象缩写为 HOT，U 表示原始 URL 字面量。

```js
import { __qk_view, __qk_resolve, __qk_dynamic_import, __qk_track } from "blob:aR";
const { window } = __qk_view;
let { __NOTES__ } = __qk_view;
__qk_track(() => ({ __NOTES__ } = __qk_view));
const __qk_import_meta = { url: U, resolve: s => __qk_resolve(s, U), hot: HOT, env: {} };
```

沿着 aR 往回找。`instance-registry.ts` 第 29–62 行在原生全局对象上安装查询函数，随机 token 对应实例。`engine.ts` 第 380–399、677–690 行生成的运行时模块先拿实例，再导出视图和方法，还把凭据类型封在动态导入函数里。window 固定为该代理引用。第 722–745 行订阅代理修改，当符合规则的双下划线键被修改时，遍历本实例登记的刷新函数，重新解构各自的 let。只给模块内的裸名赋值不会反向更新视图。

**第六份，正文。** 假设 S 已发布为 aS，第 351–377 行按 depRefs 拼出以下结果。

```js
import { read as document } from 'blob:aS'
export { next } from 'blob:aS'
const location = 'left'
window.runs = (window.runs || 0) + 1
export const read = () => [document(), location, page, __NOTES__]
export const lazy = () => __qk_dynamic_import('./p.js', __qk_import_meta.url)
export const here = __qk_import_meta.url
//# sourceURL=https://book.test/r/m.js
```

调试时原文第 4 行移到第 9 行。`source-map.ts` 第 96–132、139–169 行识别尾部指令，把有效内联映射的 sources 绝对化，并给 mappings 前置五个行分隔符。外部 map 注释会被移除。行偏移能修正新增头部，无法凭空还原每处替换后的列跨度。

如果输入是预编译 ModuleSource，`precompile.ts` 第 29–48、61–86、98–133 行先使用实例无关的占位前缀，接入时只重定位静态说明符，再换成实际运行时、依赖地址或映射名。同样的前缀出现在普通字符串中不会被误改。预编译仍保留原文，以便遇到重名时重建。

### 本章验收

在 F5 的 files 中把 m.js 换成本章原文，末尾追加 `window.inspect = read` 和原来的三个生命周期导出。创建 A 后执行 `A.v.__NOTES__ = true`，再执行 `console.log(A.v.runs, ...A.v.inspect())`，不要继续运行原来的 next 测试。Chrome 159 实测 `1 7 left 90 true`。1 表示探测未多跑业务正文，7 来自别名导入的 read，left 来自被保留的局部声明，90 是未注入的宿主裸名，true 来自刷新后的开关。

<details>
<summary>本章源码定位 · 展开文件范围</summary>

保留改写前后的文本、标识符表、预编译与映射。声明文件只用来核对输入。

- `packages/sandbox/src/core/esm-globals.ts`
- `packages/shared/src/esm-sandbox/es-module-lexer-js.d.ts`
- `packages/shared/src/esm-sandbox/identifier-scan.ts`
- `packages/shared/src/esm-sandbox/import-bindings.ts`
- `packages/shared/src/esm-sandbox/index.ts`
- `packages/shared/src/esm-sandbox/instance-registry.ts`
- `packages/shared/src/esm-sandbox/lexer.ts`
- `packages/shared/src/esm-sandbox/precompile.ts`
- `packages/shared/src/esm-sandbox/rewrite.ts`
- `packages/shared/src/esm-sandbox/source-map.ts`
- `packages/shared/src/esm-sandbox/types.ts`

</details>

---

[← G6 一次 window 写入经过了哪些真实对象](06-classic-sandbox.md)　·　[七篇目录](../README.md)　·　[G8 从模块任务到浏览器原生求值 →](08-esm-publish.md)
