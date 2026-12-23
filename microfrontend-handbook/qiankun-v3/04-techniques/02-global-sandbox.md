# D2 从快照到 with 与 Proxy，怎样改变名字的去向

[七篇目录](../README.md)　/　D 篇　隔离方案及其实现原理　/　4 节

任务只有两行，`window.page = window.initial`，然后 `window.next = () => ++page`。两栏交错加载，用户先点左栏再点右栏。要留下 `[8, 43, 90]`。设两份程序可信，只希望隔开它们通常的全局操作。把下面各版放在独立测试页，所有输入都是固定的教学代码。

<a id="d2-1"></a>

## D2.1 快照和回滚

先修　[C3.4 代理不变量与对象身份](../03-browser/03-object-operations.md#c3-4)　·　[C4.2 with 的语言机制](../03-browser/04-execution-and-tasks.md#c4-2)　·　[D1.1 合作式隔离](01-realm-or-cooperation.md#d1-1)

先不改变程序看到的对象。拿宿主的一个普通对象当作窗口，运行前抄下一份状态，离开时恢复。用描述符保存属性，避免在拍快照时就运行 getter。

```js
function enter(H, initial) {
  const old = Object.getOwnPropertyDescriptors(H)
  H.page = initial
  H.next = () => ++H.page
  return {
    next: H.next,
    leave() {
      for (const k of Reflect.ownKeys(H)) {
        if (!Object.hasOwn(old, k)) Reflect.deleteProperty(H, k)
      }
      Object.defineProperties(H, old)
    }
  }
}
const H = { page: 90, prefs: { size: 16 } }
const a = enter(H, 7)
H.prefs.size++
const b = enter(H, 42)
console.log(a.next())
a.leave()
console.log(b.next())
b.leave()
console.log(H.page, H.prefs.size)
```

A 的快照是 90，B 的快照是 7。点 A 时共享对象已经被 B 写成 42，所以得到 43。A 离开恢复 90，点 B 得到 91。B 又按它入场时的记录把值恢复为 7。结果是 `43、91、7 17`。在程序同步独占且修改可逆时快照有效，两个活动期交叠就难以判断某个值属于谁。就算严格按栈逆序退出，也没解决按钮交错执行。

为什么字号没有恢复？快照里的 value 仍引用同一份 prefs。即便只运行一栏，新增不可配置属性、词法声明、网络请求等影响也无法通过恢复自有属性解决。

<a id="d2-2"></a>

## D2.2 代理窗口

先修　[D2.1 快照和回滚](#d2-1)

改成每栏各有一个目标，把窗口访问转给代理。处理普通可写属性，只有明确允许共享的键才转发写入。下面为下一节预留了 has 和停用开关，先看显式访问。请连续运行本节与下两节的示例。

```js
function createView(host, initial) {
  let active = true
  const trace = []
  const local = Object.assign(Object.create(null), { initial })
  const shared = new Set(['commonCounter'])
  const aliases = new Set(['window', 'self', 'globalThis'])
  const { proxy, revoke } = Proxy.revocable(local, {
    has(t, k) {
      if (k === 'page') trace.push('has')
      return aliases.has(k) || k in t || k in host
    },
    get(t, k) {
      if (k === Symbol.unscopables) return undefined
      if (aliases.has(k)) return proxy
      if (k === 'page') trace.push('get')
      return k in t ? t[k] : host[k]
    },
    set(t, k, v) {
      if (!active) return true
      if (k === 'page') trace.push('set')
      return Reflect.set(shared.has(k) ? host : t, k, v)
    }
  })
  return { proxy, trace, revoke, enable(flag) { active = flag } }
}
const host = { page: 90, prefs: { size: 16 }, commonCounter: 0 }
const A = createView(host, 7)
const B = createView(host, 42)
```

先试 `fn.call(A.proxy)`。函数内部的 `this.page` 现在有了目标，但一个提前在外部定义、直接读 window 的函数仍能找到真实窗口。反过来，只给 `function fn(window)` 传入代理，`window.page` 可以读写本栏，独立调用时 this 仍按原函数的严格性决定。两者一起用也没有为裸名 page 增加查找位置。

模型使用独立目标以免既要虚构宿主的固定属性，又违反代理不变量。本地存在但值为 undefined 时也不能回退。真实实现还要决定宿主描述符如何映射，是否允许反射修改，如何缓存必须重绑接收者的原生函数。这里的 shared 只转发普通赋值，假设 host 已有相应键。本模型刻意保留反射缺口，不能用作不可信代码的防护。

<a id="d2-3"></a>

## D2.3 裸标识符

先修　[D2.2 代理窗口](#d2-2)

普通脚本可以在非严格函数体中放进 with，让新建回调的外层多一条对象记录。这里只为教学用 Function 编译固定样例，页面需允许此操作。已有函数传进来再调用，无法重设原来的词法环境。

```js
function execute(app, text) {
  Function('with (this) { const window = this.window;\n' + text + '\n}')
    .call(app.proxy)
}
for (const app of [A, B]) {
  execute(app, 'window.page = window.initial')
  execute(app, 'window.next = () => ++page')
}
A.trace.length = 0
console.log(A.proxy.next(), B.proxy.next(), host.page)
console.log(A.trace)
```

得到 `8 43 90`。第一份脚本通过明确的属性写入在本地创建 page。第二份脚本只创建回调。稍后点击，回调内没有 page 声明，查到对象记录。has 命中，读取 `Symbol.unscopables` 未发现排除规则，get 取出 7，最后 set 写回 8。Chrome 159 的日志为 `has → get → has → set`，不要把每类内部检查恰好出现几次写成业务条件。

如果本地没有 page，宿主已有，has 仍会认领它，于是第一次裸名赋值可写到本地。若两边都没有一个新名字，非严格裸赋值可能落到浏览器全局。把 has 改为永远 true 又会遮住正常外层变量，连拼错名字时的 ReferenceError 也可能丢掉。

还有一个反常分支。向包装体放入 `var page = 7`。var 的绑定属于函数，但执行初始化时，会从语句所在的环境重新解析 page。若有同名宿主属性，with 这一层先命中，初始化会写到代理。如果两边都没有该键，则写进函数绑定。换成块内 let，块级声明比 with 更近，初值直接给局部绑定。

<a id="d2-4"></a>

## D2.4 运行后留下什么

先修　[D2.3 裸标识符](#d2-3)　·　[C4.4 引用为什么还活着](../03-browser/04-execution-and-tasks.md#c4-4)

```js
const kept = A.proxy.prefs
const next = A.proxy.next
A.enable(false)
console.log(next(), A.proxy.page)
A.enable(true)
console.log(next())
A.revoke()
try { next() } catch (e) { console.log(e.name) }
kept.size++
console.log(B.proxy.prefs.size)
```

依次输出 `9 8`、`9`、`TypeError`、`17`。停用时计算得出 9，但 set 只报告成功，存储仍是 8。重新启用后写回生效。撤销后，旧闭包还在，可它再经对象环境询问代理时会失败。直接拿到的 prefs 则依旧可用。

已缓存的宿主函数也可能完全不再访问视图。比如程序早已取走一个绑定到宿主的计时器函数，后来替换代理上的同名属性也不会改变那份函数。若 A、B 取得相同内建构造器，修改它的原型还会沿共享引用影响其他调用者。应该在设计接口时就决定哪些返回对象可以共享、哪些操作需要逐次检查，并为监听和计时资源单独保留释放办法。

### 本章验收

快照版在 `a.next()` 读了 B 的 42，只给 window 传参的版本会在 `++page` 漏掉，组合版把用户延后点击时的裸名读写也引到本地。它仍允许 `kept.size++` 影响 B，且没有阻止 defineProperty。验收记录应分别标明“普通全局赋值隔开”“嵌套对象共享”“反射未覆盖”。

---

[← D1 先选执行边界，再决定需要哪些拦截](01-realm-or-cooperation.md)　·　[七篇目录](../README.md)　·　[D3 严格模块中怎样提供应用自己的全局视图 →](03-esm-bindings.md)
