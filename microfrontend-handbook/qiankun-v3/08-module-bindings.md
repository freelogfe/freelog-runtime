# 08 ESM 里的裸名字究竟来自哪里

[qiankun 目录](README.md) · [先做双播放器实验](04-esm.md) · [窗口代理](07-compartment-membrane.md) · [下一篇 · 模块图](09-module-graph.md)

下面这三次成员写入都经过同一张全局代理。随后在同一个 ES 模块内读取，为什么有的名字还是旧值，有的变了，还有一个根本找不到？

```js
// 宿主的配置
const sandbox = { globals: { reader50: 'old' } }
```

```js
// 子应用 ESM 的 mount 内
window.reader50 = 'new'
window.__FLAG50__ = 'new'
window.late50 = 'new'
```

| 读取位置 | q-binding 实际得到 | 原因 |
| --- | --- | --- |
| `reader50` / `window.reader50` | old / new | 显式配置的名字进入普通解构，绑定在模块求值时取得 |
| `__FLAG50__` / `window.__FLAG50__` | new / new | 命中框架专门维护的双下划线绑定 |
| `typeof late50` / `window.late50` | undefined / new | 实验宿主没有此名，模块也没有生成该局部绑定 |

读一个未声明的名字可能直接抛错。实验对未知裸名使用 typeof 守卫，JSON 用 null 表示此处未取到值。表里没有把字符串 undefined 和实际的 undefined 混作同一个值。

## 1. 为什么全局代理单独不够

原生模块有自己的模块环境记录，import、export 和严格语义由浏览器处理。经典脚本可以在外侧加 with，ESM 的语法不允许这么做。qiankun 保留模块结构，给**每一份模块源码**生成可引用实例的头部，浏览器在模块内部先找到注入的局部绑定。规范背景见 [ECMAScript 模块记录与求值](https://tc39.es/ecma262/multipage/ecmascript-language-scripts-and-modules.html#sec-module-semantics)。

以本例为输入，[assembleModuleRewrite](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L309) 的结果可简化成下面的形式。下列标识是为了讲解换用的名字，生成器实际使用 `__qk_view` 等内部名称。

```js
import { view, track } from '实例运行时模块'
const { window, reader50 } = view
let { __FLAG50__ } = view
track(() => { __FLAG50__ = view.__FLAG50__ })

// 从这里开始，原业务代码使用上面建立的绑定
```

这里有两种截然不同的 const。`reader50` 取得字符串值，后续给视图写入新字符串不会改它。`window` 取得代理引用，虽然这个局部引用不再赋值，每次访问其属性仍触发代理。若 reader50 本身指向一个对象，替换整个对象和修改原对象的字段，观察结果也可能不同。

## 2. 编译器怎样判断需要注入哪些名字

沿文件逐层缩小范围。

1. [esm-globals.ts](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/esm-globals.ts#L16) 从浏览器常用名字和窗口别名出发，排除 innerWidth、scrollY、devicePixelRatio、name 等不宜一次性取值的键。此类裸读可能回到真实全局，和读取代理成员的路径不同。
2. [Compartment 构造器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L112) 将显式配置的 globals 键并入候选基础集合。只有出现在源码中的候选才有机会生成局部绑定。
3. [identifier-scan.ts](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/identifier-scan.ts#L23) 扫描原文中符合形态的标识符并去重，另外识别满足条件的双下划线标志。它允许注释或字符串产生多余候选，不做完整的词法作用域分析。
4. [compileModuleBody](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L97) 使用模块词法分析结果定位导入、再导出、动态 import、import.meta，处理导入绑定和已声明标志，组织待链接的修改范围。识别 import 语法与上一步普通名字扫描承担不同任务。
5. [生成头部](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L327) 时先扣除冲突名，再为普通候选生成 const、可刷新标志生成 let 和追踪逻辑。需要时加入原始模块地址与解析辅助函数。

**故意改变一个配置。** 在 globals 中再加 `__FLAG50__: 'old'`。名字仍长得像标志，但 [分类判断](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L197)先处理基础集合。实验 q-config 得到以下结果。

| 阶段 | 只配置 reader50，裸标志 / 成员 | 额外预置标志，裸标志 / 成员 |
| --- | --- | --- |
| 模块首次读取 | 未取得 / 未取得 | old / old |
| 成员写 new 后 | new / new | old / new |
| 删除该成员后 | 未取得 / 未取得 | old / 未取得 |

因此“补一个 globals 默认值”可能连绑定方式都改变。排查 Vue 一类工具链的特性标志时，先看最终产物中是否还有运行时读取，是否已被编译常量替换，是否是本地声明，再检查注入配置。

## 3. 自动刷新怎样发生

```mermaid
sequenceDiagram
  participant E as 业务模块
  participant P as 全局代理
  participant M as Membrane
  participant G as ESM 引擎
  E->>G: 模块求值时登记刷新函数
  G->>M: 订阅全局修改
  E->>P: 成员赋值或删除
  P->>M: 更新目标并发出属性名
  M->>G: 同步通知
  G->>E: 对符合条件的标志重读视图并更新局部绑定
```

[trackLiveBinding](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L722) 将刷新函数收进集合，并通过 Compartment 的订阅连接到 [Membrane.notifyModification](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L126)。命中可刷新的键后遍历刷新函数。它没有为每个普通局部变量建立自动更新机制。绕开这条通知链的业务局部赋值也没有理由同步其他模块。

与此对比，若 store 模块 `export let count = 0`，其他模块 `import { count }`，导入者读取的是标准模块的实时绑定。它由浏览器模块记录维系。`const saved = count` 则再次取值。下一篇用一张菱形图把这三种“更新”分开。

## 4. 到底如何处理同名声明

假设 render 模块里恰好有一个叫 document 的局部变量。生成 `const { document } = view` 会与源文件中的 `const document = 'local'` 冲突。只做字符串替换更危险，字符串内容、对象键与局部声明可能全被改错。

在 q-probe 中，实验直接使用 StandardSandbox，并通过 moduleHost 的 URL 创建与撤销钩子记录引擎实际交给浏览器的文本。保留相同的 Blob 和原生 import 方式。

```js
const document = 'local'
mark50('executed')
export const result = [document, window.reader50, typeof window]
```

| 实际创建顺序 | 缩写后的解构名单 | 发生什么 |
| --- | --- | --- |
| 第一次探测 | document、mark50、window、reader50 | document 发生重复声明 |
| 第二次探测 | mark50、window、reader50 | 去掉冲突名，探测用依赖阻止业务执行 |
| 正式发布 | mark50、window、reader50 | 业务标记只出现一次，得到 local、proxy、object |

[mayCollide 和 probeModule](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1040) 只对需要确认的候选构造探测模块。在开头增加专用的不可解析依赖，借助浏览器先解析再链接的顺序识别重复声明。若错误可识别且名字确实来自注入候选，就加入该模块排除表并重组。探测 URL 在 finally 释放。本次记录中，正式结果可用时另有两个仍有效的 URL，dispose 后实验追踪集合为 0。

这里有三个限制。错误识别依赖引擎能解析的诊断形式，探测可能产生额外编译工作，成功消除局部重名不能证明任意 JavaScript 转换都保持原始语义。这个探测与循环图需要的 import map 能力探测也不同。

## 5. 用这个模型解释上一轮的计时器

```js
export async function mount() {
  const a = window.setInterval(tick, 20)
  const b = setInterval(tick, 20)
}
```

假设该模块在挂载补丁安装前求值，且裸 setInterval 命中了普通候选。window 保存 P，调用 a 时再读取成员，拿到当前的登记函数。b 对应的裸函数却在模块求值时已经解构出来。两行碰巧写在同一个 mount 里，取值时间仍然不同。上一轮的[显式清理对照](../framework-comparison/03-browser-lab.md)中，保存原始 ID 并对称释放后残留停止。

要在框架里改进，可以验证两种策略。第一种在求值前提供身份稳定的转发函数，并显式区分登记属于启动、挂载或已退役的哪一阶段。第二种把特定 API 的取得延迟到调用处。前者要处理旧闭包和复挂，后者要保留解构、this 与函数身份，不能直接用正则替换所有调用。这里给出验收思路，没有修改实现。

[继续 · 从两个静态入口走到循环模块与销毁](09-module-graph.md)
