# C1 浏览器给一张网页提供了哪些边界

[七篇目录](../README.md)　/　C 篇　浏览器和前端基础　/　4 节

在书架上插入两个 div，里面都能画出完整应用。换成两个 iframe，看起来也差不多。浏览器到底多造了什么？

先分别观察三个问题。谁提供运行代码的全局环境，谁保存节点和样式，谁有权限取得另一边的对象。三者的答案可以不同。

<a id="c1-1"></a>

## C1.1 导航创建了什么

先修　[B1.1 沙盒定义](../02-isolation/01-contract.md#b1-1)

从一次新页面导航开始。把能承载一系列文档的环境称为**浏览上下文**。一个标签页有顶层浏览上下文，iframe 可以建立嵌套的浏览环境。一份活动文档有相应的 DOM 树和脚本运行环境。普通 div 只是在已有树里多了节点。

```text
顶层浏览环境
  外部可见的 WindowProxy ──→ 当前窗口 Window ──→ 当前 Document
                                   ├─ div A、div B
                                   └─ iframe 元素
                                        ↓
                           子 WindowProxy ──→ 子 Window ──→ 子 Document
```

为什么图中要多画 WindowProxy？假如在 H 里保存了子窗口的引用，然后 iframe 导航去了下一本书。宿主需要一条仍能指向那个窗口位置的引用，而新文档又应该有自己的环境。浏览器提供一层稳定的转发对象，随导航更新背后的窗口，并按访问者和目标的来源限制可用操作。这是浏览器内建行为，与稍后用 JS new Proxy 实现的代理要分开。

在 HTTP 提供的空白测试页运行以下整段代码。

```js
async function changeBook() {
  const f = document.createElement('iframe')
  const loaded = () => new Promise(ok =>
    f.addEventListener('load', ok, { once: true }))
  let done = loaded()
  f.srcdoc = '<p>第一本</p>'
  document.body.append(f)
  await done
  const w = f.contentWindow, doc = f.contentDocument
  w.bookmark = 7
  done = loaded()
  f.srcdoc = '<p>第二本</p>'
  await done
  console.log(w === f.contentWindow, doc === f.contentDocument,
              w.bookmark, doc.body.textContent, w.document.body.textContent)
  f.remove()
}
changeBook()
```

两次 srcdoc 都在未加限制的同源 iframe 中。预期 true、false、undefined、第一本、第二本。外部窗口引用稳定，旧文档引用没有自动改指向新文档。保留 doc 的人还能够读旧内容。换成同文档的片段导航又不需要更换文档。由此可见，只比较窗口引用无法确认是否还是同一代应用。

<a id="c1-2"></a>

## C1.2 Realm 与内建对象

先修　[C1.1 导航创建了什么](#c1-1)

再观察纯 JavaScript。一个 **Realm** 提供一套内建对象、全局对象和全局环境等。直观地想，每个独立页面都有自己的 Array、Object、Function 这一套基础材料。调用函数时建立的执行上下文记录这次运算所需的信息。连续调用一百次普通函数，会有许多次调用，却不会因此制造一百套数组原型。

```js
const f = document.createElement('iframe')
document.body.append(f)
const child = f.contentWindow
const list = new child.Array(7, 42)
console.log(Array === child.Array)                 // false
console.log(list instanceof Array)                // false
console.log(list instanceof child.Array)          // true
console.log(Object.getPrototypeOf(list) === child.Array.prototype) // true
console.log(Array.isArray(list))                  // true
f.remove()
```

普通 instanceof 用右侧构造器的 prototype 去左侧对象的原型链上找。两个窗口的 Array.prototype 是两个对象，外观相同也不会相等。Array.isArray 判断数组本身的内部特征。把 list 交到宿主手里不会自动替换它的原型。

同理，子窗口创建的函数带有创建时的环境。把它当回调传给宿主，宿主发起调用不等于函数变成了宿主代码。C2 会进一步拆开名字查找和 this。

<a id="c1-3"></a>

## C1.3 来源和权限

先修　[C1.2 Realm 与内建对象](#c1-2)

给下面三种访问分别做判断。假设 H 是 `https://shelf.example.test`，P 是 `https://reader.example.test`。

| 问题 | 浏览器主要看什么 |
| --- | --- |
| H 能把 P 画进 iframe 吗 | 宿主的嵌入策略、目标的 frame-ancestors 等限制 |
| H 能直接读取 P 的 document 吗 | 协议、主机、有效端口组成的来源以及 sandbox 施加的限制 |
| H 中的 JS 能用 fetch 读取 P 的响应正文吗 | 请求模式、响应 CORS 许可、凭据等条件 |

两个主机名不同，即使它们可以在合适的 Cookie 配置下共用登录态，也不能据此推断能够读取彼此 DOM。给接口配置跨源读取许可，也不会改变两个窗口的 DOM 权限。反过来，嵌入成功只说明浏览器获准显示目标。

iframe 的 sandbox 属性还能收紧能力。空属性施加一组限制。只放行 allow-scripts 时，脚本可以执行，缺少 allow-same-origin 仍会让内容处于不透明来源。对与宿主同源、又不可信的内容，同时放行这两项会破坏预期的限制。细节见 [iframe 属性与安全条件](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe)。

<a id="c1-4"></a>

## C1.4 共享资源

先修　[C1.3 来源和权限](#c1-3)　·　[B5.3 地址和存储](../02-isolation/05-resources-and-trust.md#b5-3)

分别把两个 div、同源 iframe、独立来源 iframe 填到表中。

| 资源 | 同文档两栏 | 同源独立 iframe | 不同源 iframe |
| --- | --- | --- | --- |
| 内建对象与全局变量 | 同一套基础环境 | 各自一套，可相互取得引用 | 各自一套，窗口访问受限 |
| DOM、样式表、视口 | 共同页面 | 各自的文档与视口 | 各自的文档与视口 |
| 同一来源的存储 | 通常共享 | 满足同一存储分区等条件时可以共享 | 按来源及分区判断 |
| 通信 | 直接引用 | 可直接调用，也可发送消息 | 常用 postMessage，需校验通信对端 |
| 浏览器返回 | 共用顶层历史体验 | 子导航可能参与返回 | 同样要测试子导航的影响 |

普通 iframe 改变代码和文档的初始归属。同源条件又允许双方直接传入引用。父页主动传一个对象，子页修改其内部属性，父页能看到修改。换用消息传递时，普通可克隆数据会在接收环境中重建。可转移资源、共享内存要另行判断。

### 本章验收

把第一段测试改成只替换子文档里的 p，保留当前文档。此时旧 doc、窗口引用、bookmark 均仍有效。若改成独立来源导航，旧 w 还可能相等，但读取新文档会受到权限限制。解释这个差别时，应同时指出转发对象、文档身份和来源，不能仅回答“iframe 隔离了”。

---

[← B5 DOM 清空以后还有哪些影响](../02-isolation/05-resources-and-trust.md)　·　[七篇目录](../README.md)　·　[C2 执行一行 JavaScript 时怎样找到变量 →](02-bindings.md)
