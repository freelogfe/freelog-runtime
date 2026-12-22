# 跨 Realm 调用 freelogApp，哪些行为能保持不变

[专题入口](README.md) · [上一轮执行环境隔离](02-realm-isolation.md) · [双项目实验与复现](03-realm-bridge.validation.md) · [65 个顶层成员的接入清单](03-realm-bridge.inventory.md)

**如果所有 JavaScript 可观察行为都必须不变，保留可信同源直连。** 在宿主内部登记回调归属，退出时精确清理。跨站可以让相当一部分主题继续使用原有调用写法，但有些接口需要同步读宿主、返回原始对象，或要求在同一段调用栈里完成。对这些接口，只有消息通道的方案不能保证完全等价。

最短的反例只要一行。

```js
if (freelogApp.isUserChange()) location.reload()
```

原实现返回 false。把每个函数统一变成远程请求后，条件拿到 Promise 对象，会进入分支。即使最终 resolve(false)，页面也已经开始刷新。实验只记录分支，不执行真实刷新。

同样，下面的代码既要求回调能被调用，还要求它执行时用户信息已经更新。

```js
freelogApp.callLogin(status => {
  if (status !== freelogApp.resultType.SUCCESS) return
  const user = freelogApp.getCurrentUser()
  showPurchasePanel(user)
})
```

不能要求主题补 await、手动登记回调编号或监听额外的 ready 事件。运行时能做的是在项目入口执行前准备好本地对象，在正确时点交付结果，并提前决定这个应用能否走跨站方案。

## 1. 先还原开发者实际拿到的对象

所有源码路径相对于仓库根目录。下列行号用于定位本轮工作区版本。

```text
packages/freelog-runtime-api/src/index.ts
    24 个展品、合集及任务接口
                   ↓
packages/freelog-runtime-core/src/structure/freelogApp.ts
    合并 41 个顶层成员，含数据、枚举、方法、router
                   ↓
structure/widget.ts 里的 mountApp 和 bindName
    data.freelogApp = bindName(widgetRenderName)
                   ↓
window.microApp.getData().freelogApp
                   ↓
packages/freelog-type/src/index.ts 约 53–91 行
    initFreelogApp 把对象赋给导出的 freelogApp
    同时把 window.microApp 赋给 widgetApi
```

`bindName` 约 344–358 行的关键动作是拦截 get。读到函数就临时创建一个函数，调用时自动把实例名放在第一个参数。读到非函数直接返回原值。它也意味着以下几种行为可以同时成立。

| 现有表达式 | 基线读数 | 迁移要求 |
| --- | --- | --- |
| `api.getCurrentUser === api.getCurrentUser` | false | 不能一律缓存顶层方法 |
| `api.nodeInfo === api.nodeInfo` | 同一宿主值未替换时为 true | 同一版本应复用本地引用 |
| 解构出 `getStaticPath` 后直接调用 | 正常得到带实例前缀的地址 | 不能依赖调用方的 this 来找到实例 |
| `Object.keys(api)`、`'getStaticPath' in api` | 空数组、false | 该 Proxy 只实现了部分对象操作，枚举不能用来生成接口表 |
| `control.getData === control.getData` | true | 由 mountApp 一次创建的控制器方法需要稳定 |
| `api.onLogin(ok, fail)` | 运行时返回 Promise | 类型声明写 void，不能仅从声明推断实际结果 |

最后一条可对照 `packages/freelog-type/src/index.ts` 约 588 行和 `packages/freelog-runtime-core/src/bridge/eventOn.ts` 约 6 行。该 Promise 表示登记函数调用结束，绝不能当作登录成功的信号。

本机现有用法也约束着设计。小说主题 `src/router/index.tsx` 同步取用户并用 Object.assign 加字段。阅读页将 DOM 容器交给子插件，保存返回的控制器。开发示例 `vue3-ts-theme/src/views/user/UserLogin.vue` 在登录回调里立即取当前用户。分享插件用匿名函数登记数据监听。把用户对象冻结、把容器直接发消息、要求开发者每次手动 off，都可能破坏这些调用。

## 2. 两条执行路径与一个共同入口

```text
主题 / 插件拿到原来的 freelogApp
         │
         ├─ 可信同源
         │    └─ 原 bindName → 原函数与对象 → 实例拥有的登记记录
         │
         └─ 跨站独立窗口
              ├─ 入口前准备的实例配置、用户快照、控制器表
              ├─ 本地计算与本地事件中心
              └─ MessagePort → 宿主允许的操作 → 结果或事件
```

### 2.1 可信同源能先解决什么

同源直连能在当前调用栈访问宿主，保留宿主对象、函数创建环境、同步异常和既有 Promise 身份。代价是双方可以直接引用对方。同源执行不能作为不可信代码的权限边界。参见[同源策略](https://developer.mozilla.org/en-US/docs/Web/Security/Same-origin_policy)。

本轮原型给登录和用户变化回调记录实例归属，并在文档退出时从原数组精确移除。方法的返回值直接交还调用方，不额外包 async。直接组与按实例清理组在本轮的同源时序断言中一致。回调包装仍可能影响栈和外部可见的函数身份。生产接入时，能修改登记端的地方优先在登记项旁记录归属，保留原业务函数。

原型对每个 addAuth 申请跟踪实际登记项。生产中宜在创建该项的瞬间赋予唯一身份，避免依靠队尾推断。关闭文档只解除相应等待，不在仍有调用方时清空整个展品队列。保活不等于退出，存活的 Promise 仍必须遵循原有结算约定。

### 2.2 跨站先完成初始化，再启动项目

1. 宿主创建插件实例和文档代，记录预期窗口、来源、授权范围和资源入口。
2. 子窗口发送握手。宿主同时检查 origin、source、当前实例和文档代。发送时指定精确 targetOrigin，传递单独的 MessagePort。
3. 子窗口先安装本地读取所需的信息，建立 `window.microApp.getData().freelogApp`。再调用原 initFreelogApp，启动原 Vite 入口和懒加载路由。
4. 方法调用走本地实现或已登记的消息操作。实例身份由宿主通道绑定，应用参数不负责声明自己是谁。
5. 退出时停止接收旧代结果，注销待处理命令和订阅，回收对象表、端口和窗口。真实系统还要覆盖异常断开、超时、预加载失败和页面缓存恢复。

实验控制启动时点，复用原 SDK 初始化片段。它只模拟了 microApp.getData 的必要入口和控制器事件路径。实际 SDK 还会安装依赖 rawWindow 的 FreelogLibrary，完整 widgetApi、路由和库加载仍要分别处理。没有证明原站任意脚本的启动顺序、首屏时间和所有开发者项目都完全不变。

### 2.3 为什么不能让跨站同步读等一下再返回

[Window.postMessage](https://html.spec.whatwg.org/multipage/web-messaging.html#posting-messages) 在发送侧完成序列化，接收侧通过消息任务运行。[MessagePort](https://html.spec.whatwg.org/multipage/web-messaging.html#message-ports) 提供独立通道，仍要经过任务队列。MessageChannel 解决会话分离与路由，无法把另一个窗口的执行变成当前调用栈的一部分。

[Atomics.wait](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Atomics/wait) 不能阻塞浏览器 Window 主线程。即使强行阻塞当前页面，消息分发、重入和同一事件循环中的处理仍会受到影响。这里不引入跨源隔离，也不改写 Promise、定时器或事件循环。

## 3. 同步 API 要按“值什么时候确定”分类

| 类型 | 例子 | 可行方案 | 无法保证的部分 |
| --- | --- | --- | --- |
| 实例创建时确定 | getSelfNid、getSelfWidgetRenderName、getTopExhibitId | 宿主下发该实例自己的配置，应用内复用读取函数 | 配置替换时需要失效策略 |
| 纯本地计算 | getStaticPath | 保留现有补斜杠和入口拼接规则 | 地址可用性、授权请求仍需另验 |
| 同一版本反复读取 | getCurrentUser、nodeInfo | 版本未变复用引用，真实替换再换对象 | 宿主或其他插件不一定看到本地写入 |
| 即时查看外部状态 | isUserChange、getCurrentUrl | 消息刷新可得到最终值 | 无法保证每一次调用都读到宿主这一刻的值 |
| 同栈副作用 | setViewport、reload、部分 router 操作 | 可信同源直连，或明确定义异步命令 | 返回 void 并不表示马上改成异步就兼容 |

以 `isUserChange` 为例。现有 `structure/user.ts` 直接拿 Cookie 的 uid 与宿主缓存账号比较。实验先把两者设为 7，再让宿主模拟外部账号变为 42，并修改地址，刻意暂不通知子窗口。直连立即读到变化，跨站快照在下一次同步前读到 false。刷新后两者都读到 true。

这是**缺少新信息**造成的差异。无论本地代理多快，只要新值还没有送到，它就无法区分“没有发生变化”和“变化已经发生但消息还在路上”。如果业务依赖这一刻的真实结果，就保留直连或让该逻辑完整地在拥有数据的一端执行。

## 4. Promise 只负责交付结果，无法保证原来的微任务位置

### 4.1 明确消息能传什么

[结构化序列化算法](https://html.spec.whatwg.org/multipage/structured-data.html#structuredserializeinternal)决定哪些值可以传给目标环境。函数、原生 Promise、Proxy 和 DOM 节点不能按普通数据直接发送。请求端保留本地 Promise 和回调，消息只携带请求信息。

```text
应用窗口                                 宿主窗口
创建 requestId 与本地 Promise
保存 resolve / reject
发出 op、参数、文档代、requestId ─────────→ 校验通道与允许的操作
                                          调用已绑定实例名的 API
                                          拆出允许传递的字段
收到结果 ←────────────────────────────── 返回数据或错误描述
校验当前代，删除等待项，再 resolve / reject
```

当接口允许返回完整 Axios 结果时，不能默认只传 data。`packages/freelog-runtime-api/src/services/handler.ts` 会处理 onUploadProgress、onDownloadProgress、responseType 和 timeout，成功时返回响应对象，错误路径包成 `{ error }`。实验替身生成一个带函数配置和 DOM 引用的响应。分类桥接保留 data 和 status，丢失了 request 与配置函数。对使用这些字段的开发者，这就是不兼容。

同理，传回错误名、消息和业务字段可以重建本地错误。原始错误身份、创建 Realm、原始调用栈和任意自定义字段不能由名字保证。同步抛错也不能在不知情的情况下改成 Promise 拒绝。

### 4.2 快速完成是更严格的对照

宿主调用若立即完成，直连方可以马上将 then 放入相应的微任务队列。跨站必须先由宿主收消息，再返回，当前调用栈排入的微任务可能已经全部执行。本轮同样拿到 fast，直连先处理 then，跨站先处理独立的 micro。两个结果都合法，顺序不同。

因此不要把所有桥接方法声明成 async，也不要给所有回调统一套 queueMicrotask。既有异步接口可以按契约保留成功、失败、取消和同一请求内的事件顺序。如果依赖与应用其他微任务的相对位置，仍需直连。

### 4.3 then 是通用 Proxy 的陷阱

```js
const remote = new Proxy({}, {
  get(_, key) {
    return (...args) => send(key, args)
  }
})
await remote
```

Promise 解析对象会先读 then。如果 get 为任意属性生成函数，正常对象就变成了 thenable，解析器会用 resolve、reject 调用它，甚至可能永久等待。详见 [ECMAScript Promise Resolve Functions](https://tc39.es/ecma262/multipage/control-abstraction-objects.html#sec-promise-resolve-functions)。实验构造一个受控反例，最终等到字符串 absorbed，原对象丢失。

解决方式是按已知接口生成对象。不存在的属性遵循原行为，不为 then、Symbol 或任意拼写生成远程调用。原生就具备 then 的真实类型应按它自己的契约处理。

## 5. 登录回调与数据订阅不是同一种机制

### 5.1 以登录成功为例推导通知顺序

`packages/pc-ui/src/App.tsx` 约 294–317 行和 `packages/mobile-ui/src/App.tsx` 约 331–356 行的 loginFinished 在忽略空白后逻辑一致。

1. 先取出这次待处理的 callLogin 回调。后续回调中再发起的请求不应被这一轮取走。
2. 成功时先 setUserInfo。若缺少 onLogin 与待处理调用回调，会走 reload 分支。
3. 执行登录成功订阅，清理签约相关状态。取消路径走对应的错误订阅。
4. 最后交付本次完成的状态码。

假设 onLogin 里排了一个微任务。如果宿主分别给三个回调发送三条消息，第一条结束后微任务就有机会运行。把一次完成的用户版本与回调序列放到同一条消息，在接收端先替换用户、再顺序调用本地函数，这组顺序可以恢复。

```text
同源直连     登录订阅 → 完成甲 → 完成乙 → 微任务
逐条通知     登录订阅 → 微任务 → 完成甲 → 完成乙
同批派发     登录订阅 → 完成甲 → 完成乙 → 微任务
```

这套做法只恢复同一窗口、同一轮里已经确定的顺序。子回调同步抛错、同步返回值被宿主读取、回调重入宿主、两窗口之间有交错操作时，不能宣称同栈等价。宿主需要同步利用回调结果的路径应保留原调用。

### 5.2 各种订阅的生命周期

| 入口 | 当前规则 | 运行时内部如何登记 |
| --- | --- | --- |
| callLogin、callRegister | 未登录才发起，完成消费本次回调 | 每次有效调用独立编号，调用前移除一次性项 |
| onLogin | 成功与失败分开存数组，当前实现不在每次成功后自动清空 | 按登记顺序保存，不强制去重，跟随文档释放 |
| onUserChange | 页面可见且 uid 与缓存不同才触发。等待登录时优先检查登录。正常分发后清空数组 | 同一函数登记两次可能调用两次。不新增公开取消函数 |
| 控制器 addDataListener | 有缓存且满足条件时先同步 autoTrigger，随后 Set.add | 保持原函数身份，重复登记的自动触发与后续推送分开判断 |
| 控制器 removeDataListener | 使用同一函数进行删除 | 本地使用原函数，跨站表按实例、控制器、事件和函数登记 |

`onUserChange` 与登录完成由两条入口触发。只监听 onUserChange，又在 callLogin 时省略回调，不能直接推断收到本次成功通知。实验看到的是登录完成函数选择 reload。此处没有变更产品契约或给回调另行补发。

### 5.3 用户点击与开窗

消息不会重新制造瞬时用户激活。也不能简单认定只要经过 postMessage 就一定失去激活。要在真正执行 window.open 的窗口核对 isActive、用户手势是否已消费和浏览器策略。参见 [HTML 用户激活规则](https://html.spec.whatwg.org/multipage/interaction.html#tracking-user-activation)。

本轮让两套 Select 的点击监听发起登录，只在本地测试空白窗口。完整 Chromium 和精简 Shell 在第一次激活被消耗后的结果不同。不能据此更改正式统一登录的开窗、微信回跳或失败回退策略。

## 6. 对象身份能恢复到哪一层

### 6.1 分清三种相等

- **同一条消息内部**，结构化克隆可以保留共享引用与循环结构。例如 a.owner 和 a.also 指向同一对象。
- **相邻两条消息之间**，再次克隆会得到新对象。之前用 owner 做键的 Map 会查不到它。需要在接收端按稳定编号复用对象。
- **发起端与接收端之间**，本地代理无法与发送端原始对象变成同一对象。同步写入、私有字段校验、原生内部槽和创建窗口的构造器都需要另行考虑。

实验的对象表只支持已知的两个数据对象。宿主按文档代分配编号，WeakMap 负责从对象查编号，反向 Map 保存仍有效的句柄。子窗口用编号查 `Proxy.revocable`，先创建对象再连边，循环引用也能处理。再次收到同编号时更新字段，维持引用稳定。

```text
宿主的 owner → 编号 1/2 ──消息──→ 本地代理 P
再次获取 owner → 同一编号 ───────→ 仍是 P
本地写 P.name → 只改本地对象
下一次拉取 → 宿主值覆盖本地字段
释放 → 本地 revoke，宿主删表，新对象分配新编号
```

单独用 WeakMap 不足以回收反向 Map 的强引用。编号也不能单独承担授权。需要把查找限制在对应的实例通道和文档代中，退出时确定性清理。对普通数据，优先直接复制。明确要求引用稳定且生命周期清晰的控制器，才值得建立对象表。

### 6.2 挂载控制器必须保留两个方向

`structure/widget.ts` 约 292–341 行创建控制器。`micro-app2/src/interact/index.ts` 约 121–185 行使用不同事件名称区分方向。

```text
父控制器 setData ─────────→ 子端 getData 与数据监听
父控制器 getData、监听 ←── 子端 dispatch
```

因此父控制器 setData 后立即 getData，读到的可能仍是子端上次发来的值。本轮容器留在项目文档，跨站只传槽位编号。控制器按名称在当前文档内复用，本地使用原 EventCenter 处理同步缓存、合并更新和按引用取消。真实系统还要给同名重建的控制器增加代号，并在释放后阻止旧对象操作新插件。

该实验模拟了挂载返回的控制器，没有创建真实的下一层业务插件。即使接口返回值相同，远端数据未到时的 getData、应用依赖事件监听的同步返回值，以及 CSS、焦点和坐标处理仍需分别验证。

## 7. 对运行时的建议

1. **优先处理同源的所有权。** 把文档代接到创建、刷新与永久卸载入口。对登录、用户变化、数据监听、同展品等待记录按实例精确退出，保留保活和多订阅者行为。
2. **把跨站能力限制在明确的接口契约内。** 对静态读取、本地可计算值、允许延迟的通知与可复制的异步结果分开实现。控制器与 SDK 逐个适配。不要把整个对象递归变成远程 Proxy。
3. **在挂载前选运行路径。** 路径选择依据包括信任边界、同步依赖、对象身份和已验证能力。不明来源的应用不能因兼容问题自动降级到可读取宿主的同源环境。不能在发生副作用后透明重跑。
4. **上线前验证真实业务。** 重点覆盖不同账号、退出与登录并发、私密节点、用户站回跳、签约返回、文件进度、插件嵌套和开发者已有调用。遇到必须同步读取实时宿主状态、要求原始对象或回调同栈重入的接口，明确记录兼容缺口。

继续阅读[212 条观测记录与复现](03-realm-bridge.validation.md)和[逐类成员清单](03-realm-bridge.inventory.md)。
