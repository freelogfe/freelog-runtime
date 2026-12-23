# G9 节点最终属于谁，补丁什么时候退出

[七篇目录](../README.md)　/　G 篇　qiankun 3.1.0 源码验证与维护　/　4 节

F6 有两种容易混淆的现象。B 普通查询找到 A 的根。A 创建的空 style 被移入 B 以后，却能按 B 的名字写入一条新规则。前者取决于方法调用的接收者，后者取决于资源经过哪个插入点。沿 qiankun 3.1.0 的这两条路径分别跟一次。

本章的两个主要文件是 `packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts` 与同目录的 `common.ts`。下文用文件名和行号标出能检查每个推断的位置。

<a id="g9-1"></a>

## G9.1 文档代理

先修　[G6.1 对象创建](06-classic-sandbox.md#g6-1)　·　[F6.4 浮层实测](../06-qiankun/06-dom.md#f6-4)

先给 B 设三个断点。第一个停在 `forStandardSandbox.ts` 的 patchDocument 第 339–369 行。它为当前容器装实例方法，将同一份 sandboxConfig 上的 documentView 用 `??=` 初始化，再把代理放进 compartment 的不可遮蔽全局绑定。B 暂时退出又挂回时，复用视图就能解释 F6 的第 6 位。

第二个停在 createDocumentView 第 172–196 行。读 head 时每次调用 getRequiredContainer，根据当下的容器找 qiankun-head。找不到就报 `container-head-missing`，找到了还要在容器仍归当前实例时同步补装方法。读 body 也会现取容器。`common.ts` 第 38–44 行对 body 仅做了类型断言，实际返回容器本身，HTML 中的 section 不会变成 HTMLBodyElement。

第三个停在第 205–244 行，看三次调用。

```js
const find = document.querySelector
find('body')               // 精确字符串，走容器 getter
find('body .page')         // 整个表达式交给原方法
find('[data-book]')        // 同样从底层文档找
```

包装方法保存了真实 Document 作为接收者。上面的解构式用法没有丢掉原生方法需要的 this。普通选择器包括带 body 的组合选择器都没有被改成容器查询。F6 中 B 的第 3 位于是为 0。createElement 也把参数交还原方法，返回真实节点，所以 ownerDocument 不会指向 B 的代理。

第 246–337 行还有一个常被忽略的约束。库可能先保存 createElement，再安装统计包装，最后把原来的值写回。代理为 createElement 和 querySelector 分别维护当前覆盖、最近原函数与包装函数的对应关系。连续读取同一原函数可以复用包装器。写回自己曾经返回的包装器时，通过 wrapperToRaw 还原底层函数，避免每轮恢复都多包一次。其他属性的读取按需用 rebindTarget2Fn 处理接收者，默认写入会落到真实目标上。不能把这两项局部覆盖当作整个文档都支持独立写入。

<a id="g9-2"></a>

## G9.2 插入点判断

先修　[G9.1 文档代理](#g9-1)

`forStandardSandbox.ts` 第 82–134 行把三种关系保存在真实全局对象上的共享状态中。键由 `Symbol.for('qiankun.dynamicAppend.sharedState')` 取得，让同一 Window 上独立打包的两份框架也能协调补丁。

| 表 | 查什么 | 要防止的错误 |
| --- | --- | --- |
| sandboxConfigs | compartment → 配置 | 同名 A、B 混用同一份资源列表 |
| containerOwners | 容器 → 当前 compartment | 旧清理删除下一位使用者的身份 |
| elementConfigs | 挂载点或资源元素 → 配置 | 只凭创建时的应用名判断后续写入 |

接着到 `common.ts` 的 getOverwrittenAppendChildOrInsertBefore 第 224–284 行。appendChildInSandbox 先看是否为片段。如果直接子元素里有待接管的资源，就复制 childNodes 清单并按原序逐个处理。复制是必要的，原片段会随每次插入缩短。若只在更深的 div 里放一个 script，这段条件不会递归扫描整个子树。

再看真正的判断。已标原生放行的节点没有本次配置，否则用 `getSandboxConfig(this)` 查询接收插入的挂载点。标签不在 script、style、link 内，或没有配置，就调用保存的原生方法。`packages/sandbox/src/core/sandbox/index.ts` 第 324–354 行区分入口处理后放行的节点和动态追加，防止加载器已转换过的入口片段再走一遍。

第 287–370 行处理 link 和 style。预加载等提示会转换，但不会作为需要每次恢复的样式登记。真正的样式写入目标和位置，成功插入后把旧配置中的记录结清，再加入当前配置。第 373–428 行的脚本则有另外的顺序处理，外部非模块脚本且缺少 async 属性时会准备前后等待关系。

用 F7 的 `test(true, 'beta')` 做一次变体。先删掉入口脚本中唯一的 insertRule，让 A 只插入空节点并保留 save。等 right.mountPromise 完成后插入这几行。

```js
const other = b.querySelector('qiankun-head')
other.appendChild(style)
style.sheet.insertRule('.page{color:rgb(22, 44, 88)}')
out.push(style.parentElement === other, style.sheet.cssRules[0].cssText)
```

再在 left.mount 后第一次 colors 之后，执行 `other.removeChild(style)`，让 right 卸载、重挂，最后再调用 colors。保留原先最终清理。Chrome 159 的实际结果是下表。

| 时点 | A、B、H | 用什么判定 |
| --- | --- | --- |
| B 接收后写入 | 黑 蓝 黑 | 父级是 B 的 head，规则中是 beta |
| A 退出 | 空 蓝 黑 | B 的节点没有随 A 消失 |
| A 重挂 | 黑 蓝 黑 | A 没有重复恢复这份样式 |
| B 显式移除后再重挂 | 黑 黑 黑 | 原节点不再连接 |

这里特意移动空节点。若移动的是已经以 reader 为范围转换过的文本，还得检查旧作用域是否残留。成功移动并不自动把所有历史规则还原成原始输入。`common.ts` 第 444–477 行在删除路径中结清记录，直接调用另一种原生删除入口未必经过它。

<a id="g9-3"></a>

## G9.3 补丁作用域

先修　[G9.2 插入点判断](#g9-2)

`forStandardSandbox.ts` 第 372–482 行只在容器和找到的 head 实例安装 appendChild、insertBefore、removeChild。若流式入口还没送来 head，就临时观察容器。相邻的内联脚本可能先于观察通知运行，这解释了第一节 getter 里为什么还需要同步补装。重复读取同一 head 不应反复覆盖应用自己装的包装。

有两类调用不会自然经过这些实例方法。

1. 第 541–609 行处理 `previous.insertAdjacentElement('afterend', style)`。接收者是前一个兄弟，真正的插入点在它的父级。补丁把 beforebegin、afterend 转到父级，afterbegin、beforeend 转到自身。只有挂载点和标签符合条件才转交 insertBefore。最后一个兄弟的 nextSibling 为 null，仍把该兄弟作为定位依据，以区别于脱离文档后的无锚点追加。`common.ts` 第 327–341 行对后者可能改用真实文档目标。
2. 第 485–539 行处理 observe 和 compareDocumentPosition。参数在当前环境中满足 `instanceof Document` 时，会换成真实文档再调用原方法。这是参数兼容，观察目标也可能因而覆盖整个文档。并没有为业务观察器登记 disconnect。

每份共享补丁独立计数。释放函数防止重复扣减，最后一位离开才尝试复原，且当前方法仍须等于当时装上的方法。宿主若后来安装了别的包装，旧清理不能覆盖它。

<a id="g9-4"></a>

## G9.4 挂载变化

先修　[G9.3 补丁作用域](#g9-3)

`packages/sandbox/src/patchers/index.ts` 第 28–49 行的 dynamicAppendPlugin 同时参加 bootstrap、mount 和 dispose。挂载期先取得 free，再尝试恢复样式。若恢复抛错，插件自己调用 free，因为此时上层还没有拿到这个回收函数。

`forStandardSandbox.ts` 第 701–758 行的 free 撤销补丁并保留恢复所需的记录。第 767–783 行的 disposeStandardSandbox 才撤销文档代理、清空列表、移除持有配置闭包的入口。已经给出的真实节点或保存在外部的回调需要各自处理。

回看 F6，B 第二次获取的 head 已经改变，旧 head 仍在变量里。Vue 的外部按钮通过自身监听响应，React 还能从 Portal 的事件入口找到组件关系。都不能靠撤销 document 代理清除这些关系。应先用框架的根卸载，再检查托盘和额外装上的原生监听。

### 本章验收

对同一个动态节点记录创建、第一次插入、移动、卸载和重挂，定位一次串栏查询或事件残留。

普通查询串栏，从 buildQuerySelectorWrapper 是否命中特例查起。样式移动后串栏，先查插入调用的 this，再查 elementConfigs、旧记录和实际 cssRules。若直接移动到未打补丁的深层容器，第 143–157 行的 resolveStyleOwnerConfig 会优先采用已缓存配置，不能直接套用本例两次经过受管挂载点的结果。

<details>
<summary>本章源码定位 · 展开文件范围</summary>

以动态追加为主，兼看原生放行路径以及 G6 的文档视图。样式部分与 G10 共读。

- `packages/sandbox/src/core/nativePassthrough.ts`
- `packages/sandbox/src/patchers/consts.ts`
- `packages/sandbox/src/patchers/dynamicAppend/common.ts`
- `packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts`
- `packages/sandbox/src/patchers/dynamicAppend/index.ts`
- `packages/sandbox/src/patchers/dynamicAppend/types.ts`

</details>

---

[← G8 从模块任务到浏览器原生求值](08-esm-publish.md)　·　[七篇目录](../README.md)　·　[G10 一条 CSS 规则从哪里来，到哪里失效 →](10-style-patches.md)
