# 09 从一张菱形图推导 ESM 加载、循环依赖和回收

[qiankun 目录](README.md) · [上一篇 · 名字改写](08-module-bindings.md) · [实验记录](../framework-comparison/05-js-lab.md)

想象一个阅读器。目录和工具栏都从 store 读取页码。首次打开目录显示 0，点一次下一页后工具栏应显示 1。标注面板按需导入同一 store，也必须读到 1。若第二个阅读器同时打开，它应该从自己的初始状态开始。

把需求变成可测的三个断言。

1. 同一实例、同一模块身份的静态和动态使用者看到相同命名空间与状态。
2. 共享网络响应不会强制两个实例共享可变模块状态。
3. 加载、链接、执行、复挂与终止分别有观测点，不能用一次 Network 记录替代。

## 1. 先用真实模块举例

```mermaid
flowchart TD
  E["entry.js"] --> L["left.js 目录"]
  E --> R["right.js 工具栏"]
  L --> S["store.js"]
  R --> S
  E -. "运行时两次 import" .-> S
  E -. "首次并发请求" .-> M["memo.js"]
  E -. "改变 URL" .-> V["store.js?v=2"]
```

```js
// store.js
export let count = 0
export function inc() { return ++count }
export const url = import.meta.url

// left.js
import * as shared from './store.js'
export { shared }
export const read = () => shared.count

// right.js
import { count, inc } from './store.js'
export { inc }
export const read = () => count
```

三个注释段是三个独立文件。入口静态导入 left 和 right，挂载时再运行以下逻辑。

```js
// entry.js
import * as left from './left.js'
import * as right from './right.js'

export async function mount() {
  const [a, b] = await Promise.all([import('./store.js'), import('./store.js')])
  const saved = a.count
  right.inc()
  const output = [left.read(), right.read(), a.count, saved]
  console.log(a === b, a === left.shared, output)
}
```

首次 output 是 `[1, 1, 1, 0]`。左边每次从命名空间读属性，右边是原生导入绑定，a 指向同一模块，最后的 saved 只在赋值时取了一次数字。两次动态导入的 Promise 可以不同，实验比较的是 await 后的命名空间。详见 [MDN 对模块命名空间身份的说明](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/import)。

## 2. 把一次 import 拆成六个动作

| 动作 | 定位 | 输入变成什么 |
| --- | --- | --- |
| 解析 | [defaultResolveHook](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L628) | 引用字符串加引用者 URL → 规范标识 |
| 合并工作 | [ensureModule](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L820) | 模块键 → 正在创建或已完成的 Promise |
| 创建记录 | [getModuleDescriptor](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L785) 与 [createModule](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L842) | 描述符 → 源码、重定向目标或命名空间桥接模块 |
| 收集依赖 | [createSourceModule](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L921) 与 [collectGraph](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1020) | 各节点及其静态边 → 可遍历的模块图 |
| 发布 | [probeModules](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1033) 与 [publishGraph](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1164) | 排除名称冲突，确定链接顺序，生成模块 URL，按需登记映射 |
| 求值 | [executeModule](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1237) | 交给浏览器 importer，得到命名空间。已有命名空间的描述符有直接返回分支 |

**解析的细节。** 默认先检查应用 import map 的精确键与最长匹配前缀，再检查显式 modules，URL 形式按 referrer 归一化。无法解析的裸包名进入 module-unresolved。应用提供的 [import map 处理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L402) 对 scopes 有限制，不能假设具备浏览器原生 import map 的全部语义。

**为什么不会因为菱形图重复求值？** left 发现 store 时，新建模块任务并保存 Promise。right 再到达同一键，拿到已有任务。创建源码记录时提前发起子依赖工作，不在该位置递归等待整张子图。收图时先把自己放入 Map，再递归处理尚未访问的依赖，并且把每条边绑定到具体子记录。即使 A 指向 B、B 又指回 A，也能结束收集。

**为什么普通动态 import 没有提前下载 memo？** [改写器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L155) 将普通动态导入留成运行时调用，传回原模块地址。执行到这一步才解析新图。两次并发 import memo 的冷加载复用了命名空间。实验中 `import.meta.resolve('./memo.js')` 与 memo 自报的源地址一致，均是原站点下的 HTTP 地址。Blob URL 用来执行，不能直接当原站点的相对地址基准。

## 3. 需要记住四种不同的键

| 持有者 | 本版识别方式 | 同一 URL 为什么仍可能不同 |
| --- | --- | --- |
| loadApp 的源码响应池 | [规范请求 URL 和 credentials 模式](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/fetch-utils/makeFetchCacheable.ts#L10) | 请求策略不同，或者原持有者已释放缓存项 |
| 模块描述符表 | 默认网络路径含凭据上下文，显式描述符与自定义导入钩子按完整标识复用 | 描述符相同仍可能参与不同加载上下文 |
| 每个 EsmSandboxEngine 的模块任务 | [credentialsKey 与 fullSpecifier](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L662) 组成的键，表本身属于各实例 | 同一代内改变查询参数或凭据模式，或改用另一台引擎 |
| 浏览器[模块映射表](https://html.spec.whatwg.org/multipage/webappapis.html#module-map) | 环境中的已解析 URL 与模块类型 | 同一业务源码可被发布为不同实例的 Blob URL |

别把应用名、入口 URL、凭据模式和账号身份画成同一个键。尤其 `credentials: 'include'` 只说明如何携带凭据，无法回答当前是谁、何时授权或许可证是否已失效。

### 实验 q-modules　拆掉外层缓存再看一次

直接构造两个 StandardSandbox。自定义 moduleHost.fetch 只登记请求、检查状态并调用浏览器 fetch，不加 loadApp 的共享缓存和重试。模块 meter 顶层只记录一次求值并导出一个对象。

| 在同一页面依次操作 | 累计请求器调用 | 累计求值 | 关键观测 |
| --- | ---: | ---: | --- |
| A.preloadModule，等待响应 | 1 | 0 | 先预取源码 |
| await A.load | 1 | 0 | 准备静态图，没有运行 meter 正文 |
| await 两次并发 A.import | 1 | 1 | 两份 namespace 严格相等 |
| A.evaluateModuleScript 指定 same-origin | 1 | 1 | 与前面同一命名空间 |
| A.evaluateModuleScript 改成 include | 2 | 2 | 同 URL，命名空间已不同 |
| B.import 原 URL | 3 | 3 | B 的 namespace、导出对象均与 A 不同 |

[preloadModule](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L498) 有前置条件，例如已配置自定义 importHook 时会提前返回。`load` 仍可能运行解析或能力探测工作。表里计数只统计业务模块正文。上一轮[同名并行实验](../framework-comparison/03-browser-lab.md)经完整框架只请求一次源码，却分别求值两次，正好说明外层缓存与实例模块表的分工。

## 4. 为什么有环时会多一张映射表

Blob URL 由具体代码创建。若先创建 A 的 URL，A 的代码又需要 B 的 URL，B 同样需要 A，这构成一个链接顺序问题。

```js
// a.js
import { b } from './b.js'
export const a = 'A'
export function run() { return a + b() }

// b.js
import { a } from './a.js'
export function b() { return 'B' + a }
```

[强连通分量算法](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L228) 把可以互相到达的一组模块归为一组。发布阶段只分析尚无 moduleUrl 的节点。下面以先为 B 出正文为例，方向可随遍历顺序变化。

1. B 要引用 A，A 还没有 URL。先在 B 的正文里放实例专属的合成标识并记下待填的边，创建 B 的 Blob URL。
2. A 的依赖 B 已有 URL，可以把它直接写进 A，创建 A 的 Blob URL。
3. [补全回边](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1120)，登记合成标识 → A 的 Blob URL。浏览器现在可以把两个模块链接起来。
4. 在正式求值后调用 run。此时 a 已初始化，b 可以读取它，输出 ABA。

无环普通 JS 图按依赖顺序直接写 URL。本轮 q-graph 的文档中没有生成 importmap 元素。q-cycle 的页面上观察到一个映射元素，含一条 imports 记录。这个数量只适用于本次两节点图。

这里还要区分三个相似概念。

- **合法模块依赖环。** 可以建立图，不保证所有初始化顺序都合法。
- **描述符重定向环。** 一条别名链不断指回自己，始终没有模块正文。[ensureModule](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L820) 用 redirectTrail 报 module-redirect-cycle，不能靠补回边解决。
- **映射能力探测。** 需要映射的图才调用 [assertEsmSupport](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/capability.ts#L8)，临时 iframe 用来探测文档能力。它没有承载日常子应用。静态带类型导入也可触发映射，[该分支](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L988)保留浏览器原生地址加载，不能把普通 JS 图的实例和凭据策略外推过去。

## 5. 为什么链接成功后还会出现 ReferenceError

将上例的 B 改成模块顶层 `export const b = 'B' + a`，A 的 run 读取 b。现在 A 求值前要先运行 B，B 一上来就读取 A 尚未初始化的 const。绑定已经建立，但值尚未初始化，进入[暂时性死区](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Errors/Cant_access_lexical_declaration_before_init)。

| 案例 | 框架生成的映射条目 | 业务结果 |
| --- | ---: | --- |
| q-cycle，延后读取 | 1 | ABA |
| q-tdz，顶层读取 | 1 | ReferenceError |

两组都建立了映射，只有读取时机不同。遇到这类错误应先检查顶层副作用与依赖方向，考虑提取无环的状态模块，或把依赖读取放到初始化完成之后。继续增加 import map 不能初始化尚未赋值的绑定。

## 6. 失败、复挂与终止

**一次 503 会影响下次 import 吗？** q-fail 同样用直接沙盒，自定义请求器对非成功响应抛错。服务端只让第一次原路径请求失败。相同实例连续两次导入原路径，都得到 status 503，服务端只收到一次原路径请求。改为新查询参数后成功，另一台新沙盒重试原路径也成功。`modulePromises` 会保存任务，`catch(noop)` 仅观察拒绝，没有删除失败任务。完整 loadApp 外层还有重试和冷却，不能把本例的请求数直接当作应用级保证。

**重新挂载会重置页码吗？** q-graph 经过完整 loadMicroApp。依次首次挂载、普通卸载复挂、完整终止后重开，两个模块读取的初值依次为 0、1、0。`store.js?v=2` 与原 URL 的命名空间不同，拥有自己的初始值。只重建 UI 根不会重置模块顶层状态。

**dispose 能收回什么？** [engine.dispose](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L575) 取消引擎任务、断开追踪、清理模块表和预取表、撤销所持有的 URL、释放自建映射记录和[实例登记](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/instance-registry.ts#L53)。[映射登记册](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/import-map-registry.ts#L18)移除元素与本地记录，不代表浏览器已经忘记解析过的所有映射。本次终止后再让 A.import，得到 compartment-disposed。外部仍握着的纯函数 `m.read()` 却能取回原来的 token。两者都符合对象引用语义。

## 7. 可独立复盘的检查顺序

遇到分块重复、状态串用或换版后白屏，依次记下原始引用字符串、referrer、解析出的完整标识、引擎实例、credentials 模式、实际请求次数、正文求值次数、命名空间身份和最后一次持有者。先找出哪一级键变了，再决定是否需要回收缓存、调整依赖边或重新创建实例。

[回到 qiankun](README.md) · [与两套 MicroApp 沙盒逐项比较](../framework-comparison/04-js-semantics.md) · [转到 DOM 原理](05-dom-css.md) · [深入 document 与动态节点](10-dom-ownership.md)
