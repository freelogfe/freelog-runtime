# C2 执行一行 JavaScript 时怎样找到变量

[七篇目录](../README.md)　/　C 篇　浏览器和前端基础　/　4 节

书架 H 正读第 90 页。把阅读器 A 的窗口参数设成 `{ page: 7 }`，用另一栏 B 的对象调用阅读器的一段代码。三个表达式都拼作 page，试着在运行前写下三个值。

```js
(() => {
  const page = 90
  function read(window) {
    return [page, window.page, this.page]
  }
  const A = { page: 7 }
  const B = { page: 42 }
  console.log(read.call(B, A))
})()
```

输出 `[90, 7, 42]`。把所有 page 都理解为“去窗口上取值”，第一项就算不对。要预测一次写入，先得看引擎如何决定写到哪里。

<a id="c2-1"></a>

## C2.1 执行上下文

先修　[C1.2 Realm 与内建对象](01-browsing-context.md#c1-2)　·　[B2.2 名字和属性操作](../02-isolation/02-javascript-surface.md#b2-2)

引擎运行代码时，需要记住执行到哪、哪些名字可用、调用结束后回哪。规范用**执行上下文**表示这组信息。进入普通脚本、调用函数、求值模块都会有相应的上下文，同一函数被调用两遍也会有两次调用自己的记录。

把局部名字想成一张有三列的表。第一列是名字，第二列是是否完成初始化，第三列才是值。一个名字与存储位置或另一处绑定之间的关联叫作**绑定**。用这个模型手算下面一段。

```js
(() => {
  const page = 90
  {
    try { console.log(page) } catch (e) { console.log(e.name) }
    let page = 7
    console.log(page)
  }
  console.log(page)
})()
```

进入内层块时，已经有内层 page，初始化那一栏还是“否”。第一次读取命中了它，随即抛出 ReferenceError。走到声明语句才完成初始化。第二次读到 7，退出块后读到 90。这就是暂时性死区。**找到了却不能读**和**找不到，继续向外**是两种结果。

另有两条顺序不能混为一谈。调用栈记录“谁正在等我返回”，作用域链记录“我找不到名字时去哪里找”。在 H 中定义函数，交给 B 调用，B 的调用帧在栈上，不意味着函数能读取 B 的所有局部变量。

<a id="c2-2"></a>

## C2.2 全局环境记录

先修　[C2.1 执行上下文](#c2-1)

把下面保存成一张新的 HTML，在浏览器里直接打开。开发工具控制台和开发服务器送入的模块可能提供不同的顶层环境。

```html
<script>
  var shelf = 90
  function turn() { return ++page }
  window.page = 42
  let page = 7
  const title = '书架'
  class Reader {}
</script>
<script>
  console.log(window.shelf, window.turn === turn)
  console.log(turn(), window.page, this.page)
  console.log(Object.hasOwn(window, 'Reader'))
</script>
```

先后得到 `90 true`、`8 42 42`、`false`。同一个全局环境记录内部有两部分。

- **声明式记录**保存全局 let、const 和 class。裸名 page 优先在这里找到。turn 没有自己的 page，所以写回这份绑定。
- **对象记录**借全局对象的属性提供名字。新页面上的顶层 var 与函数声明通常由这一侧提供，`window.page = 42` 也给窗口增加了一个属性。顶层普通脚本的 this 指向窗口视图，因此后两项都读到 42。

两份脚本共享这套全局环境。若在第三个普通脚本再次声明 `let page`，会在正文开始前因重名报错。仅枚举窗口属性甚至看不见第一份词法声明。

声明方式还影响第一次读取。函数声明通常在进入相应作用域时就指向函数，var 在执行初值表达式前已初始化为 undefined。let、const、class 在声明完成前不可读。模块顶层使用自己的模块环境，不能把上面的窗口属性结论搬过去。

<a id="c2-3"></a>

## C2.3 名字查找

先修　[C2.2 全局环境记录](#c2-2)

回到第一段代码。规范用 `ResolveBinding` 从当前词法环境开始查找，用 `GetIdentifierReference` 反复做下面的判断。记录的 `[[OuterEnv]]` 指向外一层。

```text
查找 name
  如果当前记录为空，返回“无法解析”的引用
  如果当前记录的 HasBinding(name) 成立
      返回以该记录为 Base、以 name 为名字的引用
  否则移到 OuterEnv，继续查
```

引用记录可以理解成还没取出内容的访问位置，业务代码拿不到这份内部记录。

| 表达式 | 先做哪件事 | GetValue 从哪取 |
| --- | --- | --- |
| `page` | read 没有同名绑定，外层函数有 page | 外层记录的 GetBindingValue |
| `window.page` | 找到形参 window，先取出 A，再形成属性引用 | A 的内部操作 `[[Get]]("page", A)` |
| `this.page` | 沿环境查找可提供 this 的记录，本次接收者为 B | B 的 page 属性 |

对于数值自增，先保留原引用，执行 `GetValue` 和数值转换，计算加一，再通过 `PutValue` 写回这份引用。变量引用会交给环境的 SetMutableBinding，属性引用会走对象的 `[[Set]]`。把示例的 `const page` 改为 `let page` 后，`++page` 才能更新外层数字。

若整个链都没有声明，直接读取或 `++missing` 会在取值时抛 ReferenceError。`missing = 7` 无需先读旧值，在非严格普通脚本里可能新建全局属性，严格代码则抛 ReferenceError。`typeof missing` 对真正无法解析的名字返回字符串 `"undefined"`，对处于暂时性死区的名字仍会报错。

<a id="c2-4"></a>

## C2.4 函数与闭包

先修　[C2.3 名字查找](#c2-3)

```js
(() => {
  function open(initial) {
    let page = initial
    return {
      next: () => ++page,
      read() { return [page, this?.page] }
    }
  }
  const A = open(7)
  const B = open(42)
  const later = A.read.bind({ page: 90 })
  console.log(A.next.call(B), later(), B.read.call({ page: 7 }))
})()
```

得到 `8 [8, 90] [42, 7]`。每次进入 open 都有新的绑定，内部创建的函数在 `[[Environment]]` 中保留通向它的路径。箭头函数没有自己的 this，call 不能给它补一份，更不会改变 page 的位置。普通方法的 this 来自调用方式，`obj.read()` 接收 obj，`read.call(B)` 接收 B。bind 创建一个带固定接收者的函数，普通调用时再用 call 也换不掉。把普通方法取出后单独调用，严格函数的 this 为 undefined，非严格函数会使用所属环境的全局 this。

关闭 A 的界面只会移除节点。如果宿主还存着 later，仍能顺着这个函数找到 page。函数在栈上执行完，与它保存的环境是否仍可达，是两个独立问题。

### 本章验收

第一段改成 `read.call(A, A)`，再改成 `read.call(B, A)`，分别得到 `[90, 7, 7]` 和 `[90, 7, 42]`。两次外层绑定没变，参数没变，只有普通函数的接收者变化。若要让第一项也变成左栏页码，必须改变它找到的绑定或该绑定里的值。

---

[← C1 浏览器给一张网页提供了哪些边界](01-browsing-context.md)　·　[七篇目录](../README.md)　·　[C3 代理到底能观察到哪些操作 →](03-object-operations.md)
