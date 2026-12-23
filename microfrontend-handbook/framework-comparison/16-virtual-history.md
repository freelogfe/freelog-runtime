# 16 旧插件继续用浏览器路由，MicroApp 和 qiankun 3 能接管到哪里

[从零实现](../foundations/deep/virtual-history.md) · [守卫原理](../foundations/deep/router-guards.md) · [MicroApp 实现篇](../microapp/18-virtual-history.md) · [插件历史原理](../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3) · [逐项复核](17-virtual-history-lab.md)

**建议给 Freelog 增加按插件实例分配的虚拟历史。** 现成的 Vue 与 React 浏览器路由可以继续使用自己的匹配、前进、后退和守卫。前提是运行时在路由库第一次读取浏览器对象之前，交付一致的局部地址、条目、游标和通知通道。只要还有原生文档导航入口，便不能承诺任意第三方程序都与浏览器历史隔绝。

本篇比较的是两种实验接入方式。仓库中的运行时仍维持原有行为。此前[改用内存路由的方案](14-routing.md)可以控制新项目。这次把约束收紧，要求**已有插件不必把 createWebHistory 换成 createMemoryHistory，也不必改写业务守卫**。

## 1. 先证明它可以运行已经交付的包

先从一个反例开始。主题处在首页 H，前一项是书架 S，下一项是作品 D。在 MicroApp 原本的 pure 子应用里，让 Vue Router 打开 one 和 two，再执行它自己的 back。

```text
原来的公共历史       S    [H]    D
插件走到 /two        S    [H]    D     看上去正常
插件自己返回        [S]    H     D     宿主被退了一页
浏览器再前进         S    [H]    D     只能回首页，未到作品
```

这是 `with-widget-original` 和 `frame-widget-original` 的读数。为避免后退直接离开实验文档，特意在控制组添加 S。以下虚拟组都提前留好一条 H → D 的前进路径。验证期间既检查地址和位置，也检查完整浏览器条目序列、首页的宿主标记，以及主题实际显示的文本。

### A. 小说的 React 构建包当作插件

把另一份小说路由作为公开主题，保留 `/v0.5`。把本地现成的小说 build 作为嵌入面板，使用它原有的 `/home` 和 `/shelf`。这是为了让同页两套路由同时工作，样例项目本来的产品角色仍是主题。

1. 在面板内寻找已有的“我的书架”按钮。若出现移动菜单，先展开。通过 DOM click 触发组件自己的事件处理函数。
2. 读取实际 DOM 中的 `.home-wrapper` 或 `.shelf-wrapper`，不拿虚拟 URL 自己证明画面正确。
3. 实验器通过本地游标发起一次后退、一次前进。原包通过自己的 popstate 订阅更新 React 视图。
4. 再调用真实浏览器前进、后退。主页面进入作品又回首页。面板仍在书架。

| 现场 | 初始 | 面板点书架 | 局部后退 | 局部前进 | 浏览器前进 | 浏览器后退 |
| --- | --- | --- | --- | --- | --- | --- |
| 主题视图 | 首页 | 首页 | 首页 | 首页 | 作品 77 | 首页 |
| 真实小说包的画面 | 首页 | 书架 | 首页 | 书架 | 书架 | 书架 |
| 公共位置，相对 H | 0 | 0 | 0 | 0 | 1 | 0 |
| 局部位置 | 0 | 1 | 0 | 1 | 1 | 1 |

三种路径得到相同结果。这里使用 SDK 测试替身返回合成账户与空书单，去掉 HTML 中的 link 资源，不做样式与点击坐标验收。没有直接改写 React 包。**这个整包案例验证真实按钮与历史回放**。React 拒绝导航另用同版本 history 4 的可观测路由夹具测试，两者分开记。

### B. Markdown 旧包连同懒加载分块

从本机 dist 读取 app、vendor 与懒加载脚本，提供固定的 `hello-57` 文本。这个旧包只注册了根路由，和[当前源码的通配路由表](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【2】markdown-widget/src/router/index.ts)有差异。测试用 `/?n=1` 和 `/?n=2`，不能把它当成一个本来就有两级菜单的产品。

在不修改包的情况下，实验器从已挂载 Vue 应用取得其真实路由器，附加测试用 beforeEach。每次让路由器自己提交，不跳过守卫直接改数组。

| 时刻 | 局部地址 | Vue 已确认路由 | 宿主 |
| --- | --- | --- | --- |
| 打开第二项 | /?n=2 | /?n=2 | H |
| 按插件返回，确认框尚未给答复 | /?n=1 | /?n=2 | H |
| 异步回答拒绝 | /?n=2 | /?n=2 | H |
| 再按浏览器前进 | /?n=2 | /?n=2 | D |

这组 `dist-async` 证明了一个容易写错的地方。**等待期间视图和虚拟地址暂时不同是正确的观测。** 浏览器先把游标交给目标，随后路由器决定接不接受。只有从未移动过的假返回，无法验证守卫补偿。控制脚本使用 Vue 挂载标记读取 router，仅用于实验，不应在平台内核依赖私有组件结构。核对步骤见[实验篇](17-virtual-history-lab.md)。

## 2. 把运行时拆成同一个内核和两个接入点

```mermaid
flowchart TB
  T["公开主题路由器"] --> H["真实浏览器历史 H 与 D"]
  A["插件 A 的已有 Vue 或 React 路由器"] --> I{"首次求值时由谁提供对象"}
  I --> M["MicroApp 经典入口<br/>loader 包装与稳定的窗口视图"]
  I --> Q["qiankun 3<br/>globals 和两阶段事件插件"]
  M --> V["本代虚拟 History、Location 与本地事件目标"]
  Q --> V
  V --> S["A 的条目、状态与游标"]
  V --> E["A 的 popstate 与 hashchange"]
  E --> A
  B["插件 B"] --> SB["B 独立的对象与游标"]
  V -. "显式请求公开导航，由宿主决定" .-> T
```

代码里的两种分工如下。`localSession` 是随课原型，`open` 是实验宿主。右侧对象不是这两个框架原来提供的 API。

| 职责 | MicroApp with / iframe 经典脚本 | qiankun 3.1.0 |
| --- | --- | --- |
| 入口选择 | 对指定插件启用 pure 并配置模块 loader，公开主题仍是 native | 公开主题按普通 loadMicroApp 装载，插件传单独 sandbox 配置 |
| 绑定时机 | [bindScope 先调用插件](../../packages/micro-app2/src/source/scripts.ts#L670-L685)，在框架包装内部再创建局部函数形参 | [loadApp 提取 globals 与 plugins](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L84-L102)，[构造标准沙盒](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L316-L376)时安装 |
| 裸名与成员访问 | 用同一个视图填 window、self、globalThis、history、location、document 和事件方法参数 | 在 Membrane 目标上给 history、location 安装属性，利用框架自己的名字解析与模块变换 |
| 事件 | 对 popstate/hashchange 走本地目标，其他类型回到原沙盒方法 | 在 bootstrap 和 mount 两个阶段接管 add/remove，避免挂载时内建补丁覆盖，也覆盖脚本早期订阅 |
| 动态脚本 | 需要后续经典脚本同样经过 loader。旧 Markdown 分块有实际记录 | 主实验由框架装载原始 JS，另测经典入口和原生模块图中早晚绑定的差异 |
| 文件是否被运行时加工 | 磁盘与源站文件不改，求值时额外包函数，有语言语义成本 | 主实验没有额外包业务 JS。框架本身仍执行原有经典脚本或 ESM 转换 |
| 文档入口 | 主原型把 document.location 和 defaultView 也接到视图，真实 ownerDocument 另算 | [标准沙盒保留 document](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/StandardSandbox.ts#L6-L36)。主实验仅注入两对象与事件，document.location 仍是另一条路径 |
| 退出 | 实验器先撤销本地会话，再调用 unmountApp 并完整销毁 | 先撤销会话，再 unload。实验的 dispose 也调用幂等清理 |

### MicroApp 为什么要在 loader 里做，而不能等 mount

[本地 with 包装](../../packages/micro-app2/src/source/scripts.ts#L679-L685)会提前形成部分形参，第三方库还可能在模块顶层执行 `const h = window.history`。在 mount 阶段修改 window，不会重写闭包里的 h。以下摘出本次原型的调用形状，真实实现还传递 document 和事件方法。

```js
// 结构示意。body 代表随包加载的一段经典脚本文本。
function makeClassic(body) {
  return `(function(v) {
    (function(window, self, globalThis, history, location) {
      ${body}
    }).call(v, v, v, v, v.history, v.location)
  })(window.microApp.getData().wrap57(window))`
}
```

这里的关键是每个分块拿到**同一代**的 v。运行时在 mount 之前通过 data 提供工厂，按实例缓存。仅包装入口，漏掉 vendor 或后续 chunk，就会让代码中一部分操作宿主，一部分操作本地。

这种包装适合验证能否接通，但它会改变顶层声明、词法冲突、this、自由标识符与脚本间共享关系。裸写 `location = value` 可能只是给形参赋值。不要用字符串包裹任意模块，也不要依靠正则替换所有 location。**对 Freelog 自维护分支，更适合把虚拟 history 与读写规则直接接进已有沙盒创建阶段**，与浏览器事件分发共用同一会话，并将外部原生模块另行处理。

### qiankun 为什么仅装 globals 也不够

给插件换掉 history 和 location 后，它可以写本地地址，监听器仍可能挂在真实窗口。用户在公开页面后退，插件收到一份完全无关的 state。反过来，本地 go 发出的通知又到不了插件。

[分章对照](../qiankun-v3/04-techniques/10-navigation.md)把注册点拆成三处。只在 bootstrap 处理，后注册的监听可能落回内建窗口方法。只在 mount 处理，早期保存的方法可能已经被模块闭包捕获。把 bootstrap、mount 都接上后，所测经典脚本与 ESM 的三处监听均收到本地通知，宿主误收为零。主实验进一步让真实路由库使用这两个阶段，包括正常挂载与卸载。

```js
// 接入形状。install 应保存当期方法，为非路由事件委托，并按框架契约返回释放函数。
const options = {
  sandbox: {
    globals: {
      history: { value: session.hist, configurable: true },
      location: { get: () => session.loc, set: v => session.loc.assign(v), configurable: true }
    },
    plugins: [{ bootstrap: install, mount: install, dispose: session.close }]
  }
}
```

这仍没有让真实 Document 和浏览器所有导航入口都变成本地的。主原型的 `q-probe-contract` 直接验证 `document.location !== location`。即使补一层 document 视图，分章实验里的真实节点 ownerDocument 仍能返回宿主文档。

## 3. 真正决定能否支持旧路由器的是哪几条语义

### 写入时不补发 POP，回放时才投递给对应实例

Vue Router 4 一次 push 可能先把当前项的 forward、scroll 等字段写好，再提交目标。React history 4 自己维护 key，并在浏览器方法返回后通知 PUSH。若统一内核一见 push 就广播 popstate，两者都可能重复处理。局部提交与真实宿主的 single-spa 补丁分开，这一轮局部写入不再需要通过宿主合成通知。

### 拒绝主动导航，保持原条目

在 `core` 的第四个有效位置操作后，插件已回到第二页。让守卫拒绝打开第三页。对照拒绝前后整个局部会话，游标、URL、state、条目和事件记录均未变化。播客的 Vue Router 3.5.3 返回的 Promise 被拒绝。Vue Router 4 通常返回带类型的失败值。React 的 block 通过确认回调决定是否进入底层写入。不要只用 try/catch 判断结果。

### 拒绝遍历，跟随路由库发出的第二个操作

令四条记录为 A、B、C、D。当前在 C，D 可以前进。触发 `go(-2)`，守卫拒绝去 A。

| 真实路由库 | 接受的底层命令 | 拒绝后局部条目 | 再按插件前进 |
| --- | --- | --- | --- |
| React Router 5 所用 history 4.10.1，本轮 key 完整 | go(-2)，随后 go(+2) | A B [C] D | D |
| Vue Router 4.2.4、4.6.3，本轮有目标 position | go(-2)，随后补偿移动 | A B [C] D | D |
| 播客 Vue Router 3.5.3 的 next(false) | go(-2)，随后主动 push C | A [C] | 仍在 C |

在三条执行路径中重现了这个分歧。普通页面的独立基线也出现同样结果。**保留路由库原有语义和强制所有版本拒绝后都保留 D，是两个会冲突的目标。** 虚拟层能保证被截断的是插件的栈，宿主 D 不受影响。不能把最后一行强行改造成上两行，再声称没有改变业务行为。

首项缺 key、刷新后只剩当前项、异步确认乱序还有其他代价。比如 history 4 的 `block(async () => false)` 并不会自动等待这份 Promise。主 React 实验用同步拒绝，异步确认见[独立路由库课](../foundations/deep/router-guards.md)。运行时不能从一次合法的 push 推断它是否来自过期授权。

## 4. 同时运行、关闭与重建的判断

**两个插件同时存在。** 让小说或 Markdown 作为 A，分享插件路由表作为 B。A 到第一页，B 到第一页，A 到第二页。B 返回不改变 A 的条目、事件和位置。A 返回时 B 已在首页。再让主题前进、后退，两边的局部状态保持。参与实验的是同页两个实例交错操作，不是对所有并发调度或无限嵌套的证明。

**边界返回。** 插件返回得太远时停止，不退宿主。先退一步再新开第三页，只截断局部前进分支。宿主已经留好的作品 77 仍可前进。

**关掉重开。** 先在面板内排队一次 go，再在同一轮调用中撤销会话、卸载、同名重建。旧任务不生效，保存的旧 history 试写得到 InvalidStateError，新会话只有一个起点。复用旧模块而不重新求值时，必须另行判断旧函数是否仍保存旧视图。同一个对象若同时服务两代，单看调用参数无法辨认调用来自哪一代。

## 5. 哪些需求无法靠通用底层自动做到

| 入口或目标 | 可以做的部分 | 必须额外处理的部分 |
| --- | --- | --- |
| HTML5 同文档浏览器路由 | 原有路由器直接使用与实例绑定的对象 | 应用必须在可以控制绑定的求值入口执行 |
| iframe 原生 ESM | 可研究在子窗口用原生 replace 写入镜像，或让模块图在求值前接收局部绑定 | 外部模块原生 location.hash 可以截断顶层前进。仅镜像地址也不会同步框架内部的 router.current |
| 片段与链接 | 可控的 hash setter、补丁覆盖的事件、路由组件接管的链接 | 原生 a、表单、下载、新标签、锚点滚动、浏览器手势都要独立设计。不能把所有点击粗暴 preventDefault |
| 文档级导航 | 可以识别意图并请求宿主处理 | reload、go(0)、跨文档 assign/replace 涉及文档重建。本轮只记录请求，未模拟整页导航 |
| 事件身份与品牌检查 | 可以让订阅者看到正确的时点与 state | 合成事件 isTrusted 为 false。原型 EventTarget、History、Location 与浏览器品牌、原型和 currentTarget 无法保证全等 |
| 恢复与分享 | 当前实例内的返回可以保留 | 浏览器刷新后重建、复制地址分享面板、跨设备恢复都需要持久化或公开协议，默认不恢复 |
| 绝对权限隔离 | 给协作插件分配最小接口 | 真实节点、同源引用、未代理的 SDK 可能操作宿主。虚拟历史不能充当不可信代码的安全边界 |

## 6. 对 Freelog 的实现建议

当前 [widget.ts](../../packages/freelog-runtime-core/src/structure/widget.ts#L109-L129) 已能区分 theme 和动态插件名，[选项合并](../../packages/freelog-runtime-core/src/structure/widget.ts#L273-L289)仍要考虑后展开的参数覆盖。建议保持主题负责公开地址。插件的策略在运行时创建实例时决定，普通主题作者不必在业务代码里调用新 API。

1. **由运行时分配实例。** 按节点、插件实例、挂载代次分配会话。保持资源 URL、插件虚拟页面 URL、主题公开 URL 三者独立。相同 JS 字节允许共享，已经捕获窗口的执行结果要按实例判断。
2. **先打通经典入口。** 在 [with 创建 history 与 location](../../packages/micro-app2/src/sandbox/with/index.ts#L539-L565)和 [iframe 原生历史补丁](../../packages/micro-app2/src/sandbox/iframe/router.ts#L19-L47)建立可替换的局部后端。避开 [宿主历史分发](../../packages/micro-app2/src/sandbox/router/event.ts#L39-L87)对局部插件的重复回放。保留公共主题原有处理链。
3. **补齐 SDK。** [freelogApp.router](../../packages/freelog-runtime-core/src/structure/freelogApp.ts#L77-L86) 当前直接暴露框架路由对象。插件调用 go/back/forward 若仍走 [rawWindow.history](../../packages/micro-app2/src/sandbox/router/api.ts#L177-L181)，会绕开本地会话。应在能力交付时绑定实例。明确打开主题作品的动作单独交给主题确认。
4. **保留统一登录。** APP 的公开回跳目标仍取真实主题地址。插件私有地址不替换 [goTo 参数](../../packages/freelog-runtime-core/src/structure/loginWindow.ts#L33-L39)。同页登录后是否续办面板动作由新实例与授权流程决定。没有用实验原型接管真实登录站或资源请求。
5. **按证据扩展覆盖。** 对原生 ESM、动态注入脚本、嵌套 iframe、直接文档导航单独列验收用例。缺少覆盖时向运行时诊断输出具体原因，不默默把插件 back 转到公共页面。

**是否值得继续维护 MicroApp？** 仅为现有插件提供独立前进、后退与守卫，本轮已有两条可行的底层接入路径。qiankun 的扩展点更适合验证对象与模块绑定，本地 MicroApp 可以保留现有加载链并在沙盒里接局部历史。迁移框架本身不能消除所有文档入口与路由库版本差异。下一步决策应看真实插件的交付格式与导航入口分布。

[核对完整实验输入和结果](17-virtual-history-lab.md) · [回到框架专题](README.md)
