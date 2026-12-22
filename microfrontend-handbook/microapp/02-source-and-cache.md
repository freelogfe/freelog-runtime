# 02 从入口加载到第二次执行

[专题入口](README.md) · [路由、通信与退出](03-instance-and-cleanup.md) · [浏览器证据](04-browser-lab.md)

**先预测。** 服务器每收到一次 HTML 入口请求，就递增版本号。所有响应都带 `Cache-Control: no-store`。第一次加载完调用 `unmountApp('alpha', { destroy: true })`，等完成后用相同名字和相同入口再打开。新页面显示第几版？

要让结果可验证，给三种资源各留一个独立标记。

| 资源 | 版本标记 | 在哪里看 |
| --- | --- | --- |
| HTML | `#point` 的 data-edition | 业务代码读取当前节点的 dataset |
| JS | 服务器在脚本里写入的数字 | 入口真正执行时记录 boot |
| CSS | 以版本号为像素数的 padding-top | 对当前节点读取 computed style |

两个浏览器、两种沙盒得到相同结果。**HTML 为 2，JS 为 1，CSS 为 1px。** 接下来从第一次创建解释这个组合。

## 1. 先确定谁会被复用

[renderApp](../../packages/micro-app2/src/micro_app.ts) 每次可以创建新的自定义元素。元素进入文档后，[micro_app_element.ts](../../packages/micro-app2/src/micro_app_element.ts) 才决定是否使用旧应用对象。阅读时把 DOM 元素和 CreateApp 分开放。

| 旧状态与输入 | 本版初次连接路径 | 容易误判的结果 |
| --- | --- | --- |
| 没有同名应用 | 创建 CreateApp | 入口开始加载，应用仍未就绪 |
| 同名、同地址，旧应用处于隐藏 | 走恢复显示的路径 | 重新插入元素不会重跑所有入口代码 |
| 同名、同地址，旧应用已普通卸载 | 可以直接把旧对象传给 `handleMount` | 新元素写了不同的 iframe 属性，也可能继续沿用旧类型 |
| 同名、同地址，预加载实例待用 | 还要通过 `sameCoreOptions` | 需核对作用域样式、沙盒开关和 iframe |
| 同名应用仍在线且不满足复用条件 | 名称冲突，检查控制台与实际生命周期 | 不宜仅靠等待 renderApp 的 Promise 判断冲突 |

在 `handleConnected` 附近核对括号。这里等价于下述简化判断，隐藏实例在前一个分支已处理。

```js
sameUrl && (oldApp.isUnmounted() ||
  (oldApp.isPrefetch && sameCoreOptions(oldApp)))
```

`sameCoreOptions` 只约束这里的预加载分支。已有元素改属性还有另一条 `handleAttributeUpdate` 路径。本轮 `swap` 在普通卸载后使用新元素，with → iframe 和 iframe → with 两个方向都保留了原类型。`fresh` 只改成销毁活动应用，再次挂载才观察到新类型。

## 2. 从一份 HTML 分出三条工作路径

创建 [CreateApp](../../packages/micro-app2/src/create_app.ts) 后先发起 `loadSourceCode`，随后 `createSandbox`。下面用不启用 SSR 的 HTML 入口说明。

```mermaid
sequenceDiagram
    participant E as 应用元素
    participant A as CreateApp
    participant H as HTMLLoader
    participant R as 样式与脚本
    participant S as JS 沙盒
    E->>A: 创建应用
    A->>H: 启动入口加载
    A->>S: 构造执行环境
    H->>R: 提取节点与资源
    par 两个分支各完成一次
      R-->>A: 样式分支 onLoad
    and
      R-->>A: 初始脚本分支 onLoad
    end
    A->>E: 普通首次加载请元素发起 mount
    E->>A: 传入容器与本次挂载选项
    A->>S: 等待 sandboxReady
    A->>A: 放置 HTML、启动沙盒、标记静态节点
    A->>R: execScripts 执行脚本
```

### 第一条，HTML 与位置

[HTMLLoader.run](../../packages/micro-app2/src/source/loader/html.ts) 请求入口，经过 HTML 处理，把 head 和 body 替换为可放入宿主容器的自定义标签。[extractSourceDom](../../packages/micro-app2/src/source/index.ts) 遍历节点。外部样式和脚本可以被提取，原位置留下占位信息。遇到 `exclude`、`ignore` 或插件规则，先判断当前资源还是否由引擎接管。

因此 Elements 里看到的 script 数、入口 HTML 的 script 数和脚本实际执行次数可以不同。调试时同时记录原 URL、提取后的地址、取到的文本以及最后交给浏览器的形式。

### 第二条，样式与初始脚本

[links.ts](../../packages/micro-app2/src/source/links.ts) 和 [scripts.ts](../../packages/micro-app2/src/source/scripts.ts) 各有完成路径。没有该类待取资源也会推进完成信号。`CreateApp.onLoad` 在第二次调用时保存 HTML，再根据是否卸载、预加载或预渲染选择后续动作。

`loadSourceLevel === 2` 表达两个初始分支达到汇合点。它没有证明所有脚本成功、所有动态资源已到达，或框架组件能够交互。`lostscript` 场景让入口外链返回 404，宿主 fetch 对非成功状态抛错。脚本获取失败被记录，最终仍出现 mounted，入口 boot 次数为零。这个例子没有让 HTML 入口本身失败。

### 第三条，执行环境

默认 [WithSandBox](../../packages/micro-app2/src/sandbox/with/index.ts) 在宿主 Realm 中构造目标对象与代理。[IframeSandbox](../../packages/micro-app2/src/sandbox/iframe/index.ts) 等待隐藏执行文档更换后再安装补丁。沙盒就绪与资源汇合是两件事。[上一轮执行路径](01-sandbox.md)已逐个拆解代理、包装、原生模块和 DOM。

## 3. 调度顺序怎样改变

在 `order` 的 HTML 中，入口后面依次声明慢 defer、快 async 和普通外链。慢资源的响应字节已经读到，宿主 fetch 故意暂不把它交给引擎。看到快资源交付后，再放行慢资源。

```text
入口执行 → plain.js 执行
            ↓
fast.js 的文本已交给框架，slow.js 还在等待
            ↓
         放行 slow.js
            ↓
slow.js 执行 → fast.js 执行 → mounted
```

原因可以分三处看。

1. `fetchScriptsFromHtml` 在普通加载时先处理不带 defer 和 async 的初始脚本。
2. `execScripts` 遍历提取后的列表，普通脚本进入执行路径，defer 和 async 则进入同一批待获取任务。
3. 框架按索引保存批量获取结果，在这一批完成后遍历原列表执行。于是快资源先交付，慢资源仍先执行。Fiber 模式还需继续跟踪空闲任务队列。

这组证据限于实验中的经典外链脚本。原生模块还涉及浏览器模块图及 load 回调，不能将同一时序外推到 Vite 的所有产物。

## 4. 一级、二级、三级预加载究竟提前了哪一步

[上游预加载说明](https://github.com/jd-opensource/micro-app/blob/v1.0.0-rc.8/docs/zh-cn/prefetch.md)对应本地 [prefetch.ts](../../packages/micro-app2/src/prefetch.ts)。看见网络请求不能区分三级策略，所以实验在脚本 loader、业务入口、实际插槽和宿主 mounted 分别计数。

| 正式挂载前 | 入口、脚本和样式已有请求 | loader 次数 | 入口 boot | 实际插槽有节点 | 公共 DOM 补丁 |
| --- | --- | ---: | ---: | --- | --- |
| 一级 | 有 | 0 | 0 | 否 | 未安装 |
| 二级 | 有 | 1 | 0 | 否 | 未安装 |
| 三级 | 有 | 1 | 1 | 否 | 已安装 |

二级在 `fetchScriptSuccess` 中可提前调用 `bindScope`。能否继续构造 Function 还受 inline 等选项影响。看到 loader 被调用，无法证明业务脚本已执行。一级与二级的 iframe 组在业务入口执行前就各有一个隐藏 iframe。

三级在临时容器预渲染，业务代码确实执行过。正式挂载时转移容器内容、恢复副作用记录、补发暂存的生命周期并连接路由。实验中首次进入真实插槽后，三组入口累计都只执行一次。若业务在模块顶层发请求或写存储，三级可能把这些动作提前到用户真正看见页面之前。

## 5. 回到开头，为什么销毁后还能用到旧字节

[资源中心](../../packages/micro-app2/src/source/source_center.ts) 有两个以资源地址为键的 Map。脚本和样式都能长期保存原文，还会在 `appSpace[app.name]` 保留按应用处理的信息。把第二次访问拆成四个问题。

| 判断 | 应追的函数 | 本轮结果 |
| --- | --- | --- |
| 应用登记是否还在 | `actionsForCompletelyDestroy` | 活动应用完整销毁后，alpha 从实例表移除 |
| HTML 是否重新获取 | `HTMLLoader.run` | 新实例重新获取入口，节点带版本 2 |
| 外链是否重新获取 | `fetchScriptsFromHtml`、`fetchLinksFromHtml` | 地址没变且 code 已存在时可复用，服务器没收到第二次 JS 和 CSS 请求 |
| 是否重新包装、执行 | `runScript` 中的 parsedCode、sandboxType 与 parsedFunction | 仍可再次执行旧文本，插件 loader 不一定重跑 |

`actionsForCompletelyDestroy` 调用的 `deleteInlineInfo` 只处理符合内联标识的脚本项。它没有遍历清空所有外部链接和脚本缓存。即使服务器禁止 HTTP 缓存，前端只要没有再次发出请求，服务器就没有机会返回新版。

**工程含义。** 版本变化应体现在实际交付的外部资源地址上，包括懒加载分块、样式和样式引用的资产。先检查 Freelog 文件网关最终生成的 URL 是否已包含稳定版本标识。本轮只证明固定地址能触发这种现象，不能断言线上节点已经混版。清空整个共享 Map 还可能影响正在运行的其他应用。

## 6. 旧脚本为什么能读到第二个应用的节点

这是本轮最值得手动调试的一条链。使用默认 with 沙盒，两个 alpha 先后出现，任一时刻只显示一个。

```text
第一个 alpha 创建外链脚本 /later.js
    ↓
宿主拿到脚本字节，暂缓返回
    ↓
完整销毁第一个 alpha，等待 Promise 完成
    ↓
用同名 alpha 再次挂载，第二版 DOM 已在容器中
    ↓
宿主放行第一份请求
    ↓
迟到脚本查询 #point，再调用 microApp.dispatch
```

在四个位置打断点。

1. [source/patch.ts](../../packages/micro-app2/src/source/patch.ts) 的 `handleNewNode` 根据节点类型接管新脚本，交给 `runDynamicRemoteScript`。插入行为已经结束，取回文本还要等待。
2. [scripts.ts](../../packages/micro-app2/src/source/scripts.ts) 的异步回调持有原来的 app 和原脚本节点。返回后写入 code 并调用 `runDynamicScript`。在这条路径上没有看到“当前登记对象仍等于发起对象”的检查。
3. [with/document.ts](../../packages/micro-app2/src/sandbox/with/document.ts) 的代理读取会设置当前应用名。共享 Document 查询补丁接着通过 `appInstanceMap.get(currentAppName)` 定位容器。原来的应用名仍为 alpha，登记对象却已换代。
4. [interact/index.ts](../../packages/micro-app2/src/interact/index.ts) 的子应用 dispatch 按应用名和方向发送。触发 datachange 时再从实例表读取同名容器。

实验中旧窗口的自定义标记已被清掉，查询却返回版本 2 的节点。宿主又用严格相等比较确认它就是当前插槽中的节点。datachange 的 currentTarget 也等于新插槽里的应用元素。把新应用改名 beta 后，旧代码仍执行，查询不再命中，beta 没有收到消息。

在 iframe 组，迟到资源仍进入 loader，放行后 240 ms 内未观察到脚本主体执行。不要把这一条观测延伸成所有异步任务都会被取消的承诺。

**维护建议，尚未改动引擎。** 为每次有效挂载保存能失效的标识。返回时核对登记对象、挂载代次和当前状态，再决定能否执行、派发或提交。只比较对象仍不够，普通卸载后同一对象也可能再次挂载。KeepAlive 隐藏与真正退役应分别定义处理规则。对共用的下载结果，可以复用资源字节，已退役的消费者仍应停止执行。

[下一篇 · 路由、通信、状态保留与退出](03-instance-and-cleanup.md) · [逐项实验](04-browser-lab.md)
