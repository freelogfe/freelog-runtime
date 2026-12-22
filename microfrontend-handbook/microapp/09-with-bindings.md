# 09 逐行执行 MicroApp 的 with 沙盒

[MicroApp 目录](README.md) · [先看整体结构](01-sandbox.md) · [下一篇 · iframe 与事件](10-iframe-realm.md)

宿主先执行 `window.shelf50 = 'host'` 和 `window.title50 = 'host'`。子应用是两个外部经典脚本。先看第一个脚本。

```js
shelf50 = 'bare'
window.title50 = 'member'
```

第二个脚本能读到两次写入。宿主读到什么？在本地默认 with 模式，宿主读到 **bare、host**。只给应用加一项 `scopeProperties: ['shelf50']`，宿主就读到 **host、host**。两次都开着 JS 沙盒。理解这一处差别，就能知道在哪些语句上给 Proxy 的 set 打断点根本不会停。

## 1. 先画出词法环境和对象

这里用 H 表示宿主窗口，T 表示 `new CustomWindow()`，P 表示 `new Proxy(T, handler)`。它们都是为了阅读方便取的缩写。

| 断点 | 看哪个值 | 能确认什么 |
| --- | --- | --- |
| [WithSandBox 初始化](../../packages/micro-app2/src/sandbox/with/index.ts#L102) | microAppWindow | T 是新创建的普通 JS 对象 |
| [createProxyWindow](../../packages/micro-app2/src/sandbox/with/window.ts#L80) | target、rawWindow | 代理的目标是 T，访问缺失属性时可以查 H |
| [initStaticGlobalKeys](../../packages/micro-app2/src/sandbox/with/index.ts#L258) | `__MICRO_APP_WINDOW__` | 这个内部属性的值是 T 本身 |
| [窗口别名](../../packages/micro-app2/src/sandbox/with/index.ts#L402) | window、self、globalThis | 常见窗口别名回到 P |
| [编译和包装](../../packages/micro-app2/src/source/scripts.ts#L71) | targetWindow、parsedCode | 默认非内联经典路径通过宿主 Function 构造，执行时进入下面的包装 |

[bindScope](../../packages/micro-app2/src/source/scripts.ts#L678) 先应用插件转换，再生成包装文本。执行前 [setActiveProxyWindow](../../packages/micro-app2/src/source/scripts.ts#L692) 让即将执行的包装取到本次应用的 P。下面是删去调试信息和部分参数的等价结构。with 用于非严格经典脚本，不能直接在 ESM 顶层运行。

```js
// 教学模型，H、P 分别是宿主与本次应用的代理
(function (P) {
  with (P.__MICRO_APP_WINDOW__) {
    (function (window, self, globalThis, document, Date) {
      // 这里是原始经典脚本的函数体
    }).call(P, window, self, globalThis, document, Date)
  }
})(H.__MICRO_APP_PROXY_WINDOW__)
```

关键是 `with` 括号里最后求得 **T**。表达式开头用了一次 P，得到 T 后，后续裸标识符查找应用的是 T 的对象环境。P 仍是内部函数的 this 和 window 形参的值。两条路径可以在同一行代码中同时出现。

```mermaid
flowchart TD
  R["遇到一个名字"] --> L{"局部声明或形参命中？"}
  L -->|是| F["取当前函数内的绑定"]
  L -->|否| T{"with 的对象 T 有这个名字且可见？"}
  T -->|是| V["在 T 上读写"]
  T -->|否| H["继续找外层绑定，最后到宿主全局环境"]
  F --> W{"正在访问 window.x？"}
  W -->|是| P["window 的值是 P，触发代理属性逻辑"]
  W -->|否| X["使用局部值"]
```

语言规则可查 [ECMAScript 对象环境记录](https://tc39.es/ecma262/multipage/executable-code-and-execution-contexts.html#sec-object-environment-records-hasbinding-n) 与 [with 的名称查找](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/with)。对象环境判断属性是否存在，包含继承属性，还会考虑 `Symbol.unscopables`。**存在但值是 undefined** 和 **没有属性** 对作用域查找有完全不同的意义。

## 2. 用同一行代码做三次单步调试

### 路径 A　宿主预置了 shelf50，应用没有声明

1. `shelf50` 不在当前函数的形参或局部声明中。
2. T 没有这个属性，外层包装也没有同名局部变量。
3. 宿主全局环境已存在实验用属性，于是赋值更新 H。这里不经过 P 的 set。
4. 再读 `window.shelf50` 却会走 P 的 get。T 没有，本版向 H 回退，因此子应用看到自己刚写的 bare。

这是一个提前创建了宿主属性的受控实验。不能凭这一组判断所有未声明名、模块导入、全局 let 或严格函数的行为。

### 路径 B　显式写 window.title50

1. 先从形参取 window，即 P。
2. 成员赋值进入 [set 陷阱](../../packages/micro-app2/src/sandbox/with/window.ts#L100)。title50 是宿主已有的普通可写属性，T 尚无自有属性。
3. 实现从 H 读取属性描述符，在 T 建立自有属性，写入 member，并记录 injectedKeys。
4. 后续读成员优先取 T。宿主仍读 host。若遇到专门要求写宿主的键或插件声明的共享属性，要继续看对应分支。

### 路径 C　只给 shelf50 加作用域配置

```js
microApp.start({
  plugins: { global: [{ scopeProperties: ['shelf50'] }] }
})
```

[收集插件配置](../../packages/micro-app2/src/sandbox/with/index.ts#L364)之后，[setScopeProperties](../../packages/micro-app2/src/sandbox/with/index.ts#L533) 把键预先放在 T 上，初值可以为 undefined。因此裸赋值在 T 停下。对外的 `'shelf50' in window` 走 P 的 [has](../../packages/micro-app2/src/sandbox/with/window.ts#L148)，还会看 injectedKeys 和当前值，两条判断可以给出不同答案。

| 初次执行时的观测 | with-scope 默认 | with-local 预置作用域 |
| --- | --- | --- |
| `typeof shelf50` | string | undefined |
| `window.shelf50` | host | undefined |
| `'shelf50' in window` | true | false |
| 裸赋值后子脚本读到 | bare | bare |
| 裸赋值后宿主读到 | bare | host |

给 T 预留名字能控制这一类标识符查找。它不会复制某个属性所指向的对象，也不能回收从宿主 SDK 取得的闭包。

## 3. 为什么同一函数的 this 有三种答案

```js
window.probe50 = function () { 'use strict'; return this }
const f50 = window.probe50

window.probe50()
probe50()
f50()
```

| 调用形式 | 本版 with 的接收者 | 推导 |
| --- | --- | --- |
| 成员调用 | P | 成员引用保留左边的对象 |
| 裸调用 | T | 名字在 with 对象环境命中，WithBaseObject 提供 T |
| 赋给局部变量再调用 | undefined | 局部函数调用没有对象接收者，严格函数保留 undefined |

实验直接比较接收者与 window、globalThis、undefined。第二行三个比较均为 false，结合包装对象与 [WithBaseObject 规则](https://tc39.es/ecma262/multipage/executable-code-and-execution-contexts.html#sec-object-environment-records-withbaseobject)定位到 T。函数内部显式严格是为了排除普通函数自动替换 this 的干扰。箭头函数会捕获外层 this，不能用来重复这项试验。

另有一条独立路径。若 T 没有某个函数，P 的 get 可能从宿主拿到它，再经 [bindFunctionToRawTarget](../../packages/micro-app2/src/sandbox/bind_function.ts#L21) 识别构造器、已绑定函数，为其余适用函数绑定原始接收者并缓存。缓存放在原函数上的内部属性。这里要解决原生方法的接收者约束，以及重复取函数时的引用一致性。本例 probe50 是应用自己写入的函数，不经过这个宿主回退分支。

## 4. 两个脚本为何各看到一份 Date

[GLOBAL_CACHED_KEY](../../packages/micro-app2/src/constants.ts#L68) 列出真实参数，包含 Date、Array、document、history 等。以本地文件为准。调用包装函数之前求一次参数，脚本运行途中不会自动刷新已经传入的局部绑定。

```js
// first.js，实验只改子应用视图
var localVar50 = 41
window.explicit50 = 42
window.readFirst50 = () => localVar50
window.Date = class LocalClock50 extends Date {}
window.sameClock50 = Date === window.Date
```

```js
// entry.js
typeof localVar50       // "undefined"
typeof window.localVar50 // "undefined"
window.readFirst50()    // 41
window.explicit50       // 42
window.sameClock50      // false
Date === window.Date    // true
```

第一个脚本内，裸 Date 已是本次调用传入的值。成员写入改变 T 上的属性，第二个脚本进入包装时重新取得参数。宿主 Date 名仍为 Date。另一个独立事实是 var 留在第一份脚本的函数环境中，闭包保存了它。页面上找不到这个全局属性，仍能调用闭包读回 41。

开头单写 `'use strict'` 的经典源代码也要重新检查。[实际包装](../../packages/micro-app2/src/source/scripts.ts#L682) 会在原文之前插入空语句。原文的严格指令失去函数指令序言的位置。本轮在原文中普通调用一个新函数，内部 this 为 undefined 的判断是 false。把严格指令写到该函数自己开头，判断变为 true。对照 [严格模式的生效条件](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Strict_mode)。

## 5. 遇到真实插件异常时从哪一层查

- 设置了 `window.x`，裸 x 仍是旧值。先查参数表、打包器引入的局部声明和闭包捕获，再看代理。
- 方法调用成功，解构后失败。先比较原方法、读取后的函数和真正的调用接收者，再决定是否需要绑定。
- 两个实例互相改变 SDK 行为。先比构造器、原型和可变对象是否同一份。下一篇用真实播客主题的路由片段验证。

[继续 · iframe、对象身份和监听恢复](10-iframe-realm.md) · [实验条件与场景编号](../framework-comparison/05-js-lab.md)
