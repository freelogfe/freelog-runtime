# G8 从模块任务到浏览器原生求值

[七篇目录](../README.md)　/　G 篇　qiankun 3.1.0 源码验证与维护　/　4 节

左、右两栏同时使用同一份 Vue 阅读器。宿主的 fetch 日志中只看到一次状态模块请求，两个按钮却分别显示 8 和 42。要知道这有没有问题，需要顺着三套记录查下去，哪一次复用了响应，哪一次拿到了同一个模块任务，哪一次让浏览器看到了同一个执行地址。

以下 `engine.ts` 等短路径均在本地 qiankun 3.1.0 的 `packages/shared/src/esm-sandbox/` 中。先用 G7 的三个文件理解对象，再回到真实构建结果。

<a id="g8-1"></a>

## G8.1 解析和建表

先修　[G7.4 拼装运行时](07-esm-rewrite.md#g7-4)　·　[F5.5 释放与边界](../06-qiankun/05-esm.md#f5-5)

`packages/shared/src/assets-transpilers/module.ts` 第 68–136 行把外链模块节点的 URL、基准、凭据和 entry 标记交给引擎。普通文档脚本走 registerDocumentModule，动态插入的模块节点走 evaluateModuleScript。后者可以独立执行，不必追加到已结束的文档队列。

阅读 `engine.ts` 第 428–441、1245–1270 行，注意先调用 createModuleTaskPromise，再把 Promise 连同入口标记压进队列。登记时已经能开始准备资源，排队的是随后等待和执行的次序。对于内联脚本，用带递增序号的片段构造记录键，解析相对依赖时仍使用文档基址。

跟踪 `https://book.test/r/m.js` 中的 `./s.js`。

1. 第 402–425、628–643、757–783 行。默认解析先查应用自己的 import map，精确条目优先，其次是最长目录前缀，scopes 暂被忽略。显式 modules 中的规范键也能保留。其余 URL 型名字按原引用者解析，得到 `https://book.test/r/s.js`。无映射的裸包名会报 module-unresolved。第 697–719 行还会拒绝应用传入或解析器返回的内部保留前缀。
2. 第 662–695、785–818 行。descriptor 描述从哪里得到模块，可能是源码、命名空间或跳转目标。显式描述符和自定义导入钩子按规范名复用描述符任务。默认网络分支把凭据也纳入键。注入钩子若返回现成共享对象，框架不会凭空克隆对象内部的状态。
3. 第 820–881 行。ensureModule 查的是另一张表 modulePromises。这个表在每个实例内部，键是凭据与规范地址的 JSON 数组。A 内部的两个默认导入都能命中 `["same-origin","https://book.test/r/s.js"]`。换成 use-credentials，首项变为 include，还会使用另外的运行时模块。B 即使键的文字完全一样，表也是另一张。
4. 第 921–945 行。拿到源码和静态依赖后即可返回 Module 记录。它留有空的 resolvedDeps、未分配的 moduleUrl 和待处理的类型映射。它会提前启动子任务，但不在这里等整棵子树。

最后一步能避免静态环互等。S 和 N 各有正文，先各自建记录，再连接 S→N 和 N→S 即可。若描述符却是“要 S 请找 N，要 N 请找 S”，就没有真正的模块。按一条跳转链 S、N、S 顺序进入第 825–830 行，第三次会在查任务表之前命中 redirectTrail，抛 module-redirect-cycle。

<a id="g8-2"></a>

## G8.2 收集和发布

先修　[G8.1 解析和建表](#g8-1)

准备阶段在第 1227–1235 行明确分成三次等待。

```text
collectGraph   填上每条边指向的 Module 对象
probeModules   等本图涉及的所有重名探测与修复完成
publishGraph   给未发布的记录分配执行地址，必要时追加映射
```

第 1020–1037 行先把当前节点放进 acc，再并发访问子节点。若 N 遇到已经登记的 S，仍会执行 `resolvedDeps.set`，只跳过继续递归。**停止向下递归和删掉回边会产生不同的模块图。** 第 1164–1190 行筛掉已发布节点，用第 228–275 行的 Tarjan 算法在剩余节点间分组。

把开发态文件记成入口 E、主模块 M、状态 S 和格式化 N。先忽略无环的 Vue 和开发客户端。E→M→S→N→S。按该顺序访问，index 为 0、1、2、3。N 遇到栈中的 S，把 low 降到 2，自己暂不弹出。S 回来时 low 仍为 2，依次弹出 N、S。最后 M、E 分别独立出栈。得到 `[N,S] [M] [E]`。

第 1120–1162、1192–1208 行按这个顺序发布。设 kA 为左栏的合成前缀，aN 等为简写的 Blob 地址。

| 正在生成 | 子记录当前有地址吗 | 写入正文和登记表 |
| --- | --- | --- |
| N | S 还没有 | N 引用 kA/S，pendingCycleMappings 记下 kA/S 对应 S，随后生成 aN |
| S | N 有 aN | S 直连 aN，生成 aS。组结束时补上 kA/S → aS |
| M | S 有 aS | M 直连 aS，生成 aM |
| E | M 有 aM | E 直连 aM，生成 aE |

没有 N 时，S 先得到 aS，所有边都能直接连接。实际决定是否需要探测的是未发布图中有没有多节点环、自环，或待处理的静态类型映射。若要等待能力探测，返回后必须再分析一次。等待期间另一个并发任务可能已经发布共享子图，重复分配地址会破坏后续命名空间身份。

第 988–999 行有个重要分支。静态类型模块的合成名直接映射到原 URL。浏览器自行请求，既没有这套 JS 执行身份隔离，也不保证继承这里的图凭据。

<a id="g8-3"></a>

## G8.3 映射与执行

先修　[G8.2 收集和发布](#g8-2)

`capability.ts` 第 5–35、59–124 行按文档和 nonce 共享探测 Promise。在独立空白文档连续两次插入 import map，分别运行依赖新名字的模块并读取执行标记。只检查 load 事件不够，依赖解析或执行失败时，期望的标记可能根本没写。错误分两组。

- 脚本报错或步骤标记不符合预期，走 esm-unsupported。
- 探测文档不可访问、捕获到强制脚本策略阻止或等待超过 5 秒等，走 esm-capability-check-failed。此时还没有可靠结论说浏览器缺功能。

`import-map-registry.ts` 第 18–71 行按说明符去重。同名同目标增加 owners，同名不同目标记录冲突，浏览器保留先登记的映射。真正新出现的项合成一份 script。这个注册表处理 G8.2 的 kA/S，与 G8.1 用来解析应用裸包名的 appImportMap 是两张不同的表。

接下来 `engine.ts` 第 476–489、1237–1243、1284–1359 行封闭文档队列，按登记顺序等准备结果，再调用原生 `import(moduleUrl)`。现成命名空间有直接返回分支。给定三份按序登记的脚本 X、E、Z，假设只有 E 导出完整生命周期，Z 顶层还要等一秒。

| 实验 | 入口 Promise 的结果 |
| --- | --- |
| E 显式标 entry | X 后运行 E，E 成功即可返回命名空间，不必等 Z 完成 |
| 都没有标记 | 等队列处理完，从成功项找第一个被判定含生命周期的命名空间 |
| 无标记且都不符合 | 有记录的能力错误优先抛出，否则返回最后一个成功项，可能为 undefined |
| E 显式标记但求值失败 | 拒绝入口 Promise。即便继续处理 Z，也不能改写已拒绝的入口 |

分清脚本事件和入口结果。原生 import 把多种失败折叠成 Promise 拒绝。这里对执行失败用 SyntaxError 近似区分派发 error 或 load。业务主动抛出 SyntaxError 也可能落入同一分支，判断应用可用性要看入口及后续挂载结果。

<a id="g8-4"></a>

## G8.4 动态扩图与回收

先修　[G8.3 映射与执行](#g8-3)

第 1362–1389 行 dynamicImport 根据运行时带回的凭据恢复上下文，使用原始引用模块地址作为基准，再走 importFrom、prepareResolvedModule、executeModule。失败沿 Promise 传给调用者。第一次点批注只需发布此前缺失的 P，P 连接已经发布的状态模块。再点一次，原生加载器根据相同执行地址返回同一命名空间。

用两种输入核对。开发态复现保留 Vue 阅读器的 entry.js、main.js、store.js、notes.js，把 Vue 指向本地浏览器开发版，并加上 `import '/@vite/client'`，用固定响应模拟开发服务器。第 1003–1012 行和 `vite-client-stub.ts` 第 15–68 行直接提供客户端替身，保留增删样式，热更新操作为空。生产态直接使用 Vite 已生成的三份文件。对照关系如下，省略 Vue 等附加依赖。

| 输入 | 首次发布 | 点击后新增 |
| --- | --- | --- |
| 开发态模拟 | entry.js → main.js → store.js | notes.js → store.js |
| 实际生产构建 | index-BZUHvYI8.js → index-CaKhLnoB.js | notes-CZUvqV7z.js → index-CaKhLnoB.js |

生产主分块把 store 合并进来，页码 ref 导出为 p，批注模块再导入 p。静态图里没有主分块指向批注的边，那是运行中的动态调用。把两类边混在一起会误判这里存在静态环。

再分别加入一条可控的环。开发态让 store.js 静态引入 format.js，后者从 store.js 导入 page，只在函数内读 page.value。生产态在测试响应的主分块前追加 `import './format.js'`，format.js 的完整内容如下。

```js
import { p } from './index-CaKhLnoB.js'
export const fmt = () => p.value
```

这个实验保留原来的执行顺序要求，避免在 p 初始化前求值。Chrome 159 运行两个实例时，两套原始输入的 `script[data-qiankun="esm"]` 数量都是 0，加入测试环后都是 2。四组结果均为 A 页码 8、批注 8，B 页码 42、批注 42，宿主页码 90。每组自定义 fetch 对同一个 JS 地址只记录到一次请求。共享网络响应与各自的模块状态可以同时成立。

第 575–611 行 dispose 中止引擎工作、清理订阅、注销实例 token、撤销已创建的 URL、释放映射登记并清空任务表。两个实例完整释放后，上述节点数量回到 0。注册表删除了自己管理的 script，无法从浏览器文档里抹去已合并的映射，也无法强制外部放弃已保存的命名空间。

### 本章验收

生产带环变体中，A 入口直连 aM，aM 直连 aN，aN 经 kA/M 回到 aM，aP 也直连 aM。B 的四个执行地址和映射名全部更换。A 两次导入批注得到同一命名空间，A 与 B 的命名空间不同，这一点可用 F5 中的严格相等判断单独核对。若只数请求，四组实验都无法判断状态是否隔离。

<details>
<summary>本章源码定位 · 展开文件范围</summary>

核实执行图、浏览器能力、映射与开发环境。对照 G7 的输入输出。

- `packages/shared/src/esm-sandbox/capability.ts`
- `packages/shared/src/esm-sandbox/engine.ts`
- `packages/shared/src/esm-sandbox/import-map-registry.ts`
- `packages/shared/src/esm-sandbox/vite-client-stub.ts`

</details>

---

[← G7 一个 Vite 文件如何变成可执行的沙盒模块](07-esm-rewrite.md)　·　[七篇目录](../README.md)　·　[G9 节点最终属于谁，补丁什么时候退出 →](09-dom-patches.md)
