# 11 一张样式表的生命周期，从源文本到卸载重建

[qiankun 目录](README.md) · [上一篇 · 动态节点和弹层](10-dom-ownership.md) · [对照阅读 · 样式基础](05-dom-css.md)

有两种现象很容易混在一起。第一，组件卸载时已经删除 style，应用重新打开却又出现旧样式。第二，组件第一次挂载样式正确，第二次打开连规则都没有了。定位它们要分别回答四个问题。

1. **谁转换了这份 CSS？** 入口装载、动态插入、文本赋值和 CSSOM 有不同入口。
2. **规则能命中谁？** 取决于作用域根和真实 DOM 层级。
3. **谁保留了恢复材料？** 静态 HTML、动态节点数组和 CSSRuleList 是不同来源。
4. **谁终止了它？** 移除节点、普通卸载、结束整代应用的释放范围不同。

以下按本地 qiankun 3.1.0、普通 HTML 容器、启用 JS 沙盒、默认转换器分析。[`styleIsolation` 默认关闭](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L249-L269)。本章除单独标明外，均开启 `sandbox: { styleIsolation: true }`。开关控制作用域处理，动态资产归属和复挂记录另有自己的路径。

## 1. 从小说主题的提示动画出发

[小说 Toast 的 SCSS](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/components/toast/toast.scss#L1-L30)中定义了 `fade-in-out`，同一类名通过 `animation` 引用它。[入口 SCSS](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/index.scss#L1-L19)还写了 `body { margin: 0 }`。假设打包后这几条一起交给名为 `novel` 的应用，省略无关声明，沿转换器可得到下面的形状。

```css
@scope ([data-name="novel"]) {
  body { margin: 0 }
  .toast-wrapper {
    position: fixed;
    animation: __qk_novel_fade-in-out 2s linear both;
  }
  @keyframes __qk_novel_fade-in-out {
    0% { opacity: 0 }
    10%, 90% { opacity: 1 }
    100% { opacity: 0 }
  }
}
```

这是编译后 CSS 的简化推演。Sass 中的包路径和嵌套语法先由项目构建工具处理。qiankun 在浏览器里拿到的输入是 CSS 文本或单条 CSSOM 规则。

[作用域生成](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/container.ts#L23-L25)直接使用 `appName` 拼出 `[data-name="novel"]`。[容器准备](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/container.ts#L71-L111)给容器设置对应属性，并用令牌记录当前写入者。后来的应用或宿主已改值时，旧清理函数不会无条件覆盖它。这里没有引入挂载次数或实例序号。

### 三个常见误判

- **JS 能取到 body，CSS 也会把 body 当成容器吗？** `document.body` 经 JS 代理返回 main，CSS 选择器 `body` 仍按实际标签匹配。普通 main 根下没有 body，规则就不会重置 main。若目标是作用域根，可对照试验 `:scope`。
- **提示放在页面最外层，还能命中规则吗？** 规则带有显式范围。真实 body 下面、应用容器外的提示不会因 style 元素本身放在应用 head 里就自动命中。应同时检查 `toast.closest('[data-name]')` 和实际 CSS 规则。
- **只要名称不同，主题就不会影响内嵌插件吗？** 生成的 `@scope` 没有 `to (...)` 下界，祖先规则仍可进入后代。两个同名兄弟应用又是另一种情况，两个根同时匹配相同选择器，见[同名双实例实测](../framework-comparison/03-browser-lab.md)。

[q-selector 与 q-nested](../framework-comparison/07-dom-css-lab.md) 实测提供了两组基线。静态 `:root`、`html body .probe51`、`body .probe51` 没有给子应用的目标带来标记。普通类、`:is()` 与媒体查询生效，应用内目标的动画名变为 `__qk_alpha_pulse51`，宿主写的 7px 边框仍进入应用。嵌套对照中，外部目标左右内边距为 0/0，父应用为 17/0，子插件为 17/21，单位均为 px。

把主题 A 与插件 B 的规则设置为不同属性，避免相互覆盖掩盖事实。再加一个同属性比较，观察作用域接近度。

```css
@scope ([data-name="a"]) {
  .probe { padding-top: 11px; color: red }
}
@scope ([data-name="b"]) {
  .probe { padding-right: 22px; color: blue }
}
```

如果 B 是 A 的后代，B 内的 probe 可以同时得到两个方向的 padding。相同来源、层、重要性和选择器权重下，B 的根更近，颜色由 B 决定。把 B 移成 A 的兄弟，顶部 padding 的来源才消失。把 B 的值定义在更低优先级的层、或换成更高权重的宿主规则，结果还会改变。参阅 [CSS 作用域与层叠接近度](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@scope#how_scope_conflicts_are_resolved)。另测继承的字体、颜色、CSS 变量，避免把继承误读成选择器命中。

## 2. 把转换入口画出来

```mermaid
flowchart TD
  H["入口 HTML 中的 style 或 link"] --> S["公共 nodeTransformer 标记原生直通"]
  D["受管 head 或容器动态插入"] --> P["动态转换器，更新归属和恢复数组"]
  S --> A["transpileAssets"]
  P --> A
  A --> T["style 文本 → setStyleText"]
  A --> L["link → 获取外链 CSS → Blob href"]
  W["已有 style 的 textContent 或 innerHTML 赋值"] --> O["沿元素配置、祖先查找归属"]
  R["sheet.insertRule"] --> O
  O --> T
  O --> Q["单条规则 → transpileStyleRule"]
  T --> C["完整文本 → URL、导入、动画、作用域"]
  L --> C
  C --> V["浏览器解析后检查实际 cssRules"]
  Q --> V
```

[主框架的默认转换器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L75-L90)以入口地址为资源基准。[沙盒的两个调用入口](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L324-L364)共享底层转换，流式入口的结果额外带原生直通标记，动态插入还要记录位置。[transpileAssets](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/index.ts#L17-L39)按标签分支。后续修改同一张表时，浏览器不会重新执行入口装载，于是需要另外两处原型补丁。

### 同一选择器，改变赋值时刻

在一个已挂载应用内准备一个普通 div `inner` 和应用 head。每次用一个全新的 style，分别执行下面的操作。实验时保持每组有不同的类名或独立页面，避免前一条全局规则干扰下一组。

```js
const css = '.probe { padding-left: 31px }'
const create = () => document.createElement('style')

const before = create()
before.textContent = css
document.head.appendChild(before)

const after = create()
inner.appendChild(after)
after.textContent = css

const early = create()
early.textContent = css
inner.appendChild(early)

const rules = create()
document.head.appendChild(rules)
rules.sheet.insertRule(css, 0)
```

| 标签 | 在何处知道应用归属 | 原始来源是否经过作用域处理 | 动态恢复数组 |
| --- | --- | --- | --- |
| before | 受管 head 插入时 | 完整文本转换 | 有 |
| after | 已有祖先时赋值 | 文本 setter 走完整转换 | 无 |
| early | 赋值时无祖先，插入又是普通 div | 两次都没进入转换，原始规则可能向外生效 | 无 |
| rules | 受管插入时记住空标签，之后从 `sheet.ownerNode` 查 | 单条规则转换 | 有，另存 CSSOM 规则 |

这张表按源码分支推演，并假设组件不在下一次 mount 自行重新注入。after 和 before 即使首次显示完全一致，复挂行为也可能不同。

[q-insert](../framework-comparison/07-dom-css-lab.md) 用九个独立标记区分入口。宿主命中四项，分别来自 `head.append`、Fragment 中经 `innerHTML` 建立的嵌套 style、普通容器的 `innerHTML`、`head.replaceChild`。相同页面里，`appendChild`、直接子级 Fragment、`insertAdjacentElement('afterend')`、深层空标签随后写入文本、`insertBefore` 这五项都只命中应用。

[q-rewrite](../framework-comparison/07-dom-css-lab.md) 分别测试了空表后填文本、带 `data-styled` 的标签、`insertRule` 和用第二份文本替换第一份。宿主无命中，复挂后应用仍保留第二份文本对应的效果。`data-styled` 在这里仅是一个标签属性，没有启动完整的 styled-components 运行库。

[resolveStyleOwnerConfig](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L136-L157)先查元素自身的配置，未命中才沿 `parentElement` 向上，找到后把配置写回元素。深层 CSS-in-JS 反复 `insertRule` 可以省去每次遍历。不过，若普通 div 里的 style 第一次在 A 中解析并缓存，之后用原生路径移到 B 的普通 div，下一次写入仍可能命中旧配置。对照组应使用 B 的受管 head 重新插入，明确触发[重新登记](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L275-L284)。

**先确认样式是如何写入的。** [文本 setter](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L651-L699)只替换 `HTMLStyleElement.prototype` 上的 `textContent`、`innerHTML`。`style.firstChild.data = ...`、`style.replaceChildren(text)` 和 `wrapper.innerHTML = '<style>…</style>'` 不会因此逐个调用上述 setter。最后一种写法若在 live style 上重新赋值，才有机会补做转换。参看[仓库中的文本更新用例](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/__tests__/style-text.test.ts#L80-L112)。

## 3. 整段 CSS 怎样变成可用的规则

阅读 [transpileStyleTextSync](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/style.ts#L134-L172) 时，按执行顺序查看中间值。

| 次序 | 处理 | 建议输入 |
| --- | --- | --- |
| ① | 有匹配的 `@import` 时进入异步展开 | `@import "./palette.css"` 再加本地覆盖规则 |
| ② | 按该份 CSS 的基准地址解析相对 `url(...)` | 在不同目录分别放同名图标 |
| ③ | 提取 `@font-face`、`@namespace`，放在范围外 | 两个应用声明相同 font-family |
| ④ | 同步改写可识别的动画定义与引用 | 定义在主样式，引用在异步分块 |
| ⑤ | 判断是否已经完整包在相同作用域内，再决定是否包裹 | 已包裹整段、已包裹加裸规则、另一应用范围 |

[完整范围检测](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/css.ts#L517-L568)要读到输入尾部，检查每一段根选择器与花括号。文本中出现一次 `@scope` 不足以跳过处理。上一步对字体的提升也意味着不同应用使用同一字体族名称时仍要核对字体资源，不能用一般类选择器的隔离结果代替。

### 动画名为什么不直接做字符串替换

[namespaceAnimations](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/css.ts#L345-L424)检查定义、注释、字符串和嵌套内容，再由 [rewriteAnimation](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/css.ts#L278-L343)理解每个逗号分隔的动画项。`fade-in-out 2s linear both` 中，`linear` 是时间函数，`both` 是填充方式，余下的 `fade-in-out` 才是候选名字。定义与引用都按 `__qk_应用名_` 生成前缀，无需知道哪份文件先加载。

有 `var()`、`env()` 替换的动画项会跳过名字推断。例如 `animation: fade-in-out var(--duration) linear both` 的定义可能已经改名，引用仍是原名。检查 `getComputedStyle(el).animationName`、CSSOM 中的 keyframes 名称及 `el.getAnimations()`，区分“选择器没命中”“动画名对不上”和“动画已经结束”。通过 `el.style.animationName` 直接写入的行内声明也未经过这段文本转换。

### CSSOM 的输入粒度更小

[patchedInsertRule](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L611-L625)从样式表的 ownerNode 找配置。找到后用 [transpileStyleRule](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/style.ts#L180-L203)包装单条规则，再调用原生 `insertRule`，保留传入的索引。已有同根作用域会跳过再包装，字体和命名空间规则有单独分支。此处没有整表的导入展开与相对 URL 改写。

调试 CSS-in-JS 时不要只打印 `style.textContent`。纯 CSSOM 写入可能让文本始终为空。外层是分组规则时，直接假设 `sheet.cssRules[0].style` 存在也会出错。

```js
const top = Array.from(rules.sheet.cssRules)
console.table(top.map(rule => ({
  kind: rule.constructor.name,
  source: rule.cssText,
  nested: rule.cssRules?.length
})))
```

这里使用可读的内联样式表。构造式 `new CSSStyleSheet()` 没有 DOM ownerNode 时不会从这条补丁找到归属，`replaceSync` 和 `adoptedStyleSheets` 也不在这个拦截函数中。验证这些路径需要单独观测最终规则及销毁后宿主仍采用哪些表。

## 4. 网络时序如何影响样式

### 样式 A 的导入比样式 B 晚完成

设同一 style 在 0 ms 写入 `@import "./light.css"`，20 ms 切到 dark，100 ms dark 完成，300 ms light 才返回。这里的时间仅用于构造可重复的乱序。

[setStyleText](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/style.ts#L209-L251)会终止旧子节点上的 pending controller。同步文本直接 `replaceChildren`，避免再次进入 setter。异步导入先放一个空 Text，把本次更新标记放在该 Text 上，并组合更新级与资源所有者级的取消信号。结束时只有信号未取消、Text 仍有父节点、标记仍对应本次更新才写入。

标记放在 Text 上有实际原因。流式管线可能将临时 style 的文本子节点移到另一个 live style。只把版本号放在临时 style 上就找不到这次更新了。参见[文本转移、乱序响应和终止的测试](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/__tests__/style-text.test.ts#L113-L166)。还要注意 `text.parentNode` 不代表 `text.isConnected`。普通卸载不等价于终止该代资源。

[inlineImports](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/style.ts#L72-L126)对同层导入提前并发获取，按原顺序消费，用 visited 去重，递归时按被导入文件地址解析相对资源。其[识别表达式](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/style.ts#L19-L22)覆盖常见 URL 写法。带 `layer(...)`、`supports(...)`、媒体条件的导入需要逐例检查变换后的文本与浏览器解析结果，不能直接外推为全语法支持。

### 为什么 link 对象没换，href 却变成了 blob

[transpileLink](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/link.ts#L258-L321)在开启隔离、存在 href 且 `link.rel === 'stylesheet'` 时进入受管外链分支。该判断与[动态数组登记](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L292-L306)所用的 `relList.contains('stylesheet')` 不完全相同。测试 alternate stylesheet 或先插空 link 再写 href 时要单看实际分支。

1. **插入前**　解析绝对地址，移除原 href，保留 `data-href`，避免浏览器先应用未转换的样式。
2. **处理中**　按解析后的 URL 查询原文缓存。当前所有者下的 `pendingFetches` 合并在途工作。完整文本按外链本身的地址转换，再用 `appName + scopeRoot` 区分转换结果。
3. **完成时**　把 Blob URL 写回原 link。组件库安装的 onload 和元素身份可继续使用。处理失败且所有者仍有效时主动派发 error，避免一直等不存在的原生加载事件。见[缓存与失败路径](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/link.ts#L324-L390)。
4. **终止时**　[资源清理函数](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/link.ts#L36-L60)释放所有者。每份转换结果最后一个所有者离开时才撤销对应 Blob URL，原始 URL 条目也按拥有者数量释放。[未完成的 link](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/link.ts#L191-L213)通过弱引用登记取消工作。

“同 URL 只看到一次请求”“两张表得到同一个 Blob”“两份规则命中相同元素”是三个不同的断言。双应用测试至少记录 `dataset.href`、`getAttribute('href')`、load/error、计算样式和退出次序。

## 5. 删除与复挂为什么会有相反结果

让入口模块在首次求值时插入一张动态样式，业务 mount 只渲染被命中的元素。先确保两次挂载复用同一代，并确认入口只求值一次。否则第二次出现样式可能仅仅来自业务重新插入。

```js
const tag = document.createElement('style')
tag.textContent = '.notice { padding-bottom: 23px }'
document.head.appendChild(tag)

// 每组只执行下面一个动作，第三组什么也不删
// A  document.head.removeChild(tag)
// B  tag.remove()
```

在首次退出以前，A 和 B 都能让节点离开文档。复挂要看[删除补丁](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L444-L475)是否调用了 [settleDynamicStyleSheetElement](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L173-L188)。

| 操作 | 当次 DOM | 复挂前保存的材料 | 源码推演 |
| --- | --- | --- | --- |
| 调受管父级 `removeChild` 成功 | 节点消失 | 对应条目删除 | 不恢复 |
| 调元素自身 `remove()` | 节点消失 | 未经上述删除补丁，条目可能仍在 | 文本样式可能重新出现 |
| 保持元素，等正常卸载 | 清空容器时消失 | 动态条目仍在 | 按记录重接 |
| 初次由深层 div 的 setter 成功转换 | 清空容器时消失 | 没有动态插入记录 | 缺少恢复来源 |

[q-replay 与 q-link](../framework-comparison/07-dom-css-lab.md) 给出了前两行的实测差异。直接 `remove()` 和父级 `removeChild()` 均让标签当场断开。同代复挂后，前者的 style 和 link 都重新生效，后者都没有回来。首轮保留的纯 CSSOM 表也成功恢复。实验的第二次 mount 跳过了重新注入，因此可以排除业务重复插入。

### 再多看一张纯 CSSOM 表

[记录阶段](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L54-L93)挑出 `textContent` 为空、规则存在或已有旧记录的 style，用 WeakMap 保存 `CSSRuleList`。这是规则列表引用，不能当成通用的 CSS 变更快照。[重建阶段](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L482-L508)先把标签重新接入文档，表重新可用后才把记录的 `cssText` 逐条 `insertRule`。只在确实重新插入成功时执行。

这里有两个边界。第一，卸载前先原生移除一个纯 CSSOM 标签，记录时 `sheet` 可能已经为空。即使标签复活，规则也可能缺失。第二，同一个标签既有文本又调用了 `insertRule`，其非空文本不满足上面的识别条件。[q-replay 混合表实验](../framework-comparison/07-dom-css-lab.md)的首轮同时命中 mixtext 与 mixrule，复挂后只剩 mixtext。

### 重建时还要保持顺序和身份

- [记录顺序](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L194-L221)按同父级的实际文档位置更新，同一元素再次移动会去重。插在静态节点前时，[记录静态序号](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L103-L132)跳过已经登记的动态资源，防止其他动态标签被移走后位置失真。这里按 childNodes 计数，空白文本也有可能影响位置。
- [接回容器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L785-L860)先找仍保留在当前容器中的节点，避免重复添加。丢失的节点按 head/body 目标和静态序号找回位置，按每个父节点记录上一张已恢复的表，避免后续表越过它。head 缺失时会明确失败。
- 有 href 的普通 stylesheet link 在重放时克隆并等候 load/error，原标签和当前克隆之间用[双向映射](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L134-L171)连接。组件删除当前克隆时也能结清原始记录。首次换 href 时保持身份，发生同代复挂时则可能换了元素。

## 6. 最后沿一次退出核对四层资源

| 时机 | 具体动作 | 仍要检查的对象 |
| --- | --- | --- |
| 业务退出 | [beforeUnmount → 应用 unmount](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L564-L579)，此时补丁还在 | 关闭弹层、取消计时器和监听、删除不想重放的样式、恢复滚动锁 |
| 普通卸载 | [先释放 mount 再释放 bootstrap](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L498-L534)，[动态插件保存恢复函数](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L726-L757)，主框架在仍持有容器时清空子节点 | 代理、动态样式数组、缓存资源仍可供同代使用 |
| 同代复挂 | [重建去脚本的入口 HTML](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L515-L548)，[恢复 bootstrap、安装 mount 插件、恢复 mount](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L447-L479)，再进业务 mount | 标签是否重复、规则和顺序是否保持、旧 head 是否还被外部库持有 |
| 终止整代 | [unloadGeneration](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L281-L342)清理在途工作并调用 dispose，[终止 DOM 状态](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L766-L783)，[中止资源与执行清理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/script.ts#L21-L47) | 已被宿主持有的普通节点、自建观察器、外置弹层和容器自身属性仍须独立检查 |

[动态插件的 mount](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/index.ts#L25-L49)还会主动调用 `reattachDynamicStylesheets`。入口脚本即使只执行过一次，其注入的样式在业务首次 mount 前也可能因容器重建而丢失。此时尚无上次 unmount 产生的恢复回调，主动检查能补上这条路径。已有节点会跳过，重接失败时立即释放本次新安装的补丁。

检查泄漏时还要看**最后一个使用者**。CSSOM 与文本原型补丁按安装次数计数，A 退出而 B 仍在时，原型保持包装是正常现象。最后一个使用者离开，只有当前属性仍是框架安装的版本才会恢复，避免覆盖后来安装的宿主补丁。参见[双沙盒释放与代理撤销测试](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/__tests__/lifecycle.test.ts#L37-L100)、[文本描述符恢复测试](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/__tests__/style-text.test.ts#L193-L226)。

## 7. 怎样判定排障已经完成

在首次挂载、组件关闭、应用卸载、同代复挂、整代终止各留一行记录。最少包含父节点引用、是否连接、样式文本、规则列表、宿主与子应用的计算值、组件再次触发旧回调的次数。终止后再做一次宿主独立操作，确认没有旧逻辑响应。

先看首次结果，再看第二次结果。首次已串色，追查转换入口和范围。首次有效、第二次失效，追查恢复材料。首次删掉、第二次又出现，追查删除入口和重复注入。重复开关后节点数稳定只能证明这一项没有增长，内存回收还需要继续检查持有路径和堆快照。

[回到 qiankun 目录](README.md) · [回到框架对照](../framework-comparison/README.md) · [下一篇 · 事件登记与释放](12-event-listeners.md)
