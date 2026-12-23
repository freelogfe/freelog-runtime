# B3 DOM 要隔离哪些节点和操作

[七篇目录](../README.md)　/　B 篇　沙盒的范围与验收标准　/　5 节

两栏都有名为“保存”的按钮。A 中的开发者没有传根节点，直接从 document 查询。宿主限定这一次查询只返回左栏节点。这样的 DOM 沙盒能否保证 A 的弹窗归 A，关闭时不碰 B？

要回答这个问题，至少要分开检验四种权力。**找到节点、拿到引用、改变树、收回已经产生的影响。**

<a id="b3-1"></a>

## B3.1 文档和节点身份

先修　[B1.3 判定单位](01-contract.md#b1-3)　·　[B1.4 统一对照环境](01-contract.md#b1-4)

先给一张白纸画两种不同的关系。实线画浏览器里的父子关系，虚线画业务归属。

```text
Document
└─ html
   ├─ head        ← A 和 B 可能在此追加样式
   └─ body
      ├─ left
      │  └─ button.save ········· A
      ├─ right
      │  └─ button.save ········· B
      └─ div.dialog ············· A
```

对 A 的按钮向上问四个问题。`parentNode` 给出现在挂在哪里，`getRootNode()` 给出所在树的根，`ownerDocument` 给出关联的文档，`isConnected` 给出是否连接到文档。没有一个返回值直接回答“谁负责销毁这个按钮”。弹窗可以在 body 下而仍由 A 管理。

再列一组能返回引用的入口。文档本身、`documentElement`、`head`、`body`、`defaultView`、`activeElement`、`currentScript`、`forms`、`images`、`scripts`、`styleSheets`。对每个返回值问“能否继续遍历到别的应用”和“通过它调用原生方法是否工作”。有些是时刻相关的，脚本执行期间和异步回调里看 currentScript 可能不同。

<a id="b3-2"></a>

## B3.2 创建与查询

先修　[B3.1 文档和节点身份](#b3-1)

在普通页面新建一个测试节点，结束后移除。故意先插入 B，再插 A，避免全局查询恰好取对第一个元素。

```js
const host = document.createElement('div')
host.innerHTML = '<section id="row-b"><button>B</button></section>' +
                 '<section id="row-a"><button>A</button></section>'
document.body.append(host)
const a = host.lastElementChild
const btn = a.querySelector('button')
console.log(host.querySelector('button').textContent) // B
console.log(btn.textContent)                           // A
console.log(btn.closest('#row-a').previousElementSibling.textContent) // B
const original = btn.ownerDocument
host.remove()
console.log(btn.isConnected, original === document)   // false true
```

虽然第二次精确找到了 A，紧接着用现有节点沿父子和兄弟关系仍能读到 B。这里没有再经过 document 的查询方法。

| 类别 | 要覆盖的入口 | 关键反例 |
| --- | --- | --- |
| 创建 | createElement、createElementNS、createTextNode、createDocumentFragment、模板 content、cloneNode | 复制出的新节点是否继承原来的业务归属 |
| 查找 | getElementById、querySelector、querySelectorAll、getElementsByClassName、getElementsByTagName、命名集合 | 两栏同选择器，交换插入顺序再查 |
| 遍历 | parentElement、children、siblings、closest、TreeWalker、Range、getRootNode | 从已拿到的节点离开容器 |
| 返回集合 | NodeList、HTMLCollection、表单和样式表集合 | 查询之后再插入，原集合是否应跟着变化 |

把所有返回值一律变成数组会让一部分程序看起来正常。依赖实时集合的代码，等第二次插入时才会暴露行为差异。

<a id="b3-3"></a>

## B3.3 插入、移动与删除

先修　[B3.2 创建与查询](#b3-2)

创建时记录 A 仍然不够。让 B 持有节点，B 再决定插入位置。

```js
const left = document.createElement('section')
const right = document.createElement('section')
const n = document.createElement('i')
left.append(n)
const f = document.createDocumentFragment()
f.append(n)
right.append(f)
console.log(left.childNodes.length, f.childNodes.length, right.firstChild === n)
// 0 0 true
```

从左栏到片段，再到右栏，只有一个 i 元素。最后一次传给 append 的参数是片段，真正出现在右栏的却是片段里的孩子。只给参数打标，很可能标在已经空了的对象上。

按实际行为分组测试，不能假定所有入口都经过自己替换的那一个 JS 方法。

- 插入与移动。appendChild、insertBefore、append、prepend、before、after、insertAdjacentElement。检查移动前后父节点和顺序。
- 批量或字符串写入。innerHTML、outerHTML、insertAdjacentHTML、replaceChildren、模板和 Range。检查后代里的 link、style、script 与图片。
- 替换与删除。replaceChild、replaceWith、removeChild、remove、textContent。检查原节点上的监听、资源与引用。
- 跨文档。importNode 创建副本，adoptNode 改变现有节点的文档归属。对比对象身份、构造器、事件目标和焦点。

策略可以规定禁止跨栏移动，也可以要求显式移交。必须事先说明移动后谁有权删除、节点关联的工作由谁停止。否则 A 关闭时既可能遗留旧节点，也可能误删 B 正在使用的节点。

<a id="b3-4"></a>

## B3.4 交互与浮层

先修　[B3.3 插入、移动与删除](#b3-3)

用同一个选择框跑三次。把菜单放在本栏、应用专属浮层根、真实 body。每次先打开 A，再打开 B。记录七件事。

1. 从 activeElement 和实际焦点环看键盘当前控制哪个菜单。
2. 用 event.target 和 composedPath 记录真实事件路径，再记录业务回调触发几次。
3. 在 A 内点击选项，B 的“外部点击关闭”逻辑是否误判。
4. 连按 Escape，究竟按栈关闭一个还是两个。
5. 验证文字选择、Tab 循环、退出后焦点恢复。
6. 比较两份滚动锁。关闭一栏不应提前解除另一栏仍需要的锁。
7. 进入全屏或改变裁剪容器后，菜单是否仍可见、能点击。

Vue Teleport 和 React Portal 允许组件出现在别的物理位置。把组件关系、浏览器节点关系、事件传播路径各画一份，别用界面上的距离判断。C13 会复现两种事件模型。

<a id="b3-5"></a>

## B3.5 重挂和残留

先修　[B3.4 交互与浮层](#b3-4)　·　[B1.4 统一对照环境](01-contract.md#b1-4)

在 A 的弹窗退场动画还没结束时关闭 A，马上在同一位置重建。旧回调若用 `document.querySelector('.dialog')?.remove()`，找到的很可能是新弹窗。若保留旧节点的直接引用，就只能删掉那个旧对象，但仍要处理节点已移交给其他使用者的情形。

最终检查分四轮。先确认屏幕节点消失，再向保留的旧节点主动派发事件，再触发窗口监听和观察器，最后检查缓存和长寿命集合能否到达它。调试器自己保存了旧引用时，不能仅凭一次堆快照断定应用泄漏。

### 本章验收

给每个测试节点填写创建者、当前父节点、当前业务持有者、退出时负责者。上面的 i 在片段展开后真实父节点是 right，业务归属仍取决于约定。若你的表把两列合并，试着加入 body 下的 A 弹窗，就能看出缺少的信息。

---

[← B2 JavaScript 要隔离哪些状态和访问路径](02-javascript-surface.md)　·　[七篇目录](../README.md)　·　[B4 CSS 要隔离哪些规则及其影响 →](04-css-surface.md)
