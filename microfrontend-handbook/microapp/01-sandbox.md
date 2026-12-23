# 01 打开 MicroApp 源码，把两套沙盒接回同一个入口

[学习地图](README.md) · [先做 with 实验](09-with-bindings.md) · [先做 iframe 实验](10-iframe-realm.md) · [下一课 · 资源复用](02-source-and-cache.md)

现在只给你一份 HTML。假设宿主先写了 `window.progress55 = 90`，阅读器的入口如下。

```html
<main class="spot"></main>
<script src="./reader.js"></script>
```

```js
// reader.js
window.progress55 = 7
const label = document.createElement('span')
label.textContent = String(window.progress55)
document.querySelector('.spot').appendChild(label)
```

**把浏览器分配给框架的工作倒着想一遍。** 为了在阅读器里显示 7，先要有一个正确的插入目标。为了拿到这个目标，脚本里的 document 要能定位正在挂载的阅读器。为了读到 7，函数创建时必须已经进入正确的执行环境。加载器负责在浏览器执行原始文本之前把前几项安排好。

本课分两次读。第一次从上面四行画出预测，第二次再把它们放回源码。没有本地调试环境也可以使用[已记录的 17 组基础实验](01-sandbox.validation.md)和[同页双插件实验](../framework-comparison/12-sandbox-principles.md)。

## 动手前先写两份预测

| 问题 | 默认 with | iframe |
| --- | --- | --- |
| 谁创建业务函数 | 宿主 Realm 里的包装代码 | 隐藏执行文档里的脚本 |
| `window.progress55` 指向谁 | 应用代理，经它写入本地目标 | 经典脚本接收的代理，通常写到子窗口一侧 |
| 页面上显示 7 的节点在哪里 | 宿主里的阅读器容器 | 仍在宿主里的阅读器容器 |
| 宿主是否自动从 90 变成 7 | 这个普通键不会 | 这个普通键也不会 |
| 把第一行改为裸名赋值会怎样 | 目标对象还没有这个键，可能改到宿主 | 在本例中写到子窗口环境 |

这里只讨论新实例，没有排除、忽略、逃逸配置和源码转换插件。第一次复核时不要拿 UMD 复挂来替代冷启动。下面先用三个额外的对照问题确认预测范围。

**宿主有一份蓝色的配置。子应用把它改成橙色，再给自己挂一个名字。卸载之后，宿主会留下什么？**

```js
// 宿主，加载子应用前执行
window.shared47 = { color: 'blue' }
```

```js
// 子应用，同一份外部经典脚本
var declared47 = 'child-var'
window.mark47 = 'child-window'
if (window.shared47) window.shared47.color = 'orange'
```

先预测三个结果。宿主能否读到 `mark47`？宿主的颜色变了吗？第二个脚本能从 `window` 读到 `declared47` 吗？先不用考虑主题、插件或权限等级。浏览器执行这三行时没有这些业务概念。

## 1. 先把同一个对象和同一个全局名字分开

下文以仓库里的 `packages/micro-app2` 为准。上游 [v1.0.0-rc.8 的沙盒说明](https://github.com/jd-opensource/micro-app/blob/v1.0.0-rc.8/docs/zh-cn/sandbox.md)给出两种实现，默认 with，可选 iframe。关闭沙盒留作对照。后续版本的选项要回到对应版本核实。

| 同一份经典脚本 | 宿主读到 mark47 | 宿主最终颜色 | 子脚本从 window 读到 declared47 | 子脚本与宿主的 Array 相同 |
| --- | --- | --- | --- | --- |
| 默认 with | 无 | 橙 | 无 | 是 |
| iframe | 无 | 蓝 | 无 | 否 |
| 关闭沙盒，默认执行 | 有 | 橙 | 无 | 是 |
| 关闭沙盒，开启 inline | 有 | 橙 | 有 | 是 |

这张表来自[第 47 轮浏览器实测](01-sandbox.validation.md)。可以用四个问题解释全部结果。

1. **作用域**。代码作为普通函数、经典脚本还是模块求值？顶层声明绑定在哪里？
2. **对象引用**。表达式中的 `window` 指向谁？属性读取返回了副本还是原对象？
3. **执行环境**。创建对象时使用哪一个全局环境和哪一组内置构造器？这一组环境在 ECMAScript 中称为 Realm。
4. **生命周期**。谁记录了写入和订阅？退出时能撤销什么？已经交给外界的引用还指向哪里？

另有三件事要单独核对。界面节点在哪棵树上，CSS 能匹配到谁，浏览器与服务器允许访问哪些数据。给全局变量换一个写入位置，不能自动改变这三件事。

## 2. 为什么不能在 renderApp 看到 iframe 就结束调试

先区分 [start](../../packages/micro-app2/src/micro_app.ts#L284) 和 [renderApp](../../packages/micro-app2/src/micro_app.ts#L223-L271)。前者初始化环境，后者创建自定义元素，把选项写成属性，注册 mounted 和 error，再把元素放入容器。接下来走 [micro_app_element.ts](../../packages/micro-app2/src/micro_app_element.ts) 和 [create_app.ts](../../packages/micro-app2/src/create_app.ts)。

```mermaid
flowchart TD
  A["renderApp 创建元素"] --> B["元素解析属性，确定容器"]
  B --> C["CreateApp 初始化"]
  C --> D["loadSourceCode 启动入口加载"]
  C --> E{"useSandbox"}
  E -->|关闭| F["不创建 JS 沙盒"]
  E -->|开启| G{"iframe"}
  G -->|否| H["WithSandBox"]
  G -->|是| I["IframeSandbox"]
  D --> J["资源与所需执行环境就绪"]
  F --> J
  H --> J
  I --> J
  J --> K["cloneContainer，启动已选沙盒，执行脚本"]
```

上图有个前提，应用确实进入了新建分支。按照以下次序核实三个位置。

1. [元素创建实例时](../../packages/micro-app2/src/micro_app_element.ts#L352-L371)传入本次解析后的 useSandbox 和 iframe。若只是恢复旧对象，这里的构造器断点可能根本不会触发。
2. [CreateApp 保存选项](../../packages/micro-app2/src/create_app.ts#L96-L122)并计算 inline。观察实例自己的字段，不能仅看调用方提交的配置。普通卸载后改用同名同地址的新元素，有可能沿用上一次的沙盒类型，[下一课](02-source-and-cache.md)会复现。
3. [createSandbox](../../packages/micro-app2/src/create_app.ts#L756-L765) 只在启用沙盒且还没有沙盒对象时创建。真正决定这次脚本进入哪套环境的是现有实例和脚本种类两者的组合。

构造函数先调用 `loadSourceCode()`，紧接着调用 `createSandbox()`。入口加载与执行环境准备可以重叠。首次挂载时，把提取出来的 HTML 放进业务容器，调用 `sandBox?.start`，标记静态节点、登记生命周期拦截，再进入 `execScripts`。预加载、重新显示和 UMD 重挂有各自分支。

[实际挂载顺序](../../packages/micro-app2/src/create_app.ts#L301-L366)值得从最后一行往前读。`sandboxReady.then(...)` 控制前面定义的整段动作何时运行。普通首次挂载中，`cloneContainer`、`start`、`actionsBeforeExecScripts`、`execScripts` 依次发生。把后两项对调会发生什么？入口可能已给 window 写完 mount 和 unmount，框架却还没装上识别这两次写入的钩子。把第一项放到最后，最早执行的脚本就可能查询不到 .spot。

| 选项 | 实际作用 | 容易混淆的地方 |
| --- | --- | --- |
| `disable-sandbox` | `useSandbox` 为假时不构造以上两种对象 | 构造器还执行 `this.scopecss = this.useSandbox && scopecss`，默认 CSS 前缀处理随之停用 |
| `iframe` | 开启沙盒时选择 iframe，并让应用使用脚本节点执行 | 创建的是隐藏的同源执行窗口。给它换成跨站页面会失去框架所依赖的文档访问能力 |
| `inline` | 影响使用脚本节点还是 Function 执行 | 不负责创建独立的全局环境。下文比较两种无沙盒路径 |
| `shadowDOM` | 尝试将业务容器切换到 ShadowRoot，并关闭默认前缀改写 | 影响 DOM 和样式。它不提供新的 JavaScript 全局对象，本地版还有查询兼容问题 |
| `disable-scopecss` | 关闭 CSS 选择器前缀处理 | 可以保留 JS 沙盒 |
| `router-mode` | 选择路由如何投影到地址或历史状态 | `native` 是路由选项，不能由此推断脚本运行环境 |

## 3. 默认 with 路径，跟踪一次读写

回忆[手写版本](09-with-bindings.md)。不要从 Proxy 的 get 开始猜所有行为。先判断表达式左边是成员、裸名字还是函数声明，在正确的对象上停。

### 3.1 先在纸上分开三个对象

| 对象 | 创建或保存位置 | 用途 |
| --- | --- | --- |
| `rawWindow` | [global_env.ts](../../packages/micro-app2/src/libs/global_env.ts) | 宿主窗口，也保存了安装补丁前的部分原生方法 |
| `microAppWindow` | [with/index.ts](../../packages/micro-app2/src/sandbox/with/index.ts) 的 `new CustomWindow()` | 每应用一份普通对象，用来放应用自己的属性与框架注入值 |
| `proxyWindow` | [with/window.ts](../../packages/micro-app2/src/sandbox/with/window.ts) 的 `createProxyWindow` | 以该普通对象为目标，决定属性如何读、写、查询和删除 |

Proxy 只能处理经过代理对象的操作。单有 Proxy 时，源码中的 `window` 仍会按 JavaScript 的名字查找规则解析。框架还要解决这段代码怎样拿到代理。

### 3.2 再看代码怎样取得代理

[脚本执行器](../../packages/micro-app2/src/source/scripts.ts) 的 `setActiveProxyWindow` 在执行前选中本次应用，`bindScope` 生成包装。下面省略缓存参数、源码定位与插件处理，只用于还原作用域。

```js
;(function (proxyWindow) {
  with (proxyWindow.__MICRO_APP_WINDOW__) {
    ;(function (window, document, Array) {
      var declared47 = 'child-var'
      window.mark47 = 'child-window'
      if (window.shared47) window.shared47.color = 'orange'
    }).call(proxyWindow, window, document, Array)
  }
})(window.__MICRO_APP_PROXY_WINDOW__)
```

- `with` 把一个对象放入名字查找链。这里的 `__MICRO_APP_WINDOW__` 在初始化时指回 **目标对象**。把所有裸名字的查找都解释成 Proxy 的 `has` 会追错断点。
- 目标对象上有 `window` 等映射，内层函数又显式接收[一组常用参数](../../packages/micro-app2/src/constants.ts)。业务代码里的 `window` 因而能指向代理，`this` 由 `call` 指定。
- `var declared47` 属于本次内层函数。另一个脚本不会因为使用同一个应用名就获得这份函数局部绑定。
- 包装在非严格的外层生成。[with 语句](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/with)不能直接写进严格模式模块。还要区分外层语法与内层脚本本身的严格模式。

### 3.3 先从读取结果反推路径

取出本轮同页实验的三行。A 执行一份经典脚本，读取函数一直由宿主保存。B 稍后执行同样的脚本，右值改成 42。下表不预置 scopeProperties，宿主最初为 90。每行都是一个新文档。

| A 选择哪一行 | B 完成后 A 裸读 | A 成员读 | 宿主读 | 先查哪个位置 |
| --- | ---: | ---: | ---: | --- |
| `progress55 = 7` | 42 | 42 | 42 | with 的目标对象缺这个名字，两次裸写都向外走 |
| `window.progress55 = 7` | 7 | 7 | 90 | 代理 set 在本地目标上建键，后续裸读也能命中它 |
| `var progress55 = 7` | 7 | 90 | 90 | 内层函数的局部 var 与窗口属性分离 |

这三种结果不能仅靠“写入时用了沙盒”来解释。对照 [bindScope 的嵌套次序](../../packages/micro-app2/src/source/scripts.ts#L670-L685)、[目标对象的自引用](../../packages/micro-app2/src/sandbox/with/index.ts#L252-L263) 和 [set 的目标选择](../../packages/micro-app2/src/sandbox/with/window.ts#L90-L145)。再加 `scopeProperties` 重跑，观察首次读和销毁后的读取，见[三路实验](../framework-comparison/12-sandbox-principles.md)。

### 3.4 在 get 和 set 上各停一次

1. 在 `set` 里观察 `key === 'mark47'`。这个新键写到目标对象并进入 `injectedKeys`，宿主没有同名属性。
2. 在 `get` 里观察 `key === 'shared47'`。目标没有这个普通键，读取回退到宿主。返回对象与宿主的配置是同一份。
3. 随后的写入等价于 `const config = window.shared47` 之后再执行 `config.color = 'orange'`。写入接收者是 config，代理不会收到 `set('shared47')`。删除应用自己注入的键也无法撤销颜色变化。

继续读 [adapter.ts](../../packages/micro-app2/src/sandbox/adapter.ts) 和 [bind_function.ts](../../packages/micro-app2/src/sandbox/bind_function.ts)。`Vue`、`webpackJsonp` 等有作用域规则，`location` 等有特殊写入路径，允许共享的键还有单独分支。部分原生方法需要绑定真实接收者。框架记录的 `escapeKeys` 也不等于所有被改过的宿主属性的历史副本。

## 4. iframe 路径，执行窗口和页面分开看

[iframe/index.ts](../../packages/micro-app2/src/sandbox/iframe/index.ts) 创建 `display:none` 的 iframe。默认地址取宿主协议、主机和 pathname，实验指定同源空文档。框架等待初始文档更换，准备执行文档，再安装路由、窗口、文档和元素补丁。业务 HTML 来自另一条资源提取路径。

```text
宿主文档
├─ micro-app[name=lab-sample]
│  ├─ micro-app-head     ← 处理过的样式
│  └─ micro-app-body     ← 用户看到的业务节点
└─ iframe（隐藏，同源）
   └─ 执行文档           ← 脚本节点、独立全局对象与内置构造器
```

这里仍然存在 [Proxy](../../packages/micro-app2/src/sandbox/iframe/window.ts)。经典脚本的包装显式传入代理 window、self、global 和代理 location。原生模块没有这一层形参，解析的是执行文档的全局环境。检查 `escapeProperties` 或全局变量时，必须先识别脚本类型。

独立的 Array 解释了为什么构造器比较为假。宿主放在自己 window 上的 `shared47` 不会自动成为该 iframe 的普通全局属性。但两边仍可共享同源存储，框架还公开了 `rawWindow` 和 `rawDocument`。**命名冲突减少，不能由此推导第三方代码受到安全隔离。**

### 4.1 为什么需要两个文档

试着把可见界面也放进隐藏文档，脚本依旧可以在那边访问自己的节点，但用户看不到它。反过来，让入口在宿主先执行，事后才把函数交给子窗口，业务函数仍可能沿创建时的作用域访问宿主。这个矛盾决定了两项工作必须在执行前汇合。

- [隐藏窗口准备](../../packages/micro-app2/src/sandbox/iframe/index.ts#L93-L145)负责取得 contentWindow、搭出执行文档并安装适配。这里的 iframeSrc 是执行环境使用的地址，不能直接当成主题下载入口。
- [脚本插入位置](../../packages/micro-app2/src/source/scripts.ts#L508-L530)决定浏览器在哪个文档处理初始脚本元素。普通业务节点则已由 CreateApp 放入应用容器。动态替换元素还要看插入者，不能把静态路径直接套给它。

### 4.2 先手算执行器的三个判断

给一个外部 JS 文件加上 type=module，到底会不会被浏览器当作模块？把源码里的三个判断还原为下列教学函数。

```js
function routeScript({ sandbox, iframe, module, inline, scriptInline, id }) {
  const nativeModule = module && (!sandbox || iframe)
  const wrap = sandbox && !nativeModule
  const element = iframe || inline || scriptInline || nativeModule || id
  return {
    grammar: nativeModule ? '模块' : '经典',
    wrapper: wrap ? (iframe ? '窗口参数' : 'with') : '无',
    delivery: element ? 'script 元素' : 'Function'
  }
}
```

输入均为布尔值。id 在这里指 script 标签是否带有 id 属性。这个模型只覆盖普通受管脚本以及文中有意义的配置组合。它省略了插件对文本的修改、动态替换和错误处理。

逐项核对 [isTypeModule、isInlineMode 和构造器选择](../../packages/micro-app2/src/source/scripts.ts#L43-L79)、[isWrapInSandBox](../../packages/micro-app2/src/source/scripts.ts#L134-L140)、[应用层 inline](../../packages/micro-app2/src/create_app.ts#L812-L818)。特别注意，原始标签有 module 属性、最后按模块语法解析、执行时用了脚本元素，是三个不同的布尔值。

### 4.3 用五种输入核对模型

请在 [scripts.ts](../../packages/micro-app2/src/source/scripts.ts) 顺次读 `isTypeModule`、`isWrapInSandBox`、`isInlineMode`、`runScript` 和 `runCode2InlineScript`。这里只看未被排除或插件改写的外部脚本。

| 输入 | 进入浏览器的执行形式 | 可以据此解释什么 |
| --- | --- | --- |
| with + 经典脚本 | 默认由宿主 Function 执行带 with 的包装，inline 时改用脚本节点 | inline 仍有包装，顶层 var 不会因此挂到 window |
| iframe + 经典脚本 | 隐藏文档中的经典脚本节点，文本仍有函数包装 | 有独立 Realm，顶层 var 仍是局部变量 |
| with + 原样静态 import | 该版判定不走原生模块，默认进入普通函数编译 | 静态 import 在函数体中解析失败，业务代码还没开始执行 |
| iframe 或关闭沙盒 + 外部模块 | 设置 `type=module` 和 `src`，浏览器加载模块图 | 依赖由原生加载器解析，不能假设每个模块字节经过框架 fetch 钩子 |
| 关闭沙盒 + 经典脚本 | 默认仍可能由宿主 Function 调用，开启 inline 后由经典脚本节点执行 | 两者都能写宿主 window，只有后者在本例中把顶层 var 放到宿主全局 |

令两个应用分别使用 reader/entry.js 与 player/entry.js，静态导入同一个 /lib/clock.js，再动态导入 /lib/lyrics.js。后者也引用 clock。给阅读器时钟走一拍。普通原生同页加载，两边都走到 1。iframe 下两边为 1、0，歌词也各自跟随。默认 with 未转换的入口直接出现静态 import 语法错误，时钟文件没有请求。[完整记录](../framework-comparison/12-sandbox-principles.md)还包含 qiankun 使用同一组模块得到 1、0 的另一种原因。

所以 Vite 项目要先看产物是否保留 ESM。构建工具名称只是 Freelog 当前选择执行路径的线索。动态分块、模块身份与 HTML 加载次序另见[两套真实项目对照](../research/microfrontend/05-javascript-sandbox/04-window-runtime.validation.md)。

## 5. 一个节点为什么能同时有两种文档答案

[with/document.ts](../../packages/micro-app2/src/sandbox/with/document.ts) 对文档访问做代理。[iframe/document.ts](../../packages/micro-app2/src/sandbox/iframe/document.ts) 和 [iframe/element.ts](../../packages/micro-app2/src/sandbox/iframe/element.ts) 对执行窗口中的文档和节点做适配。两条路径还共享 [source/patch.ts](../../packages/micro-app2/src/source/patch.ts) 对宿主的补丁。

先回到起点。阅读器调用 `document.querySelector('.spot')`，播放器也有同名元素。用三种互相独立的观察判断真实位置。

1. 从应用内部记录 `node.getRootNode()`。这是框架愿意给应用看的根，iframe 的[元素补丁](../../packages/micro-app2/src/sandbox/iframe/element.ts#L166-L188)会返回执行文档。
2. 在宿主加载引擎前保留 `Node.prototype.getRootNode`，后来调用 `saved.call(node)`。本轮 with 与 iframe 都得到宿主 document。
3. 在宿主分别用两个容器的 `contains(node)` 确认节点落到了谁的树里。只证明根是 document，依然无法区分阅读器和播放器。在 A 退出后再验证 B 的节点连接性，才能发现先前错误放入 A 的节点。

再以 `document.head.appendChild(style)` 为例，先追节点归属，再追插入位置。

1. 静态节点在脚本执行前标记，动态节点根据创建与调用上下文关联应用。检查节点上的 `__MICRO_APP_NAME__` 和 [utils.ts](../../packages/micro-app2/src/libs/utils.ts) 维护的当前应用名。
2. 插入进入共享补丁。按节点和应用查找容器，`handleNewNode` 区分 style、link、script 等类型。动态脚本可能重新进入脚本执行器。
3. 在 [scoped_css.ts](../../packages/micro-app2/src/sandbox/scoped_css.ts) 观察常规选择器添加应用前缀。这个过程限制子应用规则向外匹配，宿主原有的 `.from-host` 仍然可以命中容器内部。
4. 在 iframe 模式里分别比较业务可见的 `getRootNode()`、原生方法读取的根和容器实际包含关系。前者可能返回执行文档，后两者可以证明可见节点在宿主树中。不能只凭 `instanceof` 或 `ownerDocument` 下结论。

注意 Shadow DOM 是另一条容器路径。[本轮对照](01-sandbox.validation.md)发现，该版本把缓存的 Element 查询方法用在 ShadowRoot 上时会报错。即使样式已经隔开，组件初始化仍可能失败。

## 6. 运行期间哪些东西仍然共享

| 观察面 | 应追的代码 | 需要独立验证的事实 |
| --- | --- | --- |
| 路由 | [公共路由](../../packages/micro-app2/src/sandbox/router/index.ts)、[iframe 路由](../../packages/micro-app2/src/sandbox/iframe/router.ts)和[历史补丁](../../packages/micro-app2/src/sandbox/router/history.ts) | 子应用眼中的地址、浏览器地址、后退产生的事件分别记录。移除一个应用时不能拆掉其他应用仍在使用的补丁 |
| 资源与请求 | [请求适配](../../packages/micro-app2/src/sandbox/request.ts) | 字符串相对地址可按子入口补全。框架加载资源的 fetch 钩子、子应用主动 fetch 和浏览器加载原生模块是三条路径。URL 补全不负责业务授权 |
| 持久化 | 同源浏览器存储、平台 SDK 的业务存储 | 两个 window 可以读取相同来源下同一存储键。按实例分配 window 不会给 localStorage 自动加命名空间 |
| 消息与引用 | [interact/index.ts](../../packages/micro-app2/src/interact/index.ts) 与[应用装配](../../packages/freelog-runtime-core/src/structure/widget.ts) | 一个回调可以持有宿主状态。删掉子窗口无法替宿主取消所有订阅和回调 |
| 事件 | 两套 window 与 document 补丁中的 `getEventTarget` | 某些事件走本地窗口或应用容器，其他事件可能在宿主上登记。一个事件的实验结果不能代表所有事件 |

## 7. 隐藏、卸载和销毁要分开验证

`WithSandBox.start` 与 `IframeSandbox.start` 都会递增 `globalEnv.activeSandbox`。首个活动沙盒安装宿主 DOM 和 History 补丁，最后一个停止时恢复。本轮让两种沙盒同时在线，交换先后顺序，均观察到中间卸载后补丁还在。

| 操作 | 源码要点 | 后果 |
| --- | --- | --- |
| KeepAlive 隐藏 | 资源就绪后，`hiddenKeepAliveApp` 调用 `recordAndReleaseEffect({ keepAlive: true })` | 部分监听可以先记录再释放。with 的计时器清理条件排除了保活，iframe 也保留执行窗口 |
| 再显示 | `showKeepAliveApp` 恢复容器并调用 `rebuildEffectSnapshot` | 检查监听是否回来且只执行一次。保活没有重跑全部启动逻辑 |
| 普通卸载 | `stop` 区分普通应用与 UMD。with 的窗口补丁管理计时器集合，iframe 可延后移除执行窗口 | 两种机制可以给出相同的最终现象。UMD 非销毁卸载需检查快照和预留状态 |
| 完整销毁 | `destroy` 影响清理分支、实例和复用条件 | 检查外部仍然持有的引用。宿主 Promise 在销毁后才完成，本轮两个沙盒的已注册回调仍各执行一次 |

源码里的快照主要保存特定监听与数据订阅。它不复制整个 JS 堆，也不恢复任意可变对象。理解了这一点，再读[第 18 课](18.md)和[副作用实验](../research/microfrontend/05-javascript-sandbox/01-side-effects.md)会更清楚哪些责任留给业务。

## 8. 最后回到 Freelog 当前的入口

- [PC](../../packages/pc-ui/src/App.tsx#L262-L270) 和[移动端](../../packages/mobile-ui/src/App.tsx#L302-L310) 在**主题**挂载处以 `bundleTool === "vite"` 决定是否传入 iframe。应用角色本身不决定 JavaScript 的实现。
- [widget.ts](../../packages/freelog-runtime-core/src/structure/widget.ts#L278-L290) 的 `mountExhibitWidget` 和 `mountArticleWidget` 把渲染选项交给 `mountApp`。按当前入口，插件要核对调用方的 `renderWidgetOptions.iframe`。不能把主题的判断套用给所有插件。
- `mountApp` 显式传入 `"disable-sandbox": false`、`"disable-scopecss": false` 和按名绑定的 `freelogApp`。本章关闭沙盒的实验直接调用底层引擎，用来拆分各层责任。
- 从 [PC 启动文件](../../packages/pc-ui/src/main.tsx) 和[移动端启动文件](../../packages/mobile-ui/src/main.tsx) 继续追平台 fetch 与 loader。遇到 Vite 分块问题，应拿真实请求与实际执行字节复核，不能只看 loader 日志。

### 用故障症状选第一个断点

| 症状 | 第一个观察 | 接下来只改一个条件 |
| --- | --- | --- |
| 入口写了日志，控制台却没出现 | 最终生成的脚本是否进入预想的语法分支 | 不动资源地址，只在新实例里改变执行方式 |
| 阅读器显示播放器的进度 | 同时读裸名、成员与宿主属性 | 将一次裸写改成显式成员写，或预置一个目标键 |
| 进度对了，节点却出现在别处 | 宿主两个容器实际包含关系 | 改在已知根元素下查询 |
| 删除插件后还有旧操作 | 是谁持有回调，回调最后使用什么引用 | 比较旧函数重读 window 和旧函数使用已保存对象 |

**验收自己是否理解。** 给同一个应用从 with 换成 iframe。预测全局属性、嵌套对象、Array、DOM 根、CSS、存储、计时器和迟到回调各有何变化。逐项写出一处源码分支和一个能推翻预测的观测，再打开[实测表](01-sandbox.validation.md)核对。

[下一篇 · 从入口加载到第二次执行](02-source-and-cache.md)
