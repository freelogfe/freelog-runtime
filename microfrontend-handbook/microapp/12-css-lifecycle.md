# 12 样式的四条入口与卸载后的副作用

[MicroApp 目录](README.md) · [上一篇 · DOM 与弹窗](11-dom-ownership.md) · [第 51 轮实测](../framework-comparison/07-dom-css-lab.md)

同一个组件库创建一枚空 style。第一次给它写 CSS，只有应用 A 的提示变色。第二次写，宿主和 B 一起变色。换成 `sheet.insertRule` 后，第一次就能影响宿主，关掉 A 再打开却丢了这条样式。**同一个 style 节点可以先后对应不同文本、不同样式表、不同匹配结果。** 要解释这个现象，必须知道引擎到底观察了哪个对象。

## 1. 开关控制哪段代码

[Freelog 的挂载参数](../../packages/freelog-runtime-core/src/structure/widget.ts#L278-L290)在展开调用方参数之后写入 `disable-scopecss: false` 和 `disable-sandbox: false`。继续读 [useScopecss](../../packages/micro-app2/src/micro_app_element.ts#L457-L483) 与 [CreateApp 构造器](../../packages/micro-app2/src/create_app.ts#L96-L103)。在通常的普通 DOM 容器里，with 和 iframe 都会走同一份 CSS 文本转换器。隐藏 iframe 的主要职责是承载脚本执行环境，可见节点与样式仍在宿主文档里。

| 条件 | 进入哪条路径 |
| --- | --- |
| 普通沙盒，启用 scopecss | 根据入口改写选择器和部分 URL，再交给浏览器 |
| 禁用沙盒或禁用 scopecss | 跳过该转换。外链资源的获取、替换仍有自己的分支 |
| [shadowDOM](../../packages/micro-app2/src/micro_app_element.ts#L199-L201) | 配置使 useScopecss 返回 false，有条件时创建 open ShadowRoot。还要复核[上一章的插入接收者问题](11-dom-ownership.md) |
| 被处理的 style 带 exclude 或 ignore | exclude 可变成注释，ignore 保留原文。动态 style 插入到被识别出的 ShadowRoot 下时，[插入补丁](../../packages/micro-app2/src/source/patch.ts#L341-L350)还会主动设置 ignore |

开关只能决定走到这段代码时如何处理。先问样式的写入操作是否到达这段代码，再看最终是否有前缀。

## 2. 从四个入口追到 CSSStyleSheet

```mermaid
flowchart TD
  A["入口 HTML"] --> B["flatChildren 递归处理"]
  B --> C["静态 style"]
  B --> D["静态 stylesheet link 占位"]
  E["运行时插入"] --> F["handleNewNode 检查当前节点"]
  F --> G["动态 style"]
  F --> H["动态 stylesheet link 转换并建映射"]
  D --> I["按 URL 获取代码，按应用处理"]
  H --> I
  I -->|复用解析结果| M["写入 style 文本"]
  I -->|首次需要解析| J["scopedCSS"]
  C --> J
  G --> J
  J -->|已有文本| K["commonAction 和 CSSParser"]
  J -->|空节点| L["一次 childList 回调，有条件地处理"]
  L --> K
  K --> M
  M --> N["浏览器关联样式表"]
  O["sheet.insertRule"] --> N
```

图中省略了忽略、排除和错误分支。按一次真实调用逐步检查。

1. **静态 style**　[flatChildren](../../packages/micro-app2/src/source/index.ts#L31-L61)递归处理入口文档的元素。符合条件就调度 `scopedCSS`。启用 fiber 或预加载时，[处理队列与外链请求可以交错](../../packages/micro-app2/src/source/index.ts#L93-L108)。调试入口样式先看被转换的模板文本，再看挂载后新解析的节点，模板节点的 JS 属性不随 HTML 字符串复制。
2. **静态 link**　[extractLinkFromHtml](../../packages/micro-app2/src/source/links.ts#L64-L115)给 stylesheet 地址补全路径，将其加入集合，保存原位置的注释占位符。[fetchLinkSuccess](../../packages/micro-app2/src/source/links.ts#L177-L217)用 style 替换仍有父节点的占位符，必要时才追加到 micro-app-head。网络完成先后通常不等于规则顺序。
3. **动态 style**　[handleNewNode](../../packages/micro-app2/src/source/patch.ts#L64-L75)直接看当前传入的节点。把一个已有 style 后代的普通 div 一次性插入，和单独插入那枚 style 可能走不同分支。
4. **动态 link**　[formatDynamicLink](../../packages/micro-app2/src/source/links.ts#L268-L300)立即返回一枚纯 style 供插入。缓存命中也会推迟填充，未命中则等请求。转换后通知**原 link**，调用方拿到的对象、在 DOM 里的对象、触发 load 的对象要分别记录。

### 直接拿 Freelog 前端库的 CSS 调用做一次单步调试

[loadLibraryCss](../../packages/freelog-runtime-core/src/freelogLibrary/index.ts#L101-L108)使用 `env.document` 创建 link，设置 rel 和 href，再追加到 `env.document.body`。这里沿该方法推演，前提是调用方传入当前应用的沙盒环境，地址有效，且资源没有被过滤。该方法自身没有等待样式完成，也没有返回清理句柄。

| 断点 | 应该观察到的对象 |
| --- | --- |
| [创建和归属](../../packages/micro-app2/src/sandbox/adapter.ts#L133-L153) | 原始 link，名字来自 env 对应的应用 |
| [动态 link 转换](../../packages/micro-app2/src/source/patch.ts#L76-L108) | WeakMap 将原 link 指向实际 style。这个方向使框架能从调用方的旧引用找到页面对象 |
| [重定向](../../packages/micro-app2/src/source/patch.ts#L236-L259) | 因为传入的是 body，实际 style 落在应用 micro-app-body。常见的 head 插入才落在 micro-app-head |
| [填充样式](../../packages/micro-app2/src/source/links.ts#L232-L259) | 文本和属性写入替代节点，href 改存 `data-origin-href`，rel 不复制 |
| [通知调用方](../../packages/micro-app2/src/source/load_event.ts#L22-L40) | 构造事件，优先调用原对象上的 onload 函数，否则 dispatchEvent。若同时登记两种处理器，调试时要分别计数 |

这解释了一个删除陷阱。[浏览器对照](../framework-comparison/07-dom-css-lab.md)改用 head 作为入口，`link.remove()` 后样式仍生效。原 link 从未接到树上，[Element.remove](https://developer.mozilla.org/en-US/docs/Web/API/Element/remove)操作的是原对象自身。[补丁版 removeChild](../../packages/micro-app2/src/source/patch.ts#L382-L402)则会把传入的 link 映射成替代节点。该实验执行 `document.head.removeChild(link)` 后样式消失，复挂也没有回来。对应到前端库示例，应该核对当初使用的 body 和原 link 引用，不能只扫描 head 里的 link 数量。

还有一个时间差。若样式请求未完成就移除替代节点，[异步闭包](../../packages/micro-app2/src/source/links.ts#L274-L299)仍持有它和原 link。回调可以填写已脱离文档的 style 并通知旧调用方。要分别断言**样式有没有重新生效**和**旧回调有没有继续提交业务状态**。

### 样式生效了，为什么背景图仍然丢失

改成 style 后，外部 CSS 原来的文件地址要显式带回解析器。[matchAllDeclarations](../../packages/micro-app2/src/sandbox/scoped_css.ts#L144-L163)跳过 data、blob、片段以及部分绝对地址。处理外链里的相对路径时，它取 [getLinkFileDir](../../packages/micro-app2/src/libs/utils.ts#L359-L363) 作为基址，再调用 [CompletionPath](../../packages/micro-app2/src/libs/utils.ts#L333-L352)。普通站点上，`/book/css/panel.css` 中的 `url(../art/bg.png)` 应指向 `/book/art/bg.png`。若 URL 命中本地 fileHost 特例，务必再比对[平台资源拼接分支](08-维护与发布.md)。一次排查至少记下原 link 地址、转换后 URL、浏览器实际请求地址。关闭 scopecss 做对照时，这段 URL 转换也可能被跳过。

## 3. 选择器改写到底怎样工作

[createPrefix](../../packages/micro-app2/src/sandbox/scoped_css.ts#L523-L526)用引擎当前标签名和应用名组成前缀。[CSSParser](../../packages/micro-app2/src/sandbox/scoped_css.ts#L58-L130)逐步消费字符串，在规则开头识别注释和 at-rule。普通规则读取到第一个左花括号，正则分隔选择器，依次检查禁用标记、根元素和 body。**判断先后会改变结果。**

下面取默认标签、应用名 a。用本地 TypeScript 4.1.6 在内存里转译 [scoped_css.ts](../../packages/micro-app2/src/sandbox/scoped_css.ts)，以只含 textContent 的对象调用真实 `scopedCSS`。测试替身提供标签名、非 Firefox 分支、trim 和错误记录，20 组输入均无 URL。以下摘录有区分度的解析结果，浏览器是否接受规则另查 [CSSOM 与计算结果](../framework-comparison/07-dom-css-lab.md)。

| 输入选择器 | 实际输出选择器 | 推导 |
| --- | --- | --- |
| `.x, .y` | `micro-app[name=a] .x, micro-app[name=a] .y` | 每段单独加前缀 |
| `body .x` | `micro-app[name=a] micro-app-body .x` | 用应用下的自定义标签替换 body |
| `html body .x` | `html body .x` | 先命中 rootSelectorREG，跳过整个分支，连 body 也保留 |
| `:root` | `:root` | 普通文档中的 CSS 自定义属性可能由宿主根提供给其他应用 |
| `:is(.x,.y)` | `micro-app[name=a] :is(.x,micro-app[name=a] .y)` | 函数内部逗号也被拆开，第二项多出前缀 |
| `[title="a,b"]` | `micro-app[name=a] [title="a,micro-app[name=a] b"]` | 字符串内逗号同样被切开，原先的 attribute 值已改变 |

最后两行值得亲自在 [formatSelector 第 110 行](../../packages/micro-app2/src/sandbox/scoped_css.ts#L110-L130)暂停。注释列出希望支持的语法，实际 replace 对嵌套括号和引号没有对应的状态记录。对 `:is`，额外前缀即便仍能匹配，也可能改变[选择器权重](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Cascade/Specificity)。在相同来源、同层、同重要性条件下，`.x` 从 0-1-0 变成 0-2-1。宿主后来写的 `.page .x` 只有 0-2-0。对比最终胜出的规则时应读完整选择器。

解析失败也有独立路径。输入 `.x{color:red;} .broken` 时解析器记录缺少左花括号。[commonAction](../../packages/micro-app2/src/sandbox/scoped_css.ts#L450-L475)在解析前就置 `__MICRO_APP_HAS_SCOPED__`，异常后清空解析器内部状态，保留原始文本。此例中前半条合法规则也没有获得前缀。节点上的标志只说明已经尝试处理。

### 规则命中仍有三个方向要查

1. **从应用向外。** 根选择器、[注释开关](../../packages/micro-app2/src/sandbox/scoped_css.ts#L387-L405)以及未经过转换的动态写入都可能影响宿主。检查压缩后下发的 CSS 是否仍保留[约定注释](../../packages/micro-app2/docs/zh-cn/scopecss.md)。
2. **从宿主向内。** 宿主 `.x` 一类选择器仍能匹配应用后代。继承值、CSS 变量和直接匹配要分开测。[先前实验](01-sandbox.validation.md)用非继承的边框宽度证明了宿主规则可以直接命中。若应用 A 包住插件 B，`micro-app[name=a] .x` 也可以命中 B 的后代。[本轮 nested 组](../framework-comparison/07-dom-css-lab.md)给 A 设左内边距 17px，B 设右内边距 21px。B 上实测同时出现 17px 和 21px，宿主两侧均为 0。兄弟应用测试不能覆盖父子嵌套。
3. **跨应用的名称。** [分组规则](../../packages/micro-app2/src/sandbox/scoped_css.ts#L287-L348)中的 media、supports、container、部分 layer 会继续处理内部规则。[@keyframes](../../packages/micro-app2/src/sandbox/scoped_css.ts#L220-L257)保留动画名，[@font-face](../../packages/micro-app2/src/sandbox/scoped_css.ts#L280-L285)处理声明而未给字体族加应用名。@import 作为无花括号规则消费，当前解析器没有递归下载并转换其目标文件。

拿真实提示做检验。[小说 toast.scss](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/components/toast/toast.scss#L1-L30) 与[播客 index.scss](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/assets/css/index.scss#L274-L287)都定义了 `fade-in-out`。当前四个关键帧的透明度相同，同名本身不能证明画面有错。要放大差异，在教学副本里只改 B 的中间透明度，观察 A 的 `element.getAnimations()[0].effect.getKeyframes()`，再交换插入顺序。普通文档中同一优先层的[同名关键帧规则](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@keyframes)采用后出现的定义。只查 A 的 animationName 看不出定义是否被替换。

## 4. 第一次写入有前缀，第二次为何影响宿主

在独立实验页的宿主、A、B 各放一枚 `.probe`，不提供其他边框样式。在 A 的 async mount 函数内执行以下操作，每个注释处暂停，从宿主读取三枚元素的 `getComputedStyle(node).borderTopWidth`。读完一个阶段再进行下一次写入。

```js
const style = document.createElement('style')
document.head.appendChild(style)
style.textContent = '.probe { border-top: 3px solid red }'
await new Promise(resolve => setTimeout(resolve, 0))
// 此时读取第一次观察后的 style.textContent 和三处边框
style.textContent = '.probe { border-top: 7px solid blue }'
await new Promise(resolve => setTimeout(resolve, 0))
// 再读一次，最后清理这个实验节点
style.remove()
```

[scopedCSS 第 493–517 行](../../packages/micro-app2/src/sandbox/scoped_css.ts#L493-L517)有两条路径。插入前已有非空文本就同步处理。空节点只注册 `childList: true` 的 [MutationObserver](https://developer.mozilla.org/en-US/docs/Web/API/MutationObserver/observe)。第一次回调先 disconnect，再读当时的文本，排除 data-styled 后才转换。两次写入若同处一个同步任务，回调可能只看到最后的文本。上面的任务间隔是为了把两个阶段分开。首次同步赋值到观察回调之间也存在时间差，不能由最终状态推断从未短暂命中。

| 写入方法 | [第 51 轮两条沙盒路径的观察](../framework-comparison/07-dom-css-lab.md) | 如何解释 |
| --- | --- | --- |
| 直接插入有文本的 style，或空节点首次补文本并等待观察 | 得到应用前缀 | 同步转换或一次观察 |
| 同一节点再换文本 | 可命中宿主 | 观察已断开，写入没有经过插入补丁 |
| 空节点带 data-styled，插入后填文本 | 可命中宿主 | 仅此延迟分支明确跳过。不要推广到所有插入前已有文本的 style |
| 空 style 上用 `sheet.insertRule` | 可命中宿主 | [该方法](https://developer.mozilla.org/en-US/docs/Web/API/CSSStyleSheet/insertRule)写入 CSSRuleList，未添加文本子节点 |
| head.append、replaceChild、片段直接插入 style、测试中的 insertAdjacentElement('afterend', style) | 规则得到作用域 | 这些路径都能把那枚 style 本身交给转换器 |
| innerHTML 产生的嵌套 style、片段中经 innerHTML 解析的嵌套 style | 可命中宿主 | 补节点标记和重写后代 CSS 是两件事 |

还有一种很有辨识度的移动操作。实验先让 A 处理一枚 style，再用 B 的 `head.appendChild` 插它。实际仍在 A。沿[上一章](11-dom-ownership.md)的入口检查时，先看节点上的 A 名字是否优先，再看旧的 scoped 标志和已经写入的前缀。仅仅把标签搬进另一棵树也不会自动把 CSS 内的 A 改成 B。

## 5. 为什么 DOM 回来了，CSSOM 规则却没回来

把同一枚 style 的身份、它的文本、当前关联的 sheet 和规则数分别保存。只对本例的同源内联样式读取 cssRules。

```js
function snapshot(style) {
  return {
    node: style,
    connected: style.isConnected,
    text: style.textContent,
    sheet: style.sheet,
    rules: Array.from(style.sheet?.cssRules ?? [], rule => rule.cssText),
  }
}
```

在挂载后、卸载完成、复挂完成各采一次。重新查询当前生效的 style，再比较 `before.node === after.node` 和 `before.sheet === after.sheet`。不要只拿旧引用取值。若需要测内存，采样后释放这些引用，调试工具保存对象也会影响结论。

1. [cloneContainer](../../packages/micro-app2/src/create_app.ts#L738-L751) 的 deep 为 true 时重新解析 HTML，false 时逐个转移原节点。UMD 普通卸载走后者，应用自己的清理钩子先运行。还能留下哪些标签取决于钩子做了什么。
2. 浏览器在 style 连接、断开或子文本变化时执行[样式块更新算法](https://html.spec.whatwg.org/multipage/semantics.html#update-a-style-block)。旧的关联样式表可以被移除。仅用 insertRule 写入的规则没有同步进 textContent。
3. 本地 MicroApp 的这条卸载路径没有逐条序列化 cssRules 再恢复的步骤。第 51 轮的 replay 组限制第二次 mount 不重复注入。UMD 普通卸载后复挂，纯 CSSOM 规则丢失。更强的对照是在同一枚 style 上先写文本，再用 insertRule 增加另一条规则。复挂只保留了文本定义的 mixtext，追加的 mixrule 消失。组件库如果在 mount 主动重放规则，结果会不同。

## 6. 卸载时要查五份状态

| 对象 | 引擎能做什么 | 还要检查什么 |
| --- | --- | --- |
| 可见容器 | [普通卸载](../../packages/micro-app2/src/create_app.ts#L534-L591)可能先转移 UMD 子节点，再 stop、发事件、清空容器。活动态直接 destroy 跳过这次 UMD 转存 | 外部浮层槽、宿主 body 上的滚动锁、焦点恢复目标均可能在容器外 |
| 隐藏容器 | [已完成加载的 KeepAlive](../../packages/micro-app2/src/create_app.ts#L631-L676)把节点转入临时 div，记录并释放部分副作用。显示时先换容器并重建快照，再通知 beforeshow，随后搬回节点 | 在 beforeshow 立即测量可能太早。先区分隐藏与完整卸载 |
| 事件与计时器 | [with](../../packages/micro-app2/src/sandbox/with/index.ts#L343-L361)按模式决定是否清计时器。[iframe](../../packages/micro-app2/src/sandbox/iframe/index.ts#L208-L242)在普通非 UMD 退出或销毁时移除执行环境 | [capture 与 once 案例](10-iframe-realm.md)表明监听需逐项验证。直接绑在长期存在的 body 上的监听、业务观察器、宿主持有的闭包，分别查实际注册和释放位置 |
| 外部样式缓存 | [sourceCenter](../../packages/micro-app2/src/source/source_center.ts#L31-L66)按 URL 存原文。[handleConvertStyle](../../packages/micro-app2/src/source/links.ts#L239-L256)缓存每个名字的解析文本，还能替换别的应用的前缀来复用 | [完全销毁](../../packages/micro-app2/src/create_app.ts#L594-L599)删除内联脚本记录和应用表项，没有逐 URL 清除外部 CSS。换版要核对 URL 与实际响应 |
| 宿主原型 | [with](../../packages/micro-app2/src/sandbox/with/index.ts#L229-L236) 与 [iframe](../../packages/micro-app2/src/sandbox/iframe/index.ts#L238-L245)在全局活动数归零时进入公共恢复函数 | 同一页面只关 A 时，B 仍在运行属正常。最后一个退出后必须逐方法比较 |

对照[安装代码](../../packages/micro-app2/src/source/patch.ts#L404-L450)、[createComment](../../packages/micro-app2/src/source/patch.ts#L696-L699)与[恢复表](../../packages/micro-app2/src/source/patch.ts#L795-L827)，最后一次退出后有四个入口没有对应的恢复赋值。[本轮实测](../framework-comparison/07-dom-css-lab.md)也观察到它们与启动前的函数引用不同。

- `Document.prototype.createComment`
- `Element.prototype.insertAdjacentElement`
- `DocumentFragment.prototype.append` 和 `prepend`

作为对照，`Node.prototype.appendChild` 可以恢复。这里证明的是**宿主方法身份仍有差异**。要判断残余包装是否改变宿主行为，还需用无应用名节点、有旧标记节点、同名新应用分别重放。要判断内存是否泄漏，再找从宿主到旧对象的实际引用链。

### 销毁后再放行一个 Promise

[effects 与 clean 组](../framework-comparison/07-dom-css-lab.md)在挂载时锁住宿主 body、给宿主的外部 div 登记捕获监听，并让宿主稍后兑现一个 Promise。退出后才放行该 Promise，再触发一次事件。两条沙盒路径都会留下 hidden 和新插入的外部节点。with 的监听再次响应，iframe 的计数没有再增长，但宿主检查仍能看到登记项。**没有收到回调，只能证明本次派发没有产生可见响应。**

对照组在应用卸载钩子里先将本次挂载的 active 置为 false，再恢复原值，并用同一函数、同一 capture 选项移除监听。异步回调在提交前检查 active。两条路径都不再追加节点，滚动锁和这条监听也得到清理。多实例会同时锁滚动时，还需用[上一章的共享释放策略](11-dom-ownership.md)。单实例的原值恢复不能代替并发协调。

**维护练习**　A、B 同时打开提示，给 A 的 style 用 insertRule 加一条非继承边框，关闭 A 后保留 B，再复挂 A，最后把两者销毁。每一步记录实际父节点、两栏和宿主的边框、style 文本与规则数、body 的行内样式、监听调用次数、五个原型方法的身份。只看页面是否空白，会同时漏掉宿主残留和复挂丢样式两类故障。

[返回 MicroApp 目录](README.md) · [核对浏览器记录](../framework-comparison/07-dom-css-lab.md) · [下一篇 · 事件登记与释放](13-event-listeners.md)
