# 09 从两个进度值开始，亲手搭一套 MicroApp with 沙盒

[学习地图](README.md) · [先修 · 沙盒要解决什么](00-principles.md) · [下一课 · 用 iframe 换一个执行环境](10-iframe-realm.md)

沿用上一课的例子。宿主记着书架的滚动位置 90，小说阅读器 reader 正在读第 7 章，音乐插件 player 播到了第 42 秒。手写模型把 `progress55` 简写为 `progress`，第 7 节装载真实框架时再换回原名。

你拿到两份第三方脚本。每份脚本都要交出一个读取函数。两边运行完毕，再从宿主调用这两个函数，期望得到 **宿主 90，小说 7，音乐 42**。

如果所有人都写 `window.progress`，给每个应用一个不同的 window 看起来就够了。可实际代码里还有 `progress = 7`、`var progress = 7`、`readProgress()`、`window.readProgress()`。要接管这类脚本，先弄明白**引擎在哪一步查名字，哪一步读属性，哪一步决定函数的 this**。

下面先用浏览器原生语法拼出一个可以运行的模型。第 6 节再打开本地代码，你可以逐行检查猜想与真实实现的偏差。

## 1. 先造出一个会串值的页面

前五节的每个完整代码块都能在空白页的普通 `<script>` 中独立运行。实验用局部变量模拟宿主，避免修改当前页面的真实全局属性。包含 `with` 的代码必须由非严格经典脚本解析，不能贴进 ES 模块或带严格指令的函数。这里只用它研究框架处理旧脚本的机制。

```js
{
  const host = { progress: 90 }
  function mount(window, value) {
    window.progress = value
    return () => window.progress
  }

  const reader = mount(host, 7)
  const player = mount(host, 42)
  console.log(host.progress, reader(), player()) // 42 42 42
}
```

为什么小说的闭包没有记住 7？它保留了形参 `window` 的绑定，这次调用传进去的是 host。音乐得到的也是同一个对象。调用 `reader()` 时才从那一个对象上读取 progress，这时早就变成了 42。

这一步解决思路很直接。**函数仍然可以叫 mount，属性仍然可以叫 progress，换掉交到两个函数手里的对象。**

## 2. 给它们两扇窗口，先只解决成员访问

阅读器和播放器各有一份自己的存储。为了保留宿主的默认配置，本地没有时向外读，普通写入留在本地。

```js
{
  const host = { progress: 90, prefs: { size: 16 } }

  function makeWindow() {
    const local = Object.create(null)
    return new Proxy(local, {
      get(target, key) {
        return key in target ? target[key] : host[key]
      },
      set(target, key, value) {
        target[key] = value
        return true
      }
    })
  }

  const reader = makeWindow()
  const player = makeWindow()
  console.log(reader.progress, player.progress)    // 90 90
  reader.progress = 7
  player.progress = 42
  console.log(host.progress, reader.progress, player.progress) // 90 7 42

  reader.prefs.size = 24
  console.log(player.prefs.size, host.prefs.size) // 24 24
}
```

第一组读数符合预期。第二组却暴露了另一个问题。把 `reader.prefs.size = 24` 展开，先从 reader 取 prefs，命中 get，返回宿主原来的对象。再对这个对象写 size，此时 reader 的代理已经不在操作路径上了。Proxy 只会接到对它本身进行的操作。

再把第一组实验缩小。我们给 `window` 传值，也把函数调用的 this 设成同一个对象。裸名字会跟着走吗？

```js
{
  let progress = 90
  const view = { progress: 7 }

  function inspect(window) {
    return [window.progress, this.progress, progress]
  }

  console.log(inspect.call(view, view)) // [7, 7, 90]
}
```

| 表达式 | 引擎先做什么 | 接下来走哪里 |
| --- | --- | --- |
| `window.progress` | 形参绑定给出 view | 对 view 读属性 |
| `this.progress` | 普通函数的调用方式给出 view | 对 view 读属性 |
| `progress` | 寻找叫 progress 的绑定 | 当前函数没有，继续到创建它的外层块，读出 90 |

换成带一百个陷阱的代理，第三条仍会读 90。下一步要改变的是**创建函数时它能查到哪些名字**。

## 3. 给名字增加一个查找位置

### 3.1 先看谁决定查找路径

```js
{
  let progress = 90
  const local = { progress: 7 }
  const outside = () => progress
  let inside

  with (local) {
    inside = () => progress
    console.log(outside(), inside()) // 90 7
  }

  local.progress = 8
  console.log(inside())              // 8
  delete local.progress
  console.log(inside())              // 90
}
```

`with (local)` 在当前环境链中增加一个**对象环境记录**。可以把它理解成一个会向对象询问属性的查找位置。在它里面创建的函数可以保留到这一层的引用。

```text
调用 outside       函数自己的环境 ──────────────────→ 外层 progress = 90

调用 inside        函数自己的环境 → with(local) ───→ 外层 progress = 90
                                        │
                                        └── 有可见的 progress 吗？
                                              有就用对象上的值
                                              没有才继续往右
```

这解释了三个结果。

1. 在 with 里面调用已经创建好的 outside，不会给它换一条词法环境链。
2. inside 离开 with 后仍能找到 local。它记着到 local 的路，后续读到的是 8。
3. 删除属性后，这条路仍在。下一次查找时 local 不再提供这个名字，继续到外层就得到 90。

这对加载器提出了一个时间要求。要让第三方入口创建的函数也保留这条链，**必须在入口创建这些函数之前把执行环境准备好**。等插件已经执行，再在宿主里包一层 `with (local) { plugin.mount() }` 已经太晚。

### 3.2 undefined 能不能占住一个名字

```js
{
  let progress = 90
  const local = {}

  with (local) { progress = 7 }
  console.log(progress, local.progress) // 7 undefined

  progress = 90
  local.progress = undefined
  with (local) { progress = 7 }
  console.log(progress, local.progress) // 90 7

  local[Symbol.unscopables] = { progress: true }
  with (local) { progress = 42 }
  console.log(progress, local.progress) // 42 7
}
```

对象环境先问属性**存不存在**，这个检查包含原型链。命中后还要核对 `Symbol.unscopables` 的排除表。预先放一个值为 undefined 的属性，就足以改变后续赋值的目标。最后一次被排除，裸名字继续向外找。显式 `local.progress` 不经这道筛选。

如果找遍所有环境都没有这个名字，直接读会抛 ReferenceError。非严格代码里的简单赋值可能创建真实全局属性，严格函数中的未声明赋值会抛错。下面只使用预先存在的宿主值，避免把不同情况混为一谈。

语言规则可核对 [with 语句](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/with)、[对象环境的 HasBinding](https://tc39.es/ecma262/multipage/executable-code-and-execution-contexts.html#sec-object-environment-records-hasbinding-n) 和 [GetIdentifierReference](https://tc39.es/ecma262/#sec-getidentifierreference)。

## 4. 把两种能力拼起来，为什么要区分 T 和 P

现在有了两件工具。代理控制成员读写，with 能让裸名字命中对象。最直接的想法是把代理放进 with。但还要做一个选择。

假设宿主有 progress，本地还没有。`window.progress` 应不应该读到 90？裸 `progress` 的第一次赋值该由本地接手，还是允许它继续向外走？这两个问题可以有不同答案。

本地 MicroApp 把这两个入口分开。以下用三个短名字画图。

- **H** 表示宿主的真实窗口。教学模型只用一个普通对象代替它。
- **T** 表示应用自己保存属性的对象。每个应用各有一份。
- **P** 表示以 T 为目标的 Proxy，是业务代码手里的 window。

```text
window.progress ── 先取形参 window，值为 P ──→ get(P, 'progress')
                                               ├─ T 有 → 读 T
                                               └─ T 无 → 普通键回退到 H

裸 progress ──── 先查业务函数内部绑定 ───────→ with(T)
                                               ├─ T 有且可见 → 读写 T
                                               └─ T 无 → 外层，最后才到宿主
```

### 4.1 做出第一套可以跑两个应用的模型

代码里有一处教学用的额外包装。最外面的 `with (H)` 只为用普通对象模拟真实页面中已有的全局属性，避免向实际页面写测试数据。MicroApp 真正生成的包装只有里面的 `with (T)`。模型先只处理普通读写，省略内建对象、属性描述符和回收策略。

```js
{
  function experiment(style) {
    const H = { progress: 90 }
    function launch(value) {
      const T = Object.create(null)
      const P = new Proxy(T, {
        get(t, k) { return k in t ? t[k] : H[k] },
        set(t, k, v) { t[k] = v; return true }
      })
      T.window = P
      if (style === 'scoped') T.progress = undefined

      with (H) {
        with (T) {
          return (function (window, n, mode) {
            if (mode === 'member') window.progress = n
            else progress = n
            return () => [progress, window.progress]
          }).call(P, window, value, style)
        }
      }
    }

    const reader = launch(7)
    const player = launch(42)
    return [H.progress, reader(), player()]
  }

  console.log(experiment('bare'))   // [42, [42, 42], [42, 42]]
  console.log(experiment('member')) // [90, [7, 7], [42, 42]]
  console.log(experiment('scoped')) // [90, [7, 7], [42, 42]]
}
```

这里最容易读反的一行是 `.call(P, window, value, style)`。右边实参里的 window 在进入业务函数**之前**就要解析。它从 T 上取到 P，因为前面执行了 `T.window = P`。接着进入业务函数，形参 window 保存了这个 P。至此 `this` 和 `window` 都指向 P，裸 progress 仍要按自己的路径查找。

### 4.2 先别翻源码，把三行结果算一遍

**bare**　A 写 progress 时，自己的 T 没有这个属性，沿外层更新 H 为 7。B 的 T 也没有，更新 H 为 42。再次调用 A 的读取函数，裸名字仍可到 H，显式窗口读取也从 P 回退到 H。两种读数一致，恰好一起错了。

**member**　A 从形参拿到 P，给 P 写属性，在自己的 T 中建立 progress。B 只写自己的 T。A 后来读裸名字时，with 现在能在自己的 T 上找到 7。一次成员写入同时改变了下一次裸名字的查找结果。

**scoped**　在脚本运行之前就给 T 放了 progress。裸赋值直接写 T，之后成员读取也能拿到它。注意这一组根本没有经过 P 的 set。只看页面，后两组完全相同。退出时却会看到区别。

### 4.3 在哪里创建业务函数，决定 var 离查找起点有多近

```js
{
  const T = { progress: 90 }

  function outsideWith() {
    with (T) {
      return (function () {
        var progress = 7
        return [progress, T.progress]
      })()
    }
  }

  function insideWith() {
    with (T) {
      var progress = 7
      return [progress, T.progress]
    }
  }

  console.log(outsideWith()) // [7, 90]
  console.log(insideWith())  // [7, 7]
}
```

第一段把 with 放在业务函数外面，这就是本地 MicroApp 的布局。var 声明属于内部普通函数，先命中函数局部值。第二段让 with 位于函数里面，var 仍在函数里建立绑定，但初始化赋值查找时先遇到对象环境，T 上已有的键接住了这次赋值。若是块内的 let 声明，局部绑定又在对象环境之前。

这一步只改变嵌套顺序。真实 qiankun 还把 P 放进 with，并在里面声明一批局部常量。[普通脚本在代理中的名字查找](../qiankun-v3/07-source/06-classic-sandbox.md)能把这两层差别拆开。

## 5. 一个函数、三次调用、三个 this

给两个应用分开保存 progress 后，假设老播放器还要调用一个全局方法。先运行下面的最小模型。

```js
{
  const T = Object.create(null)
  const P = new Proxy(T, {})
  T.window = P
  with (T) {
    ;(function (window) {
      window.who = function () { 'use strict'; return this }
      const alias = window.who
      console.log(window.who() === P, who() === T, alias() === undefined)
    }).call(P, window)
  }
}
```

结果为三个 true。上面故意把代理的 handler 留空，排除框架补丁干扰。

| 调用 | 哪一步提供接收者 | 严格函数最终收到 |
| --- | --- | --- |
| `window.who()` | 成员调用保留点号左侧对象 | P |
| `who()` | 在 with 对象环境中找到这个名字，调用时可以取得该环境的基对象 | T |
| `alias()` | 命中普通局部绑定，没有对象接收者 | undefined |

这里选择严格普通函数，以免非严格调用把空接收者换成全局对象。箭头函数沿创建时的环境取 this，不适合这项对照。见 [EvaluateCall](https://tc39.es/ecma262/#sec-evaluatecall) 与 [WithBaseObject](https://tc39.es/ecma262/multipage/executable-code-and-execution-contexts.html#sec-object-environment-records-withbaseobject)。

到这里已经可以解释一件容易困扰 SDK 作者的事。方法内部如果使用 `this.progress = 7`，成员调用可能进入代理，裸调用却直接写入 T。若依赖代理登记清理工作，就需要同时检查方法是如何取得和调用的。

## 6. 现在再读本地 MicroApp，找出模型里省掉的部分

### 6.1 从 T 到 P，为什么包装能同时拿到两个对象

先在纸上写四个等式。此处只讲默认启用沙盒、`iframe: false`、同页运行的经典脚本。

```text
T = new CustomWindow()
P = new Proxy(T, handler)
T.__MICRO_APP_WINDOW__ = T
T.window = T.self = T.globalThis = P    这里表示初始指向关系
```

[WithSandBox 构造](../../packages/micro-app2/src/sandbox/with/index.ts#L102-L121)先创建 [CustomWindow](../../packages/micro-app2/src/sandbox/adapter.ts#L85)。它是普通类的实例，拥有原型链。教学模型用无原型对象排除了继承属性的干扰。两者都没有创建第二个浏览器窗口。

[createProxyWindow](../../packages/micro-app2/src/sandbox/with/window.ts#L82-L105)生成 P。框架随后根据[窗口别名清单](../../packages/micro-app2/src/constants.ts#L156-L160)在 T 上[定义描述符](../../packages/micro-app2/src/sandbox/with/index.ts#L402-L436)，把 window、self、globalThis 初始映射到 P。最后[向 T 写入自己的内部引用](../../packages/micro-app2/src/sandbox/with/index.ts#L251-L267)。

因此，`P.__MICRO_APP_WINDOW__` 这次成员读取经代理取得 T。下一步进入 with 的是 **T**。这能解释为什么只在 Proxy 的 has 上断点，经常看不到最关心的裸变量查找。

### 6.2 浏览器怎样执行那两份第三方脚本

[运行前选择本次应用](../../packages/micro-app2/src/source/scripts.ts#L691-L701)时，框架把 P 放到 H 的 `__MICRO_APP_PROXY_WINDOW__`。需要生成包装时，[bindScope](../../packages/micro-app2/src/source/scripts.ts#L670-L686) 先执行插件转换，再把脚本文本嵌进函数。省略调试信息和大部分参数后，真实位置关系如下。

```js
;(function (proxyWindow) {
  with (proxyWindow.__MICRO_APP_WINDOW__) {
    ;(function (window, self, globalThis, document, Date) {
      ; // 原脚本之前确实有一个空语句
      // 原脚本放在这个位置，函数在这里创建
    }).call(proxyWindow, window, self, globalThis, document, Date)
  }
})(window.__MICRO_APP_PROXY_WINDOW__)
```

从外往内读。最外层的 window 属于当前求值环境。它从 H 取出本次的 P 交给形参 proxyWindow。接着进入 T 的对象环境，计算 call 的参数，最后执行内层业务函数。内层函数中的窗口参数和创建闭包时保留的环境链，都会在该函数返回后按正常的 JavaScript 规则工作。B 启动时即使宿主的传递位置改为 B，也不会把 A 的词法环境改成 B。

外部经典脚本的常规非内联路径可以继续追到 [getEffectWindow 与 code2Function](../../packages/micro-app2/src/source/scripts.ts#L70-L80)。这里用宿主的 Function 构造器编译**已经包含包装的代码**。[Function 构造器](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Function/Function)不能直接取得调用它的加载函数中的局部变量。这解释了为什么需要把应用窗口交给稍后运行的外层代码，而不能只在编译旁边声明 `const proxyWindow = …`。

[缓存逻辑](../../packages/micro-app2/src/source/scripts.ts#L86-L112)允许相同脚本的相同包装文本复用已编译函数。[执行分支](../../packages/micro-app2/src/source/scripts.ts#L488-L526)仍会选取这次的窗口，[非内联执行](../../packages/micro-app2/src/source/scripts.ts#L658-L662)会调用包装。**复用编译结果和复用上次执行创建的业务闭包不同。** 可以把包装里的内层函数理解为每次调用都会执行的那部分工厂。

还有两个容易误解的语法边界。

- 原始文件第一行的 `'use strict'` 被放在一个空语句之后，失去指令序言的位置。第 50 轮实测，入口里新建并裸调用的普通函数，其 this 与 undefined 比较为 false。把严格指令放到该普通函数体自己的开头，结果为 true。见[严格模式](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Strict_mode)。
- 不能直接把含静态 import、export 的模块塞进这个函数体。即使 HTML 写了 `type="module"`，本地 [isTypeModule](../../packages/micro-app2/src/source/scripts.ts#L43-L45) 还要求关闭沙盒或使用 iframe。结合[是否包装](../../packages/micro-app2/src/source/scripts.ts#L134-L140)，默认 with 路径不会因此获得原生模块环境。构建器或插件事先改写过代码时要查实际产物。下一课再看 [iframe 的执行方式](10-iframe-realm.md)。

### 6.3 参数列表为什么很长，为什么 Date 会落后一次

[GLOBAL_CACHED_KEY](../../packages/micro-app2/src/constants.ts#L60-L68) 包括 window、document、Array、Date、location、history 等。调用内层函数前先求出这些值，进入后就能直接读形参。之后同一个函数中重写窗口属性，已经传入的参数不会跟着变。

```js
// first.js
var localVar50 = 41
window.explicit50 = 42
window.readFirst50 = () => localVar50
window.Date = class LocalClock50 extends Date {}
window.sameClock50 = Date === window.Date
```

```js
// entry.js
typeof localVar50        // "undefined"
typeof window.localVar50 // "undefined"
window.readFirst50()     // 41
window.explicit50        // 42
window.sameClock50       // false
Date === window.Date     // true
```

上面是[第 50 轮的两份应用脚本](../framework-comparison/05-js-lab.md)中的关键片段，需在框架中运行。第一份执行到比较时，裸 Date 仍从形参取旧值，窗口属性已经替换。第二份重新计算参数，两个读数才相同。第一份的 var 是它自己的函数绑定。第二份直接查不到，第一份交出的闭包却仍能读取。

参数表会同时影响性能和语义。比如给缓存值本身写 `Date = replacement` 和给 `window.Date` 赋值走的是两条路径。排查插件的全局补丁为什么没生效，先核对调用处到底是读局部参数，还是重新从窗口取属性。

### 6.4 Proxy 还要做哪些模型中没写的事

下表按**业务动作**查分支。只在普通可写属性上套用第 4 节的简化模型。

| 业务动作 | 本地实际判断 | 为什么需要看这一步 |
| --- | --- | --- |
| 读 `window.x` | [get](../../packages/micro-app2/src/sandbox/with/window.ts#L90-L104)更新临时应用名。T 已有、内部键、预置作用域键优先读 T，其他才从 H 取 | 即使 T 上对应属性被删掉，预置作用域键仍可能读到 undefined |
| 读 `window.someMethod` | 回退到 H 时，[bindFunctionToRawTarget](../../packages/micro-app2/src/sandbox/bind_function.ts#L21-L54)判断构造器、已绑定函数与可绑定函数，为适用方法绑定原接收者，缓存结果 | 某些原生方法要求真实接收者，每次 bind 又会制造新函数。第 5 节自己安装的方法不走这个回退分支 |
| 写 `window.x` | [set](../../packages/micro-app2/src/sandbox/with/window.ts#L104-L147) 对 H 已有的普通属性参考描述符在 T 定义属性，另有本地写入、注入键记录和显式共享分支 | 不能假设写入都停在 T，见[基础名单](../../packages/micro-app2/src/sandbox/adapter.ts#L27-L57)中的 location、System 等不同处理 |
| 判断 `'x' in window` | [has](../../packages/micro-app2/src/sandbox/with/window.ts#L148-L163) 对预置键额外判断是否记录过注入，以及当前值是否为真 | 这个答案可以与 with(T) 对同名属性的存在性判断不同 |
| 先查属性描述，再定义、枚举或删除 | [描述符与枚举分支](../../packages/micro-app2/src/sandbox/with/window.ts#L164-L206)记录描述符来自 T 还是 H，defineProperty 会查这个来源，ownKeys 合并键，delete 另有清理 | 普通赋值、对象反射和删除的影响不能由一次 set 断点完全解释 |

## 7. 换上真实 MicroApp，看相同的 7 和 42 为什么会有两种结局

### 7.1 控制实验

本轮实测使用[仓库已构建的 ESM 入口](../../packages/micro-app2/lib/index.esm.js)，SHA-256 与[本地版本基线](01-sandbox.validation.md)所列一致。Chrome 159 和 Edge 139 分别运行前五节八段原生模型和下列五种双应用场景，观察结果一致。两款浏览器均为 Chromium。没有运行真实用户站点。

1. 每种场景都使用新页面。宿主预置 `window.progress55 = 90`，取好两个容器，分别给 reader 和 player，在测试里命名为 alpha、beta。数字后缀只用于避免与页面已有名字重合。
2. 用 `microApp.renderApp` 先后启动 A、B，指定 `iframe: false`。每份应用有两个外部经典脚本。第一份执行写入，交给宿主一个闭包，第二份读取相同名字并提供 UMD 的 mount、unmount。
3. 宿主在 A 挂载后、B 挂载后、`await microApp.unmountApp('alpha', { destroy: true })` 后各检查一次。始终保留 A 原来交出的函数，最后一次直接调用旧函数，B 仍处于挂载状态。
4. 不依赖猜测的当前应用名，直接从宿主读取 H 上的值。每份闭包分别读裸名字和窗口成员，并核对两者的类型，以区分 undefined 与序列化时的 null。

关键探针可以缩成下面两部分。宿主在引擎启动前安装 link，应用只拿它登记读取函数。

```js
// 宿主
window.progress55 = 90
const links = {}
window.probe55 = {
  link(name, read) { links[name] = read }
}
```

```js
// A 的 first.js。B 换成 42 和 beta。每次只换写入方式及对应配置。
const value55 = 7
progress55 = value55
window.probe55.link('alpha', () => [progress55, window.progress55])
```

预置组只给框架增加一项配置，在独立文档第一次 start 时传入。

```js
microApp.start({
  plugins: { global: [{ scopeProperties: ['progress55'] }] }
})
```

### 7.2 先遮住最后一列，预测结果

下表每对读数依次代表 **[裸 progress55，window.progress55]**。H 为 B 已启动时的宿主值。前四组只做一次写入，最后一组另有两次准备操作。

| 场景 | 两应用各自做的写入 | H | A 闭包 | B 闭包 | 销毁 A 后再调 A 旧闭包 |
| --- | --- | ---: | --- | --- | --- |
| bare | 裸赋值 | 42 | [42, 42] | [42, 42] | [42, 42] |
| scoped | 预置作用域键，再裸赋值 | 90 | [7, 7] | [42, 42] | **[7, 7]** |
| member | `window.progress55 = value55` | 90 | [7, 7] | [42, 42] | **[90, 90]** |
| local | `var progress55 = value55` | 90 | [7, 90] | [42, 90] | [7, 90] |
| order | 预置作用域键，裸写 0、成员写 0、裸写目标值 | 90 | [7, 7] | [42, 42] | **[90, undefined]** |

每组销毁 A 后，B 的两项读数保持不变。local 组还有一个独立结果。第一份脚本留下的函数能读到 7 或 42，第二份脚本直接读却都是 [90, 90]。这与第 4.3 节的函数位置一致。

本轮还用严格普通函数直接检查了第 5 节的三个接收者。应用脚本里分别比较 `window.who55() === window`、`who55() === window.__MICRO_APP_WINDOW__`、`alias55() === undefined`，五组的两个应用均得到三个 true。内部字段仅供调试，业务代码不应依赖。

### 7.3 第一处差异，谁把这个键记进清理表

先比较 scoped 和 member。两边使用时都正常。在纸上增加一列 `injectedKeys`，就能解释关闭后的差别。

1. scoped 组从[插件选项](../../packages/micro-app2/src/sandbox/with/index.ts#L362-L390)取得名字，在[启动阶段](../../packages/micro-app2/src/sandbox/with/index.ts#L445-L455)执行 [setScopeProperties](../../packages/micro-app2/src/sandbox/with/index.ts#L533-L537)。T 上因此事先有这个键，初值可以是 undefined。预置动作直接操作 T。
2. 裸写命中 T。P 的 set 没有参与，因此这次写入没有把 progress55 加进 injectedKeys。旧闭包仍保留原来的 T。销毁后本例还能看到 7。
3. member 组是第一次通过 P 显式写入宿主已有的普通属性。P 的 set 在 T 上建键，并将其记入 injectedKeys。
4. [stop 的删除循环](../../packages/micro-app2/src/sandbox/with/index.ts#L207-L229)在非 UMD 或完整销毁时会逐项删除登记的键。member 组的旧 T 不再有 progress55。裸读向外找到 H，成员读取也回退到 H，于是两边都是 90。

旧函数能继续读值，只证明实验保留的那条引用链仍然可达。这不能证明框架还把 A 列为活动应用，也没有测量随后是否发生垃圾回收。若只做普通 UMD 卸载，清理条件不同，不能套用最后一列。

### 7.4 第二处差异，值同样是 0，为什么 in 的答案变了

order 组专门让两次写入的**值保持完全相同**，只改变入口。

| A 的动作 | 裸读 | 成员读 | `'progress55' in window` |
| --- | --- | --- | --- |
| 预置后尚未写 | undefined | undefined | false |
| 裸写 0 | 0 | 0 | false |
| 成员写 0 | 0 | 0 | true |
| 裸写 7 | 7 | 7 | true |

回到 has 的预置键分支。尚未在 injectedKeys 记录时，返回值取决于 `!!target[key]`。这让 0 和 undefined 都显示为 false。成员写 0 后，set 已登记这个键，has 改为检查目标属性是否存在。最后裸写 7 只改变数值，登记仍在。

现在完整销毁 A。删除循环看到了这个登记，T 上的属性消失了。**裸读**沿环境继续找，在 H 上得到 90。**成员读**进入 get，因为 scopeProperties 仍包含此键，直接从旧 T 读出 undefined，不向宿主回退。同一个函数的两个表达式就这样分开了。

可以再核对旧[第 50 轮 with-scope 与 with-local](../framework-comparison/05-js-lab.md)中的字符串版实验。宿主把 shelf50、title50 都设成 host。应用裸写 shelf50 为 bare，成员写 title50 为 member。默认配置宿主得到 bare、host。只预置 shelf50，宿主得到 host、host。新实验额外观察了**假值、登记与销毁之后**，解释了为什么先前只看两个字符串还不够。

## 8. 带回自己的主题，先画这条查找路线

```mermaid
flowchart TD
  A["找到最终读写的表达式"] --> B{"裸名字还是成员访问"}
  B -->|裸名字| C{"形参或局部绑定能提供吗"}
  C -->|能| D["使用局部绑定，查缓存形参和闭包"]
  C -->|不能| E{"T 上存在而且未被排除吗"}
  E -->|能| F["在 T 上操作，未必进入 P 的 set"]
  E -->|不能| G["继续查询外层与宿主全局环境"]
  B -->|成员访问| H["先确定点号左边到底是谁"]
  H --> I{"最后操作的对象是 P 吗"}
  I -->|是| J["核对代理分支、属性来源和清理记录"]
  I -->|否| K["检查实际对象是否共享，谁仍持有它"]
```

最后做三道自测。

1. 主题给 `window.settings` 挂了一个新对象，插件修改自己的 `window.settings.font`，会互相影响吗？先看各自拿到的 settings 到底是不是同一个引用。光看这两个名字回答不了。
2. 同一份脚本里 `window.Date` 已换，`new Date()` 仍走旧构造器。要改代理的 get 吗？先查调用位置的形参和闭包，可能根本没有新的成员读取。
3. 退出后旧函数还能执行，要给所有裸名字都配 scopeProperties 吗？预留名字只改变查找入口。保留的回调、宿主能力、共享原型、异步资源需要各自的所有权和失效策略。见[资源生命周期](16-resource-ownership.md)。

with 路径用同一个浏览器 Realm 执行不同的应用包装。要进一步分开各自的 Array、Promise、原型和模块环境，下一步就要研究**在哪个窗口创建并执行脚本**。同源 iframe 仍有可共享的引用，执行环境分开之后还得决定谁拥有可见节点。

[下一课 · 从零推导 iframe](10-iframe-realm.md) · [回看引擎如何装配两种沙盒](01-sandbox.md) · [最后对照 qiankun 3](../framework-comparison/12-sandbox-principles.md)
