# C11 样式为什么晚到、错位或在重挂后消失

[七篇目录](../README.md)　/　C 篇　浏览器和前端基础　/　4 节

A 的批注弹窗第一次打开字号是 22px，离屏幕左边 95px。关掉重开，字变小，还贴到了屏幕左边。看起来像一份丢失的 CSS。我们把两个变化分别触发，看看是否需要两种修复。

<a id="c11-1"></a>

## C11.1 动态样式来源

先修　[C10.3 继承与变量](10-css-cascade.md#c10-3)　·　[C7.4 页面时序](07-html-and-assets.md#c7-4)

浏览器拿到 CSS 的路径至少有下面几种。每走一条路径，都问它把活的规则保存在哪里、用什么动作更新。

| 初始操作 | 活的规则在哪里 | 下一次写入会发生什么 |
| --- | --- | --- |
| `<link rel="stylesheet">` | 对应外链表及其导入表 | 改 href 可能触发另一轮加载。旧表的运行时修改不会写回服务器 |
| `<style>` 的文字 | 浏览器根据文字构造的表 | 重新赋值 textContent 会按新文本建立规则 |
| `sheet.insertRule(rule, i)` | CSSOM 中的规则列表 | 改规则列表不要求往 DOM 补写文本。忽略 i 时默认插到开头 |
| `new CSSStyleSheet()` | JavaScript 持有的构造表 | replaceSync 整体替换内容，加入 document 或 shadowRoot 的 adoptedStyleSheets 后才在相应范围使用 |

CSS-in-JS 库可能在组件挂载时创建空 style，在第一个按钮出现时插一条规则，再在组件变色时修改已有声明。DOM 中只见一个空标签，并不能认定没有样式。反向也成立。第一次 style 有完整文本，后来通过 CSSOM 修改出来的效果可能根本不在原字符串里。

构造表可以被同份文档下的多个影子根采用。一处修改，共用者都可能改变。移除某个组件时要判断谁还在使用。不能直接把整个 document.adoptedStyleSheets 置空。replaceSync 适用于构造表，不能拿它更新任意外链表，也不要依赖它同步获取 `@import`。

<a id="c11-2"></a>

## C11.2 资源定位

先修　[C11.1 动态样式来源](#c11-1)

阅读器的原始页面在 `/reader/index.html`，声明 `<link href="./css/main.css" rel="stylesheet">`，其中写了以下导入。

```css
/* /reader/css/main.css */
@import "./paper/night.css" screen;

/* /reader/css/paper/night.css */
@font-face { font-family: Reader; src: url("./Reader.woff2") }
.note { background-image: url("../images/grain.png") }
```

浏览器先用页面基址得到 main.css 的地址，再按 main.css 找到 night.css，最后以 night.css 为基准分别算出 `/reader/css/paper/Reader.woff2` 和 `/reader/css/images/grain.png`。若直接把 night.css 的内容粘到 main.css 再算，字体路径少了一级 paper。

普通内联 style 里的相对地址依据宿主文档的基址，包括适用的 base 元素。把字符串从另一个站点复制进来，没有把那个站点的基址一起搬来。生成 blob 样式表同样会失去原外链的目录结构，不能用 `blob:…` 推算相邻文件。应在改变来源之前按声明各自所在的文件计算真实 URL。

link 的 load 可以作为样式资源就绪的证据，不能证明字体已经选中、图片解码完毕或用户已经看见弹窗。字体可能要等目标文字出现才发请求。排查时查实际请求、响应类型、跨域策略、`document.fonts.load('22px Reader', '批注')` 的返回值及字体面是否提供这些字形。主样式加载失败、某个嵌套资源失败、样式媒体条件不匹配，需要分别确认。

<a id="c11-3"></a>

## C11.3 布局和绘制

先修　[C11.2 资源定位](#c11-2)

运行下面的代码。要求普通空白页、没有额外根字号和容器变换。每次输出样式表文本长度、规则数、字号和元素在视口中的左坐标。

```js
{
  const style = document.createElement('style')
  document.head.append(style)
  const pane = document.createElement('div')
  pane.style.cssText = 'position:absolute;left:80px;top:40px;transform:translateX(10px)'
  pane.innerHTML = '<span class="q11" style="position:fixed;left:5px;top:6px">批注</span>'
  document.body.append(pane)
  style.sheet.insertRule('.q11 { font-size: 22px }')
  const label = pane.firstElementChild
  const read = () => console.log(style.textContent.length, style.sheet.cssRules.length,
    getComputedStyle(label).fontSize, label.getBoundingClientRect().left)
  read()
  pane.style.transform = 'none'
  read()
  style.remove()
  console.log(style.sheet === null)
  document.head.append(style)
  read()
  style.remove()
  pane.remove()
}
```

本机 Chrome 159 第一次输出 `0,1,22px,95`。数字 95 由容器的 80、变换的 10 和面板自身的 5 组成。非 none 的 transform 让祖先成为固定定位后代的包含块。去掉变换后，面板相对于视口定位，第二次得到 `0,1,22px,5`。规则还在，字号完全没动。

读坐标时先分清四个问题。

1. 哪些声明胜出、哪些值继承？这是样式计算。字体改变会改变字形尺寸。
2. 元素依哪个包含块确定大小和位置？布局要计算盒子。`getBoundingClientRect` 给出考虑变换后的视口坐标。连续写样式又立刻读几何，可能迫使浏览器提前完成待处理的计算。
3. 这块区域能画出来吗？滚动容器的裁剪和祖先的层叠上下文是两条限制。给后代一个很大的 z-index，不能抹掉祖先裁剪，也不能任意越过祖先所属的层叠上下文。
4. 哪些结果可以复用到下一帧？有些变换可以由合成阶段更新，无需每帧重新排版。浏览器是否分层由实现决定，不能把 transform 当成独立 GPU 层的保证。

用 `dialog.showModal()` 或合适的原生弹出层可以进入所属文档的顶层，从而摆脱普通祖先的一部分绘制限制。DOM 父节点仍在原位置。若所属文档是 iframe，这个顶层仍在 iframe 的视口范围内。

再给 pane 一个固定的小尺寸，配置 overflow 为 hidden，分别保留和移除变换。若面板的定位包含块是 pane，它伸出该框的部分可能被截掉。若固定定位已经回到视口，即使 DOM 祖先没变，这个祖先也未必还能用相同方式裁剪它。排查时把坐标和可见范围都记录下来。一个元素可能有正确的矩形，却只有一半画得出来。

<a id="c11-4"></a>

## C11.4 卸载与重建

先修　[C11.3 布局和绘制](#c11-3)　·　[C9.4 移出容器的交互](09-events-and-focus.md#c9-4)

最后两次观察发生在移除样式节点前后。节点一旦脱离页面，实验里 `style.sheet === null`。把原来那个节点插回，浏览器根据空文本重新建表，规则数量为 0，字号退回页面默认值，本机是 16px。坐标仍为 5。

保存 `style.outerHTML` 也只会留下空壳。若要复现原界面，至少要在脱离前明确哪些规则来自可重放的文件、哪些只存在于运行时规则列表中。还需保留它们和其他表的相对顺序。最后重新找到弹层锚点，核对滚动位置、祖先变换和字体加载后的尺寸。

### 本章验收

一处弹窗同时发生字体变化和位置变化，分别找到规则来源与几何原因。

第二行与第一行的规则数、字号相等，坐标却变了，应先查包含块。最后一行与第二行的坐标相等，规则数由 1 变 0，应追踪 insertRule 的内容与恢复时机。把同一份 HTML 重插一遍无法同时恢复这两类状态。

---

[← C10 一个按钮最后为什么是这个颜色](10-css-cascade.md)　·　[七篇目录](../README.md)　·　[C12 哪些操作由浏览器替页面执行 →](12-navigation-and-io.md)
