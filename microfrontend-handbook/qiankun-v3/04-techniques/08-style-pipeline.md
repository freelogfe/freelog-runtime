# D8 动态 CSS 如何跟随应用一起加载和释放

[七篇目录](../README.md)　/　D 篇　隔离方案及其实现原理　/　4 节

A 打开时页码是红色。阅读器加载夜间皮肤把它改成绿色，排版库用 CSSOM 改成蓝色，最后一个批注组件又写成橙色。退出重进，四个 style 节点数量一样，关闭批注却露出绿色。为什么少了一条蓝色规则，谁应该把它恢复？

<a id="d8-1"></a>

## D8.1 资源转换

先修　[D7.2 运行期方案](07-css-boundaries.md#d7-2)　·　[C11.2 资源定位](../03-browser/11-css-layout-and-runtime.md#c11-2)

先把四次写入看成四个有位置的资源。每个资源至少记录原始来源、期望插入的位置、作用范围和持有者。入口解析时就能给基础样式分配位置。后到的分块可以先在正确位置放一个不会应用原始规则的占位节点，等转换完成再填入。否则只要网络返回顺序改变，同权重规则就会换赢家。

外链还有一个内联文本没有的变量，样式表本身的 URL。推一次可核对的路径。

```text
入口            https://reader.example/book/index.html
link            ./skin/base.css         → /book/skin/base.css
base 里导入      ./theme/day.css screen  → /book/skin/theme/day.css
day 里的图片     ../rice.png             → /book/skin/rice.png
```

若把 day 的原文搬进入口内联样式，图片可能相对于入口文档解析成 `/rice.png`。若换成 Blob，原始层级同样不能靠浏览器猜回来。每展开一层导入都要以这一层的源 URL 解析它引用的东西，再合并。内联 style 从对应文档的有效基址起算。保留 data URL、片段等特殊引用各自的语义。

可以选择保留原生 link，让浏览器负责缓存、媒体条件、错误和相对 URL。代价是运行时不能直接改写浏览器读到的每一条规则。也可以自己获取 CSS 后转换。后者需要满足跨源读取和内容安全策略，还要处理这些细节。

- 并行请求多个导入，按原始声明位置拼回去。用当前导入链检测循环，同一文件带不同条件导入两次时不能只保留第一次。
- `@import "day.css" screen` 展开后仍应受 screen 约束。涉及 layer、supports 时也要保留条件和层的顺序。仅替换 URL 片段可能留下悬空的条件。
- 在浏览器能看到可加载的原始 href 之前决定是否接管。隔离失败时，选择报告错误并不启用该表，或使用事先准备的受限皮肤。先放出原表再异步覆盖，哪怕只显示一帧也可能改变其他栏。

<a id="d8-2"></a>

## D8.2 动态写入

先修　[D8.1 资源转换](#d8-1)　·　[D5.4 动态资源](05-document-views.md#d5-4)

下面先把网络替换为可复用的 Promise，验证位置、规则和退出。四条都是同一个选择器和同一个属性，用不同颜色标出来源。只支持示例中的简单规则，不能拿 wrap 去包任意真实 CSS 文件。

```js
{
  const host = document.createElement('div')
  document.body.appendChild(host)
  const raw = new Map()
  let reads = 0
  function fetchRule(ink) {
    if (!raw.has(ink)) {
      reads++
      raw.set(ink, Promise.resolve('.tag { color:' + ink + ' }'))
    }
    return raw.get(ink)
  }
  async function open(id) {
    let active = true
    const pane = document.createElement('section')
    pane.dataset.q8 = id
    host.append(pane)
    const wrap = rule => '@scope ([data-q8=' + id + ']) {' + rule + '}'
    pane.innerHTML = '<style>' + wrap(await fetchRule('red')) +
      '</style><span class="tag">页码</span>'
    const span = pane.querySelector('span')
    const read = () => getComputedStyle(span).color
    const write = () => {
      const s = document.createElement('style')
      pane.append(s)
      return s
    }
    const colors = [read()]
    const chunk = write()
    const css = write()
    const widget = write()
    const pending = fetchRule('green')
    css.sheet.insertRule(wrap(await fetchRule('blue')), 0)
    const text = await pending
    if (active && pane.contains(chunk)) chunk.textContent = wrap(text)
    colors.push(read())
    widget.textContent = wrap(await fetchRule('orange'))
    colors.push(read())
    const replay = [...css.sheet.cssRules].map(r => r.cssText)
    css.remove()
    pane.insertBefore(css, widget)
    colors.push(read(), css.sheet.cssRules.length)
    css.textContent = replay.join('\n')
    colors.push(read())
    widget.remove()
    colors.push(read())
    console.log(id, colors, reads)
    return () => {
      if (!active) return
      active = false
      pane.remove()
    }
  }
  const first = await open('a')
  first()
  first()
  const second = await open('a')
  second()
  console.log(host.querySelectorAll('style').length, raw.size)
  raw.clear()
  host.remove()
}
```

入口 HTML 先提供红色。代码随后预留三个位置，蓝色通过 `insertRule` 先写入，绿色分块文本后填入更靠前的节点。两条规则同权重，读到蓝色。组件改写最后一个 style 的文本后读到橙色。

三种入口需要不同的接管点。新 style 接入时检查已有文本。已经接入的节点可能再被整个替换文本。CSS-in-JS 还可能专门插入一个空节点，再通过 sheet 写入规则。只监视节点新增看不到后者。构造样式表用 `replaceSync` 或 `replace`，再赋给 document 或 ShadowRoot 的 adoptedStyleSheets，甚至没有对应的 style 标签。要选支持哪些入口，并为未覆盖的入口准备约束或独立边界。

<a id="d8-3"></a>

## D8.3 样式归属

先修　[D8.2 动态写入](#d8-2)

示例把颜色当作唯一的原始资源编号，所以两轮只读取四次。真实系统更适合拆成三份记录。

| 记录 | 缓存依据 | A 退出时 |
| --- | --- | --- |
| 原始字节或请求 | 绝对 URL、版本、请求与授权域 | B 若仍有权且在等同一份结果，不能因 A 退出就取消它 |
| 已转换文本或 Blob | 上一行的身份，加转换版本、根和命名策略 | 最后一个持有者不再需要时才撤销共享 Blob URL |
| 实际节点与位置 | 实例、挂载代次、资源序号 | 只撤销 A 那一份，或在受控的缓存停用期保留恢复记录 |

把 A 的 style 本身交给 B 复用会把这个节点从 A 移到 B。应共享文本，让两个实例各有自己的位置。若两次申请来自同一实例且可以分别释放，用引用计数或两个独立凭据。仅以实例为键的集合表达的是“整实例退出才统一释放”。

<a id="d8-4"></a>

## D8.4 卸载和重放

先修　[D8.3 样式归属](#d8-3)　·　[D6.4 失效与重建](06-events-and-overlays.md#d6-4)　·　[C11.4 卸载与重建](../03-browser/11-css-layout-and-runtime.md#c11-4)

蓝色最容易丢。例子中断开只写过 CSSOM 的 style 再插回，Chrome 159 重新建立的表里有 0 条规则。它的文本从来没有保存那条蓝色规则。此时顶部橙色还在，光看画面完全看不出问题。

实验在断开前序列化了可读的规则，按原位置重新写回。删除橙色组件后应恢复蓝色。删掉 `css.textContent = replay.join(...)` 那行再运行，最后一个颜色会变成绿色。把 insertBefore 改成追加到末尾又会提前看到蓝色。前者丢规则，后者丢位置，修复手段不同。

真实恢复还要同时核对实例、代次和当前目标。旧链接的 load 在第二次挂载后才到，若仅按名字找当前 head，就可能把第一轮的样式写进新页面。由最初登记的持有者检查自己是否仍有效。缺少原始基址、目标根或授权时，不宜把未处理的 CSS 填进真实文档。演示里的 active 只保护分块填入，完整实现还要在每个异步边界和取消路径核对。

### 本章验收

将相同规则分别从 HTML、异步分块、CSSOM 和组件运行时写入。卸载两次后检查残留与复用。

本例两轮都应得到“红、蓝、橙、橙、0、橙、蓝”，读取次数始终为 4。第一次退出函数调用两遍不应重复释放。最后检查节点数为 0，原始缓存数为 4，再主动清除。二者分别回答“页面上还有没有生效的节点”和“下一次还能否复用请求结果”。

---

[← D7 怎样限制 CSS 的影响范围](07-css-boundaries.md)　·　[七篇目录](../README.md)　·　[D9 如何约束任务、订阅和长寿命资源 →](09-effects.md)
