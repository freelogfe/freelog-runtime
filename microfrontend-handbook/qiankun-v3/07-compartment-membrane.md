# 07 两个插件共用一个窗口，怎样让它们各自拥有一份全局属性

[沙盒原理路线](00-principles.md) · [上一篇 · 经典脚本如何找到代理](03-sandbox.md) · [下一篇 · ESM 为什么要换一种办法](04-esm.md)

在小说阅读器 A 和音乐插件 B 中，各引入一份第三方播放器。它们碰巧都把实例放在 `window.player`，又都从宿主取 `window.settings`。

```js
// 假设以下代码运行在 A，宿主提供了 settings，里面的 volume 原来是 8
window.player = { title: '有声书' }
window.settings.volume = 3
```

B 接着读这两个值。希望 B 看不见 A 的播放器，也希望把音量调到 3 只影响 A。**默认的 qiankun 全局代理能解决第一件事，第二件事要看 settings 这份对象从哪里来。** 这一课的目标是看着这两行代码，画出两次赋值各自的目标对象，并能解释为什么隔离结果不同。

[上一篇](03-sandbox.md)已经让脚本中的 `window` 指向应用视图。这一篇先假定这一步成功。接下来全用普通对象做实验，不需要安装 qiankun。到第 6 节再用同样的问题验证真实实现。

## 1. 两层代理容易混淆，先弄清浏览器给了我们什么

在普通页面的同一文档里，两个经典脚本各自拿到 `window`，拿到的是同一个浏览上下文的窗口代理。浏览器提供的 [WindowProxy](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-windowproxy-exotic-object) 把大多数操作转给当前的 Window。导航可以更换背后的 Window。它没有“这是阅读器写的，下一次音乐插件来读要隐藏”这样的业务规则。

设宿主提供的窗口为 **H**。如果 A 和 B 都把 H 当成自己的全局对象，写入同一个属性就只剩最后一次写入的值。即使能在 A 退出时恢复旧值，也无法让两份同时运行的代码此刻分别读出两个值。**要并发，就要在读写发生时区分两份状态。**

应用的 JavaScript 代理是我们另加的一层。可以给 A 和 B 各一份视图 **P**。P 的目标对象叫 **T**，用来保存本应用的属性。以后看到文中的 H、P、T，分别读作“外部窗口”“插件手里的对象”“插件自己的存储”。P 和 T 也有不同身份。

```mermaid
flowchart LR
  A["阅读器代码"] --> PA["视图 Pₐ"]
  B["音乐插件代码"] --> PB["视图 Pᵦ"]
  PA -->|"普通写入，优先读取"| TA["本地 Tₐ · player 为有声书"]
  PB -->|"普通写入，优先读取"| TB["本地 Tᵦ · player 为歌曲"]
  PA -->|"本地缺少 settings"| H["外部窗口 H"]
  PB -->|"本地缺少 settings"| H
  H --> S["同一个 settings 对象"]
```

这张图没有第二个浏览器窗口。后面要实现的目标是把同一个属性名送到不同的存储位置。图中的“普通”很重要，后面会专门做反例。

## 2. 只用原型继承，能走多远

先暂时忘掉 Proxy。JavaScript 原型链本身就有“自有属性优先，缺了再向上找”的规则。把以下整段复制到控制台。

```js
{
  const host = { player: '宿主', settings: { volume: 8 } }
  const a = Object.create(host)
  const b = Object.create(host)

  a.player = '有声书'
  b.player = '歌曲'
  console.log(a.player, b.player, host.player)
  delete a.player
  console.log(a.player, Object.hasOwn(a, 'player'), 'player' in a)

  a.settings.volume = 3
  console.log(a.settings === b.settings, b.settings.volume, host.settings.volume)
}
```

第一行得到 `有声书、歌曲、宿主`。这里 host.player 是普通可写数据属性。赋值时接收者分别是 a 和 b，所以它们建立自己的同名属性。第二行得到 `宿主、false、true`。删除 a 的属性后，a 仍能沿原型链找到 host 的值。

第三行得到 `true、3、3`。把最后那次写入拆开，失败原因立刻清楚了。

```js
// 将这三行放回上一个例子，代替 a.settings.volume = 3
const settings = a.settings
const key = 'volume'
settings[key] = 3
```

唯一一次经过 a 的动作是**读取 settings**。之后的赋值目标已经是 settings。换成 `const a = { ...host }` 仍然只复制了引用，还额外丢掉了对宿主顶层属性后续替换的跟随。

原型链模型有三个进一步的局限。

1. `Object.keys(a)` 只列出 a 自己可枚举的字符串键。许多库还会问“这个属性属于当前 window 吗”，继承和自有属性的答案不同。
2. 如果继承来的是访问器，赋值可能调用继承到的 setter。这个 setter 可以修改它闭包中持有的宿主状态。普通可写数据属性的结论不适用于它。
3. 只要外面还有旧 a 的引用，移除页面容器也阻止不了它继续访问原型。要让之后的访问失败，需要一个可撤销的入口。

## 3. 做一个有读写策略的窗口视图

### 3.1 为什么直接代理 host 仍会互相覆盖

```js
{
  const host = { player: '宿主' }
  const a = new Proxy(host, {})
  const b = new Proxy(host, {})
  a.player = '有声书'
  console.log(a === b, b.player, host.player)
}
```

结果是 `false、有声书、有声书`。两份代理有不同身份，但默认操作转发到同一个目标。**两份代理不等于两份存储。** 当然也能在拦截函数中另存一份表，但 JavaScript 引擎还会用实际 target 检查代理给出的答案。第 4 节会看到，直接以 host 为 target 有些答案根本给不出来。

### 3.2 给每个插件一份空白目标

把下面一整段存成一个独立练习。这里仅支持普通的自有、可写、可配置数据属性。暂不合并宿主的枚举结果，也不做浏览器兼容处理。实验使用 `Object.create(null)` 消除继承干扰，真实 qiankun 用普通对象。

```js
{
  function makeView(host, log) {
    const local = Object.create(null)
    return Proxy.revocable(local, {
      has(t, key) {
        return Object.hasOwn(t, key) || key in host
      },
      get(t, key) {
        log.push('get ' + String(key))
        return Object.hasOwn(t, key) ? t[key] : host[key]
      },
      set(t, key, value) {
        log.push('set ' + String(key))
        return Reflect.set(t, key, value)
      },
      deleteProperty(t, key) {
        log.push('delete ' + String(key))
        return Reflect.deleteProperty(t, key)
      }
    })
  }

  const host = { player: '宿主', settings: { volume: 8 } }
  const log = []
  const left = makeView(host, log)
  const right = makeView(host, [])
  const a = left.proxy
  const b = right.proxy

  a.player = '有声书'
  console.log(a.player, b.player, host.player)  // 有声书、宿主、宿主
  delete a.player
  console.log(a.player)                        // 宿主
  a.settings.volume = 3
  console.log(log.slice())
  // set player, get player, delete player, get player, get settings

  const saved = a.settings
  left.revoke()
  try { console.log(a.player) } catch (e) { console.log(e.name) }
  console.log(saved.volume, b.settings.volume) // 3、3
  right.revoke()
}
```

先核对日志。`a.player = ...` 只记录一次 set，读 B 时仍是宿主，删除 A 的局部值后 A 也看到宿主。嵌套修改只留下 `get settings`，没有 `set volume`。如果你预期有第二条 set，请指着那行赋值左边最后一个点前面的对象，再问它究竟是不是 P。

看三处设计取舍。

- **先查有没有，再读值。** 若写成 `t[key] ?? host[key]`，插件主动把 player 设为 `undefined` 或 `null` 时宿主值会意外复现。请把第一次赋值改为 `undefined` 再跑一次。
- **读回退按访问时刻发生。** 宿主替换 player 时，尚未写入的 B 能看到新值，A 自己写过以后只取自己的值，直至删除遮蔽属性。
- **把写入明确交给 T。** `Reflect.set(t, key, value)` 这里默认接收者也是 t。若在 set 内写 `receiver[key] = value`，receiver 往往又是 P，可能反复进入同一个 set。若把 receiver 作为 Reflect.set 第四个参数传下去，又可能触发 receiver 上的 defineProperty。这些路径需要分别设计。

这个模型已经能解释 `window.player = ...` 和 `window.settings.volume = ...` 的差异。要让两个应用各有音量，宿主可以在创建视图时给各自的 T 放一份独立配置。需要共享音量则明确交给宿主管理。把所有经过边界的对象都递归包装，会同时改变对象身份、WeakMap 键、原生对象方法的接收者，还要处理循环引用和回调参数。qiankun 选择让很多普通引用直接通过边界。

## 4. 读写正确了，为什么 Object.keys 和 defineProperty 还会出事

### 4.1 对同一个名字，语言可以问好几种问题

在上一个练习里，刚创建视图、尚未写入时，`a.player` 取得宿主值，`'player' in a` 为 true，但 `Object.hasOwn(a, 'player')` 为 false，`Object.keys(a)` 也没有它。前两问分别经过 get 和 has，后两问还依赖**属性描述符**。

描述符描述一个属性本身。对数据属性，它记录值、能否赋值、是否可枚举、是否可重配。对访问器属性，则用 get、set 函数表达如何取值或赋值。读取描述符通常不会调用该属性的 getter。`configurable: false` 限制删除和重新定义，并不自动意味着值永远不能变。一个不可配置但仍可写的数据属性依然能更新值。

可以让 ownKeys 合并两边的键，再在 getOwnPropertyDescriptor 中补出宿主属性。这样 [Object.keys 所用的枚举过程](https://tc39.es/ecma262/#sec-enumerableownproperties) 会先取得候选键，再逐个筛选其中自有且可枚举的字符串键。但如果直接把宿主描述符原样返回，有时会抛错。

### 4.2 亲手让引擎否决一次错误答案

```js
{
  const fixed = Object.freeze({ edition: 1 })
  const wrongValue = new Proxy(fixed, { get: () => 2 })
  try { console.log(wrongValue.edition) } catch (e) { console.log(e.name) }

  const wrongDescriptor = new Proxy({}, {
    getOwnPropertyDescriptor(_, key) {
      return Object.getOwnPropertyDescriptor(fixed, key)
    }
  })
  try { Object.getOwnPropertyDescriptor(wrongDescriptor, 'edition') }
  catch (e) { console.log(e.name) }
}
```

两项都是 TypeError，原因不同。

1. fixed 是实际目标，edition 既不可配置也不可写。代理报告另一个值会违反 [Proxy 的 get 不变量](https://tc39.es/ecma262/#sec-proxy-object-internal-methods-and-internal-slots-get-p-receiver)。引擎在拦截函数返回后仍会检查。
2. 换空目标后，它上面根本没有 edition，却想报告“这里有一个不可配置的自有属性”。这又违反[自有属性描述符不变量](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy/Proxy/getOwnPropertyDescriptor)。

现在就能推导为什么要给每个应用一份**影子目标**。目标独立，普通键就能各自保存。确实需要对外承认某个不可配置属性时，可以先把那个描述符定义到目标上，再返回目标自身的描述符。qiankun 正是按需这样做。代价是 T 从此真的受这个描述符约束，今后的读写也会受影响。

## 5. 方法从宿主读到了，为什么仍然不能调用

假设宿主提供一台带有私有状态的播放器。我们先用 JavaScript 私有字段模拟接收者检查。

```js
{
  class Player {
    #volume = 8
    read() { return this.#volume }
  }
  const player = new Player()
  const p = new Proxy(player, {})
  console.log(p.read === player.read)
  try { p.read() } catch (e) { console.log(e.name) }

  const f = player.read.bind(player)
  console.log(f(), f === player.read.bind(player))
}
```

`p.read === player.read` 为 true，`p.read()` 却抛 TypeError。成员调用会用点号左边的 p 作为 this。私有字段存在于 player 上，代理 p 并不自动拥有那份私有状态。真实浏览器的部分 Web API 会检查接收者是否满足相应接口的要求，`Map` 这类对象也需要内部槽。可对照 [MDN 的代理接收者例子](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy#no_private_field_forwarding)。

`bind(player)` 后调用得到 8。但每次绑定都会创建新函数，最后一项比较为 false。假如某个库拿第一次读取的函数登记、第二次读取的函数移除，按身份匹配时就可能找不到。让全部函数无条件绑定到宿主也不合适，普通业务方法可能本来就应该在插件视图上读写，构造器还有 `new` 和原型语义。

由此得到一条可检验的预测。对**需要重新绑定的特定函数**，同一视图重复取应该尽量稳定，不同视图未必相等。对无需重绑的共享构造器，两个视图拿到的可能仍是同一个对象。

## 6. 现在打开 qiankun，对照刚才推导出来的设计

### 6.1 谁给脚本 P，谁提供 T 和 H

[Compartment 构造器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L82-L140) 持有源码转换和求值能力，创建一份 Membrane，把视图 P 登记为本实例执行经典脚本时的接收者，并把取得该视图的方法传给按需创建的模块引擎。这里没有新建 iframe 或新的浏览器 Realm。

[Membrane 构造器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L140-L158) 取 `incubatorContext` 作为 H，用注入的 globals 生成 T，调用 `Proxy.revocable(T, handler)` 创建 P。项目把这一层称为 Membrane。可把它理解成一组针对全局对象入口的转发规则。前面的练习刻意保留了这种浅层共享语义。

[StandardSandbox](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/StandardSandbox.ts#L26-L114) 在基础类之上把 window、self、globalThis 等名字接回 P。想想如果漏掉这一步，读 `P.window` 时可能从 H 取回哪个对象。它还处理 hasOwnProperty、eval、document、top 和 parent。宿主自己在 iframe 内时 top、parent 另有分支。document 这里先占位，DOM 插件还会接管它。

**验证方式**　下面四个带有框架的实验分别独立运行。在浏览器测试页面用模块脚本从本地打包的 sandbox.js 导入两个类。打包入口为 [packages/sandbox/src/index.ts](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/index.ts)，产物版本与 [q-core 实验](../framework-comparison/05-js-lab.md)相同。第一项用真实窗口。后三项把普通对象作为构造器第三个实参来隔离属性实验，刻意避开真实 Window 的特殊属性。它们使用 JavaScript 直接调用，普通对象并不满足 TypeScript 的 WindowProxy 类型，不能用来承载完整应用。

```js
import { Compartment, StandardSandbox } from './sandbox.js'
```

这四项在 Chrome 159 和 Edge 139 上分别执行，下面展示两边一致的结果。实验一复核已有 q-core 数据。实验二到四是新增的直接调用实验，未计入原来的 33 个场景。各段使用独立作用域，运行时先导入上面两个类。

**实验一，只有执行器够不够。** 先猜日志中的三个等式，特别是基础类的第二个等式。

```js
const rows = []
const globals = { note50: row => rows.push(row) }
const base = new Compartment({ name: 'base', globals })
const app = new StandardSandbox('reader', globals)
const source = 'note50([this === window, self === window, this === globalThis]); 123'
const code = app.transformClassicScript(source)
console.log(typeof code, rows.length)
const result1 = await base.evaluateScript(source)
const result2 = await app.evaluateScript(source)
console.log(rows, result1, result2)
base.dispose()
app.dispose()
```

在独立顶层测试页，第一行输出 `string、0`。第二行的 rows 依次是 `[false, true, false]` 和 `[true, true, true]`，两个结果都是 undefined。基础类求值时顶层 this 取 P，window 和 self 在这个例子中却都回落到 H，所以它们彼此相等。标准预设再把几个别名连回 P，才得到三个 true。

这个对照还顺便排除一种调试误区。只调用 [transformClassicScript](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L301-L330) 会生成文本。独立调用 [evaluateScript](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L176-L238) 才会安排 script 和 Blob URL，待加载、出错或取消后收尾，末尾的 123 不会成为它的返回值。框架的 [HTML 加载器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/index.ts#L219) 和 [script 转换器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/script.ts#L209) 可以直接用包装文本改造节点，常规加载未必经过独立求值 API。

### 6.2 用四个问题读真正的 set 和 get

**实验二，两个插件读写同一份宿主数据。** 下段特意混合普通赋值、嵌套写入、删除、只读值和锁定。每个 console.log 之前可以先在纸上记下 H、T 和修改通知会怎样变化。

```js
const book = { value: 7, unit: 'pages' }
const h = { shelf: 'host', config: { page: 1 } }
const left = new StandardSandbox('reader', {
  plain: book,
  wrapped: { value: book, configurable: true, writable: true }
}, h)
const right = new StandardSandbox('music', {}, h)
const a = left.globalThis
const b = right.globalThis
const events = []
const off = left.onGlobalSet(key => events.push(key))

console.log(a.plain, a.wrapped === book)
a.shelf = 'novel'
a.config.page++
console.log(a.shelf, b.shelf, h.shelf, b.config.page, events.slice())
delete a.shelf
console.log(a.shelf, left.latestSetProp, events.slice())

Object.defineProperty(h, 'version', {
  value: 1, writable: false, configurable: true
})
console.log(Reflect.set(a, 'version', 2), a.version, left.latestSetProp)
left.inactive()
console.log(Reflect.set(a, 'volume', 3), a.volume)
Object.defineProperty(a, 'local', { value: 5, configurable: true })
console.log(a.local, events.slice())
delete a.local
console.log(a.local, events.slice())

off()
left.dispose()
right.dispose()
```

**为什么第一个值变成 7？** [构造目标](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L404-L414)时会用[描述符识别规则](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L73-L79)检查注入值。对象只要带有 value、writable、get、set、configurable、enumerable 中任一键，就可能按属性描述符解释。`plain` 得到了 7，`wrapped` 则因外层明确写了 `value: book`，持有的仍是原对象，比较为 true。这是注入配置的行为，不是随后任意一次赋值都要这样转换。

**为什么 A 能写 shelf，B 却只受 page 影响？** 普通属性走 [set](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L158-L213)。A 的 T 尚无 shelf，H 上有可配置、可写的普通属性，于是在 T 上建立保留其枚举和配置特征的本地属性。[get](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L215-L259) 读普通键时优先查看本地，缺少时回退 H。第二行得到 `novel、host、host、2、['shelf']`。config 本身没有被赋值，page 的更新发生在共享对象上。

[deleteProperty](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L335-L356) 删除 A 这一项后，第三行得到 `host、shelf、['shelf', 'shelf']`。注意第二个值是上次普通 set 的键，最后一项才是通知序列。成功删除本地键会通知订阅者，删除没有改写 latestSetProp。对[模块绑定](08-module-bindings.md)而言，删除后值可能回到 H，当然也要刷新。

**为什么报告写入成功，读到的值却没变？** 这里的 version 被定义成可配置但不可写的宿主数据属性。set 在该分支没有为 T 建立副本，却仍记录修改、更新 latestSetProp、发出通知并返回 true。第四行得到 `true、1、version`。返回布尔值只表示这个拦截器向引擎报告接受操作。检查某个写入是否真正生效，至少要再读一次值。

**inactive 为什么不能当成冻结？** [inactive](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/StandardSandbox.ts#L42-L56) 锁定 Membrane，普通赋值走提前返回 true 的分支。第五行得到 `true、undefined`。随后的 defineProperty 仍能定义 local，delete 也能删除它，得到 5 和 undefined。两次日志里的通知数组都停在 `['shelf', 'shelf', 'version']`。这里的锁抑制了这两个操作的通知，没有阻止底层变更。它还没有撤销视图。

别把主路径推广到所有属性。回读源码时再加上以下分支，才能用这份模型解释真实项目。

- [has](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L261-L267) 使用两侧的 `in`，会考虑原型链，并先过滤受保护的内部名。真实 T 从普通对象起步，`p in T` 和 `Object.hasOwn(T, p)` 并不等价。经典脚本里的裸名字还要过[上一课的词法查找和 unscopables](03-sandbox.md)。
- [get 的特殊处理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L215-L235)包括 `Symbol.unscopables`、内部键、显式注入的名字和白名单。显式注入的键直接从 T 取。`System`、`__cjsWrapper` 等[兼容名单](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L28-L59)可以直接读写 H，开发构建还会加入其他键。
- 第一次覆盖 H 的可配置访问器属性时，set 检查描述符**是否包含** set 字段。这个字段存在但值为 undefined 也能满足检查。命中后用本地数据属性接住写入，避免直接调用 H 的 setter。遇到不可配置属性，先在 T 落实描述符，随后按本地属性自身的规则处理。不能据此保证每种赋值都成功。

### 6.3 一次看似无关的枚举，为什么会改变下一次定义的目标

**实验三，四次都从干净的宿主和视图开始。** 每次只改变 defineProperty 之前做的那次检查。请先猜 `Object.keys` 那一行。

```js
function compare(inspect) {
  const h = { shelf: 'host' }
  const app = new StandardSandbox('probe', {}, h)
  const p = app.globalThis
  if (inspect) inspect(p)
  Object.defineProperty(p, 'shelf', {
    value: 'A', writable: true, configurable: true, enumerable: true
  })
  const result = [p.shelf, h.shelf]
  app.dispose()
  return result
}
console.log(compare())
console.log(compare(p => p.shelf))
console.log(compare(p => Object.getOwnPropertyDescriptor(p, 'shelf')))
console.log(compare(p => Object.keys(p)))
```

结果依次为 `['A', 'host']`、`['A', 'host']`、`['A', 'A']`、`['A', 'A']`。同一条定义语句，在后两个样本中改变了 H。把这个结果和第 4 节联系起来。

1. 直接读取值只走 get。没有记录描述符来源，后续 [defineProperty](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L310-L333) 默认在 T 定义这项普通属性。
2. 显式[查询自有属性描述符](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L269-L299)时，T 还没有 shelf，H 的描述符可配置。框架记下该属性来自 `globalContext`。后续定义会按这份记录转交 H。这项兼容处理用于需要把原生描述符定义回原接收者的场景。
3. `Object.keys` 先触发 [ownKeys](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L301-L308) 合并两边的键，再逐个询问描述符。于是它也留下了来源记录。仅取 `Reflect.ownKeys` 并不需要这一步筛选。

这解释了为什么排查库的属性补丁时，应从**第一次查看属性描述符**开始记录。实验里定义的是可配置普通键，H 是受控普通对象。它没有证明所有 window 属性都能重定义，也不能把这个结果套给 `p.shelf = 'A'`。后者走 set。

### 6.4 另一个方向，为什么一直跟随宿主的值突然停了

**实验四，宿主属性不可配置但仍可写。**

```js
const h = {}
Object.defineProperty(h, 'edition', {
  value: 1, writable: true, configurable: false
})
const app = new StandardSandbox('probe', {}, h)
const p = app.globalThis
console.log(p.edition)
h.edition = 2
console.log(p.edition)
Object.getOwnPropertyDescriptor(p, 'edition')
h.edition = 3
console.log(p.edition, h.edition)
app.dispose()
```

结果为 `1`、`2`、`2 和 3`。前两次读取没有本地 edition，直接回退 H。查询描述符时，框架遇到了第 4 节里第二个 TypeError 对应的限制，必须先[在 T 定义这项不可配置属性](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L416-L433)。当时的值是 2。以后本地命中这个数据属性，H 自己再改成 3 也不会同步更新 T。

同一段实现还会记录带 getter 字段的不可配置访问器，后续取值会优先回到 H，避免让要求真实接收者的 getter 在错误对象上执行。`freeze(descriptor)` 冻结的是描述符对象，不能把它理解为冻结属性指向的业务对象。

### 6.5 为什么 Array 相等，atob 却可能不相等

回到第 5 节的预测。用两个默认 StandardSandbox 读取，旧版 [q-core 对照](../framework-comparison/05-js-lab.md)观测到两个视图的 Array 相等，同一视图两次读取 atob 相等，不同视图的 atob 不相等。执行 `atob('Ym9vaw==')` 均得到 book。

先看 [get 的筛选](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L236-L258)。普通非函数值直接返回，非候选名、受冻结约束的值也会提前返回。生产配置对 fetch 单独选择原生全局对象作为绑定目标。其他符合条件的浏览器函数通常选择 H。

再看 [rebindTarget2Fn](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/utils.ts#L18-L125)。它检查函数是否可调用、已绑定或可以构造。需要包装时，调用原函数使用合适的 this。直接参数中恰好等于代理接收者的值也可能被换成目标，不会深入任意嵌套对象。缓存按绑定目标、接收者和原函数区分。A 再读同一函数能命中缓存，B 的接收者不同，得到另一个包装。共享的构造器则保留原身份。

## 7. 撤销以后，哪些东西还在

重看第 3 节练习的最后三行。`left.revoke()` 后再次读 `a.player` 会抛 TypeError。`saved.volume` 和 `b.settings.volume` 却都得到 3。两次读都没有经过 a，撤销 a 当然拦不到。规范行为可查 [Proxy.revocable](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy/revocable)。

把同一判断用在 qiankun 的三个退出动作上。

1. **暂停普通写入**。[Membrane.lock 和 unlock](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L379-L386) 保留对象和本地值。q-core 中 counter50 已经是 1，inactive 后写 2 被忽略。active 后写 3 生效，取消订阅后写 4 仍生效。订阅只影响观察者。
2. **结束这份执行环境**。[Compartment.dispose](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L275-L293) 移除脚本接收者，取消尚在等待的求值，释放模块引擎并[撤销 Membrane](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L388-L397)。保存的旧 P 再取属性抛 TypeError，再请求求值会收到 `compartment-disposed`。移除容器、普通 unmount 与这一步要分开验收。
3. **解除已经交给外部的工作**。若早先调用 `window.addEventListener` 把回调交给浏览器，下一次触发可能从浏览器直接到该函数，根本不读 P。故 [沙盒控制器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L322-L424) 还要组织监听、计时器和 DOM 插件登记与回收。启动和挂载分两阶段安装，退出先处理挂载阶段，再处理启动阶段，各阶段逆序释放，[恢复函数](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L114-L142)保留正序。只 new 一个 StandardSandbox 得不到这些插件的完整行为。

## 8. 带回自己的主题和插件

现在回到第一屏，假设 H 只提供了 settings，A、B 尚未给自己注入独立配置。

- `window.player = { title: '有声书' }` 的目标是 P，普通写入落在 A 的 T 上，B 看不见这份局部播放器。
- `window.settings.volume = 3` 的目标是从 H 取回的共享对象。B 会读到 3。以后撤销 A，也不会把音量调回 8。
- 若改成 `window.settings = { ...window.settings, volume: 3 }`，普通可写键的赋值目标又回到 P，A 得到自己的顶层配置。但内层的播放列表等对象仍可能按引用共享，需要按字段决定归属。

以后看到某段业务代码，先把最后一次实际写入圈出来，再顺着它左边的对象追到来源。接着找谁还持有同一引用，最后看关闭后再次使用这份引用是否还要经过已撤销的代理。做到这四步，再打开源码核对特殊分支，就能解释大部分“沙盒已经打开，为什么两个插件仍互相影响”的问题。

还有一个问题留到了下一篇。这里一直假定脚本里的 window 已经能指向 P。Vite 输出原生模块后，模块天然严格，不能靠 with 把这份视图塞进作用域。那该怎样让整张依赖图里的代码都读到同一个 P？

[继续 · 从原生模块推导 ESM 沙盒](04-esm.md) · [按案例查绑定](08-module-bindings.md) · [按案例查释放](15-resource-ownership.md)
