# 20 Navigation API 能把浏览器的下一步留给插件吗

[浏览器原理](../foundations/deep/native-navigation.md) · [MicroApp](../microapp/20-native-navigation.md) · [qiankun 3](../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3) · [逐项实验与复跑](21-native-navigation-lab.md)

在小说首页，读者已经打开过作品 77，又退回了首页。此时音乐插件里的一个链接要打开自己的详情 59。读者有两种期望。

1. 点插件里的返回，回到音乐列表。
2. 点浏览器的前进，仍能打开小说作品 77。

前一轮做的局部 History 已经能解决部分路由器调用。这一轮把入口换成真正的链接、表单、刷新按钮与后退。**只要插件在浏览器里提交了一次新的 push，哪怕顶层地址和历史长度都没有变化，作品 77 就可能已经丢了。** 所以先找出这次提交发生在哪里。

## 1. 从一次失败倒推最小设计

用 S 表示书架，H 表示主题首页，D 表示作品 77。中括号圈出当前项。下图每行从相同初态独立执行。

```text
初态                           公开   S [H] D    插件   [/]
普通链接，浏览器加载详情         公开   S  H [H]   插件   新文档 /detail?id=59
拦截链接，handler 只记录地址     公开   S  H [H]   插件   原文档 /detail?id=59
取消链接，不再做任何事           公开   S [H] D    插件   [/]，操作丢了
取消链接，走原路由器与局部栈      公开   S [H] D    插件   / [/detail?id=59]
```

两个 H 是调试协议按顶层 URL 展示的结果。当前子文档的历史状态不同。不能据此断言主题自己执行了两次 push。第三行的实验 handler 只记录地址，组件依然停在列表。即使补齐渲染，D 也已消失。

这里有三种独立的决策权。

| 决策 | 浏览器提供什么 | 运行时还要做什么 |
| --- | --- | --- |
| 这是谁的操作 | 某个真实 Window 上的 navigate，部分操作带 sourceElement | 区分主题、插件 A、插件 B 和外部页面。判断实际目标窗口 |
| 能不能阻止本次写入 | 对可取消事件，在派发期内 preventDefault | 在异步守卫之前决定是否放弃原始导航 |
| 改由谁完成操作 | intercept 可将符合条件的导航转成同文档处理 | 需要纯局部栈时另有一条能完成意图、执行守卫和绘制视图的路径 |

沿着 [HTML 的事件初始化](https://html.spec.whatwg.org/multipage/nav-history-apis.html#inner-navigate-event-firing-algorithm)和[提交步骤](https://html.spec.whatwg.org/multipage/nav-history-apis.html#commit-a-navigate-event)看，canIntercept 与 cancelable 是两个开关。一个同源 push 完全可能两者都真。跨端口链接本轮能取消但不能 intercept。子框架同文档遍历恰好相反。**intercept 不会把原 push 改成插件的私有操作。** 在普通 handler 里抛错已经晚了。提交前的 precommitHandler 可在支持它的实现中拒绝，但允许提交依然要遵守浏览器历史规则。

## 2. 先问链接落在哪里，再问脚本用了哪个沙盒

| 路径 | 代码读到的环境 | 普通链接和表单的默认目标 | 对路由隔离的影响 |
| --- | --- | --- | --- |
| MicroApp with 经典入口 | 代理提供插件的 history、location | 常见容器在宿主文档 | 应用执行路由方法与点击锚点是两条调用链 |
| MicroApp iframe 经典入口 | 独立脚本窗口叠加代理路由 | 可见元素经框架挂到宿主树。表面的 ownerDocument 可能仍指向子文档 | 只订阅子窗口，真实点击可以完全漏过。放回真实子文档的对照链接由子窗口接收 |
| MicroApp iframe 外部原生模块 | 有些全局引用直接走子窗口，History 仍有框架补丁 | 可见元素仍可能属于宿主 | 同一插件的 location.reload() 和 history.go(0) 本轮分别到子窗口和宿主 |
| qiankun 3 默认沙盒 | Compartment 与 Membrane 控制 JS 侧取值。实测 navigation 对象与宿主相同 | 应用节点在宿主文档 | 只注入局部 history、location 后，裸 navigation 和原生 DOM 仍有公共写入路径 |
| qiankun 3 再替换 navigation | 通过注入位置取到的脚本调用可以打到替身 | 普通锚点照样由宿主执行 | single-spa 的应用调度不能覆盖所有浏览器默认动作 |
| 本轮原型，独立子文档 | 在入口前安装本 Realm 的 History 适配，保留原生 ESM 和真实 Location | 默认 self 操作通常在子窗口。_top、命名目标须另判 | 文档有明确实例归属，公共历史仍受子文档提交影响 |

**MicroApp 的关键差异在树。** 顺序阅读[容器挂载](../../packages/micro-app2/src/create_app.ts#L299-L311)、[with 创建元素](../../packages/micro-app2/src/sandbox/with/document.ts#L72-L96)、[iframe 创建元素](../../packages/micro-app2/src/sandbox/iframe/document.ts#L85-L102)、[元素访问器](../../packages/micro-app2/src/sandbox/iframe/element.ts#L153-L191)。将脚本看到的 ownerDocument、补丁前保存的原生 getter 结果和实际收到 navigate 的窗口并排看。再跟踪[路由 Location](../../packages/micro-app2/src/sandbox/router/location.ts#L62-L81)与[子窗口 History](../../packages/micro-app2/src/sandbox/iframe/router.ts#L19-L46)。这就能解释为什么切成 iframe 配置仍有两种刷新目标。

**qiankun 的关键差异在调用时机。** 从 [Membrane 属性访问](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L215-L240)追到[动态节点补丁](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L205-L220)。再读 [single-spa 导航事件](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/navigation/navigation-events.ts#L91-L105)和[应用重排](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/navigation/reroute.ts#L129-L158)。浏览器已写入再通知应用切换时，即使取消切换且地址恢复为 H，前进分支也不会凭空恢复。普通文档跳转甚至可能先卸掉当前页面。还有一个易漏的清理点，[Window 事件补丁](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L75-L105)与 navigation 对象上的监听属于不同目标。

两个框架都可以在**运行时拥有的容器**上记录来源。比如用 WeakMap 关联根节点与实例，浮层另登记，销毁解除监听。不能通过最后聚焦的插件、最后执行的脚本或 URL 前缀猜测归属。试想 A、B 和主题同时调用 document.location.assign('/detail')，收到的事件都没有来源元素，目标也相同。单凭这个事件无法恢复发起者。独立子文档使默认 self 导航多出了一条可靠线索，但子文档里的 _top 仍会改变目标。

## 3. 能落地的最小方案

### 3.1 先规定谁有权写公开历史

主题负责可分享地址、深链、刷新、统一登录和回跳。插件的已知内部路由由实例自己的路由器处理。未知跨文档操作在装载前就要选定策略，允许正常离开、提供明确的独立打开入口，或拒绝该能力。若产品要求绝不改变公共历史，就不能给一个无法识别行为的插件承诺完整原生导航。

```mermaid
flowchart TD
  A[发起操作] --> B{路由器已接管}
  B -->|是| C[走原守卫与实例 History]
  B -->|否| D{真实目标收到 navigate}
  D -->|否| E[依赖既有容器能力或浏览器策略]
  D -->|是| F{实例明确且已知内部路由}
  F -->|否| G[走事先确定的文档和外部导航策略]
  F -->|是| H{可在派发期取消}
  H -->|否| I[不要再发一次局部跳转]
  H -->|是| J[取消原导航并提交一份意图]
  J --> K{原路由守卫}
  K -->|拒绝| L[保留原地址和视图]
  K -->|通过| C
  C --> M[检查局部栈 视图 主题前进记录]
```

### 3.2 链接适配只能缩小到可证明的集合

下面是设计草图。完整实验代码在 `boot.js` 和 `panel.mjs`。草图比探针更保守，只展示单一文档内已归属的普通链接。实例关闭信号、路由映射、镜像重入标记都由运行时提供。

```js
function listenForLinks(instance) {
  const nav = instance.window.navigation
  if (!nav) return false

  nav.addEventListener('navigate', event => {
    if (instance.writingMirror || event.defaultPrevented || !event.cancelable) return
    if (!['push', 'replace'].includes(event.navigationType)) return
    const node = event.sourceElement
    if (!node || !instance.ownsSelfLink(node)) return
    if (event.downloadRequest != null || event.hashChange) return

    const url = new URL(event.destination.url)
    const route = instance.matchInternalRoute(url)
    if (!route || !instance.router) return
    const op = event.navigationType
    const epoch = instance.epoch
    event.preventDefault()
    if (!event.defaultPrevented) return

    queueMicrotask(async () => {
      if (epoch !== instance.epoch || instance.closed) return
      try {
        const result = await instance.router[op](route)
        if (epoch === instance.epoch && !instance.closed) instance.reconcile(result)
      } catch (error) {
        if (epoch === instance.epoch && !instance.closed) instance.report(error)
      }
    })
  }, { signal: instance.lifetime.signal })
  return true
}
```

- ownsSelfLink 要检查真正的元素类型、所属文档、目标窗口、base target、显式 target 和业务保留入口。matchInternalRoute 要核对源、路由基址和已注册的视图。匹配兜底 404 不能证明路由有效。这里的 return 会放行浏览器，严格隔离还需要在装载时排除未覆盖的路径。
- 取消必须发生在派发期。原始事件的 signal 可以随取消而中止，不能把它当作替代导航的生命周期。新的操作要跟随实例销毁和路由器自身的并发规则，避免两次点击让旧结果覆盖新画面。
- 延后调用避免在同一次派发内递归进入路由适配。这引入了可观察的调度差异。即使不用改开发者的源文件，也不能宣称所有原始监听器、Promise 结果和默认动作保持不变。
- 路由器可能写入一次以上的状态。让它负责生成 key、position、滚动信息及守卫处理。局部 History 记录实例条目，用预先保存的原生 replaceState 镜像当前子文档地址，镜像期间禁止把自己的写入再次识别成新意图。镜像本身仍可能被别的监听器看到，浏览器 Navigation 的 entries 也不会变成局部数组。

### 3.3 没拿到路由器，能不能直接模拟一次后退事件

把下面两行放在取消后的分支里。表面看五个项目的正常切换都能成功。

```js
localHistory.pushState(null, '', '/detail?id=59')
window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
```

让守卫拒绝，观察应用到底在拒绝哪件事。设起点为 A，目标为 B。

| 路由器 | 正常请求路由器进入 B 后拒绝 | 先写 B 再合成 POP，守卫拒绝 |
| --- | --- | --- |
| 小说的 history 4 | 原位置 A，收到 PUSH | 收到 POP。画面 A，地址 B，游标仍在 B |
| 播客的 Vue Router 3 | 仍只有 A | 返回 A，栈变成 A、B、A |
| 音乐、Markdown、分享的 Vue Router 4 | 仍只有 A | 游标回到 A，前进方向残留被拒的 B |

写入后再通知，路由器只能按「浏览器已经动了」做补偿。它没有收到正常 PUSH 时的调用参数，也未必知道这次跨了几步。合成事件还有 isTrusted 差异。下一次前进才暴露的错误尤其容易漏测。

**实际能否免改开发者代码取决于装载条件。** 已有 RouterLink、自有点击处理或已暴露的实例可以复用。某些 Vue 包能从根节点找到内部实例，本轮 Markdown 旧包就这样取到路由器。私有字段不构成跨版本接口，闭包里的 React history 也没有浏览器统一的枚举方法。实验入口显式返回路由器，证明可用条件，不能据此推断任意压缩包都具备这个条件。

## 4. 表单、刷新、跨文档要单独设计

| 操作 | 实验里能做的事 | 不能同时保留的性质 |
| --- | --- | --- |
| 既有 SPA 的同源 GET 搜索 | 用浏览器生成的完整目标调用已知路由，保留重复字段和提交按钮 | 路由器可重新序列化查询串。需要服务端返回文档的搜索不能直接吞掉 |
| 已知静态文档链接 | 取消后以 location.replace 导航到子文档，本轮保留 D | 当前 JS 堆与局部栈消失，替换也改变了后退目标。原链接的下载、引用来源、辅助点击等行为须另审 |
| 原生 POST | 放行浏览器按提交规则发送，或在双方约定下交给专门接收文档 | 放行可能丢 D。更换 target 改变响应展示位置，直接 submit() 还可能绕过监听 |
| 插件刷新 | 允许真实重载，或用容器生命周期销毁重建 | 真重载会丢内存。重挂载需补齐原始数据、实例与资源清理。取消刷新只保住旧画面 |
| 顶层刷新和离站 | 交给主题和浏览器处理 | 子框架无法替宿主保证原 JS 闭包、登录回调、未提交表单都活着 |

特别留意三个细节。

1. **判定方法。** 浏览器会考虑 submitter 的 formmethod、formaction、formtarget 和编码。按钮能在默认 GET 上指定 POST，反过来也能。本轮用 `!event.formData` 猜 GET 的实验把一次 POST 发成了 GET。正确的起点是[表单提交算法](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#form-submission-algorithm)，再比对实际服务端。无法确定就不重建请求，尤其不能代替签约、购买、登录自动重试。
2. **重建。** 对明确要求恢复的插件，把可序列化的路由摘要放在实例外，按节点、插件实例、版本和用户会话区分。新窗口先装补丁，重新确认授权，再恢复可达的路线。异步任务带代次，旧实例的完成回调不能更新新视图。账户切换时失效。这里是落地设计，本轮未接入线上登录。
3. **离开当前文档。** 若产品只要求阅读静态详情，可由宿主开一个全新的子框架加载首文档，保留旧实例供返回，或销毁后按摘要恢复。要分别测试初始空页、重定向、后续链接、聚焦、嵌套历史与资源成本。本轮只测了新命名目标接收表单和原框架 replace，尚未证明整套多文档栈能透明工作。跨源响应不可用同源脚本读取，不能假设运行时能替下个文档继续安装补丁。

## 5. 系统返回到底归谁

先对比两种产品需求。第一种只要求插件内的返回能回列表。第二种要求用户每次划屏或按系统后退都优先退插件。后者必须在浏览器决定遍历时拿到取消权。

```text
主题 S [H] D     插件 L P1 [P2]
第一次返回        主题有权取消并选择取消，插件 P2 → P1
第二次返回        主题仍想取消，但事件已经不可取消
结果 [S] H D     插件 L [P1] P2
```

这是 smart-two 的实测。smart-back-guard 更苛刻，第一次已经取消主题返回，插件守卫却拒绝。第二次主题仍可能离开。子框架先前已污染历史时情况又不同，浏览器可能只遍历子文档，宿主压根没有收到事件。参见[历史操作激活](https://html.spec.whatwg.org/multipage/interaction.html#history-action-activation)和[遍历事件可取消条件](https://html.spec.whatwg.org/multipage/nav-history-apis.html#inner-navigate-event-firing-algorithm)。

由此得到三个可实施的产品选项。

| 选项 | 代价 | 对 Freelog 的建议 |
| --- | --- | --- |
| 浏览器管主题，插件有自己的前进后退 | 浏览器后退可以直接离开插件所在页 | 默认。宿主可以在面板外围提供返回，避免要求每个插件加按钮 |
| 顶层在可取消时优先退当前面板 | 需要知道方向、激活面板、局部栈和未完成守卫。连续输入可能降级 | 仅作为增强。无法确认或不可取消时不再同时驱动插件 |
| 每打开一层面板就写一个公用条目 | 破坏零污染要求，原前进分支可能被截断 | 只有产品明确把面板当作可分享的主题页面时再考虑 |

如果浏览器已经返回，再 push 一条相同 URL 拦住用户，恰好又会丢失原前进分支。把焦点放进 iframe 也不会强制浏览器优先遍历插件。移动端侧滑、中途取消和微信容器关闭留给[实机验收表](21-native-navigation-lab.md)单列验证。

## 6. 最后检查 JavaScript 语义

假设一个插件把加载指示器挂在原生 Promise 上。

```js
const pending = navigation.navigate('/detail?id=59')
const result = await Promise.allSettled([pending.committed, pending.finished])
console.log(result.map(item => item.status))
```

safe-nav-push 的画面确实进入了详情，两个 Promise 却都以 AbortError 拒绝。调用者完全有理由显示「打开失败」。若保持原生 push 提交，D 丢失。若取消再自己画详情，原 Promise 语义发生变化。把 navigation 也替换成代理，则需要额外模拟对象身份、事件顺序、历史条目、信号与跨窗口引用，旧引用仍然可能直达原对象。

这提供了一个可复现的反例，足够排除「任意插件、零修改、零公共历史、完整原生可观察行为」四项同时成立。保留原生模块求值、async/await 与 Promise 调度机制是可行的目标。把原本应加载新文档的动作变成局部 SPA 转场，本身就改变了文档生命周期。

### 提交前改成 replace，能否保住原生 Promise

还有一条比「取消再发起」更接近原生调用的路径。在支持它的浏览器上，[NavigationPrecommitController.redirect](https://html.spec.whatwg.org/multipage/nav-history-apis.html#dom-navigationprecommitcontroller-redirect) 可以在提交前更改目标与历史行为。本轮再做了[22 组补充实验](21-native-navigation-lab.md)。下面是核心调用，省略了来源筛选和异常处理。

```js
event.intercept({
  async precommitHandler(controller) {
    await adapter.enterWithoutMirroring(target)
    controller.redirect(event.destination.url, { history: 'replace' })
  }
})
```

这里的 adapter 是运行时要实现的适配器。若只有 redirect 那一行，Chrome 159 会保留 D，两个原生 Promise 都成功，但 Vue 和 React 画面仍然停在首页。为什么？浏览器提交只改变了文档自己的地址，应用路由器还没有选择新视图。

把这件事分三步做。先让原路由器运行守卫并写局部栈，过程中暂缓本次操作向浏览器镜像地址。守卫拒绝时让提交前回调失败。通过时用 redirect 把浏览器即将提交的 push 改成 replace，最后由浏览器完成本次导航。若没有暂缓镜像，路由器内部一次真实的 replaceState 就可能打断仍在执行的导航。原来的两个 Promise 在 unsuppressed 里又变回 AbortError。

| 阶段 | Chrome 159 的 sync-widget | 谁能看到差别 |
| --- | --- | --- |
| 进入 navigate | push，插件地址 / | 已经装好的导航监听器 |
| 原路由完成，尚未调用 redirect | DOM、路由器和局部栈已是 /detail?id=59，真实 location 仍为 / | 同一任务链中读地址的第三方代码。这里是 DOM 读数，不能推断屏幕一定闪烁 |
| 提交 | currententrychange 报告 replace，当前浏览器条目总数未增加 | 依赖原生条目数量、变化类型和 canGoBack 的代码 |
| 完成 | committed、finished 都成功。局部返回与前进可用，公开 D 保留 | 只等待 Promise 和查看最终画面的调用者 |

若反过来等浏览器提交后才运行路由器，拒绝守卫就来不及阻止已经发生的地址变化。两个独立状态机没有共同的原子提交点。原型还特意限制为单个在途导航，不能把整个窗口上的暂停布尔值照搬成并发生产方案。快速连点、守卫内部重定向、取消后新路由、销毁和另一处 History 写入都需要逐次关联。若路由器不能把校验和实际提交拆开，无法保证所有观察者看到同一时刻的状态。

Edge 139 在同一代码上跳过 precommitHandler，直接按原来的 push 提交。只能在已验证支持这一选项的环境中启用它。在一次性独立测试页验证回调确实执行且 replace 生效，避免拿用户的真实前进分支做试探。还要限制为可取消、可接管、已知的同源 push 或 replace。[该接口的适用范围](https://developer.mozilla.org/en-US/docs/Web/API/NavigationPrecommitController/redirect)不允许把一次历史遍历改造成局部 push，前面连续返回的问题依然存在。

### 推荐的接入顺序

1. 按已有版本划分试验范围，优先使用真实子文档，入口之前安装局部 History。先验收主题刷新、公开前进和登录回跳不被插件接管。
2. 首批只开放原路由器已经能处理的动作。对已识别的 self 链接和 GET 搜索补充适配。没有路由器、没有对应视图或浏览器不具备所需能力时，提前降低支持承诺。
3. 将原生表单、跨文档、跨源、下载和指定窗口独立列为策略。运行时不要在主题层无条件取消所有 navigate。按权限决定是否允许离开，并在产品上清楚表示操作结果。
4. 增加多实例、卸载重建、守卫拒绝和设备返回的回归。对同源插件，修改 History 原型与安装监听适合协调可信代码，不能用作阻止恶意插件操作宿主的安全边界。

[去看 156 组主实验与 22 组补充实验](21-native-navigation-lab.md) · [回看模块环境](18-native-esm.md) · [对照目录](README.md)
