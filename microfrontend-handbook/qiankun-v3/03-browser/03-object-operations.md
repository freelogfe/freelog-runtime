# C3 代理到底能观察到哪些操作

[七篇目录](../README.md)　/　C 篇　浏览器和前端基础　/　4 节

给 A 的对象加了一个写入日志。业务只执行一次 `A.page = 8`，控制台却先后出现 set 和 defineProperty。若据此统计翻页次数，就会把一次写入算成两次。先从没有代理的普通对象开始追。

<a id="c3-1"></a>

## C3.1 属性与描述符

先修　[C2.3 名字查找](02-bindings.md#c2-3)

```js
const H = { page: 90 }
const A = Object.create(H)
Object.defineProperty(A, 'title', { value: '左栏' })
A.page = 7
console.log(Object.keys(A), Reflect.ownKeys(A))
console.log(Object.getOwnPropertyDescriptor(A, 'title'))
console.log(Reflect.set(A, 'title', '右栏'))
delete A.page
console.log(A.page, Object.hasOwn(A, 'page'), 'page' in A)
```

`Object.keys` 只看到 page，`Reflect.ownKeys` 还看到 title。给继承而来的普通可写数据属性赋值时，接收对象 A 获得自己的 page，H 仍是 90。删除 A 的自有属性后，原型链上的 90 又可见，最后一行是 `90 false true`。

这里要认识两种属性描述符。

| 类型 | 决定怎样读写的字段 | 共同字段 |
| --- | --- | --- |
| 数据属性 | value 保存值，writable 限制普通赋值 | enumerable 控制是否参与特定枚举，configurable 控制删除及重新定义的自由度 |
| 访问器属性 | get、set 保存取值和赋值函数 | 同上 |

通过普通赋值新建的常规数据属性通常三个开关都为真。用 defineProperty 新建 title 时省略的三个开关默认都是 false，故 Reflect.set 返回 false。严格代码中直接给它赋值会抛 TypeError。不可配置也未必永远不可写。例如不可配置但可写的数据属性仍能更新 value，还能把 writable 从 true 收紧到 false。

普通赋值会沿原型链找已有描述符，可能触发继承的 setter。直接对 A 调用 defineProperty 则请求建立或重定义它的**自有**属性，不会先调用原型上的 setter。

<a id="c3-2"></a>

## C3.2 原型和接收者

先修　[C3.1 属性与描述符](#c3-1)　·　[C2.4 函数与闭包](02-bindings.md#c2-4)

```js
(() => {
  const proto = {
    get label() { return '第' + this.page + '页' },
    set advance(n) { this.page += n }
  }
  const H = Object.assign(Object.create(proto), { page: 90 })
  const A = { page: 7 }
  console.log(H.label, Reflect.get(H, 'label', A))
  Reflect.set(H, 'advance', 1, A)
  console.log(A.page, H.page)
})()
```

第一次读取的起点和接收者都是 H，结果是第90页。第二次 `Reflect.get(H, 'label', A)` 从 H 开始沿原型找描述符，找到 getter 后用 A 作为 this 调用，得到第7页。查找经过了 proto，接收者没有变成 proto。写入同理，`Reflect.set` 让 setter 以 A 作 this，所以 A 变为 8，H 仍是 90。

这就是内部方法 `[[Get]](key, Receiver)` 与 `[[Set]](key, value, Receiver)` 保留 Receiver 的原因。即使只做转发，代理里的 `target[key]` 和 `Reflect.get(target, key, receiver)` 也可能产生不同结果。前者会把接收者换成 target。

再看一种相反的约束。

```js
const map = new Map([['page', 7]])
const wrapped = new Proxy(map, {})
try { wrapped.get('page') } catch (e) { console.log(e.name) }
console.log(map.get.call(map, 'page'))
```

先报 TypeError，再打印 7。读取 get 属性成功了，调用阶段却要求 this 拥有真正的 Map 内部槽。代理不会因此自动成为 Map。对需要这类身份的原生方法，必须考虑最终调用时的接收者。

<a id="c3-3"></a>

## C3.3 Proxy 的全部 13 个 trap

先修　[C3.2 原型和接收者](#c3-2)

Proxy 接管的是内部操作。代理处理器里的相应函数称为 trap。下面按可见行为列全，未提供的 trap 通常转发到自身目标。

| 操作 | trap | 可以怎样触发 |
| --- | --- | --- |
| 取值 | get | `p.page`、`Reflect.get(p, 'page')` |
| 普通赋值 | set | `p.page = 8` |
| 存在性 | has | `'page' in p`，也包括对象环境的部分名字查询 |
| 删除 | deleteProperty | `delete p.page` |
| 定义属性 | defineProperty | `Object.defineProperty(p, 'page', d)` |
| 读取自有描述符 | getOwnPropertyDescriptor | `Object.hasOwn(p, 'page')` 也会用到 |
| 自有键 | ownKeys | `Reflect.ownKeys(p)`，包含字符串和 Symbol |
| 读原型 | getPrototypeOf | `Object.getPrototypeOf(p)` |
| 改原型 | setPrototypeOf | `Reflect.setPrototypeOf(p, proto)` |
| 可扩展性 | isExtensible | `Object.isExtensible(p)` |
| 禁止扩展 | preventExtensions | `Object.preventExtensions(p)` |
| 调用 | apply | `p(7)`，目标必须可调用 |
| 构造 | construct | `new p(7)`，目标必须可构造 |

一个语句可以组合多种操作。`Object.keys(p)` 先取全部自有键，再筛选可枚举字符串键，需要查询相应描述符。`p.method()` 通常先触发 p 的 get，之后调用的是取得的函数。只有那个函数本身也处于函数代理后面，才可能看到它的 apply。

```js
(() => {
  const trace = []
  const p = new Proxy({ page: 7 }, {
    set(t, k, v, r) {
      trace.push('set')
      return Reflect.set(t, k, v, r)
    },
    getOwnPropertyDescriptor(t, k) {
      trace.push('descriptor')
      return Reflect.getOwnPropertyDescriptor(t, k)
    },
    defineProperty(t, k, d) {
      trace.push('define')
      return Reflect.defineProperty(t, k, d)
    }
  })
  p.page = 8
  console.log(trace, p.page)
})()
```

输出 `['set', 'descriptor', 'define'] 8`。进入 set 时 t 是原对象，r 是 p。底层看到目标的 page 可写，再查询接收者 p 的自有描述符，最终请求在 p 上定义新值。只记录 set、define 两项时就出现开头的双日志。去掉转发里的 r，默认接收者改为 t，后两次操作不再经过 p。在有继承 accessor 的场合，这个改动还会改变 getter 或 setter 的 this。

<a id="c3-4"></a>

## C3.4 代理不变量与对象身份

先修　[C3.3 Proxy 的全部 13 个 trap](#c3-3)

处理器不能随意虚构对象。试给被冻结的自有数据属性返回一个不同的值。

```js
const fixed = Object.freeze({ page: 90 })
const p = new Proxy(fixed, { get: () => 7 })
try { console.log(p.page) } catch (e) { console.log(e.name) }
```

结果是 TypeError。目标上不可配置且不可写的自有数据属性，代理 get 必须报告相同值。ownKeys 不能漏掉不可配置键，目标不可扩展后，自有键集合必须与目标一致，报告的原型也必须一致。在普通对象上加一个 apply 处理器不能把它变成函数，在箭头函数上加 construct 也不能让它支持 new。

包装改变了引用身份。`new Proxy(H, {}) !== H`，每次都重新包装还会使同一栏两次查询比较不相等。常见做法是每份视图保存独立的 `WeakMap<原对象, 代理>`，先查再建。若 A 与 B 共用一张只按原对象索引的表，它们反而得到相同代理。

```js
const prefs = { size: 16 }
const pair = Proxy.revocable({ prefs }, {})
const saved = pair.proxy.prefs
pair.revoke()
saved.size++
console.log(prefs.size)
```

输出 17。撤销会让随后经该代理进行的属性操作失败，却没有追回已经交出去的对象。要控制内部对象的写入，必须另外处理返回引用、传入参数和相等性。

### 本章验收

手算 `Reflect.get(H, 'label', A)` 时，H 没有 label，原型提供 getter，A 提供 this，getter 再读 A.page。手算 `p.page = 8` 时，目标 t 确认可写，代理接收者 p 先答复自有描述符，再完成定义。一次业务写入可以产生多次内部操作。

---

[← C2 执行一行 JavaScript 时怎样找到变量](02-bindings.md)　·　[七篇目录](../README.md)　·　[C4 代码在何时、哪套环境里运行 →](04-execution-and-tasks.md)
