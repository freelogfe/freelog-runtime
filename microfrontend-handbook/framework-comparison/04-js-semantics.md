# 04 两个框架里，一行 JavaScript 到底由谁执行

[对照目录](README.md) · [33 个场景怎么复核](05-js-lab.md)

本篇保留单独沙盒、完整装载和主题片段的逐行记录。另有[由两个插件的进度冲突推导原理](12-sandbox-principles.md)和[独立的 33 项双插件实验](13-sandbox-lab.md)。

看见一个组件串了数据，先别急着改沙盒开关。把那一行代码拆成四个可以各自验证的问题。

1. **名字**在哪里解析？局部形参、with 对象、模块绑定还是全局环境？
2. **对象**是谁创建的？宿主、执行窗口、实例模块，还是宿主给出的共享引用？
3. **函数**拿到谁作为 this，又捕获了哪个闭包？
4. **生命周期**由谁记录？退出时能撤销代理、监听、模块 URL，还是只能禁止旧结果提交？

这四个问题可以解释下面三个案例。所用版本是本地 MicroApp 分支和 qiankun 3.1.0。项目片段来自固定提交，两个浏览器的原始观测与未覆盖范围在[实验记录](05-js-lab.md)。

## 1. 先对齐两边源码的层次

| 职责 | MicroApp with | MicroApp iframe | qiankun 3 |
| --- | --- | --- | --- |
| 选择全局环境 | 宿主 Realm | 隐藏的同源执行窗口 Realm | 默认宿主 Realm |
| 全局对象视图 | [CustomWindow 和代理](../../packages/micro-app2/src/sandbox/with/index.ts#L102) | [执行窗口与代理](../../packages/micro-app2/src/sandbox/iframe/window.ts#L154) | [StandardSandbox](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/StandardSandbox.ts#L40)定义别名，[Membrane](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L157)处理陷阱 |
| 经典代码进入方式 | [with 包住目标对象，内部函数传参](../../packages/micro-app2/src/source/scripts.ts#L682) | 包装传入 window 等形参，裸名字可在执行窗口查找 | [Compartment 包装](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L318)中 with 包住代理，并生成局部 const |
| 原生模块 | 默认 with 没有独立的原生模块图改写路径 | 浏览器在执行文档内解析与求值 | [重写器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L97)和[引擎](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1227)生成实例模块图，再由浏览器执行 |
| 退出 | 记录与释放跟随模式和钩子 | 还要看原执行窗口是否保留 | unmount 停用与恢复，dispose 终止执行器、撤销视图 |

学习顺序可选 [MicroApp 的 with](../microapp/09-with-bindings.md) → [iframe](../microapp/10-iframe-realm.md) → [Compartment 与 Membrane](../qiankun-v3/06-qiankun/04-classic.md) → [ESM 绑定](../qiankun-v3/04-techniques/03-esm-bindings.md) → [ESM 图](../qiankun-v3/04-techniques/04-esm-linker.md)。

## 2. 经典脚本中，with 括号里差了一个对象

宿主预置两个普通可写属性。子应用裸写 `shelf50 = 'bare'`，再显式写 `window.title50 = 'member'`。它还用严格普通函数比较三种调用的 this。

| 结果 | MicroApp with | MicroApp with 加 scopeProperties | MicroApp iframe 经典 | qiankun 经典 |
| --- | --- | --- | --- | --- |
| 宿主的 shelf50 | bare | host | host | host |
| 宿主的 title50 | host | host | host | host |
| 子应用 `window.probe50()` | 代理 | 代理 | 代理 | 代理 |
| 子应用裸调用 `probe50()` | 内部目标 | 内部目标 | undefined | 代理 |
| 取到局部 f 再调用 | undefined | undefined | undefined | undefined |
| 同脚本给视图写入新的 Date，裸 Date 立即等于成员吗 | 否 | 否 | 是 | 否 |
| 函数包装内的 var 能否被下一脚本直接读到 | 否 | 否 | 否 | 否 |

MicroApp 的 with 绑定对象是内部目标。它找不到早已存在于宿主的 shelf50 时向外查找。预置 scopeProperties 提前占住名字。qiankun 的 with 绑定对象就是代理，has 会同时检查目标和宿主，因此本次裸赋值落到了本地代理目标。iframe 的裸名字从自己的窗口环境查找，结果又不同。

经典脚本这组看起来很相似的机制还有共同限制。第一行严格指令都可能因为包装位置失去作用。代码自己声明的严格函数仍然有效。模块顶层则天然严格。排查以前先看**浏览器真正拿到的最终代码**，不要只看 TypeScript 源文。

## 3. 原生模块中，成员写成功，裸读就一定一致吗

| 对照动作 | MicroApp iframe ESM | qiankun ESM |
| --- | --- | --- |
| 新建普通成员 late50，随后读裸 late50 | 本次可以读到新值 | 不在候选集合，实验宿主没有此名，裸读守卫未取到值 |
| 成员写入运行时标志 `__FLAG50__` | 裸读随执行窗口值变化 | 普通未预置标志能随代理通知刷新，若加入 globals 则可变成旧快照 |
| 入口两侧共享 store，重复动态 import | 同一文档复用同一命名空间 | 同一引擎、凭据上下文、完整标识复用同一命名空间 |
| 普通复挂后 count 初值 | UMD 钩子样本为 1 | 同一代复挂为 1 |
| 完整退出重建后 count 初值 | 0 | 0 |
| A、B 循环，推迟读取 | ABA，宿主没有框架映射标签 | ABA，宿主有一个条目 |
| A、B 循环，初始化时提前读取 | ReferenceError | ReferenceError |

输出相同不能说明内部过程相同。iframe 把模块所属环境交给浏览器文档。qiankun 必须自己解决引用者基准、全局名字、重名探测、模块身份和环的 URL 生成。最终浏览器仍负责原生模块绑定，错误的初始化顺序在两条路径都会暴露。

## 4. 案例一　小说阅读器为什么可能卸载另一个实例

[小说主题的原始挂卸代码](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/index.js#L10-L18)每次都通过 document.getElementById('root') 找 React 根。实验同时挂载 A、B，两份入口都含一个 root。用观察函数代替 ReactDOM 渲染与卸载，只记录函数收到的节点。按 B、A 的顺序退出。

| 场景 | A 挂载所选 | B 挂载所选 | B 退出所选 | A 退出所选 |
| --- | --- | --- | --- | --- |
| with-novel | A | B | B 已断开 | A 已断开 |
| iframe-novel | A | B | B 已断开 | A 已断开 |
| q-novel | A | A | A 仍连接 | A 仍连接 |
| q-root，将两个操作改为按传入容器查找 | A | B | B 仍连接 | A 仍连接 |

[MicroApp 查询补丁](../../packages/micro-app2/src/source/patch.ts#L736)会结合当前应用处理 ID 查询，[iframe 文档](../../packages/micro-app2/src/sandbox/iframe/document.ts)另有配套路径。qiankun [document 代理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L225)处理 head、body 等特例，普通 ID 查询仍在共享文档中发生。两个根标识重复时，B 的查询拿到了更早出现的 A。

这里有两条独立证据。首先，节点身份必须比对引用，不能只看 id。其次，节点是否仍连接与是否选对自己的旧根是两个问题。实验记录的是传给替身函数的节点，并没有运行真实 React 卸载流程。更可靠的接入方式是在 mount 从当前容器获取根，保存本次挂载创建的 root 或节点，退出时只释放自己持有的引用。

## 5. 案例二　播客主题的原型修改会跟着窗口一起消失吗

[播客主题源码](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/main.js#L23-L41)把 myPush 放在 VueRouter.prototype 上，方法内部通过闭包访问 router、store。用同一段源码、两个应用名，控制宿主是否把同一个构造器传给两边。每次只从 A 发起导航。

| 构造器来源 | B 启动前 | B 启动后 | B 退出后 |
| --- | --- | --- | --- |
| 两个应用独立创建 | A 处理 | A 处理 | A 处理 |
| 宿主交出同一份引用 | A 处理 | B 处理 | B 处理 |

三个经典路径结果一致。B 后写的原型方法仍被 A 的原型链引用。闭包里指向的 B 不会因为调用者变成 A 而改变。即使单独创建 iframe，跨窗口传入的构造器仍是那同一个对象。此处直接执行原型修改片段，以最小 Router 与 store 记录器代替真实依赖。没有测得线上实际打包时是否共用同一个 VueRouter。

诊断一个 SDK 单例也可以按相同顺序做。比较实例、构造器、原型、实际方法四项身份，再看方法捕获谁的服务对象。若目的是共享下载成本，优先验证源码或静态字节共享是否足够。需要共享可变单例时，要单独定义谁可以写、谁能释放、旧注册怎样撤销。

## 6. 案例三　同样是监听残留，修复点完全不同

| 最小复现 | 问题出在哪一层 | 如何排除其他解释 |
| --- | --- | --- |
| MicroApp 普通自定义事件，capture 为 true | 登记记录和批量移除时使用的选项不一致 | 对照 capture 为 false，再显式带 true 移除 |
| MicroApp 的 once 在 UMD 复挂后再次触发 | 浏览器已经消费，框架恢复表仍可能保留 | 一次挂载连发两次，再复挂且不重新登记 |
| qiankun 经典脚本同类型登记四个监听，2、4 残留 | 卸载时遍历并改变同一数组 | [上一轮四监听实验](03-browser-lab.md)与本轮每类型单监听对照 |
| qiankun ESM 裸 addEventListener 在卸载后仍响应 | 模块求值时保存的函数早于挂载补丁 | 同一模块改用 window 成员并显式清理，逐项看退出结果 |

[评论插件的真实组件](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/comment-widget/src/components/CommentWidget.vue#L725-L741)在 onMounted 注册三种监听，在 onUnmounted 对称解绑，还安排了 100ms 后的回调。对该文件只做了源码核对。若要判断实际泄漏，先确认框架卸载是否真正触发组件钩子，再分开追踪那条定时任务。不能把四个同类型监听的复现直接套到三个不同事件上。

[Markdown 插件](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【2】markdown-widget/src/main.ts#L15-L43)每次创建并销毁 router、history 和 Vue 根，[两条路由](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【2】markdown-widget/src/router/index.ts#L4-L12)都按需导入同一个视图。组件实例重建和模块重新求值可以各自发生。这个项目要先查最终产物是否已由打包器改成分块加载函数，源码里出现 import() 不能证明生产直接走原生 ESM。这一案例也只做源码核对。

## 7. 对 Freelog 内核能提炼出哪些要求

| 需要保证的行为 | 合适的验证与处理位置 |
| --- | --- |
| 编译出的代码在合适的环境运行 | 入口适配时区分经典和模块，保留构建产物的严格语义、动态导入和依赖身份测试 |
| 一个实例不会破坏另一个实例的业务状态 | 依赖交付时区分共享字节、共享导出、共享可变对象，原型修改需要独立实例或明确所有者 |
| 挂载、卸载操作同一棵树 | 把本次根引用交给 UI 框架，退出时核对实例和挂载次数 |
| 资源可暂停、恢复和终止 | 在登记点保存目标、回调、选项和所有者。区分一次性工作与允许重建的资源 |
| 旧异步工作不能写入新用户会话 | 宿主在请求和结果提交两处检查当前实例与授权上下文，避免只依赖清理代理 |

这些是设计验收条件，尚未改动现有运行时。若目标涉及不受信任的第三方代码，当前测到的全局读写、模块分离和生命周期控制都不足以证明安全边界。权限设计需要另行验证。

[下一篇 · 33 个场景的证据和复跑方法](05-js-lab.md)
