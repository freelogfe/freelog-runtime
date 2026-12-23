# B4 CSS 要隔离哪些规则及其影响

[七篇目录](../README.md)　/　B 篇　沙盒的范围与验收标准　/　5 节

假设已经做到 A 只能查询自己的节点。现在给 A 的按钮设红色，B 的按钮也红了。开发者没有读过 B 的节点，这件事为什么仍会发生？

浏览器把样式规则应用到它们能匹配的元素。规则所在的 style 节点和被命中的元素，无须有父子关系。先用一个会失败的页面确定要保护的东西。

<a id="b4-1"></a>

## B4.1 两个方向的样式干扰

先修　[B1.3 判定单位](01-contract.md#b1-3)　·　[B1.4 统一对照环境](01-contract.md#b1-4)

把下面保存为独立 HTML 打开。检查三个按钮，然后按注释逐行改动。

```html
<!doctype html>
<style>
  #shelf { --paper: wheat }
  .buy { background: var(--paper, white) }
</style>
<main id="shelf">
  <button class="buy">H</button>
  <section id="left">
    <style id="skin">.buy { color: maroon }</style>
    <button class="buy">A</button>
  </section>
  <section id="right"><button class="buy">B</button></section>
</main>
<script>
  const sample = () => [...document.querySelectorAll('.buy')].map(b => {
    const css = getComputedStyle(b)
    return [b.textContent, css.color, css.backgroundColor]
  })
  console.table(sample())
  document.querySelector('#skin').textContent = '#left .buy { color: maroon }'
  console.table(sample())
</script>
```

第一次三个按钮都收到 A 的前景色。第二次只剩 A 命中那条规则，但三个按钮的背景依旧来自宿主的纸张颜色。限制了 A 向外影响的范围，另一个方向仍然存在。把宿主的变量改成黑色，再看看是否符合阅读器的夜间模式契约。

把方向写清。应用专用按钮规则只服务本实例。宿主购买按钮的规则不得意外改变插件内部。特意声明的主题色可以从 H 进入 A 和 B。同名两个实例不能仅凭应用名共用一组私有规则。

<a id="b4-2"></a>

## B4.2 作用范围和视觉结果

先修　[B4.1 两个方向的样式干扰](#b4-1)　·　[B3.1 文档和节点身份](03-dom-surface.md#b3-1)

“红色没了”至少有四种解释，决定该检查哪个系统。

| 先查什么 | 可能看到的结果 | 再问什么 |
| --- | --- | --- |
| 样式表是否存在 | 外链还没加载，或规则解析失败 | Network、style 文本和 cssRules 是否一致 |
| 选择器是否命中 | 弹层已移到 body，失去左栏祖先 | 当前树根、祖先、条件规则是否满足 |
| 最终声明从哪来 | 匹配了红色，但被其他声明覆盖 | 来源、重要性、层、优先级、作用域和顺序 |
| 最终画面如何 | 计算值正确，按钮在别的层下面 | 外接矩形、裁剪、滚动、堆叠和命中测试 |

单靠截图看不出哪条规则获胜。只看计算样式又可能漏掉一个完全无法点击的按钮。可在上页追加这个探针。

```js
const target = document.querySelector('#left .buy')
const box = target.getBoundingClientRect()
const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
console.log(getComputedStyle(target).color, box.width, hit === target || target.contains(hit))
```

测量前保证按钮在视口内。中心点可能被子元素覆盖，所以上面同时检查后代。中心一点通过也不能证明整个按钮都可用。

<a id="b4-3"></a>

## B4.3 样式来源清单

先修　[B4.2 作用范围和视觉结果](#b4-2)

很多方案在首次 HTML 加载时处理 style 和 link。等到点击下拉框，组件才写入第一条菜单规则。现在再检查一次。

| 写入路径 | 需要记录的内容 |
| --- | --- |
| 初始 style、外链 link、@import | 生效顺序、原始地址、媒体条件、加载和失败通知 |
| 元素 style 属性、style.setProperty、cssText | 目标节点是谁，能否经共享祖先影响后代 |
| 运行时新增 style、替换 textContent 或 innerHTML | 空节点插入和后写文本分两次发生 |
| CSSStyleSheet 的 insertRule、deleteRule、replace、replaceSync | 规则改变时可能根本没有新增 DOM 节点 |
| adoptedStyleSheets 与构造样式表 | 表由哪些根采用，多个根是否持有同一对象 |
| CSS-in-JS、组件库运行时 | 最终走的是哪个原生入口，缓存以组件、实例还是文档为键 |

做一个等价输入，把第一次的 `.buy` 规则改为给空 style 的 sheet 调用 insertRule。检查 style.textContent，再检查 sheet.cssRules.length。能看到规则但看不到对应文本的情况下，仅保存 HTML 不能准确重建样式。

<a id="b4-4"></a>

## B4.4 共享名称和地址

先修　[B4.3 样式来源清单](#b4-3)

再构造两份都叫 `turn` 的翻页动画，一份向右、一份向左。在同一规则环境中，两个按钮的选择器即使完全不同，`animation-name: turn` 仍可能解析到同一组关键帧。现在给其中一份改名却忘了同步改引用，按钮可能静止。这是**定义与使用之间的关系**，和按钮选择器是两件事。

给 @font-face 与 font-family、@property 与自定义属性、@layer 的顺序声明和层内规则、计数器名称与使用者分别重复实验。它们对同名的处理各有规则，不能从动画结果类推。跨文档、Shadow 树、普通树需要分开测。

最后测试地址。`/books/17/css/page.css` 内的 `url(../paper.png)` 原本指向 `/books/17/paper.png`。把文本复制到 `/shelf/index.html` 的 style 后，仍然相同的字符串可能已指向 `/paper.png`。样式隔离处理必须把资源地址也纳入回归。

<a id="b4-5"></a>

## B4.5 生命周期与浮层

先修　[B4.4 共享名称和地址](#b4-4)　·　[B3.4 交互与浮层](03-dom-surface.md#b3-4)

按时间记录首次挂载、懒加载、打开弹层、切换主题、关闭 A、重挂 A。每一步给 H、A、B 分别记录命中规则、计算值、菜单位置、样式表数量与顺序。

假如菜单移出 left 后不再红，解决办法之一是给浮层根分配同一实例的样式范围。把规则直接改回全局则会让第一次实验重新失败。若 A、B 共用一张基础表，A 关闭时删除它又会让 B 失去样式。还应把一次网络响应故意拖到关闭后，再测试是否重新插入旧规则。

### 本章验收

给出结论“选择器加前缀后隔离完成”，列出至少四个独立反例。上面已能得到宿主样式向内、变量沿树继承、关键帧重名、运行期 CSSOM 写入、跨容器菜单和资源基址变化。选其中两个，只改变一个条件，写出改变前后应该记录的不同读数。

---

[← B3 DOM 要隔离哪些节点和操作](03-dom-surface.md)　·　[七篇目录](../README.md)　·　[B5 DOM 清空以后还有哪些影响 →](05-resources-and-trust.md)
