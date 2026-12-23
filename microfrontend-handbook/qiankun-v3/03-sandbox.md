# 03 一个裸变量怎样走进 qiankun 的沙盒

[学习地图](README.md) · [先修 00 · 从两个插件开始](00-principles.md) · [下一课 07 · 代理如何模拟窗口](07-compartment-membrane.md)

有了上一课的代理，现在接到一份无法要求作者修改的经典脚本。宿主已有 `window.progress = 90`，我们想让阅读器看到 7，执行一次翻页后读到 8，而宿主仍是 90。

```js
progress += 1
window.readChapter = () => progress
```

**难点在第一行。** 这里没有写 `window.progress`，你做好的代理甚至没有作为参数出现。引擎凭什么先问代理？

做完本课，你应该能不看源码画出 qiankun 的经典脚本包装，并预测同样的 `var` 声明在 MicroApp 和 qiankun 中会写到哪里。下文含 `with` 的实验请放在空白 HTML 的普通 `<script>` 中运行，勿放进 `type="module"`、严格函数或 Vite 模块。练习中使用普通对象，原生页、教学模型和真实框架的观测分开给出。

## 1. 第一次推导，哪一种写法会经过代理

```js
{
  const progress = 90
  const view = { progress: 7 }

  function render(window) {
    return [window.progress, this.progress, progress]
  }

  console.log(render.call(view, view)) // [7, 7, 90]
}
```

先把三种写法拆成读指令。

| 代码 | 第一步 | 第二步 |
| --- | --- | --- |
| `window.progress` | 解析名字 window，本例命中参数 | 从参数对象取 progress |
| `this.progress` | 取得本次普通函数调用的 this | 从调用者给的对象取 progress |
| `progress` | 从当前环境向外寻找这个绑定 | 读到外层常量 90，整个过程没有引用 view |

如果已知所有可能的名字，可以给每一项加一个函数参数。问题是把 7 传给参数后，`progress += 1` 改的是本次参数绑定。其他脚本读取 `view.progress` 仍可能得到 7。还需要让引擎在**查找这个名字和写回这个名字时，都能到达同一个对象**。

## 2. 第二次推导，with 究竟多做了哪一步

```js
{
  let progress = 90
  const view = { progress: 7 }
  with (view) {
    progress += 1
  }
  console.log(view.progress, progress) // 8 90
}
```

`with` 临时在现有作用域链前增加一个以对象为基础的环境记录。读到 `progress`，引擎沿环境链逐层问“你这里能提供这个名字吗”。对象环境可以通过属性存在性回答。命中后，读写会落在该对象上。退出 with 时当前环境恢复，期间创建的闭包仍然可以保留这条链。

```text
进入前       当前块 { progress: 90, view } → 外层
进入后       with 语句体的块 → 对象环境(view) → 原来的块 → 外层
                                 ↑
                           有 progress 吗？
                           有，读 7，写 8
```

这也解释了为什么不能把 `with (view) { progress }` 简单翻译为 `view.progress`。

- 删除 view 上的 progress 再做实验，若原型链也没有它，查找会继续到外层，外层变为 91。
- 若保留 `progress: undefined`，名字仍存在。加一会得到 NaN，外层仍为 90。判断存在性不能写成“读出来是否为真”。
- 若 `view[Symbol.unscopables]` 是 `{ progress: true }`，对象环境在这个名字上让路。显式的 `view.progress` 不受此排除表影响。
- 若语句块里先声明了 `let progress`，这层块绑定在对象环境之前。即使在声明语句执行前读取，也会因为暂时性死区抛错，不会跳过尚未初始化的绑定去取对象属性。

规范可以按这个顺序读。[with 的求值规则](https://tc39.es/ecma262/#sec-with-statement)负责加一层，[GetIdentifierReference](https://tc39.es/ecma262/#sec-getidentifierreference)负责向外找，[对象环境的 HasBinding](https://tc39.es/ecma262/#sec-object-environment-records-hasbinding-n)决定是否接手，[PutValue](https://tc39.es/ecma262/#sec-putvalue)决定最后写回哪里。

## 3. 第三次推导，给查找过程装一组观察点

把普通对象变成代理，亲眼看 `has` 和 `get` 的分工。先预测三组结果，再实际运行。

```js
function explore(present, blocked) {
  let progress = 90
  const local = present ? { progress: 7 } : {}
  const log = []
  const view = new Proxy(local, {
    has(target, key) {
      log.push('has ' + String(key))
      return Reflect.has(target, key)
    },
    get(target, key) {
      if (key === Symbol.unscopables) {
        log.push('检查排除表')
        return { progress: blocked }
      }
      log.push('get ' + String(key))
      return target[key]
    },
    set(target, key, value) {
      log.push('set ' + String(key) + '=' + value)
      target[key] = value
      return true
    }
  })
  with (view) {
    progress += 1
  }
  return [progress, local.progress, log]
}
console.log(explore(true, false))
console.log(explore(false, false))
console.log(explore(true, true))
```

| 本地有 progress | 排除它 | 外层最终值 | 本地最终值 | 关键证据 |
| --- | --- | ---: | --- | --- |
| 有 | 否 | 90 | 8 | 检查存在性、查排除表、读到 7、写回 8 |
| 无 | 否 | 91 | undefined | has 未命中，代理没有收到 progress 的 get 和 set |
| 有 | 是 | 91 | 7 | has 命中，排除表要求继续向外找 |

看日志要追踪**哪些操作发生在哪个对象上**，不要把陷阱次数当成跨浏览器约定。返回 `true` 的 has 也不能随意写死。一个毫无例外地回答“都有”的对象会抢走外层真正的局部绑定，可能令拼错的变量从 ReferenceError 变成 undefined，还要遵守 Proxy 的不变量。

**练习**　在 with 里创建 `view.next = () => ++progress`，退出后再调用。如果创建时对象有 progress，调用之前删掉它，会发生什么？闭包保留的是环境和该对象，调用时才做这次名字查找。外层仍在时，可能更新外层值。若需要保留创建时的数字，必须另外保存快照。

## 4. 第四次推导，怎样让第三方脚本也处于这条链里

下面两段看起来只换了几行位置，先试着判断输出。

```js
{
  const progress = 90
  const view = { progress: 7 }
  const outside = () => progress
  let inside

  with (view) {
    inside = () => progress
    console.log(outside()) // 90
  }
  console.log(inside())    // 7
  view.progress = 8
  console.log(inside())    // 8
}
```

`outside` 的环境来自函数创建的位置。把一个早已创建好的函数传到 with 里面再调用，无法重建它的词法环境。`inside` 恰好在对象环境生效时才创建，退出块后再调用仍然能查到 view。**这就是加载器不能先让原始入口执行，再把生命周期函数包一层就算完成隔离的原因。**

于是我们倒推加载顺序。

1. 原始脚本在页面自行执行之前，取得它的源码。
2. 为这个应用创建独立的全局视图 P。
3. 让脚本文本出现在带有对象环境的函数体内，令其中创建的业务函数从一开始就保留正确环境。
4. 还要让源代码中的 `this` 和 `window` 指向 P。给普通函数使用 `.call(P)`，再提供 `window` 绑定。
5. 浏览器解析、执行新脚本。以后调用业务函数时，无需再次进入最初的 with 语句。

### 到这里再打开 qiankun 的生成物

本地 [prepareClassicScript](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L319-L330) 真实生成的结构如下。为了看清层次，删掉了大部分解构名和 sourceURL，访问键以第一个独立实例为例。

```js
;(function (compartmentGlobalThis) {
  if (!compartmentGlobalThis) return

  ;(function () {
    with (this) {
      const { window, self, globalThis, document, Date } = this

      // 从这里开始是传入的经典脚本
      progress += 1
      window.readChapter = () => progress
    }
  }).call(compartmentGlobalThis)
})(window.__compartment_globalThis__0__)
```

逐层拆开，每一层都对应一个可以验证的问题。

**外层怎样拿到 P**　浏览器执行另一个 script 元素时，无法直接引用加载器函数的局部变量。构造 Compartment 时，[在宿主按唯一键保存视图](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L94-L105)。外层代码先在宿主读取这一项，传入包装器。它不是每个插件去争抢一个“当前应用”变量。

**为什么先判断空值**　销毁可能先于浏览器运行排队的代码。[dispose](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L275-L294) 会先删除访问键。非严格普通函数用 `.call(undefined)` 可能把 this 换成真正的全局对象，因此包装器发现接收者已经不存在就返回。

**为什么既有 call 又有 with**　前者让函数体的 this 指向 P。后者让未被内部声明截住的裸名字有机会经过 P 的 has。删掉其中任何一项，第 1 节的三种写法就无法一起工作。

**为什么还有解构**　局部绑定可以让高频名字直接从块中取得，避免每次都走动态查找。右侧 `this` 是 P，取出的 `window` 必须等于 P。这个自引用由 [StandardSandbox 的 getter](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/StandardSandbox.ts#L57-L75) 建立。只创建裸 Compartment，本次实测 `this === window`、`this === globalThis` 都为 false，使用标准沙盒两者都为 true。单有代理还需要配套的浏览器全局关系。

**浏览器从哪里取得重写后的代码**　[loader 取得转换器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/index.ts#L63-L74)，[外部脚本分支](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/script.ts#L176-L238) 移去原 src、取源码、转换、生成 Blob URL，交给浏览器执行。内联脚本可直接改文本。单独调用 [evaluateScript](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L176-L238) 则由沙盒自己建立脚本节点。Blob URL 只解决“把转换后的文本交给浏览器”，将原文原样放进 Blob 不会添加任何作用域。

## 5. 真正的作用域链，手算一遍

```text
业务箭头函数自身的参数与局部变量
    ↓ 没命中
with 里面那对大括号形成的块
    ├─ 框架生成的 const window、Date、document …
    └─ 业务自己写的 let、const、class …
    ↓ 没命中
with(P) 对象环境
    ├─ P 的 has 是否接受？Symbol.unscopables 是否排除？
    └─ 接受则通过这个对象读取或写回
    ↓ 继续向外
内层包装函数的 var、参数、arguments 等
    ↓
外层包装函数 → 宿主全局环境
```

这个顺序只画本例，嵌套的业务块和函数要加在实际创建的位置。`this` 另按调用方式和箭头函数规则确定，不能把它当作普通变量沿这张图找同名属性。

以阅读器为例，宿主 progress 为 90，P 的本地属性为 7。浏览器执行 `progress += 1`，块中没有局部 progress，[Membrane.has](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L261-L267) 先屏蔽内部键，再看本地目标或宿主是否存在此键。这里命中目标。读到 7，计算 8，经代理写回。接着 `window.readChapter` 先在块中取得常量 window，其值是 P，之后直接按属性写入。两次写分别从不同路径到达同一个代理。

**如果宿主有这个键，P 的本地目标还没有呢？** has 也会接手。普通可写数据属性先从宿主读，写入时在本地形成遮蔽。在宿主和本地都没有这个名字时，查找仍能向外走。若最终没有任何绑定，直接读取会抛 ReferenceError，`typeof 未声明名` 在没有死区等特殊情况时为 undefined，非严格简单赋值则可能创建宿主全局属性。下一节专门观察这一差异。

## 6. 同一个 with，为什么 MicroApp 和 qiankun 输出不同

比较这两个简化模型。P 是代理窗口，T 是 MicroApp 自己保存属性的应用对象。在真实代码里 [P.__MICRO_APP_WINDOW__ 指向 T](../../packages/micro-app2/src/sandbox/with/index.ts#L252-L262)。只保留本题需要的一项缓存名。

```js
// MicroApp with 模式的形状
function runMicro(P, T) {
  with (T) {
    return (function (window) {
      var collision54 = 'alpha-local'
      return [collision54, window.collision54]
    }).call(P, window)
  }
}

// qiankun 经典脚本的形状
function runQ(P) {
  return (function () {
    with (this) {
      const { window } = this
      var collision54 = 'alpha-local'
      return [collision54, window.collision54]
    }
  }).call(P)
}

const host54 = { collision54: 'host' }

function makePair54() {
  const T = Object.create(null)
  const P = new Proxy(T, {
    has(t, k) { return k in t || k in host54 },
    get(t, k) { return k in t ? t[k] : host54[k] },
    set(t, k, v) { t[k] = v; return true }
  })
  T.window = P
  return { T, P }
}

const m54 = makePair54()
const q54 = makePair54()
console.log(runMicro(m54.P, m54.T)) // ['alpha-local', 'host']
console.log(runQ(q54.P))           // ['alpha-local', 'alpha-local']
console.log(host54.collision54)    // 'host'
```

两个 return 把内层读数带出来，便于在普通 script 里直接验证。真实框架通过脚本执行和应用导出交接，不依赖这里的 return。模型只实现本题的三个陷阱，未模拟 Window 上的描述符、特殊属性和补丁。

把两段上下对齐，就能看见关键差别。

```text
从最内层向外找 collision54

MicroApp     业务函数的 var → with(T) → 外层
qiankun      业务块 → with(P) → 包装函数的 var → 外层
```

### 6.1 一个 var 同时牵涉两个动作

本题宿主预先写入 `window.collision54 = 'host'`。两个应用都没有预设同名的局部属性。

1. **建立绑定**。`var` 在最近的函数变量环境中建立绑定。with 和普通语句块不让 var 改成块级变量。
2. **执行初始化**。运行到 `var collision54 = 'alpha-local'`，还要为初始化值解析写入目标。它从此时的词法环境起步。见 [VariableStatement 的运行时求值](https://tc39.es/ecma262/#sec-variable-statement-runtime-semantics-evaluation)。
3. MicroApp 内层函数自己的 var 在 with 之前，先命中它。函数局部值是 alpha-local，显式的 `window.collision54` 仍经代理回退到 host。
4. qiankun 的 var 绑定在 with 外面。P 看到宿主已有这个属性，has 接受，于是初始化赋值写到 P 的本地目标。再读裸名和显式窗口属性都得到 alpha-local。真正的宿主仍是 host。
5. 把名字换成两边都没有的 `onlyHere54`，本次 P 不接手，才会写回函数中的 var。换成 `let` 又不同，块内的绑定排在对象环境前面。

**实测复核**　直接在 StandardSandbox 中令宿主 level54 为 H，先给 A 写 A，再给 B 写 B，三边依次为 H、A、B。另送一份 `let level54 = 'L'` 的脚本，裸名和窗口读数为 L、A。再送一份 `var level54 = 'V'` 的脚本，两处都读 V。三份脚本共用 A 的视图，每份脚本各自生成新包装。

### 6.2 两个应用都给一个此前不存在的名字赋值

这次宿主和本地一开始都没有 `shelf54`，也没有同名词法绑定。两个非严格经典脚本各写一次裸名，顺序是 A 后 B。实验在独立的新文档中执行，未配置 MicroApp 的 scopeProperties。以下为入口内的关键动作，B 把字符串 alpha 换成 beta。

```js
shelf54 = 'alpha'
window.name54 = 'alpha'
window.readLate54 = () => [shelf54, window.name54]
```

| 路径 | A 运行后宿主 shelf54 | B 运行后宿主 shelf54 | 再调用 A 的 readLate54 |
| --- | --- | --- | --- |
| MicroApp with | alpha | **beta** | [beta, alpha] |
| MicroApp iframe | 无 | 无 | [alpha, alpha] |
| qiankun 标准经典脚本 | alpha | **alpha** | [alpha, alpha] |

先解释最反直觉的第三行。

- A 第一次写时，P 没有同名属性，宿主也没有。with 未命中，外层无绑定，非严格赋值落到宿主。此时宿主第一次拥有 shelf54。
- B 第二次写时，B 的 P 看到宿主已经存在这个键。**同一段代码，环境状态改变，has 的答案也改变了**。写入落在 B 自己的目标，宿主仍是 alpha。
- A 再读时仍可以从宿主读到 alpha。别把这个结果当成 A 从开始就隔离成功。只看 A 和 B 的 UI，甚至会完全错过第一次宿主写入。

MicroApp 的 with 问的是 T，有没有某属性与 P 能不能从宿主回退读取某属性是两个问题。两个 T 在这次实验中都没有 shelf54，于是 B 又改写了宿主。[scopeProperties 的对照](../microapp/09-with-bindings.md)说明预置名字后为何改变。iframe 组的业务代码在各自的窗口环境里求值，裸写没有改变父页面的这个属性。

三个路径对显式 `window.name54` 的新属性写入均未改变宿主。审查遗留脚本时把 `x = value` 与 `window.x = value` 分开搜，不能用一个测试替代另一个。

### 6.3 裸调用为什么也有 this

```js
window.ask54 = function () { 'use strict'; return this }
const alias54 = window.ask54
const result54 = [
  ask54() === window,
  window.ask54() === window,
  alias54() === undefined
]
```

| 执行位置 | 裸调用等于代理 window | 成员调用等于代理 window | 局部别名调用是 undefined |
| --- | --- | --- | --- |
| qiankun | 是 | 是 | 是 |
| MicroApp with | 否 | 是 | 是 |
| MicroApp iframe | 否 | 是 | 是 |

`window.ask54()` 使用成员访问的基对象。`alias54()` 命中普通局部绑定，严格函数拿到 undefined。`ask54()` 若经 with 对象环境命中，[调用求值](https://tc39.es/ecma262/#sec-evaluatecall) 会询问 [WithBaseObject](https://tc39.es/ecma262/#sec-object-environment-records-withbaseobject)。qiankun 对应 P，MicroApp with 对应 T。T 和 P 是两个对象。iframe 这一行只测“是否等于代理 window”，不能从 false 单独推出和前两组一样的查找过程。

### 6.4 怎样复核本章的真实框架数据

本轮使用 [固定版本](README.md)的生产构建，Chrome 159 与 Edge 139 的上述观测一致。两个浏览器均为 Chromium。搭建相同输入时，按以下顺序做。

1. 在新文档中先取得两个容器的元素引用，给宿主写入 `collision54`，确保不存在 shelf54。宿主提供记录函数保存应用交出的读取闭包。
2. 用两个应用名、两个容器，按 A、B 顺序挂载。MicroApp 走 `renderApp` 的两种模式，qiankun 走 `loadMicroApp`。每个入口由两份经典脚本组成，第一份做上述变量读写，第二份导出生命周期并交出闭包。
3. 在 A 完成、B 完成、重新调用 A 三个位置分别从宿主和应用内部读值。结果与仅调用沙盒包的 level54 测试分开记录。
4. 保持源码不变，只更换初始键、声明方式、函数位置中的一个。旧的[经典脚本基线](../framework-comparison/05-js-lab.md)还包含预置名称和构造器身份的对照。

## 7. 看懂三个兼容性代价

### 解构取出的 Date 为什么一度落后

```js
// 第一份经典脚本
const before54 = Date === window.Date
window.Date = class ReaderDate extends Date {}
const after54 = Date === window.Date

// 下一份经典脚本再测 Date === window.Date
```

qiankun 实测依次为 true、false、true。原先解构得到的常量 Date 仍指着旧构造器，第二份脚本才重新解构。第一份脚本创建的闭包以后再读裸 Date，仍沿原来的环境找它。MicroApp with 用[缓存参数](../../packages/micro-app2/src/constants.ts#L68)也出现了这个差异。iframe 组这个样本一直为 true。

不要把 `Symbol.unscopables` 和局部解构混在一起。[Compartment 的默认名单和设置流程](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L150-L163)维护两者。排除表影响 with 对象环境是否接受一个名字。块级 const 在到达对象环境之前就可以截住名字。业务声明若与生成的局部绑定在同一作用域发生语法冲突，连第一行日志都可能没有。

### 经典脚本拆成两份，var 为什么丢了

第一份中写 `var onlyHere54 = 41`，同时保存 `window.read54 = () => onlyHere54`。第二份脚本直接求 `typeof onlyHere54` 得到字符串 undefined，但 `window.read54()` 仍得到 41。前提是这个名字从一开始没有被对象环境接管。

普通页面两个顶层经典脚本可以共享某些全局声明。这里每份代码都有自己的包装函数，旧闭包仍抓住第一份函数的环境。需要跨文件共享的接口要有明确的传递途径。对于导出生命周期的传统入口，框架还会观察 [latestSetProp](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/index.ts#L161-L168)，不要在导出后又无意写入一个无关全局值。

### 原脚本开头的 use strict 还有用吗

`with` 不能出现在严格代码里。框架的经典包装是非严格函数，原脚本开头的字符串已经落入块内、位于生成声明之后，不再处于整个函数的指令序言。本轮在原始文件首行写 `'use strict'`，再对比两个独立普通函数的裸调用。没有内部严格指令的函数，其 this 并非 undefined，带自己严格指令的函数则是 undefined。两条 MicroApp 包装路径也观察到这一结果。

这说明改写入口可能改变程序语义。模块天然严格，还有顶层 import、export 和模块链接规则，不能套这个包装器。读懂代理对象后再到[第 04 课从共享进度推导 ESM](04-esm.md)。

## 8. 现在再用源码核对自己的模型

先自己回答，然后看最后一列。

| 假设删掉一层 | 预期坏在哪里 | 核对位置 |
| --- | --- | --- |
| 只用 call，删去 with | 裸名字不会仅凭 this 进入代理 | [生成包装](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L319-L330) |
| 有代理却未正确建立 window 自引用 | 显式 window 可能指向其他对象 | [StandardSandbox](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/StandardSandbox.ts#L57-L110) |
| 只接 get 和 set，不处理存在性差异 | 宿主已有名和本地新名的选择改变 | [Membrane](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L157-L267) |
| 每个脚本都能读对 window，卸载却没有清理 | 外部事件系统继续持有旧函数 | [插件安装与回收](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L300-L412) |

**主线下一步**　已经让代码找到了 P。现在问 P 该怎样回答读取、写入、删除、描述符和方法调用，才像一个可用的浏览器窗口。

[继续 07 · 为什么需要影子目标和可撤销代理 →](07-compartment-membrane.md)

---

## 附录　为什么代理了 window 还需要管理副作用

下面的旧案例保留给排查监听残留时复核。若第一次学习，先完成上面的代理原理课。

### 附录 A　副作用是谁登记的

看[补丁列表](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/index.ts#L13)，把安装时刻画在业务调用之前。

| 入口 | 什么时候装 | 释放函数能做什么 |
| --- | --- | --- |
| dynamicAppend | 沙盒 bootstrap 和 mount | 管理特定插入点，重挂时重接部分动态样式 |
| [interval](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/interval.ts) | mount | 记录通过该包装函数创建的 interval ID，退出清理 |
| [windowListener](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts) | mount | 登记代理 window 上的监听、capture 及 once 包装，退出按记录移除 |
| [historyListener](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/historyListener.ts) | mount | 处理已有 `window.g_history.listen` 的订阅和恢复 |

`inactive()` 锁定常规 set 路径，锁定时 set 可以返回成功但不落笔。它没有取消已经进入队列的 Promise，也没有冻结拿到的嵌套对象。普通 unmount 先释放挂载阶段，再释放启动阶段，保留需要恢复的工作。[dispose](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L403) 等待正在进行的操作，丢弃恢复记录，终止插件与执行环境。已经被原生监听持有的函数仍可能活着。

### 附录 B　用四个监听还原一次漏清

```js
// 在业务 mount 中，每个序号对应一个新函数
for (let i = 1; i <= 4; i++) {
  window.addEventListener('sample49', () => report(i))
}
```

[浏览器记录](../framework-comparison/03-browser-lab.md)显示，挂载期按 1、2、3、4 收到。卸载后再发同一事件，仍收到 2、4。单独一个事件只放一个监听，退出后已经收不到。跟进 [free](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L96) 和 [removeCacheListener](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L32) 可以手算出这个结果。

| forEach 即将访问的索引 | 访问前 | 本轮操作 |
| --- | --- | --- |
| 0 | 1、2、3、4 | 调用代理 remove，splice 删除 1，2 移到索引 0 |
| 1 | 2、3、4 | 此时读到 3，删除后剩 2、4 |
| 2、3 | 2、4 | 两个位置都已不存在，跳过 |

随后清空 Map 也无法补上两次原生 remove。可测试的修正方向是遍历副本，或用已登记的实际 listener 与原生 remove 逐项拆除。改动前需复测 once、capture、重复注册、手动提前删除、同类型多实例，以及连续两次挂卸。本轮只记录证据，没有改框架。

还有一个不同的问题。ESM 里只有一个监听，若用裸 `addEventListener` 注册，卸载后也可能触发。这个结果无法由上述数组遍历解释。另见[模块求值时保存的函数](08-module-bindings.md)。
