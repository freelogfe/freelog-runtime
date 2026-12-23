# G10 一条 CSS 规则从哪里来，到哪里失效

[七篇目录](../README.md)　/　G 篇　qiankun 3.1.0 源码验证与维护　/　4 节

拿 F7 的两份输入追到底。一份是 `.page { color: navy }`，可以来自 HTML、外链、组件重写或 CSSOM。另一份是 `@import "./sub/day.css" print;`。第二份输入只多了一个媒体条件，却能暴露转换器和浏览器原生加载的语义差异。

<a id="g10-1"></a>

## G10.1 作用域配置

先修　[G9.2 插入点判断](09-dom-patches.md#g9-2)　·　[F7.4 退出与再挂](../06-qiankun/07-css.md#f7-4)

先停在 `packages/sandbox/src/core/sandbox/index.ts` 第 253–269 行。默认 styleIsolation 为 false。要打开它，沙箱需要容器，否则会得到 `container-required`。配置开启后，`packages/sandbox/src/core/sandbox/container.ts` 第 23–25 行的 createStyleIsolationOpts 只接收一个决定名称的参数 appName。

```text
A 的名字 reader  → { appName: "reader", scopeRoot: '[data-name="reader"]' }
B 的名字 reader  → { appName: "reader", scopeRoot: '[data-name="reader"]' }
B 的名字 beta    → { appName: "beta",   scopeRoot: '[data-name="beta"]' }
```

索引文件第 324–354 行将转换选项交给节点转换器，并在处理时为当前容器准备名称。底层默认走 transpileAssets。入口流水线额外给结果加原生放行标记，动态追加则仍需记住本次插入。两条路径得到相同的 scopeRoot 算法。

F7 的第二行已经可以推断。两个不同实例拥有独立的配置对象，但字符串相同。CSS 的匹配发生在浏览器中，它只看到两个带相同 data-name 的根，看不到 JavaScript 中有两个 compartment。即使清除所有缓存，重算出来的根也一样。

<a id="g10-2"></a>

## G10.2 静态转换

先修　[G10.1 作用域配置](#g10-1)

以下三个转换文件都在 `packages/shared/src/assets-transpilers/`。先从 style.ts 第 134–172 行的 transpileStyleText 开始。无导入时同步处理。先把相对 URL 按来源解析，再提取 font-face 和 namespace，处理动画名称，最后对尚未按该根限定的正文包一层 @scope。被提取的规则放在分组外，字体名并没有因按钮选择器受限而获得独立空间。

为什么动画不能只做字符串替换？`animation: turn 1s ease` 中 turn 是名字，ease 是缓动关键字，同名文本还可能出现在注释或内容字符串里。css.ts 第 324–490 行的 rewriteAnimation 和 namespaceAnimations 分辨这些位置，同时处理定义和引用。第 514 行开始的 isScopedStyleText 检查顶层规则是否已经属于同一个根。仅在开头发现一个 @scope 就直接返回，会漏掉后面混入的全局规则。

遇到导入，style.ts 第 72–128 行的 inlineImports 先确定 URL，再并行预取同层文件，按原次序消费结果。每层先根据该文件的 URL 处理内部资源，再递归处理下一层。visited 集合按 URL 跳过重复访问。因此文件重复出现时也要检查丢掉后一次是否改变原有层叠。获取导入抛错时会告警并保留原片段，无法保证它在转换后的位置仍能作为原生导入生效。

**还原一个真实的条件丢失。** 将 F7 的 site.css 响应从 `@import "./sub/day.css";` 改成 `@import "./sub/day.css" print;`，运行第四组。普通屏幕不应使用打印颜色。Chrome 159 得到的 Blob 内容却以如下形式结束。

```css
@scope ([data-name="reader"]) {
  .page {color: tomato;--bg:url("…/skin/theme/rice.png")}print;
}
```

屏幕上 A 从绿色变成番茄色。原因在 style.ts 第 19–22 行和第 101–124 行。匹配表达式拿到导入地址和可选分号，没有取得后面的 print。替换时正文进来了，print 残留在后面，浏览器解析到的 .page 已没有媒体约束。这个版本不能把这种导入等价地展开。需要保留条件时，可在交付前把导入转换为明确的 `@media print { … }` 并分屏幕、打印两次验收。

外链走 link.ts 第 258–321 行。保留 link 对象，接入前撤下 href 并记录绝对 data-href。转换成功后用 Blob URL 填回 href，原先登记的监听仍落在同一对象上。若整份表无法取得或转换失败，第 324–390 行会转入 failLink。仍有效的任务手动派发 error，避免等待一个永远没有 href 的链接。第 158–182 行把相应的样式预加载调成 fetch，未显式选择 use-credentials 时使用 anonymous，使预加载更接近后来消费者的请求形式。

<a id="g10-3"></a>

## G10.3 运行时拦截

先修　[G10.2 静态转换](#g10-2)

回到 `packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts`。下面三行看起来在做同一件事，实际命中的入口不同。

```js
style.sheet.insertRule('.page {color:navy}', 0)
style.textContent = '.page {color:green}'
style.firstChild.data = '.page {color:red}'
```

第一行经过 patchCSSOM 第 611–649 行。先取 sheet.ownerNode，再通过第 143–157 行的 resolveStyleOwnerConfig 找所属配置。优先读元素已有记录，没有时向上寻找最近的标记并缓存。找到隔离配置后，style.ts 第 180–203 行的 transpileStyleRule 同步处理单条规则，再按原下标调用原生 insertRule。构造样式表没有这个 ownerNode。此路径也没有整份 CSS 异步展开导入的步骤。

第二行经过 patchStyleText 第 651–699 行。它沿原型链找 textContent 与 innerHTML 的原描述符，在 HTMLStyleElement 原型保留 getter、接管 setter。根据真实的 style 反查配置，调用第 714–717 行登记的 updateStyleText。第三行改的是 Text 节点自身的 data，前面两个 setter 都没有被调用。因此不能承诺覆盖每一种改字方式。

style.ts 第 215–250 行的 setStyleText 还处理一个竞态。假设第一笔写入需要下载导入，第二笔立即改为绿色。第一笔留下一个空 Text 和携带取消控制器的标记，第二笔先取消旧任务，再用 replaceChildren 写入新结果，避免递归调用自己的 setter。旧请求完成时还要检查信号、文本是否仍有父级、标记是否仍是那一笔。把标志放在文本上能随入口加载器一起迁移到最终 style。

<a id="g10-4"></a>

## G10.4 卸载和恢复

先修　[G10.3 运行时拦截](#g10-3)　·　[G9.4 挂载变化](09-dom-patches.md#g9-4)

仍在 dynamicAppend 目录中。common.ts 第 60–93 行对文本为空却通过 CSSOM 拥有规则的 style 保存 CSSRuleList。forStandardSandbox.ts 第 733–757 行在 free 时记录，再返回恢复函数。common.ts 第 482–508 行只在重新附着成功后把记录的规则逐条插入。混合“非空文本加额外 insertRule”不满足同一个空文本条件，需要另做对照。

恢复顺序由两类信息共同决定。common.ts 第 199–222、343–368 行记录动态节点间的次序和相对静态节点的位置。forStandardSandbox.ts 第 790–860 行的 attachRecordedStylesheets 跳过仍在原地的节点，按目标选择新 head 或容器。若有两份动态规则先蓝后绿，新的静态锚点却要把绿插到蓝前面，lastReplayedElements 会把插点调整到前一份之后。失去静态锚点时可能退到末尾，所以相对于新静态规则的胜负仍可能改变。

外链恢复还会克隆节点，关联原记录与副本，等待新节点的 load 或 error。第 873–876 行的 reattachDynamicStylesheets 也覆盖入口执行后、首挂前容器曾被清空的场景。

最后检查 link.ts 第 20–64、275–321、324–380 行。原文以绝对 URL 缓存，转换结果再按 appName 和 scopeRoot 区分，在途请求则由各自的资源作用域持有。释放一个所有者只从集合移除它。某份转换结果最后一个所有者退出才撤销对应 Blob URL。仅把节点从页面拿走，不足以证明缓存已经清空，也不能把 URL 缓存当作账号隔离。

### 本章验收

对照样式文本、真实 link、CSSOM、计算结果和重挂顺序，定位一次跨应用影响。

若 B 意外变蓝，先查看 CSSOM 中的 scopeRoot 和两栏 data-name。若屏幕用了打印颜色，比较原始 @import 与 Blob 正文。若只在重挂后变色，核对旧 style 的文本、附着前保存的规则以及重建后的实际顺序。这三种失败分别发生在匹配、转换、恢复阶段，修复时不应混为一次优先级调整。

<details>
<summary>本章源码定位 · 展开文件范围</summary>

从样式转换追到 G9 的 dynamicAppend/forStandardSandbox.ts，再追 G3 的样式配置。

- `packages/shared/src/assets-transpilers/css.ts`
- `packages/shared/src/assets-transpilers/link.ts`
- `packages/shared/src/assets-transpilers/style.ts`

</details>

---

[← G9 节点最终属于谁，补丁什么时候退出](09-dom-patches.md)　·　[七篇目录](../README.md)　·　[G11 怎样判断一次沙盒故障应该改在哪里 →](11-effects-and-review.md)
