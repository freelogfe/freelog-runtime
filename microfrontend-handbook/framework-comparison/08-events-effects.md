# 08 事件与副作用对照 · 关闭插件后，谁还可以执行代码

[对照目录](README.md) · [上一篇 · DOM 实验](07-dom-css-lab.md) · [108 个事件实验](09-event-lab.md)

关闭阅读器，用户点了一下宿主菜单。旧阅读器的日志响了两次。另一个插件的日志没响，浏览器却还能列出它的三条监听。先把它们当成两个问题。

1. **这次派发经过了谁？** 同一点击既可能沿原生 DOM 路径走，也可能在一个 React 根内触发组件回调，甚至到达另一份业务直接注册的 document 监听。
2. **下一次还有谁能接收？** 退出动作可能只清空了视图。真实目标、框架登记表、观察器队列、浏览器定时器、宿主保存的函数与已排队的 Promise 不一定同时结束。

本章比较本地 MicroApp 的 with 和 iframe 两条路径，以及 qiankun 3.1.0 的标准沙盒。每项结果限定于[第 52 轮基线](09-event-lab.md)。阅读时把“组件退出”“应用普通卸载”“保活隐藏”“完整销毁”写在不同的行上。

| 我要先看哪一层 | 独立源码章节 |
| --- | --- |
| React 为什么能跨 Portal 触发父回调 | [React 18.3.1 的根、Portal 与原生 Effect](../foundations/deep/react-events.md) |
| Vue 只换函数，为什么第二次就能执行新逻辑 | [Vue 3.5.17 的 invoker、Teleport 和生命周期](../foundations/deep/vue-events.md) |
| MicroApp 把监听加到哪个窗口，何时重建 | [13 事件登记](../microapp/13-event-listeners.md) · [14 观察器与异步归属](../microapp/14-async-effects.md) |
| qiankun 装了哪些补丁，哪些回调能越过终止 | [F8 事件登记](../qiankun-v3/06-qiankun/08-effects-and-limits.md) · [D9 资源与异步执行](../qiankun-v3/04-techniques/09-effects.md) |

## 1. 先把组件库和沙盒放到同一张图里

```mermaid
flowchart TD
  X["用户点击目标"] --> D["真实 DOM 的捕获、目标和冒泡"]
  D --> R["React 根或 Portal 容器上的监听"]
  R --> F["沿 Fiber 读取业务回调"]
  D --> V["Vue 元素上的 invoker"]
  V --> P["读取最新的 value"]
  D --> H["业务直接订阅的 document 或 window"]
  H --> G["查看实际 EventTarget 和 callback"]
  F --> C["业务函数"]
  P --> C
  G --> C
  C --> A["异步任务与新的外部登记"]
  A --> E{"完成时原挂载是否仍有效？"}
  E -->|是| Y["提交给原目标"]
  E -->|否| N["丢弃迟到结果，释放持有资源"]
```

下半段的有效性检查是建议的应用协议，现有两套沙盒都不会自动给每一个 Promise 补这一步。

### 把物理路径控制住

在宿主 main 内放兄弟节点 #view 和 #layer，应用把 section 渲染进 #view。宿主在 main 监听捕获和冒泡，section 也在两个阶段写日志。先让 button 成为 section 的普通子节点，再只把它送到 #layer。三种沙盒都得到下列顺序。

| 路径 | 调用顺序 |
| --- | --- |
| React 和 Vue 的普通按钮 | 宿主捕获 → 父捕获 → 按钮 → 父冒泡 → 宿主冒泡 |
| React Portal | 宿主捕获 → 父捕获 → 按钮 → 父冒泡 → 宿主冒泡 |
| Vue Teleport | 宿主捕获 → 按钮 → 宿主冒泡 |
| Portal 中阻止传播 | 宿主捕获 → 父捕获 → 按钮 |
| Teleport 中阻止传播 | 宿主捕获 → 按钮 |

React 在[根和 Portal 接收者](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/events/DOMPluginEventSystem.js#L565-L617)收集事件，根据 Fiber 关系重建执行队列。Vue 把[原生包装函数](https://github.com/vuejs/core/blob/v3.5.17/packages/runtime-dom/src/modules/events.ts#L33-L64)放在元素上，原父元素不在新路径里。两个实验都保留宿主捕获。若主题在捕获阶段关闭“外部点击”的弹层，插件按钮再阻止冒泡已经来不及。解决方向是把弹层根纳入外部点击的判断。

**反过来做测试。** 保留按钮对象，卸载渲染树，确认节点已断开，再执行脚本点击。React 旧按钮不再进入业务回调，Vue 的旧按钮仍可进入最近的处理函数。先显式移除 Vue 的事件属性再卸载，回调也消失了。真实用户无法直接点到离线对象。这个测试专门针对宿主、第三方 SDK 或待决任务仍保存旧节点的情形。

## 2. 浏览器与框架各登记了什么

[DOM 标准的事件登记与移除](https://dom.spec.whatwg.org/#concept-event-listener)以真实 EventTarget 上的 type、callback、capture 区分登记。once、passive、signal 决定其他行为。用同一个回调时，两个 SDK 调用者并不会自动拥有两个独立的原生订阅。引擎还要处理两个额外问题。

- 如果用包装函数代替原回调，移除时要找回同一个包装函数。
- 如果浏览器由于 once 或 signal 先删了真实登记，沙盒的复挂清单必须知道这条登记已经结束。

| 机制 | MicroApp with | MicroApp iframe | qiankun 3 |
| --- | --- | --- | --- |
| 普通自定义 window 事件 | [宿主窗口，部分特殊事件另路](../../packages/micro-app2/src/sandbox/with/window.ts#L230-L275) | [按名单分到子窗口或宿主](../../packages/micro-app2/src/sandbox/iframe/window.ts#L219-L262) | [挂载期 window 包装转到宿主](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L72-L109) |
| 普通 document 事件 | [代理把普通函数交给宿主](../../packages/micro-app2/src/sandbox/with/document.ts#L98-L132) | [普通函数可能绑定子文档，真正目标仍是宿主](../../packages/micro-app2/src/sandbox/iframe/document.ts#L315-L349) | [未专门处理的 document 方法绑定真实文档](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L286-L336) |
| 可见元素上的原生订阅 | 取决于实际元素与函数引用 | 跨窗口可能改变 this、对象身份和销毁后可执行性 | 直接持有的元素不由 window 监听表统一管理 |
| 原生回调与记录 | type → Set，选项附在回调上 | 相似，还要看函数的绑定缓存 | type → 数组，记录原函数、实际注册函数和选项 |
| 普通退出后复挂 | UMD 路径可恢复记录 | UMD 路径可恢复记录 | 本次 window 插件释放后要求业务重订 |

实际目标直接影响普通严格函数的 `this`。在 iframe 的 doc52 实验，`this === 子 document` 而 `event.currentTarget === 宿主 document`。with 与 qiankun 的同一测试二者相等，都是真实宿主 document，却与应用手中的代理不同。要把值记在回调内部，原生 [currentTarget](https://developer.mozilla.org/en-US/docs/Web/API/Event/currentTarget) 在回调结束后会变化。

### 两个插件共用宿主给的函数

A 和 B 同时订阅一个真实窗口和同一种自定义事件。两者都收到同一份宿主函数 F。

```text
A 登记 F       浏览器保存 F
B 登记 F       同目标、同类型、同 callback、同 capture，真实登记仍为一份
B 移除 F       唯一的真实登记消失
A 继续运行     再次派发时没有可调用的登记
```

这个现象在原生无框架组也成立。with、iframe、qiankun 都能复现。若只在引擎登记表里增加两个计数，仍没解决“最后一个人是否离开”的问题。给每个实例创建独立转发函数后，A、B 各响应一次，关 B 后 A 仍响应，关 A 后清空。另一种设计是由宿主安装一个真实订阅并在内部维护订阅者集合。

如果**不写业务解绑**，MicroApp 两组 B 的自动清理也能把共享的监听一起移走。qiankun 的窗口组有同样现象，但 document 在 A、B 全部退出后仍调用一次宿主函数。这解释了为什么同一个 SDK 把 target 从 window 改到 document 就可能改变退出行为。

## 3. 四类反例把差异放大

| 受控输入 | 原生 | MicroApp 两条路径 | qiankun 本地版本 |
| --- | --- | --- | --- |
| once 只传 `{once:true}`，移除传 false，再触发 | 0 次 | 0 次 | 1 次 |
| signal 中止，再用同一函数和空对象订阅 | 1 次 | 1 次 | 0 次 |
| once 回调内立即重订自身，连续派发两次 | 2 次 | 2 次 | 1 次 |
| once 用严格普通函数，this 与 currentTarget | 相同 | 相同 | this 为 undefined |
| 冻结的函数作为普通监听 | 正常 | 登记阶段 TypeError | 正常 |
| 带 handleEvent 的对象作为 once 监听 | 正常 | 正常 | 派发阶段 TypeError |

**MicroApp** 会把登记选项写入函数对象。冻结函数的报错发生在调用原生 API 以前。再用同一个函数给两种类型登记，先普通、后 once，首次都暂不触发，普通卸载后复挂。两种类型各派发两次，都只响一次。第二次登记覆盖了供重建读取的选项。

**qiankun** 的[记录匹配与 once 包装](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L15-L74)把对象选项里的 capture 直接用于严格比较。缺省字段与布尔 false 可落到不同的缓存匹配结果。once 包装直接调用原对象，业务执行结束后才删除缓存。signal 原生中止也没有同步清空这份数组。分别改成一致的显式 capture、在中止后配对注销、下一次新建转发函数并正确调用 handleEvent，三个引擎的对照都恢复了预期业务次数。

还有一个与 once 无关的反例。四个普通回调按 1、2、3、4 登记同一窗口事件，qiankun 完整终止后仍执行 2、4。沿 [free 的 forEach 与移除时的 splice](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L31-L45) 看数组，删除 1 后 2 左移到索引 0，下次迭代已经在索引 1。配对移除四个业务回调后为零。框架维护可考虑遍历快照或先取出整组登记再逐条释放，并验证 once 重入、异常和中止。

## 4. MutationObserver 监听的是哪棵树

一份代码调用 `observer.observe(document, ...)`，另一份直接传宿主侧边栏元素。同时改变侧边栏的同一属性两次，使用 attributeFilter 排除无关变更。下表数字为本轮收到的 MutationRecord 条数。

| 观察目标和时机 | with | iframe | qiankun |
| --- | --- | --- | --- |
| 应用读到的 document，活动中 | 注册抛 TypeError | 0 | 2 |
| 直接传真实外部元素，活动中 | 2 | 2 | 2 |
| 同一个外部目标，普通卸载后 | 2 | 2 | 2 |
| 同一个外部目标，完整终止后 | 2 | 0 次可见回调 | 2 |
| 保留观察器，终止后单独再改一次并立即 takeRecords | 1 | 1 | 1 |

with 的文档代理不满足此处的原生 Node 参数要求。iframe 能观察自己的文档，但宿主侧边栏不在那棵树上。qiankun 专门[把部分 document 参数替换成真实目标](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L485-L514)，所以观察文档时甚至能看到子应用容器之外的变更。参数兼容没有自动创建 disconnect 清单。

再把直接目标换成入口的 #view。MicroApp UMD 复挂后仍是原节点，观察器继续响应。qiankun 复挂后 #view 已更换，旧元素的观察器没有跟着 ID 移动。文档观察器仍能看到新 #view 的修改。只看一条“重新打开怎么没反应”的日志，容易把目标换代引起的失效诊断成观察器被框架清掉。

队列和资源也需要分开。若最后一批变更需要保存，先 [takeRecords](https://developer.mozilla.org/en-US/docs/Web/API/MutationObserver/takeRecords)，再 [disconnect](https://developer.mozilla.org/en-US/docs/Web/API/MutationObserver/disconnect)。若应用已退出且不应再提交，直接断开并丢弃待交付记录。已经运行的回调启动了 Promise，还要在它完成时重新判断归属。

## 5. 旧 Promise 为什么能写入新阅读器

先关 A1，再用同一个槽位和名字启动 A2，最后由宿主兑现 A1 注册的 Promise。应用旧闭包保存了一个宿主槽位、原来的 #view、已创建的节点和第一次取到的 `window.addEventListener`。

```mermaid
sequenceDiagram
  participant H as 宿主槽位
  participant A as 第一次挂载
  participant B as 第二次挂载
  H->>A: 提供容器和待决 Promise
  A->>A: 保存节点与登记方法
  H->>A: 清空旧界面，终止实例
  H->>B: 同名重开，生成新的 view
  H-->>A: 放行旧 Promise
  A->>H: 从仍持有的容器重新查找 view
  A->>B: 把旧节点接到新界面
```

**三个完整退出样本都把旧节点接到了新界面上。** 旧 view 与新 view 不相等，原来的节点已断开。实验没有假定应用可以任意访问宿主，容器引用是宿主明确交给它的。接下来再比较同一闭包的两种订阅。

| 退出 A1，启动 A2，放行 A1，再退出 A2 | 最早保存的 add | 放行时读取 window.addEventListener | A2 也退出后 |
| --- | --- | --- | --- |
| with | 能登记 | 能登记 | 两个旧回调都响应 |
| iframe | 宿主可查到登记 | 宿主可查到登记 | 两个登记仍可见，本次都没有回调日志 |
| qiankun | 能登记 | 读已撤销的窗口代理，抛 TypeError | 保存的方法登记的回调仍响应 |

普通卸载再挂的 q-late 更能区分两种函数。保存的方法仍写到旧闭包持有的记录，重新读取的方法走本次挂载的记录。再次完整退出后，仅最早保存的方法留下响应。把全局对象变成可撤销代理，不会自动撤销早已交付的每一个普通函数。

**异步归属如何取证？** cross 组在同一 Promise 回调中按 A、B、A 顺序创建元素，紧跟着每次让宿主创建一个无用途元素。with 的三个宿主元素分别带 A、B、A 标记，后续微任务清空。iframe 只给应用所建元素打标记。qiankun 在本次创建时没有 MicroApp 的标记，它对资源的判定发生在[插入点](06-dom-css.md)。一个临时的“当前应用”值不能可靠表示跨任务所有权。

## 6. 从行为残留走到可验收的回收

三轮完全独立的创建与销毁，每轮登记一个 **capture=true** 的窗口函数和一个外部元素观察器。每轮退出后各触发一次，最终用浏览器查看真实登记。

| 引擎 | 三轮退出后，每次窗口回调数 | 三轮退出后，每次观察器回调数 | 最终窗口登记 |
| --- | --- | --- | --- |
| with | 1 / 2 / 3 | 1 / 2 / 3 | 3 |
| iframe | 0 / 0 / 0 | 0 / 0 / 0 | 3 |
| qiankun | 0 / 0 / 0 | 1 / 2 / 3 | 0 |
| 三组显式清理 | 全零 | 全零 | 0 |

第一步不要直接下堆泄漏结论。实验刻意持有目标和部分引用。要继续判断长期内存增长，需移除测试的全局引用，在固定次数的挂载与退出后对照堆快照，查宿主 EventTarget、观察器、计时器、SDK 持有的闭包到旧应用的引用路径。单个离线节点，甚至节点和监听形成的环，都不足以证明对象无法回收。

### 可以由运行时统一承担什么

1. **在挂载时创建独立的释放范围。** 标识最少区分实例和本次挂载。宿主 SDK 代注册时，给每个订阅分配独立转发函数，保存真正的 target、type、callback 和 capture。业务直接登记的原生资源仍要明确责任人。
2. **在退出开始时先失效，再执行清理。** 先阻止旧结果写入，再清观察器、监听和计时器。组件卸载期间还需要访问合法执行环境，最后才撤销代理或拆窗口。隐藏与销毁要有不同的恢复约定。
3. **在异步提交时校验本轮身份。** 可取消的请求同时中止。已经排队的 Promise 可能继续执行，禁止它重新注册全局副作用或查找并写入复用的容器。
4. **对共享资源独立设计。** 多个实例共用的 ReactDOM、SDK、真实订阅和滚动锁，需要最后使用者的释放规则。不能靠一个实例退出就删除全局同类型事件。

下例是宿主可以提供的最小挂载协议示意。每次 mount 都新建一次，约定 start 的调用者先关闭同一槽位的前一轮。它只管理由此处创建的资源。

```js
function attachReader({ root, target, pending, commit, onChange, report }) {
  let active = true
  const forward = event => { if (active) onChange(event) }
  const observer = new MutationObserver(records => {
    if (active) onChange(records)
  })
  observer.observe(root, { childList: true })
  target.addEventListener('reader-change', forward, true)
  pending.then(value => {
    if (active) commit(root, value)
  }).catch(error => {
    if (active) report(error)
  })
  return () => {
    if (!active) return
    active = false
    observer.disconnect()
    target.removeEventListener('reader-change', forward, true)
  }
}
```

若 commit 内部还要等待，检查应放在最终写入点。真实封装还要处理安装到一半失败、清理函数抛错以及资源间的依赖顺序。这个协议不会自动管理第三方库私下创建的监听。实验中的 guard、unique、freed 分别验证了阻止旧提交、分离转发函数和配对清理三个动作。

[下一篇 · 108 个场景的输入、记录和限制](09-event-lab.md)
