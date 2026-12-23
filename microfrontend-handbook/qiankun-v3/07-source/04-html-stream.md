# G4 流式解析如何保持节点顺序

[七篇目录](../README.md)　/　G 篇　qiankun 3.1.0 源码验证与维护　/　4 节

<a id="g4-1"></a>

## G4.1 入口管线

先修　[G3.3 装配生命周期](03-orchestration.md#g3-3)　·　[C7.4 页面时序](../03-browser/07-html-and-assets.md#c7-4)　·　[G1.5 构建端与运行时交接](01-entrypoints.md#g1-5)

把入口拆成下面四次写入。暂扣 reader.css 的响应，后面脚本都允许立即返回。目标是解释为什么网络面板能先看到 fast.js，右栏容器里却连 main 都还没有。

```text
① <he
② ad><link rel="stylesheet" href="./reader.css"></he
③ ad><main>第 42 页</main><script src="./settings.js"></script>
④ <script type="module" src="./fast.js" entry></script>
```

以下从 `packages/loader/src` 开始读。`index.ts:127-154,182-207` 的 loadEntry 可以接收入口 URL，也能接收含原地址与现成 Response 的对象。后者让重挂时的结构重放也能使用同一套写入逻辑。有正文时，先接 TextDecoderStream，再接可选的自定义字符串转换和 head 改写。字节分块可能切断“页”字，解码器负责保留尚未组成字符的字节。它不会替下一层保留半个标签。

看 `TagTransformStream.ts:14-30,59-95,113-140`。transformAvailable 在还没用过的匹配规则中寻找最早命中，替换后移除该规则。没有完整命中时，只保留能作为剩余模式开头的最长后缀。

| 写入 | 送往下层 | 留待下一块 |
| --- | --- | --- |
| ① | 空 | `<he` |
| ② | `<qiankun-head>` 与完整 link | `</he` |
| ③ | `</qiankun-head>` 与正文、脚本 | 空 |
| ④ | 原样发出 | 空 |

此后脚本文本中的同名标签不会再被替换。若注释在真正的 head 之前先出现匹配字符串，规则也可能提前消耗。流结束仍只剩半个前缀时原样发出。`parser.ts:6-22` 的 parseHTML 用 DOMParser 从完整字符串筛选外部脚本和样式表，无法体现这些中间状态，实时路径不会先靠它列一张清单再插入。

<a id="g4-2"></a>

## G4.2 临时树到真实树

先修　[G4.1 入口管线](#g4-1)

`writable-dom/index.ts:30-103` 的 writableDOM 先试验离线文档是否保留 script，必要时退到临时隐藏 iframe。这个选择为了让浏览器稳定地解析标签，不会把阅读器装进一个长期运行的窗口。临时文档先写入 body 和 template，后续字符串继续交给同一个解析器。TreeWalker 从 template.content 出发，沿临时节点往后走。

假设 CSS 已放行，第三块再从“第”与“42”之间切开。浏览器可能直接扩展同一文本节点。若每轮只调用 nextNode，原有节点的新尾巴就丢了。120-188 行的 walk 先检查上次停住的普通文本有没有增长。targetNodes 这个 WeakMap 把临时节点对应到真实副本，读到新数据就能更新同一份文字。

元素采用浅复制。遇到已连入文档的父节点，先把本轮新子节点放入对应 DocumentFragment，处理完这一批再集中插入。还没连入的父节点则能直接接收子节点。这样既能沿用解析器修正后的父子关系，也不必每收到一块就整体替换容器，擦除先前脚本保存的 DOM 引用。

内联 script 和 style 更麻烦。假设源码分成 `window.page =` 与 `42`，前一半单独执行必然出错。约 153-180 行会暂时把游标停在宿主元素上，等待流结束、出现可以确认越过文本的标签结尾，或解析器已产生后续节点。判断会排除文本自己以 `>` 结尾以及某些表格重排情形。106-118 行把完整文本接到离线宿主副本上，使转换器能同时读属性和正文，再取出处理后的文本。后续不能再把未包装的原文覆盖回去。

<a id="g4-3"></a>

## G4.3 阻塞时向前看

先修　[G4.2 临时树到真实树](#g4-2)

回到暂扣样式的实验。`writable-dom/index.ts:190-232,260-288` 先对转换前的节点做 isBlocking 判断。带 href、媒体条件匹配的 stylesheet 是本例的阻塞点。普通外部同步脚本也会阻塞，带 async、defer、nomodule 或模块类型的脚本不走该分支。另一个判断 isSyncScript 用来恢复动态脚本的 async=false，范围还包括普通 defer。是否挡住遍历与是否需要保留执行顺序是两个问题。

```text
写入 ②   主游标停在 link，临时解析器可以继续收数据
写入 ③   借用 walker 越过正文扫描至 settings，记录 scanNode，再退回 link
写入 ④   从 scanNode 继续发现 fast，生成 modulepreload，再退回 link
CSS 结束  清除阻塞，从 link 的下一个节点开始正常复制
遇 settings 再次阻塞，待事件到来继续，最后处理真正的模块节点
```

120-142、290-341 行的提前扫描可以产生脚本、样式和图片提示。脚本用原始属性值保留相对地址，再交给应用的转换器。扫描没有提前提交 main，也不保证每个提示一定转成一次新请求。本地受控实验的记录为 `fast.js 已返回 → 根仍不可见 → 放行 CSS → settings 执行 → fast 执行 → 挂载找到根`。

恢复的关键是转换前就把 load 和 error 处理器绑在同一副本上。任一事件都能解除等待，样式失败仍可继续写，但不代表界面正确。246-258 行的 assertInPlaceTransform 拒绝返回另一个元素的转换器。若随便换节点，下载成功的将是没有恢复处理器的那一个。

<a id="g4-4"></a>

## G4.4 入口收尾

先修　[G4.3 阻塞时向前看](#g4-3)

最后分别记录两个时刻。E 表示入口结果已经确定，W 表示框架不再等待这次 DOM 写入。`index.ts:49-57,156-179,224-318` 以 src 或转换留下的 data-src 判断外部脚本。普通显式入口 load 时先取沙盒最近一次写入的值，再调用刚才保存的恢复处理器。这一顺序防止下一个内联脚本抢先改变候选。普通入口下载失败可拒绝为 entry-script-failed。

普通 defer 有两次等待。转换后暂时没有 src 的节点加入前驱队列，第一项由 HTML 写完放行。另记普通 defer 脚本实际的 load 或 error，收尾还要等这些事件。`index.ts:323-384` 先启动文档模块任务，再放行 HTML 等待者，然后等待模块入口结果及这些事件。不能从这里推导出模块一定晚于每一份普通 defer。

对照 `packages/shared/src/esm-sandbox/engine.ts:475-490,1284-1359`。importDocumentModules 返回入口 Promise。显式入口求值成功就可交出命名空间，后面的辅助模块仍可能停在顶层 await。没有显式入口时，在本批任务后找符合生命周期条件的结果，再考虑能力错误或其他候选。入口模块自身的顶层 await 拒绝会沿 Promise 传回。

用重复标记做反例。第一份模块还在登记就遇到第二个入口，实验得到 entry-duplicate。若同步 Classic 入口已交出函数并挂载，尾块才送来第二个标记，同样会走重复检查，但已兑现的 E 改不成拒绝，实验仍见 MOUNTED。

`index.ts:82-125,386-415` 把取消监听保留到 E 和 W 都结束。慢 async 可以先 W 后 E，早到的同步入口可以先 E 后 W。中止时解除资源处理器、移除待处理节点、停止相关资产并通知收尾。即使自定义 fetch 忽略信号，迟到的响应也会尝试取消正文。已经执行的脚本造成的业务写入不会因此撤销。

### 本章验收

在四块输入的记录中，未决字符串依次为 `<he`、`</he`、空、空。第二块以后阻塞点一直是 link，第四块结束时扫描位置却已到 fast。放行样式只允许正常遍历恢复到下一个阻塞点。再让 settings 失败，主游标仍能继续。把 fast 改成慢 async 普通入口，便可单独验证 W 到来时仍要保留取消入口等待的能力。

<details>
<summary>本章源码定位 · 展开文件范围</summary>

核实流转换、临时树、写入游标与容器。资源何时执行联读 G5。

- `packages/loader/src/index.ts`
- `packages/loader/src/parser.ts`
- `packages/loader/src/TagTransformStream.ts`
- `packages/loader/src/utils.ts`
- `packages/loader/src/writable-dom/index.ts`

</details>

---

[← G3 谁持有运行环境和容器](03-orchestration.md)　·　[七篇目录](../README.md)　·　[G5 一次资源请求如何被复用、改写和释放 →](05-assets.md)
