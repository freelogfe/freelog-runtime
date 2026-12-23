# D7 怎样限制 CSS 的影响范围

[七篇目录](../README.md)　/　D 篇　隔离方案及其实现原理　/　4 节

书架 H 希望所有批注文字都用绿色，A 希望自己的批注带深蓝色底，B 不希望被 A 改色。还有一个不便取消的要求，H 配置的纸张颜色要能传给两个阅读器。只说“隔离样式”还无法选方案。要先定三件事，哪一方的选择器能找进来，哪一方的规则能影响外面，哪些值允许继承。

<a id="d7-1"></a>

## D7.1 构建期方案

先修　[C10.4 作用域与命名](../03-browser/10-css-cascade.md#c10-4)　·　[D5.1 隔离范围](05-document-views.md#d5-1)

假设 A、B 都使用同一套页面代码。构建工具可以把模块中的 `.note` 和模板里引用的类名一起换成 `.note_l3f9`。书架的 `.note` 不再选中它。书架的 `button`、`[role=dialog]` 仍有可能选中它。两份相同构建产物还会得到一样的类名。组件库若直接向文档插入 `.mask`，没有经过这次编译，也就得不到那串名字。

另一种思路是保留类名，给 A 的选择器指定必须出现的祖先。假定 A 的挂载点为 `[data-pane=a]`。

```css
/* 输入 */
.note, :is(.mask, .drawer) > button { color: navy }

/* 只在整段前拼一次会让逗号右边逃走 */
[data-pane=a] .note, :is(.mask, .drawer) > button { color: navy }

/* 分别处理选择器列表中的两项 */
:where([data-pane=a]) .note,
:where([data-pane=a]) :is(.mask, .drawer) > button { color: navy }
```

普通属性前缀额外贡献一个类级权重，可能打乱与原有规则的胜负。这里用 :where 消掉额外权重。选择器列表外层的逗号将两项分开，:is 里的逗号属于同一项。直接 split 会弄坏第二项。

还有更根本的问题。`[data-pane=a] body` 匹配不到作为 A 祖先的 body，`:root` 在普通文档中仍然指向文档根。若业务约定 body 上的变量声明实际想表达“本栏的默认值”，可以显式改到挂载点。若业务想锁整个页面滚动，应向宿主申请滚动锁。把两种 body 规则机械地换成相同根，会改变其中一种语义。

<a id="d7-2"></a>

## D7.2 运行期方案

先修　[D7.1 构建期方案](#d7-1)

运行时取到文本后，可以解析成规则树，进入 @media、@supports 等容器改写普通选择器。遇到 @keyframes 不能把 from、to 当普通元素。字符串、注释、函数参数里的逗号和花括号也不能直接当分隔符。动态写入的 CSS 还要走同一套转换。

浏览器支持 @scope 时，可以让浏览器在匹配规则时检查边界。下面假设 A 内部还嵌着另一个阅读插件。

```css
@scope ([data-pane=a]) to ([data-plugin]) {
  :scope { --ink: navy }
  @media screen { .note { color: var(--ink) } }
}
```

对 A 内一个普通 note，向上可以找到作用域根，途中没跨过下界，媒体条件也满足，规则参加层叠。嵌套插件根和它的后代被下界排除。但 --ink 仍可能沿祖先继承进去。若两个作用域都能选中同一个 note，来源、层、特异性等相同才轮到比较离哪个作用域根更近。A 内的一个高权重全局规则仍然可能赢。

作用域起点不会像直接加属性前缀那样增加内部 `.note` 的特异性。显式写入内部选择器的 `:scope` 另有自己的伪类权重。使用前可在小样式表中写入一条作用域规则，检查 cssRules 和计算结果。遇到不能解析的浏览器，整个分组可能都失效。

<a id="d7-3"></a>

## D7.3 浏览器边界

先修　[D7.2 运行期方案](#d7-2)

在空页面执行一轮四选一实验。让宿主写文字颜色，应用写背景色，宿主外侧再留一个同名元素。最后读取宿主变量。应用背景单独占一个属性，这样不会因为层叠竞争而把“被覆盖”误判成“从来没有匹配”。

```js
{
  for (const mode of ['前缀','scope','shadow','frame']) {
    const shelf = document.createElement('div')
    document.body.append(shelf)
    shelf.style.setProperty('--paper', 'gold')
    shelf.innerHTML = '<style>.q7 {color: green}</style><i class="q7"></i>'
    const pane = document.createElement(mode === 'frame' ? 'iframe' : 'section')
    pane.className = 'q7-app'
    shelf.append(pane)
    const area = mode === 'shadow' ? pane.attachShadow({mode:'open'}) :
      mode === 'frame' ? pane.contentDocument.body : pane
    const rule = mode === '前缀' ? '.q7-app .q7 { background-color: navy }' :
      mode === 'scope' ? '@scope (.q7-app) { .q7 { background-color: navy } }' :
      '.q7 { background-color: navy }'
    area.innerHTML = '<style>' + rule + '</style><span class="q7">批注</span>'
    const label = area.querySelector('span')
    const css = label.ownerDocument.defaultView.getComputedStyle(label)
    console.log(mode, css.color, css.backgroundColor, css.getPropertyValue('--paper'),
      getComputedStyle(shelf.querySelector('i')).backgroundColor)
    shelf.remove()
  }
}
```

Chrome 159 默认浅色页面实测，最后一列读取的是同名 i 元素。

| 处理方式 | 内部文字 | 内部背景 | 内部 --paper | 外部背景 |
| --- | --- | --- | --- | --- |
| 前缀 | 绿 | 深蓝 | gold | 透明 |
| @scope | 绿 | 深蓝 | gold | 透明 |
| Shadow DOM | 默认黑 | 深蓝 | gold | 透明 |
| 同源空 iframe | 默认黑 | 深蓝 | 空 | 透明 |

前两行限制了应用背景规则向外匹配，宿主普通选择器仍能向内匹配。第三行把选择器的查找范围分开，影子宿主的可继承属性却仍可进来。应用还可通过 `part` 指明允许外部用 `::part` 设置的部分。若改用 slot 分发宿主元素，那些元素仍属于外面的树，仍可能被外部选择器命中。

最后一行甚至连继承链也断了。即便同源允许脚本访问 contentDocument，两个文档仍独立计算样式。要传纸张颜色，可以显式设置子文档根上的变量。读取内部元素的样式也使用了它自己的 window。

<a id="d7-4"></a>

## D7.4 名称和布局

先修　[D7.3 浏览器边界](#d7-3)　·　[D6.1 选择弹层根](06-events-and-overlays.md#d6-1)

把 A 和 B 同时设成 `data-name="reader"`。若范围根仅为 `[data-name=reader]`，A 的规则可以分别以两栏为起点。给实例各配一个稳定标识，再只对 A 写 `@scope ([data-pane=a])` 是另一项独立选择。不同的 DOM 容器本身不能替你做这一步。

做完上面的匹配实验，再补三项对照。

1. 两栏各定义名为 turn 的关键帧，分别向左和向右。若定义在同一文档的顶层，后面的同名定义可能决定两边的动作。对定义和动画引用一起改名，再取实际动画的关键帧检查方向。
2. 给两个同名字体面加载不同字形，核对实际使用的字形、字重和请求。共享层名还可能合并到同一个层次顺序中。专有名称按应用或实例区分，只有明确共享的设计系统使用公共名。
3. 把 A 的弹层从栏内移到 body。如果选择器不再命中且 --paper 也丢了，就为 A 建专属托盘，把它纳入允许的根，并同步需要的变量。通过增加选择器权重无法使一个不在范围内的节点进入范围。

### 本章验收

同一组冲突样式分别经过前缀、@scope、Shadow DOM 和 iframe，对比内外两个方向的计算结果。

四组都能保护外部元素的背景。要让书架普通类名也碰不到内部标签，实验中可用影子树或独立文档。还希望自然继承纸张变量，影子树满足这组条件。若把宿主的绿色从直接匹配改成祖先上的可继承 color，就应重新预测第三行，它也可能变成绿色。

---

[← D6 弹窗跨出应用以后谁管理它](06-events-and-overlays.md)　·　[七篇目录](../README.md)　·　[D8 动态 CSS 如何跟随应用一起加载和释放 →](08-style-pipeline.md)
