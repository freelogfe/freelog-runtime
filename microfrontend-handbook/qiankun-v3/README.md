# qiankun 3.1.0 沙盒原理与实现

[手册首页](../README.md) · [MicroApp 原理与实现](../microapp/README.md) · [同一应用的框架对照](../framework-comparison/README.md)

**qiankun 到底靠什么做沙盒？**

本地 MicroApp 有 with 和 iframe 两种主要路径。qiankun 3 的标准 JS 沙盒在宿主窗口里运行。面对传统脚本，它也用 **with**，配合函数包装、局部绑定和 **Proxy**。面对 ES 模块，它改用**模块图转换和全局绑定**。两条路都要让业务代码取得各自的全局视图。

先看一行实际代码，想一想要拦住哪一步。

```js
window.player.volume = 3
```

1. 先从执行环境里找到 `window`。只造一个 Proxy，代码未必会使用它。
2. 再从这个对象取得 `player`。此时可能经过代理的 get。
3. 最后把 3 写到刚拿到的播放器对象上。如果 A 和 B 读到同一个播放器，声音会一起变，窗口代理没有收到这次 volume 写入。

这就是整套教程的读法。**先画出代码实际经过的对象，再决定要在哪里做隔离。**

[开始第一课 · 如果让你给两个插件各造一个 window →](00-principles.md)

## 第一遍　从零推导沙盒

下面按知识依赖排课。文件名沿用原编号，方便已收藏的专题继续访问。第一次读只需按这六步走，源码链接可以留到做完实验再点。

| 步骤 | 先遇到一个问题 | 读完亲自验证 |
| --- | --- | --- |
| 1 | [两个插件都写 progress，为什么会互相覆盖](00-principles.md) | 给两个函数分别传入 window，再试裸名字和共享对象。说明闭包、代理和 iframe 各解决哪一步 |
| 2 | [有了代理，怎样让一段陌生脚本用上它](03-sandbox.md) | 用 has、get、set 记录一次自增。画出两个框架把 with 放在函数内外的差别 |
| 3 | [怎样让代理像一个真正的浏览器窗口](07-compartment-membrane.md) | 逐步制作双应用窗口，试读写、删除、枚举、原生方法接收者与撤销 |
| 4 | [ESM 不能套 with，两个播放器如何各走各的进度](04-esm.md) | 分开入口、分开整张图、逐模块提供绑定，再查漏掉的懒加载依赖 |
| 5 | [变量已经隔开，菜单为什么还会串](05-dom-css.md) | 在同一文档里分别检查节点归属、样式匹配、弹层位置和卸载 |
| 6 | [关掉阅读器，浏览器还替它保存了什么](06-lifecycle.md) | 分开观察地址变化、挂载、复用和彻底终止。定位仍能执行的旧回调 |

### 一幅图串起两条 JS 路径

```mermaid
flowchart TB
  Source["应用交给宿主的入口"] --> Kind{"浏览器将按哪种语法解释"}
  Kind -->|经典脚本| C["取源码，在业务函数创建前加入包装"]
  C --> W["函数 this + with 对象环境 + 块内局部绑定"]
  Kind -->|ES 模块| E["确定每个依赖的模块身份，处理静态和动态导入"]
  E --> G["向需要的模块提供全局绑定，浏览器完成链接和求值"]
  W --> V["该应用的窗口视图"]
  G --> V
  V --> L["普通全局写入留在应用一侧"]
  V --> H["读取宿主能力或已有对象"]
  H --> D["document、样式、事件与计时器分别处理"]
  H --> R["若直接返回共享对象，后续内部修改可能不再经过窗口代理"]
```

图里有两个容易被误读的地方。第一，经典脚本的局部变量和模块自己的状态有独立路径，不会每次读写都经过窗口代理。第二，框架可以在页面中创建 iframe 做其他用途，判断 JS 沙盒类型要看**代码在哪个 Realm 求值、自由名字到哪里解析**，不能只在 Elements 里数 iframe。

### 看源码时再记这四个名字

| 原理问题 | qiankun 中负责这部分的实现 | 能证明理解的反例 |
| --- | --- | --- |
| 怎样让脚本在指定视图下创建函数 | Compartment | 只用 `.call(view)` 调用一个早已创建的函数，裸变量依旧读原来的环境 |
| 怎样让同名窗口属性对两个应用呈现不同值 | Membrane | 两个视图读到同一个设置对象时，修改对象内部仍然共享 |
| 怎样让 `window.window` 等常见自引用回到自身 | StandardSandbox | 直接创建裸 Compartment 与使用标准预设，`this === window` 可以不同 |
| 怎样让窗口视图与真实容器、样式及资源一起装卸 | createSandbox 与各类插件 | 让代理失效后，已登记的监听器仍可能由浏览器调用 |

## 第二遍　按问题进入专项源码

| 需要解释的现象 | 原理入口 | 源码与验证 |
| --- | --- | --- |
| 同一个名字，在两个脚本里值不同 | [with 与环境链](03-sandbox.md) | [窗口代理的陷阱和描述符](07-compartment-membrane.md) · [两套框架对照](../framework-comparison/04-js-semantics.md) |
| 同一首歌，歌词和控制条读到不同状态 | [双播放器实验](04-esm.md) | [08 模块内的名字](08-module-bindings.md) · [09 菱形依赖、环与销毁](09-module-graph.md) |
| 菜单挂错位置、样式影响另一应用 | [共享文档实验](05-dom-css.md) | [10 动态节点归属](10-dom-ownership.md) · [11 样式作用域和复挂](11-css-lifecycle.md) |
| 弹窗已关，按键还触发两次 | [React 委托](../foundations/deep/react-events.md) · [Vue 绑定](../foundations/deep/vue-events.md) | [12 监听的实际目标](12-event-listeners.md) · [13 观察器、定时器和旧回调](13-async-effects.md) |
| 重新打开后，旧的签约结果还会续办 | [原生 await](../foundations/deep/async-execution.md) · [Zone.js](../foundations/deep/zone-js.md) | [14 异步求值环境](14-async-context.md) · [15 挂载身份与资源所有权](15-resource-ownership.md) |

## 第三遍　把沙盒放回完整的微前端

学到这里再研究注册、流式下载和调度。阅读器复开时，框架必须决定是沿用现有代码，还是再创建一份全局视图。这个决定会影响所有闭包、模块状态和清理操作。

1. [01 谁决定应用何时挂载，两个实例能否同时占用同一容器](01-orchestration.md)
2. [02 怎样在浏览器执行之前接手 HTML 和脚本，什么时候才能拿到生命周期](02-loader.md)
3. [06 路由、通信、普通退出和完整终止如何协作](06-lifecycle.md)

| 看见的对象 | 内部负责什么 | 生命周期 |
| --- | --- | --- |
| 入口地址 `entry` | 找 HTML，作为资源地址解析的起点 | 地址相同，服务器内容仍可能变化 |
| 一代加载结果 `Generation` | 手动加载时持有入口求值结果、沙盒和共享的初始化进度 | 从冷加载到终止或淘汰，可能经历多次挂载 |
| 调用句柄和内部 parcel | 表示调用者这次挂载、更新、卸载的操作 | 同一代可先后服务多个句柄 |
| 容器元素 | 承载实际 DOM，按元素引用排队 | 同一个选择器再次查询可能得到新元素 |

这里的“代”对应源码中的 `Generation`，仅用于手动加载路径。路由注册由 single-spa 保存应用状态。不要把两张状态表合并成一张。

### 一次冷启动的装配顺序

```mermaid
flowchart TD
  R["registerMicroApps + start"] --> S["single-spa 按活动规则调度"]
  M["loadMicroApp"] --> G["选择一代并排队"]
  S --> L["loadApp 获取容器并装配资源"]
  G --> L
  L --> H["loader 流式写入 HTML"]
  L --> B["sandbox 创建全局视图与补丁"]
  H --> T["shared 转换资源节点"]
  B --> T
  T --> C["经典脚本包装"]
  T --> E["ESM 模块图"]
  C --> F["发现生命周期导出"]
  E --> F
  F --> P["bootstrap 与 mount"]
  P --> U["unmount 后允许复挂"]
  U --> P
  U --> D["unload 终止并释放"]
```

图中画的是正常冷启动。复挂复用已求值的函数，通常跳过入口求值和 bootstrap。两条入口均可先启动下载，真正写容器时才受占用规则约束。

## 版本与源码定位

本地独立仓库 `D:\appinside\freelog-runtime\qiankun`，标签 `v3.1.0`，提交 `0a4121cda4af4608729dadc83c2c4a879cd4513e`。文中源码链接固定在该提交。没有这个目录也能按链接查文件。要在本机断点跟踪，取链接中提交号之后的相对路径，在该仓库下打开。

| 本地位置 | 本次版本 | 建议第一处断点 |
| --- | --- | --- |
| [packages/qiankun](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/package.json) | 3.1.0 | [loadApp](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L69) 连接入口、沙盒、容器和生命周期 |
| [packages/single-spa](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/package.json) | 1.0.0 | [reroute](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/navigation/reroute.ts) 与 [mountRootParcel](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/parcels/mount-parcel.ts) |
| [packages/loader](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/package.json) | 1.0.1 | [loadEntry](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/index.ts) 观察入口就绪与文档写完 |
| [packages/sandbox](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/package.json) | 1.1.0 | [createSandbox](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts) 观察钩子何时安装与释放 |
| [packages/shared](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/package.json) | 1.1.0 | [资源转换](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/index.ts) 与 [模块引擎](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts) |
| [packages/bundler-plugin](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/bundler-plugin/package.json) | 1.0.1 | [Vite 产物处理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/bundler-plugin/src/vite/index.ts) |

复核版本可在运行时仓库根目录执行 `git -C qiankun describe --tags --always` 和 `git -C qiankun rev-parse HEAD`。从[公共导出](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/index.ts)判断有哪些 API，再查实装。旧文中的 HTML 入口库、全局状态 API、快照沙盒和隔离开关需要逐一核实。文中区分源码推导、仓库用例和本次运行结果，引用用例只表明存在该测试。

[回到第一课 · 从两个插件的冲突开始](00-principles.md) · [对照本地 MicroApp](../framework-comparison/README.md) · [同一对插件的三路对照](../framework-comparison/12-sandbox-principles.md)
