# 00 如果让你给两个插件各造一个 window

[学习地图](README.md) · [下一课 · 让脚本真的使用这个 window](03-sandbox.md)

假设你是 Freelog 运行时的开发者。小说主题和音乐插件由两个人开发，构建完都交给你一份普通的 JS。双方没约定过变量名，都要记录自己的播放进度。主题打开第 7 章，插件播放第 42 秒。你希望两边都能正常工作。

```js
// 小说主题交来的脚本
window.progress = 7
window.readChapter = () => window.progress

// 音乐插件交来的脚本
window.progress = 42
window.readSecond = () => window.progress
```

如果两个脚本按顺序留在同一页面，最后调用 `readChapter()` 会得到 **42**。先别读框架。想想第一个函数明明创建在修改之前，为什么没有记住 7？

函数体记的是**将来从哪个环境找 window，再从哪个对象读取 progress**。创建函数时没有执行函数体。等它被调用，两个函数取到同一个对象，最后一次写入已经覆盖了前一次。

这就是本课要解决的最小问题。你能不能保持业务里的这两行写法，让两次调用分别读到 7 和 42？

## 1. 先画出浏览器默认提供的东西

把上面的场景画成对象图。箭头表示一次将来要走的访问路径。

```text
小说脚本创建的函数 ── 查询 window ──┐
                                    ├── 同一个页面的窗口 ── progress = 42
音乐脚本创建的函数 ── 查询 window ──┘

<main id="reader">  和  <aside id="player">  只是 document 下的两棵子树
```

即使两个 script 标签分别放进 main 和 aside，解析脚本时浏览器也不会沿着标签的父节点查找 JavaScript 变量。给它们各建一个 React 根、两个 Vue 应用、两个 ShadowRoot，都不会凭空得到两个 JS 全局环境。

浏览器在这里管着几件可以分开改变的事。

- **名字从哪里找**。执行 `window.progress`，先解析标识符 `window`，得到一个值。参数、局部变量、模块导入和外层环境都可能提供这个值。
- **属性从哪里取**。得到对象后，再取键 `progress`。如果对象是 Proxy，才有机会在这里触发对应的陷阱。
- **对象背后有没有共享状态**。即使两次拿到不同代理，二者也可能读到同一个配置对象、同一份文档或同一个模块实例。
- **谁让程序继续运行**。浏览器可以保存监听和计时器回调，网络操作也能在页面切换后才完成。移走一棵 DOM 子树不会清空这些关系。

后面每一次设计改进，都要说清它改变了其中哪一步。

## 2. 方案一，先把变量包进函数

下面的独立例子可以粘到普通空白页里运行。把 host 想成同一个页面的窗口，代码只写入本例的普通对象。

```js
{
  const host = {}
  function reader() {
    let progress = 7
    host.progress = progress
    return [() => progress, () => host.progress]
  }
  function player() {
    let progress = 42
    host.progress = progress
    return [() => progress, () => host.progress]
  }
  const [readLocal, readGlobal] = reader()
  player()
  console.log(readLocal(), readGlobal())  // 7 42
}
```

两个函数各有自己的局部绑定。阅读器返回的第一个闭包让局部绑定继续存在。第二个闭包沿着外层的 host 找到共享对象，所以仍然相撞。传统 IIFE、构建工具的模块包装能解决很多临时变量冲突，但应用为了导出生命周期、安装 SDK、保存共享状态，仍会主动访问全局对象。

**下一步的设计目标**　保留同样的属性名，把两个函数最终操作的对象分开。

## 3. 方案二，给每次执行传入自己的 window

```js
{
  function run(window, value) {
    window.progress = value
    return () => window.progress
  }
  const readerWindow = {}
  const playerWindow = {}
  const readChapter = run(readerWindow, 7)
  const readSecond = run(playerWindow, 42)
  console.log(readChapter(), readSecond())  // 7 42
}
```

这个模型已经做到了最小隔离，而且还没有用 Proxy。参数恰好叫 `window`。在函数中解析这个名字时，先命中参数，访问到的是传进来的普通对象。`run` 返回后，闭包仍能沿创建时的作用域链找到这个参数。

把上面的返回值分别换成下列三个函数，想想各自会发生什么。

```js
const readWindow = () => window.progress                    // 读取本次传入的对象
const readBare = () => progress                           // 没有叫 progress 的局部绑定
const schedule = () => window.setTimeout(() => {}, 100)    // 普通对象没有这项能力
```

三句是互斥的示意。第一句可用。第二句可能读到外层同名值，也可能抛 ReferenceError。第三句需要浏览器能力。现在要解决两个不同的问题，**怎样确定裸名字去哪里找，怎样让本地对象保留浏览器能力**。

## 4. 方案三，给对象加一层读写策略

先解决后一个问题。插件通常希望第一眼看见宿主的语言设置，切换后只改变自己的界面。复制整个 window 代价高，很多浏览器属性有 getter，功能还有调用接收者的要求。先拿三个普通属性研究。

```js
{
  const host = { language: '中文', prefs: { size: 16 } }
  function makeView() {
    const local = Object.create(null)
    return new Proxy(local, {
      get(target, key) {
        return Object.hasOwn(target, key) ? target[key] : host[key]
      },
      set(target, key, value) {
        target[key] = value
        return true
      }
    })
  }

  const a = makeView()
  const b = makeView()
  console.log(a.language, b.language)              // 中文 中文
  a.language = 'English'
  host.language = '繁體中文'
  console.log(a.language, b.language, host.language) // English 繁體中文 繁體中文
  a.prefs.size = 24
  console.log(b.prefs.size, host.prefs.size)       // 24 24
}
```

手算最后一行之前的写入。`a.prefs.size = 24` 先触发一次 `get(a, 'prefs')`，返回宿主的 prefs 对象。接着对**这个对象**写 size。外层代理从未收到 `set(a, 'size', 24)`。这个反例会贯穿整套框架。

```text
             读 language                         读 prefs
A 视图 ──→ A 本地有值 → English          A 视图 ──┐
                                                  ├──→ 宿主的同一个对象 → size = 24
B 视图 ──→ B 本地无值 → 宿主的繁體中文   B 视图 ──┘
```

这个“每个应用一个本地对象，读不到时访问宿主”的想法，是理解 qiankun **Membrane** 的起点。真正实现还必须应对只读属性、枚举、不可配置属性、函数接收者、删除和撤销。[第 07 课](07-compartment-membrane.md)再逐一推导。这里的普通对象实验不能直接充当生产沙盒。

## 5. 方案四，把代理放到裸名字的查找路径上

```js
{
  const progress = 90
  const view = new Proxy({ progress: 7 }, {
    get(obj, key) {
      console.log('get', String(key))
      return obj[key]
    }
  })

  function show() {
    return [this.progress, progress]
  }
  console.log(show.call(view))    // [7, 90]，只记录一次 get
}
```

`call(view)` 只让普通函数的 `this` 指到 view。`progress` 依然沿着定义 show 时的词法环境拿到 90。给 view 添上一百个 get 陷阱也不能处理一次根本没到它这里的查找。

这里有三种技术思路。

1. **给代码增加一层可查找对象属性的环境**。在经典脚本里，非严格的 `with (view) { … }` 能让引擎在向外找名字时先问 view 有没有这个名字。配合 Proxy 的 `has` 决定是否接手，`get` 决定读什么，`set` 决定写哪里。两个框架都用到了这个语言机制，嵌套方式不同。
2. **在代码进入浏览器前显式提供绑定**。给函数增加参数，在块里先声明局部变量，或者在模块里导入绑定。浏览器依旧按自己的规则查名字。要留意原脚本是否已声明同名变量，绑定保存的是当时的值还是随时间改变的值。
3. **让代码从另一个浏览器执行环境开始查找**。创建 iframe，浏览器会给其文档配备自己的全局环境和一套内建对象。要想用上它，代码需要在那边创建或求值。只把宿主函数传过去调用，函数原来的词法环境仍在。

### 用 6 行验证第三条

在普通同源页面运行，浏览器为未导航的子框架建立初始文档。

```js
{
  const frame = document.createElement('iframe')
  document.body.append(frame)
  const child = frame.contentWindow
  function readArray() { return Array }
  console.log(child.Array === Array, readArray.call(child) === Array) // false true
  frame.remove()
}
```

Realm 可以先理解成“一套全局环境及其内建对象”。这里有两份 Array。`readArray` 在父页面创建，所以从父页面环境读到 Array。给函数换 this 没有把它搬进另一个 Realm。

## 6. 现在可以准确说出这两个框架用了什么

```mermaid
flowchart TD
  A["子应用脚本"] --> B{"本地 MicroApp"}
  A --> Q{"qiankun 3 标准沙盒"}
  B --> M["with 模式<br/>共享宿主 Realm"]
  B --> I["iframe 模式<br/>另一个窗口的 Realm"]
  M --> MW["with 包在业务函数外<br/>函数参数缓存部分名字"]
  I --> IW["在子窗口求值<br/>少量代理参数与 DOM 转接"]
  Q --> C["经典脚本<br/>函数内放 with 和局部绑定"]
  Q --> E["ESM<br/>转换模块图并提供绑定"]
  C --> P["实例的代理全局视图"]
  E --> P
  P --> D["容器、文档、样式与资源插件"]
```

这张图讲默认教学案例中的选择。MicroApp 侧的包装描述针对[会进入 bindScope 的经典脚本](../../packages/micro-app2/src/source/scripts.ts#L670-L686)。模块、禁用沙盒、插件转换等另有分支。qiankun 侧指本地 3.1.0 的标准配置。

| 你已经熟悉的机制 | 真正隔开的部分 | 仍要单独解决的部分 |
| --- | --- | --- |
| MicroApp with | 宿主 Realm 内，业务函数、外层 with 对象和代理窗口共同控制查找 | 裸名字是否落到宿主，原生对象与 DOM 共享 |
| MicroApp iframe | [子窗口自己的全局环境](../../packages/micro-app2/src/sandbox/iframe/index.ts#L95-L100)和内建对象 | 同源对象仍可共享，渲染到宿主的节点、事件、资源仍要接管 |
| qiankun 经典脚本 | 宿主 Realm 内，函数包装、with、局部解构和可撤销代理配合 | 新全局名、共享对象、严格性和动态能力 |
| qiankun ESM | 浏览器仍以模块方式解释，框架为应用安排模块身份和部分全局绑定 | 模块图中的依赖、动态导入、未纳入绑定的名字和已取得的引用 |

### 这几个英文名到底扮演哪个角色

- **Compartment** 负责让一段代码在指定视图下求值。它准备经典脚本包装，管理模块入口和失效过程。这里是库里的一个类。创建它不会让浏览器自动生出一个新 iframe 或一套新的 Array。
- **Membrane** 负责那份视图的对象行为。第 4 节的读写分流只是它的一小部分。不能凭这个名字推断每个嵌套对象都被递归代理。
- **StandardSandbox** 在 Compartment 上补齐常用的浏览器全局关系，例如让 `window.window` 回到本视图。还提供激活和停用入口。
- **createSandbox** 把执行环境和随应用装卸的插件组合到一起。它还得知道有没有容器、哪些补丁要何时装上、退出时由谁移除。

等你能用自己的话复述这四句，再对照 [Compartment 构造](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L82-L138)、[代理视图](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L140-L157)、[标准窗口](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/StandardSandbox.ts#L26-L75) 与 [插件装配](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L253-L300)。

## 7. 为什么有了 JS 沙盒，弹窗和定时器还会串

把 progress 换成两个真实动作。

```js
window.document.body.appendChild(menu)
window.setInterval(updateProgress, 1000)
```

第一行先获得 document，再获得 body，最后在节点对象上调用方法。谁提供了 body，谁接住最后的插入，菜单就可能落在哪里。节点进入同一份文档，浏览器还会按选择器匹配样式。第二行在浏览器建立了一份调度记录，记录持有回调。就算随后令代理失效，调度记录也可能仍在。

因此一个能让阅读器反复开关的系统，还得回答四个问题。

1. 菜单查找、插入、层叠和移除由谁接管？读[第 05 课](05-dom-css.md)。
2. 所有模块都在读同一份状态吗？读[第 04 课](04-esm.md)。
3. 关闭后，旧函数下一次恢复时拿到的到底是谁？读[第 14 课](14-async-context.md)。
4. 仍有其他插件使用共享资源时，关掉一个插件该收回哪一份？读[第 15 课](15-resource-ownership.md)。

这里讨论的是协作式应用之间的兼容与生命周期管理。同一页面的全局代理和同源 iframe 都不能凭上述实验充当不可信代码的权限边界。平台权限另见[运行时信任模型](../research/runtime/README.md)。

## 8. 读源码前的三道题

1. 把 `run(window, value)` 的参数改名为 `w`，函数体中的 `window` 不变，原来的隔离还在吗？
2. 代理里有 `progress: 7`，调用 `show.call(proxy)`，裸 `progress` 一定等于 7 吗？
3. 让两个窗口分别持有同一个对象，A 改了它的 size，B 的 Realm 不同就能看不到吗？

答案依次是参数遮蔽已消失、要看创建时的环境、仍能看到对同一对象的修改。答对后，下一课亲手解决第二题。

[继续 03 · 给一段普通脚本装上自己的作用域 →](03-sandbox.md)

语言依据可按需核对 [Realm](https://tc39.es/ecma262/#sec-code-realms)、[环境记录](https://tc39.es/ecma262/#sec-environment-records)、[函数调用和 this](https://tc39.es/ecma262/#sec-ordinarycallbindthis)与 [HTML 的 WindowProxy](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-windowproxy-exotic-object)。
