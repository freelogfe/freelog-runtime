# C8 创建节点、拥有节点、把节点插入页面有什么区别

[七篇目录](../README.md)　/　C 篇　浏览器和前端基础　/　4 节

书架 H 有两个阅读器，A 显示第 7 页，B 显示第 42 页。A 的菜单刚创建时还没出现在页面里，后来却挂到了 B。开发者检查 `menu.ownerDocument`，发现它一直没变。这个检查能排除串栏吗？

<a id="c8-1"></a>

## C8.1 节点模型

先修　[C7.2 词法分析与树构造](07-html-and-assets.md#c7-2)　·　[B3.1 文档和节点身份](../02-isolation/03-dom-surface.md#b3-1)

先把浏览器提供的对象拆开。Document 是一份文档，Element 有标签和属性，Text 保存一段文字。它们都是 Node，能参加树上的父子关系。按钮的原型链在普通页面上大致如下。

```text
HTMLButtonElement → HTMLElement → Element → Node → EventTarget → Object
```

沿原型链能找到 `appendChild`、`addEventListener`，不代表把这些函数拷贝到普通对象上，就能获得浏览器维护的子节点表。浏览器方法还会核对真实接收者。用 `Node.prototype.appendChild.call({}, node)` 无法造出父节点。设计文档代理时，这会直接影响方法应该绑定给谁。

假设 `const n = document.createElement('button')`。此时必须分别问四个问题。

| 表达式 | 初值 | 它回答什么 |
| --- | --- | --- |
| `n.ownerDocument` | 当前 document | 它关联哪份文档。Document 自身的 ownerDocument 为 null |
| `n.parentNode` | null | 眼下直接挂在哪里 |
| `n.getRootNode()` | n | 只沿这棵树向上，最终到哪里 |
| `n.isConnected` | false | 沿包含影子宿主的连接关系能否到达 Document |

把 n 放入 DocumentFragment，父节点和根变为片段，仍未接入页面。把片段插进 A，片段的孩子按顺序被取走，片段自身留空。`<template>` 把可供复制的内容放在自己的 `content` 片段中。不要从 template 元素的普通 childNodes 寻找那些按钮，也不能假定模板内容与当前可见页面拥有同一个文档。

<a id="c8-2"></a>

## C8.2 查询算法

先修　[C8.1 节点模型](#c8-1)

假设 A、B 各有一个 `<button class="open">`。从 document 开始查询会按树序找到第一个匹配，A 先出现就先取到 A。`B.querySelector('.open')` 把候选限制到 B 的后代。它不会根据调用代码的来源自动选择 B。

这里有个更细的区别。若 B 处在 `body` 下，`B.querySelector('body .open')` 仍可匹配后代。候选按钮在 B 内，但匹配祖先条件时可以看到 B 外面的 body。要表达“B 的直接孩子”，写 `B.querySelector(':scope > .open')`。普通元素的 querySelector 返回匹配的后代，需要检查 B 本身时用 `B.matches(...)`。

给两栏写相同的 id 还会违反一个树内 ID 唯一的要求。`document.getElementById('page')` 返回树序中的首个匹配，不会替调用者消歧。固定结构通常可用容器加局部 data 属性。

还有一类看似“缓存没清”的故障。`querySelectorAll` 取得的是一次查询的静态 NodeList，里面的对象仍然可以移动。`getElementsByTagName`、`children` 返回实时集合，读取时随树变化。需要边遍历边移动所有孩子时先 `Array.from(collection)` 固定一份序列，或反复取 firstChild，免得下标前进和集合缩短一起漏掉元素。

<a id="c8-3"></a>

## C8.3 写入与迁移

先修　[C8.2 查询算法](#c8-2)

在空白 HTML 页控制台运行。这里特意放进一个同源、未导航到别处的 iframe，用它比较两份文档。先预测最后两行。

```js
{
  const a = document.createElement('section')
  const b = document.createElement('section')
  document.body.append(a, b)
  const fragment = new DocumentFragment()
  const n = document.createElement('button')
  n.append('第 7 页')
  fragment.append(n)
  const fixed = a.querySelectorAll('button')
  const live = a.getElementsByTagName('button')
  console.log(n.getRootNode() === fragment, n.isConnected, n.ownerDocument === document)
  a.appendChild(fragment)
  console.log(fragment.childNodes.length, fixed.length, live.length)
  const saved = a.querySelectorAll('button')
  b.insertBefore(n, null)
  console.log(saved[0] === n, live.length, a.contains(n), b.contains(n))

  const frame = document.createElement('iframe')
  document.body.append(frame)
  const other = frame.contentDocument
  const copy = other.importNode(n, true)
  const moved = other.adoptNode(n)
  console.log(copy === n, moved === n, n.ownerDocument === other,
    n.parentNode, n instanceof frame.contentWindow.HTMLButtonElement)
  other.body.append(n)
  console.log(n.isConnected, b.contains(n), other.querySelector('button') === n)
  a.remove()
  b.remove()
  frame.remove()
}
```

A 中首次插入产生 `0,0,1`。片段已经空了，旧查询仍为空，实时集合里出现了一个按钮。`insertBefore(n, null)` 把同一个按钮移动到 B 末尾，等价于在该位置追加。存过按钮的 saved 仍指向它，A 的实时集合已经归零。

`cloneNode(true)` 在原文档关系下复制节点和后代。`other.importNode(n,true)` 在另一份文档中创建副本。两种复制都不会替你拷贝通过 addEventListener 登记的回调。`adoptNode` 则把原对象摘下、改关联文档，返回同一个对象。此刻它仍未接入目的树。跨文档直接插入也会由浏览器按需要接纳节点。

换成 `b.innerHTML = a.innerHTML` 会重新解析字符串，得到另一批对象。`append`、`insertAdjacentHTML` 和 `replaceChildren` 各有自己的原生步骤，浏览器没有义务通过对象上被应用覆盖的 `appendChild` 来实现它们。最终 HTML 一样，经历的方法、对象身份和监听器可能全部不同。

<a id="c8-4"></a>

## C8.4 树的边界

先修　[C8.3 写入与迁移](#c8-3)　·　[C1.2 Realm 与内建对象](01-browsing-context.md#c1-2)

影子树里的按钮可以同时满足三个条件。它的 `getRootNode()` 是 ShadowRoot，`getRootNode({composed:true})` 是宿主所在的文档，`ownerDocument` 仍是那份文档。给外壳的轻 DOM 孩子分配 `slot` 后，渲染时它能出现在槽位，原来的 parentNode 却仍指向外壳。检查插槽分配看 `assignedSlot`。不要用屏幕位置倒推 DOM 祖先。

用阅读器模板复制一个翻页按钮，把它交给书架提供的默认槽。先预测按钮能否出现在 shadow.querySelector 的结果里。

```js
{
  const template = document.createElement('template')
  template.innerHTML = '<button>翻到第 8 页</button>'
  const src = template.content.firstElementChild
  const copy = document.importNode(template.content, true)
  const button = copy.firstElementChild
  console.log(template.childNodes.length, src.ownerDocument === document,
    button.ownerDocument === document, button === src)
  const host = document.createElement('div')
  document.body.append(host)
  const shadow = host.attachShadow({ mode: 'open' })
  shadow.innerHTML = '<slot></slot>'
  host.appendChild(copy)
  console.log(button.assignedSlot === shadow.firstChild,
    button.parentNode === host, shadow.querySelector('button'))
  host.remove()
}
```

第一行是 `0 false true false`。template 的普通孩子列表为空，模板中的节点关联另一份文档。importNode 把副本建在当前文档中。第二行是 `true true null`。按钮被分给了影子树里的槽，仍是外壳的直接孩子，影子根的普通查询找不到它。这里既没有复制第二个可见按钮，也没有把原按钮移动到 slot 之下。

跨文档的 n 更能说明问题。接纳它后，`n.ownerDocument.defaultView` 指向目标文档的窗口，但在本例 Chrome 中，`n instanceof frame.contentWindow.HTMLButtonElement` 为 false。移动浏览器对象没有重新创建持有它的 JavaScript 包装对象和原型链。验证同类元素应根据目的选用 `nodeType`、`localName`、`namespaceURI` 或实际接口能力，不能只拿当前窗口的构造器比较。

同源环境中，传给库一个真实元素，也会让它有机会经 `ownerDocument` 找到真正的文档和相应窗口。仅替换外围代码拿到的 document，不能改变这些原生引用。跨源 iframe 则另受同源策略限制，前面的直接读写不再成立。

### 本章验收

把同一个节点从左移到右，再跨文档迁移，逐次写出对象身份、文档、父节点和查询结果。

按最后三步检查。移到 B 时 saved 中仍是原对象，所属文档仍为 H，parent 是 B，A 不再包含它。接纳后 copy 是副本，moved 与 n 相同，所属文档改为 other，父节点为 null。插入 other.body 后已连接，B 查不到它，other 可以找到原对象。要定位串栏，至少同时记录实际父节点和查询起点。

---

[← C7 HTML 字节怎样变成可以执行的页面](07-html-and-assets.md)　·　[七篇目录](../README.md)　·　[C9 监听绑在哪里，弹层为什么收不到事件 →](09-events-and-focus.md)
