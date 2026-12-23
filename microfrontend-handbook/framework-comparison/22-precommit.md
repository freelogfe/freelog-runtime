# 22 浏览器与路由器怎样一起提交，谁能保证读数一致

[从零推导](../foundations/deep/precommit.md) · [MicroApp 源码与实验](../microapp/21-precommit.md) · [导航与提交原理](../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3) · [案例、数据与复核](23-precommit-lab.md)

上一轮已经可以在 Chrome 159 上保住作品 D，让子窗口地址进入 A，两个原生 Promise 也成功。还剩一处关键错位，组件先进入 A，地址却仍指向列表 L。今天把运行时接入点前移到路由器即将确认导航的时刻，测试能解决多少。

**在有合适暂停点的路由器上，可以消除本轮观察到的组件提前切换。要让任何同步 JS 观察者、路由库、DOM 和浏览器同时看到同一份新状态，仍然做不到。** 这是两个不同的验收标准。

## 1. 先确定谁发起了这次操作

以下三行到达同一个目标，维护时必须分开追踪。

```js
router.push('/detail?id=60')
navigation.navigate('/detail?id=60')
link.click()
```

- 第一行通常已经在路由器里。正常运行应用原有的守卫，最后写入插件局部 History 即可。不要在写入时再递归调用一次 router.push。本轮五个 local-direct 用例都走这条路径。
- 第二行由浏览器发起。调用者还持有原生 committed 和 finished。取消后另做一次路由，即使画面完全正确，也无法让这两份原 Promise 重新成功。
- 第三行要看默认行为是否已被框架取消、链接所属的真实文档以及目标窗口。这里只接管已识别的同文档业务意图。表单、下载、统一登录和跨文档操作沿用[上一课的独立策略](20-native-navigation.md)。

对第一行还要防止一种反向误用。浏览器的 pushState 有同步返回约定。把原生写入改成异步等待，依赖“调用下一行就能读到新地址”的代码立即失效。qiankun 分章的 push-attempt 正好展示这个问题。

## 2. 先用三个最小设计做出可被证伪的预测

L 代表列表，A 代表目标详情。每一格按「真实子窗口地址、路由器、DOM、局部栈当前位置」排列。以下是 Chrome 159 中 Markdown 的受控等待记录。

| 策略 | 暂停位置 | 暂停期间 | 这时又有人拒绝会怎样 |
| --- | --- | --- | --- |
| early，路由先完成 | 等完 router.push 再允许浏览器提交 | L、A、A、A | 原生导航中止，应用仍显示 A |
| after，浏览器先完成 | 先提交 replace，再在普通 handler 里调路由 | A、L、L、L | committed 已经成功，路由拒绝时只能处理失败或补偿 |
| gate，暂缓最终放行 | 守卫到达暂停点，浏览器仍在准备中 | L、L、L、L | 此时退出可以保留四份旧值。已运行守卫的副作用仍在 |

第三种方案保住了准备阶段。再把观察时间向后推到地址实际提交的瞬间，四个值变为 **A、L、L、L**。随后路由才开始向 A 收敛。最后的错位来自浏览器自己更新地址与应用获得执行机会之间的先后关系。

### 2.1 需要两条完成信号

```mermaid
sequenceDiagram
    participant N as 浏览器
    participant K as 运行时
    participant R as 插件路由器
    participant V as 组件
    N->>K: navigate
    K->>N: 登记提交前回调和 handler
    K->>R: 启动一次 push
    R->>R: 业务守卫与异步组件解析
    R-->>K: 已准备 暂停确认
    K->>N: redirect 改为 replace 并结束准备
    alt 另一个参与者拒绝或用户切换
       N-->>K: 中断
       K-->>R: 拒绝放行并结清等待
    else 浏览器提交
       N->>N: 更新真实地址
       N-->>K: currententrychange
       K-->>R: 允许继续
       R->>V: 发布路由 触发渲染
       R-->>K: 返回最终结果
       K-->>N: 普通 handler 完成或失败
    end
```

第一条信号是“所有已知检查到了可以等待的位置”。第二条信号才是“本次路由结果已知”。实验代码 `boot.js` 中，ready 用于第一条，release 通知是否放行，run 保存原调用最终的结果。把 run 直接作为第一条信号会形成循环等待。

下面的伪代码省略了实例管理和异常分类，便于对照实验。begin 必须同步创建可取消的操作句柄。它的 ready 在拒绝、中断时也要结束，done 需要提前观察拒绝。不能把普通路由器误认为原生提供了这两个方法。

```js
function coordinate(event, tx, adapter) {
  event.signal.addEventListener('abort', () => tx.stop(), { once: true })
  event.intercept({
    async precommitHandler(controller) {
      tx.operation = adapter.begin(tx)
      const ready = await tx.operation.ready
      if (!ready || !tx.isCurrent()) throw new DOMException('取消', 'AbortError')
      controller.redirect(tx.url, { history: 'replace', state: { id: tx.id } })
    },
    async handler() {
      const result = await tx.operation.done
      if (!result.ok || !tx.isCurrent()) throw new Error('路由未确认')
    }
  })
}

function onEntryChange(tx, nav) {
  if (!tx.isCurrent() || !tx.matches(nav.currentEntry)) return
  tx.operation.release()
}
```

这段代码还有两个外部前提。登记之前已核实接口支持、目标文档、导航类型和接管权限。当前项监听器必须早于提交安装。生产实现要检查实例、代次、原操作、最终目标以及条目身份。实验原型使用受控路径和当前操作，不能覆盖任意第三方重定向、同 URL 并发及跨实例复用。

### 2.2 路由库真正在哪里改变状态

**小说，React Router DOM 5.3.4 与 history 4.10.1。** [原项目](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/router/index.tsx) 使用 createBrowserHistory。[确认逻辑](https://github.com/remix-run/history/blob/v4.10.1/modules/createTransitionManager.js)中，字符串提示走 getUserConfirmation，其余普通结果按是否严格等于 false 判断。给 block 返回一个 Promise 不会自动变成一个可等待的异步守卫。重复注册还可能替换现有 prompt。

[浏览器历史实现](https://github.com/remix-run/history/blob/v4.10.1/modules/createBrowserHistory.js)在确认回调里先 pushState，再维护位置 key 和监听器。实验仅在测试构建的 history 4.10.1 副本中，把 PUSH 的确认回调交给运行时暂存。原有 block 先运行，拒绝直接传回，通过后才暂停。对照 novel-gate-unmodified 没有这个改写，history.push 同步执行完毕，暂停点已经错过。**开发者没有改仓库文件，但成功样例依赖版本特定的库适配。** 对任意成品包不能宣称自动获得了暂停点。

**播客，Vue Router 3.5.3。** 看[旧版守卫顺序](https://v3.router.vuejs.org/guide/advanced/navigation-guards.html)和[确认队列](https://github.com/vuejs/vue-router/blob/v3.5.3/src/history/base.js#L192-L246)。末尾的 beforeResolve 可以暂存 next。放行后 transitionTo 先 updateRoute，随后 [HTML5History 的完成回调](https://github.com/vuejs/vue-router/blob/v3.5.3/src/history/html5.js#L54-L81)写历史。路由已改时 Vue 的 DOM 更新仍可能在等待。还有一个特殊风险，拒绝分支执行 ensureURL(true)，真实地址若已经先到 A，就可能向局部历史再压一个 L。实测 podcast-after-deny 留下了 L、L。

**音乐、Markdown、分享，Vue Router 4。** 阅读[官方的 beforeResolve 语义](https://router.vuejs.org/guide/advanced/navigation-guards.html)和 [4.2.4 的 router.ts](https://github.com/vuejs/router/blob/v4.2.4/packages/router/src/router.ts)。本机 Markdown 的 dist/vue-router.mjs 第 3146–3147 行设置 pendingLocation，3311 行枚举 beforeResolve，3334–3355 行进入 finalizeNavigation、写 history、再更新 currentRoute。音乐 4.6.3 同一顺序在 1283、1368、1381–1388 行。放行 Promise 只使后续步骤可以继续运行。它没有让这些步骤在 resolve 的下一行之前全部执行。

路由器的成功结果也不能一概按 Promise 是否拒绝判断。Vue Router 4 能以正常完成的 Promise 返回[导航失败对象](https://router.vuejs.org/guide/advanced/navigation-failures.html)。Vue Router 3 某些拒绝走 catch。history 4 的 push 没有提供同类完成 Promise。适配器应当把这些结果与本次目标、路由器实际读数一起检查。

### 2.3 若在事件里直接放行，能消掉最后的间隙吗

让同一个 currententrychange 的第一个监听器先记录，再立即放行路由器，最后一个监听器复读。下表只展示最后一个监听器。Chrome 159 与 Chromium 145 的结果相同。

| 路由 | 地址 | 路由器 | DOM | 差异来自哪里 |
| --- | --- | --- | --- | --- |
| 小说，接了确认回调 | A | A | A | 同步回调继续，当前渲染配置同步发布 |
| 播客 | A | A | L | next 继续了路由，组件更新尚未完成 |
| 音乐、Markdown、分享 | A | L | L | 完成守卫 Promise 之后还需继续执行路由队列 |

每个样例的**第一个监听器**都看到了 A、L、L。换成微任务放行，最后一个监听器也都看到 A、L、L。两种放行方式在本次首个 rAF 采样里都已收敛。故意延迟到第二个 rAF 才放行，则前两次都能读到新地址、旧组件。不能由前两种成功样例推出弱网、Suspense、异步数据、异常渲染等情况下都不会出现空白。

## 3. 守卫、竞态和回滚要分阶段

| 故障注入 | 应做的事 | 本轮验证的边界 |
| --- | --- | --- |
| 业务守卫在暂停点前拒绝 | 结束 ready，阻止浏览器提交 | 五套路由保留原地址、原画面和局部栈 |
| 第二个 precommitHandler 晚拒绝 | 不提前发布，收到中断后释放等待 | gate-peer 保住旧值，early-peer 已经改变组件 |
| A 暂停期间发起 B | 令 A 失效，B 取得新的操作编号 | gate-race 只留下 L、B。early-race 残留 L、A、B |
| 运行时暂停点后又有一个守卫 | 不能把第一道通过当成全部完成 | widget-gate-late 已提交 A，后登记的守卫仍能把应用留在 L |
| 应用成功后 handler 抛错 | 保留已提交事实，分别处理展示失败和后续业务失败 | committed 成功，finished 拒绝，应用仍在 A |
| A 的失败补偿晚于 B | 核对当前条目 id、操作代次与原地址归属 | 无条件补偿把 B 的地址改回 L，按归属检查后跳过 |

### 3.1 旧操作回来时，只允许清理自己

每个实例单独维护操作序号。收到 B 时先撤销 A 的写入资格，再通知旧任务停止。中止回调本身也可能触发新的导航。对外调用返回后及每个 await 后都重新检查持有者。要让未决的 ready 和 release 都结清，分离浏览器取消信号与局部降级操作的生命周期。

更复杂的例子是 A 与 B 的目标 URL 完全相同。匹配字符串无法确定谁赢了。浏览器条目 key 用于表示位置，替换后不能仅靠位置判断仍是原条目。保存这次提交后得到的 [NavigationHistoryEntry.id](https://developer.mozilla.org/en-US/docs/Web/API/NavigationHistoryEntry/id)，再组合实例代次与操作号。实验的 stale 分支验证了不同 URL 的情况，同 URL 重入仍需独立验收。

### 3.2 补偿的权限比普通提交更窄

以下条件任一不成立时，不写回旧地址。

```js
function ownsFailedEntry(tx, app) {
  return app.current === tx &&
    app.epoch === tx.epoch &&
    app.navigation.currentEntry?.id === tx.committedId &&
    app.location.href === tx.finalURL &&
    app.routerPath() === tx.previousPath &&
    app.localPath() === tx.previousPath
}
```

这段检查适用于“浏览器提交了 A，但应用仍在 L”这一种故障。只有还拥有当前项，而且局部栈、状态和路由器确实都留在可恢复起点时，才考虑一次新的替换操作。若局部栈已多出一个 L，或组件已发布 A，要先分辨实际状态。补偿不能撤回已通知的监听器、已兑现的 Promise 或业务请求。

另一个维护陷阱是状态的存放位置。实验给 redirect 传了 commit60，真实 navigation.currentEntry.getState() 能读取这个字段。通过提前保存的原生 History.state getter 检查，提交后没有相同的键。插件自己的 History.state 中，小说持有 key 与 state，播客有 key，Vue Router 4 还有 position、back 等。三组数据用处不同，不能只检查一个对象就认定刷新恢复已解决。

## 4. 两个框架怎样接入

| 维度 | MicroApp | qiankun 3 | 独立子文档原型 |
| --- | --- | --- | --- |
| 主动导航由谁调用 | with 和 iframe 走框架微历史，具体代码还受加载路径影响 | 取决于沙盒取值、注入以及 single-spa 的历史补丁 | 先区分 router.push、默认动作和 navigation.navigate |
| 哪个窗口能控制这次提交 | 可见树与脚本窗口可能不同 | 通常为宿主真实窗口 | 默认 self 目标有独立子文档 |
| 框架守卫的确认能力 | 先写 current，before 回调返回值不构成否决 | before-routing-event 能取消应用切换，浏览器可能已写入 | 通过特定路由器的确认前暂停点争取时间 |
| 提交前最容易犯的错 | iframe 写微历史触发第二次原生 replaceState | 异步接管 pushState 改变同步返回后的 URL，single-spa 漏调度 | 先跑完整 push 会提前发布，等完整 push 又可能死锁 |
| 提交后最容易犯的错 | 同路径短路，地址变了但框架 current 仍旧 | 原生导航未更新 single-spa 内部旧地址，下一次取消可能回错 | 浏览器已更新，后置守卫、异步视图仍会失败 |
| 并发治理 | 区分实例、窗口和写入来源，避免重复写浏览器 | 同时核对应用调度与实际浏览器条目 | 操作编号、取消、最终归属检查和独立的完成信号 |
| 对主题的影响 | with 直接 replace 宿主会覆盖主题位置，即使 D 还在 | 共用文档直接写入也会改变主题 | 受控样例通过子窗口 replace 保住 H 及 D |

MicroApp 对照[同路径短路](../../packages/micro-app2/src/sandbox/router/history.ts#L69-L74)、[真实地址更新](../../packages/micro-app2/src/sandbox/router/location.ts#L346-L389)和[守卫执行顺序](../../packages/micro-app2/src/sandbox/router/api.ts#L188-L233)。qiankun 侧对照 [single-spa 同步比较 URL](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/navigation/navigation-events.ts#L91-L105)与[取消后的重新调度](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/navigation/reroute.ts#L129-L158)。两个框架的详细证据分别在 [MicroApp 分章](../microapp/21-precommit.md)和 [qiankun 分章](../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3)。

## 5. Freelog 的接入决定

1. **默认保留原有路由调用。** 主题拥有公开地址。插件已有 SPA 操作使用独立文档与局部历史，避免把每次同步 history 写入都改成异步导航。
2. **只给明确的浏览器入口增加协调。** 同源、可取消、可接管、目标属于插件、存在已知路由适配器且具备可验证的停止点，才尝试提交前放行。未验证的插件不能靠私有字段推断安全性。
3. **按实际能力降级。** 缺少提交前选项时，受控链接可以取消后交给局部路由。调用者依赖原生 Promise 的场景需要保留原行为或显式限制支持范围。不能同时许诺这些 Promise 成功和任意原生操作都留在局部。
4. **不改全局调度。** 维持原生 ESM、Promise、微任务与框架更新机制。版本适配会改变具体导航的可观察时序，必须明确记录。按版本给出支持清单，升级后重跑守卫、重入与渲染采样。
5. **按失败发生位置选恢复方式。** 提交前丢弃草稿，提交后区分导航失败与内容加载失败，过期操作只清理自身。统一登录、账户变化和购买回调不进入自动重试或导航补偿流程。

如果目标是让读者在正常路径看到连贯的画面，这个方向值得继续。如果条件是任意插件完全零适配、零历史污染、所有 JavaScript 观察点都原子一致，本轮多个互相独立的反例已经排除了这个保证。

[逐条复核 304 组实验](23-precommit-lab.md) · [返回对照目录](README.md)
