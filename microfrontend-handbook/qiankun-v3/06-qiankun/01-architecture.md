# F1 qiankun 把哪些工作交给了谁

[七篇目录](../README.md)　/　F 篇　qiankun 3 的设计与实现原理　/　4 节

<a id="f1-1"></a>

## F1.1 输入与输出

先修　[A3.3 时间顺序](../01-architecture/03-composition.md#a3-3)　·　[E7.1 建立可重复的测试项目](../05-build/07-integration.md#e7-1)

让书架 H 管两个位置。地址进入 `/read` 时左栏 A 必须存在，离开时应撤下。右栏 B 只在用户点“对照阅读”时打开，翻页不会改变整站地址。两栏都可以使用同一个阅读器发布物。

下面的代码运行在可导入 qiankun 的主应用中。准备两个真实元素 #a 与 #b，并提供导出三个生命周期的 `/reader/index.html`。示例给两条接入路径取不同名字，方便区分日志。

```js
import { registerMicroApps, start, loadMicroApp } from 'qiankun'

window.page = 90
const entry = new URL('/reader/index.html', location.href).href
const a = document.querySelector('#a')
const b = document.querySelector('#b')

registerMicroApps([{
  name: 'reader-route', entry, container: a,
  activeRule: location => location.pathname === '/read',
  props: { initial: 7 }
}])
start()

async function compare() {
  const h = loadMicroApp({
    name: 'reader-panel', entry, container: b, props: { initial: 42 }
  })
  await h.mountPromise
  return h
}
```

`registerMicroApps` 描述的是条件成立时应该出现什么，注册调用没有交还一个可手动控制的 A。`compare()` 则直接请求挂载 B。`loadMicroApp` 立即交还句柄，`mountPromise` 表示首次挂载结果。在外部 `const h = await compare()` 后，关闭用 `await h.unmount()`。需要重新打开时，等待 `h.mount()` 返回的新 Promise。

回到教学内核的三个概念。应用描述包含入口、位置和参数，求值后的程序包含能再次调用的函数，一次挂载把这些函数和当前容器结合。手动句柄用来发操作请求，不等于每次新建了一个浏览器窗口，也不能用句柄对象的数量推算代码求值次数。

<a id="f1-2"></a>

## F1.2 调度与装配

先修　[F1.1 输入与输出](#f1-1)

为什么已经有一个应用加载器，还要引入 single-spa？考虑用户进入阅读器，脚本加载到一半又退回书架。请求最后成功只能回答程序能不能运行，无法回答这个地址现在还要不要它。

```text
宿主 H 给出规则或挂载请求
        ↓
调度层决定需要哪个应用，何时可以进入下一阶段
        ↓ 请求一组可以调用的生命周期
装配层取得 HTML、执行环境、容器使用权、业务导出
        ↓ 组合内置动作、主应用钩子与业务函数
调度层执行 bootstrap、mount 等阶段并记录状态
        ↓
阅读器框架把组件挂到该次取得的真实容器
```

调度器可以遵守“初始化后才能挂载”的规则，却不必知道某个 HTML 里哪个脚本是入口。装配层能为业务 mount 安排激活沙盒、传入容器和执行前后钩子，却不用自己再设计整套基于地址的应用切换。两边通过返回 Promise 的函数协作。某一步异步失败，就从这一步的状态和已完成的操作继续处理。

在全新的测试页，先只注册 A，把地址固定到匹配位置。注册时匹配检查与加载提示可能已开始，路由加载回调还要等框架启动。显式 start 后才继续这条路径。再开一个新页面，只调用 compare，不显式 start，手动路径会按需启动框架。在同一页混合这两种操作时，手动加载也可能让之前注册的路由应用开始工作。所以想证明 start 前的行为，不能同时拿手动加载做无关的准备。

<a id="f1-3"></a>

## F1.3 七个工作区的职责

先修　[F1.2 调度与装配](#f1-2)

把构建、接入和运行三条线分开，能避免把构建插件误当成在线加载器。

```text
交付前   bundler-plugin 配合 Vite / Webpack → HTML 与脚本产物
接入时   ui-bindings 的 React / Vue 组件 → qiankun 公开 API
运行时   qiankun → single-spa
                 → loader → sandbox → shared
                 → sandbox、shared
            loader 也直接调用 shared
```

箭头表示使用关系。右边的包可以提供结构化的转换接口，左边的调用方决定何时用它。资源从网络向页面移动的方向不一定与箭头相同。

- `qiankun` 负责接收应用描述，创建运行所需的对象，拼装生命周期。`single-spa` 维护调度状态，区分路由应用和手动挂载对象。
- `loader` 消费 HTML 并按顺序提交节点。`sandbox` 提供应用看到的全局与文档视图，并安装部分副作用管理机制。`shared` 提供请求工具、资源转换、模块处理等共享能力。模块引擎为沙盒服务，和 HTML 解析器分工不同。
- `bundler-plugin` 影响最终 HTML 与导出形式，浏览器拿到的已经是产物。`ui-bindings` 帮宿主组件处理元素引用、加载提示、出错和退出。手动编写上面的 compare 并不需要 UI 绑定。

<a id="f1-4"></a>

## F1.4 版本和证据

先修　[F1.3 七个工作区的职责](#f1-3)

本篇针对本地 qiankun 3.1.0，提交 `0a4121cd`。默认打开 JS 沙盒，示例没有默认打开样式隔离，也没有设置加载超时。若实验改变条件，会单独标出。直接关闭沙盒再测模块执行，已不再是同一条 ESM 沙盒路径。

为了比较两条路径，给入口顶层、业务 bootstrap、业务 mount 各加一次输出，宿主另在收到句柄和挂载 Promise 成功时记录。若不等挂载就读取 B 的文字，句柄已返回、页面仍空是一种正常中间状态。若 mount 在真正渲染前就返回成功，框架也无法凭空推断组件何时可交互。这个实验把一次加载分成 API 已受理、框架已挂载和业务已可用三个判定点。

`isRuntimeCompatible()` 只判断 Proxy、TransformStream 和创建对象 URL 的能力。页面脚本策略、跨源响应、CSS 作用域和某些模块图需要的动态多张 import map 都要分别验证。基础检测通过，不能替代在目标浏览器加载生产分块。

发布文章适合查当时的设计动机，接入指南描述公开用法，本地实现决定当前版本怎样运行。实测还能排除一种错误解释，例如不调用 start 而单独打开 B 就能成功。但一次成功并不能证明所有路由、浏览器和错误分支都具备同样的结果。

### 本章验收

把 A 从 7 翻到 8，检查 B 仍为 42、H.page 仍为 90。若两边都变成 8，先确认业务是否共用了一个 store，再查执行环境。若 URL 已经退出而 A 仍挂着，先查激活条件与调度状态。若根已存在却拿不到函数，回到构建产物和装配层。若函数已运行却没有文字，最后还要查业务是否真正向这次传入的容器渲染。四次检查分别落在业务状态、调度、装配和组件渲染上。

---

[← E7 接入真实 Vue 和 React，检验教学内核](../05-build/07-integration.md)　·　[七篇目录](../README.md)　·　[F2 同一个入口为什么会复用或重建 →](02-scheduling.md)
