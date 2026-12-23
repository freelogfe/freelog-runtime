# 13 退出后谁还能写页面？观察器、定时器与异步归属

[qiankun 目录](README.md) · [上一篇 · 事件登记与委托](12-event-listeners.md) · [第 52 轮实验](../framework-comparison/09-event-lab.md)

在主题第一次打开时，准备一个节点、一个待决 Promise，再保存一份 `window.addEventListener`。终止整代并重新打开。现在让旧 Promise 继续执行，依次做三件事。

1. 往重新查到的根元素插入旧节点。
2. 用之前保存的 add 函数登记监听。
3. 重新读取第一次挂载所见的 window 上的 add 方法，登记另一条监听。

[q-async 实测](../framework-comparison/09-event-lab.md)的答案是**第一步写入成功，第二步订阅成功，第三步抛 TypeError**。第二代也退出后，第二步登记的回调仍在。理解这个结果，先区分框架的资源清单和 JavaScript 闭包仍然握着的引用。

## 1. 把应用钩子和隔离插件画在两行

本篇使用手动 `loadMicroApp`，默认开启沙盒，普通 HTMLElement 为容器。[配置入口](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L83-L111)和 [createSandbox 参数](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L239-L271)给每代应用准备容器、资源获取函数、执行环境和隔离插件。时间线里同名的 bootstrap、mount 各有两层。

| 时刻 | 框架做的事 | 此时业务可能拿到什么 |
| --- | --- | --- |
| 新建沙盒 | [按顺序安装插件 bootstrap](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L355-L384) | DOM 插件已经工作。窗口监听与 interval 的挂载包装尚未安装 |
| 脚本求值、调用应用 bootstrap | [先取导出](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L328-L365)，[调用一次初始化](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L460-L466) | 入口缓存的函数可能早于挂载补丁 |
| 每次应用 mount 前 | [mountSandbox](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L541-L551) 早于 beforeMount 和应用 mount | window 上已经有本轮插件登记函数 |
| 执行应用 unmount | [beforeUnmount、应用 unmount、unmountSandbox](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L564-L580) 依次运行 | 应用可在补丁还有效时显式删除。afterUnmount 已经晚于沙盒卸载 |
| 同代复挂 | [必要时重放无脚本 HTML](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L502-L540)，再恢复沙盒 | 入口闭包和同代模块可能仍在，内部 DOM 和挂载期函数却可以换新 |
| 整代退出 | [unloadGeneration](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L281-L343) 终止等待并收尾 | 全局代理最终撤销，宿主仍持有的普通对象和函数要另查 |

### Free 与 Rebuild 分别负责什么

[插件类型](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/types.ts#L8-L50)值得单独读。bootstrap 同步返回 Free，mount 可以异步返回 Free。调用 Free 时同步释放资源，返回一份下次可运行的 Rebuild。Rebuild 可以异步完成。dispose 负责终止时额外释放，框架按同步函数调用它。把耗时的异步释放塞进一个没人等待的返回值，不能保证下一次挂载前完成。

```mermaid
flowchart TB
  B["插件 bootstrap，保存启动期 Free"] --> S["入口求值与业务 bootstrap"]
  S --> A["激活沙盒，有启动期记录则先恢复"]
  A --> M["按序安装挂载插件"]
  M --> R["执行上次保存的挂载期 Rebuild"]
  R --> V["应用 mount 与用户操作"]
  V --> U["应用 unmount"]
  U --> F["逆序释放挂载期，再释放启动期"]
  F --> P["保存 Rebuild，锁定全局写入"]
  P -->|同代复挂| A
  P --> D["终止，丢弃恢复记录并调用插件 dispose"]
  D --> X["释放 Compartment 和资源"]
```

[mount 的真实顺序](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L447-L478)依次是 active、启动期恢复、全新挂载期安装、旧挂载期恢复。为什么每一层都要新旧分开？看[四个默认插件](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/index.ts#L13-L61)。

| 插件 | 释放时保存什么 | 复挂实际会做什么 |
| --- | --- | --- |
| [interval](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/interval.ts#L9-L29) | 清已登记的间隔任务，恢复方法 | 恢复函数为空，旧周期任务不会自动续跑 |
| [windowListener](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L98-L108) | 尝试逐条删除并清空 Map，恢复方法 | 新安装的包装操作新 Map，旧监听没有重放步骤 |
| [historyListener](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/historyListener.ts#L16-L63) | 对已有 g_history.listen 保存订阅、调用对应取消函数 | 有剩余订阅时经当前 listen 重新登记 |
| [dynamicAppend](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L726-L757) | 撤销相关补丁，另存样式恢复信息 | 已记录的样式可重接，见[上一专题](11-css-lifecycle.md) |

**同一套插件协议允许不同资源采取不同策略。** 表里的恢复动作不保证所有资源都回到原状态。应用想让某个轮询在每次展示时启动，就应在每轮 mount 申请，并在同一轮 unmount 结束它。

## 2. MutationObserver 有三条常被混淆的路径

### 路径 A　框架自己观察流式 head

流式 HTML 还没写入 `qiankun-head` 时，[patchDocumentHeadAndBodyMethods](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L407-L430)先观察应用容器，使用 childList 与 subtree。发现 head 时，先核实此时占用容器的仍是原 compartment，再安装对应方法并断开观察。若应用提前退出，[unpatch](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L453-L482)也会主动 disconnect。

这里还有一条同步补救路径。若 head 和紧随其后的脚本在同一批 DOM 操作里进入文档，浏览器还没交付变更记录，脚本就可能先读 head。[document.head 的 getter](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L177-L192)在返回前检查归属，确保必要的补丁已安装。先看 getter，再看观察器，才能解释为什么有的插入在回调之前就已经受管。可跟读[无 getter 介入时的用例](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/__tests__/head-patching.test.ts#L98-L120)。

### 路径 B　框架修改 observe 的参数

[patchDOMPrototypeFns](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L485-L539)在当前 Realm 修改 MutationObserver.prototype.observe。核心判断可以压缩成这几行。

```js
// 按分支化简。nativeDocument 和 originalObserve 来自框架保存的宿主引用。
function observe(target, options) {
  const real = target instanceof Document ? nativeDocument : target
  return originalObserve.call(this, real, options)
}
```

Document 代理传给原生 DOM 方法可能遇到类型检查，补丁把符合条件的对象换成真实宿主文档。判断用的是 instanceof，而非和某一个特定代理比较。跨 Realm 的文档是否满足要另测。传入普通 HTMLElement 时保持该元素。

这几行没有创建观察器清单，也没有记录回调或调用 disconnect。引用计数管理的是**原型方法的包装次数**。A、B 共享使用时，释放 A 的补丁不会立刻还原 B 仍需要的函数。最后一次释放还要比较函数身份，避免覆盖别人在此期间安装的新方法。上游[多控制器测试](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/__tests__/lifecycle.test.ts#L37-L80)检查的就是这个条件。

### 路径 C　应用自己创建观察器

在业务 mount 创建两个观察器，分别对代理 document 和真实宿主兄弟元素执行 observe。对兄弟元素连续两次 toggle 同一个属性，等待交付后再进入下一阶段。除了 q-disconnect 主动清理，第二次 mount 都不重新登记。回调用宿主传入的记录函数，避免其自身依赖已撤销的 window。

| [场景](../framework-comparison/09-event-lab.md) | 首次 | 普通卸载后 | 同代复挂 | 完整退出后 |
| --- | --- | --- | --- | --- |
| q-observer | 2 / 2 | 2 / 2 | 2 / 2 | 2 / 2 |
| q-disconnect | 2 / 2 | 0 / 0 | 0 / 0 | 0 / 0 |
| q-observeinside | 1 / 1 | 无内部节点 | 1 / 0 | 无内部节点 |

前两行每格是两名观察器本次收到的记录数。`2 / 2` 表示每名观察器各收到含两条记录的一批通知。最后一行把第二个目标改成**初次创建的 view 元素**，记录里的 outside 是复用的标签。每次只修改当前 view 一次。复挂时旧的 Document 观察器可以看见新 view 的变化，绑在旧 view 的观察器没有跟着同 ID 迁移。卸载后没有当前 view 可以修改，该阶段无法说明旧观察器已被释放。

q-observer 在完整退出阶段的通知交付后，再单独修改一次外部属性，立即对宿主保留的两个观察器调用 takeRecords。结果为 `[1, 1]`。这次取出的记录尚未回调，表中不重复计数。实验刻意保留观察器引用，用来测断开行为，不能据此估算生产页面的 GC 后占用。

### 如果变化已经发生，断开会怎样

[DOM 变更交付](https://dom.spec.whatwg.org/#notify-mutation-observers)使用微任务。q-pending 对三个观察器分别制造一条符合条件的变更，在同一段同步调用里选择不同操作。

| 后续操作 | 同步拿到的记录 | 稍后传入回调的记录 |
| --- | --- | --- |
| 直接 disconnect | 未取 | 0 |
| 先 takeRecords 再 disconnect | 1 | 0 |
| 保持观察 | 未取 | 1 |

[disconnect](https://developer.mozilla.org/en-US/docs/Web/API/MutationObserver/disconnect)会丢弃尚未交付的记录。若需在退出时完成统计，先决定最后一批是否有业务价值，再决定是否取出记录。已经执行的观察回调若另外发起请求、排入 Promise 或创建计时器，disconnect 对这些新任务没有追溯作用。

## 3. 同一次 mount 的两个 interval，为何只有一个停下

```js
// 在应用 mount 里调用，首次运行后不再重复登记
window.setInterval(() => tick('member'), 16)
setInterval(() => tick('bare'), 16)
```

[q-timers 和 q-module](../framework-comparison/09-event-lab.md)使用相同业务体。每个阶段都另取一段观察窗口，只比较计数是否继续增长。间隔参数 16 毫秒，采样约 120 毫秒。

| 实际入口 | 首次活动 | 普通卸载 | 复挂，跳过业务重复登记 | 再完整退出 |
| --- | --- | --- | --- | --- |
| 经典脚本的成员调用 | 增长 | 停止 | 停止 | 停止 |
| 经典脚本的裸调用 | 增长 | 停止 | 停止 | 停止 |
| ESM 入口的成员调用 | 增长 | 停止 | 停止 | 停止 |
| ESM 入口的裸调用 | 增长 | 增长 | 增长 | 增长 |

### 第一步　先找函数在什么时候被读取

- **经典脚本。** [prepareClassicScript](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L319-L330)生成 with 包装。[常驻解构名](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L36-L42)及[标准全局定义](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/StandardSandbox.ts#L70-L109)未把本例的 setInterval 提前固定到局部变量。业务函数执行时，裸名仍能经过[代理 has 与 get](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L215-L267)查到本轮方法。
- **ESM 入口。** [候选集合](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/esm-globals.ts#L41-L49)包含 [setInterval](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/globals.ts#L917-L918)。[模块改写](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L315-L343)会给符合条件的名字注入顶层解构。本例的裸 setInterval 在入口模块求值时就读取了。这个时刻早于 mount 插件，所以后来调用的还是当初那份函数。
- **成员调用。** 模块保存的是 window 视图，`window.setInterval` 的成员查找在业务执行时发生。提前写 `const start = window.setInterval` 也会使它回到早取值路径。延后到 mount 后才首次求值的动态模块，取到的函数又可能不同。若同代复用该模块，下一轮还要检查它保留的是哪次挂载的函数。

ESM 对照只说明这一版、这一入口的绑定方式。应用自行封装、局部同名遮蔽和模块图的首次求值位置都会影响结果。进一步核对[名字注入与冲突探测](08-module-bindings.md)及[模块缓存](09-module-graph.md)。

### 第二步　确认间隔 ID 被谁记住

[interval.ts](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/interval.ts#L6-L29)在每次 mount 创建私有数组。包装的 setInterval 先创建浏览器任务，再把 ID 追加进数组。clearInterval 使用 filter 生成新数组并清理原生任务。释放时 forEach 遍历开始时的数组，内部 filter 不会让正在遍历的数组原地缩短。和[窗口监听中 splice 跳项](03-sandbox.md)对比，这个差别决定同一批多个任务能否全被遍历。

浏览器[超时与间隔计时器](https://html.spec.whatwg.org/multipage/timers-and-user-prompts.html#timers)共享底层 ID 集合。即使原生 clearTimeout 也能停止一个 interval，采用它并不会自动更新上面的私有数组。维护时优先让创建与取消经过匹配的入口。`setTimeout` 和 `requestAnimationFrame` 也没有加入这份 interval 数组。

### 真实案例　评论插件移除了三个窗口监听，为什么还会测量一次

[评论组件](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/comment-widget/src/components/CommentWidget.vue#L725-L741)在 onMounted 给窗口登记滚动、尺寸变化和点击监听，又创建一个 100ms 的初始检查。在 onUnmounted 对称地删除三条监听，但没有保存这次 timeout 的 ID。

q-comment 在真实 Vue 3 组件挂载后立即卸载组件，保留应用环境等待 150ms。结果 handleScroll 与 handleDrawerScroll 各调用 1 次。q-commentfix 只增加保存定时器 ID 和卸载时 clearTimeout，两项都为 0。这一对照专门区分**组件关闭**和**应用退出**。业务函数用计数器代替，不能由此推出正式页面必然抛错。

[分享插件的图片准备](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/main-share-widget/src/components/ShareDialog.vue#L561-L579)还有另一条链。先等待多个图片加载和解码，再等待两次 requestAnimationFrame。第一帧的 ID 无法取消第二帧已经排入的任务。若要在中途停止，需管理当前尚未执行的帧，并让负责等待的 Promise 在取消分支也能结束。只取消回调而让外层 await 永远不返回，会制造新的悬挂等待。这个例子是源码推演。

## 4. 回到开篇，旧 Promise 的三步为何各不相同

下面保留了 q-async 的关键引用。`slot` 是宿主传入的真实外槽，重复挂载时仍用同一个元素。`pending` 和 `report` 来自测试宿主。旧任务被放行之前，新一轮应用已挂好。

```js
function firstMount(slot, pending, report) {
  const oldAdd = window.addEventListener
  const oldView = slot.querySelector('#view')
  const prepared = document.createElement('small')
  pending.then(() => {
    const current = slot.querySelector('#view')
    report('same', oldView === current)
    current.appendChild(prepared)
    oldAdd('saved52', () => report('saved'))
    try {
      window.addEventListener('fresh52', () => report('fresh'))
    } catch (error) {
      report('failed', error.name)
    }
  })
}
```

| 在放行旧任务之前 | q-late，普通卸载再同代挂载 | q-async，终止旧代再打开新代 |
| --- | --- | --- |
| 原 view 与新 view | 旧节点断开，两个引用不同 | 旧节点断开，两个引用不同 |
| 将 prepared 追加到新 view | 成功 | 成功 |
| 用 oldAdd 登记 | 成功 | 成功 |
| 重新读取旧 window 的 add | 当前挂载的包装可用 | 读取时发生 TypeError |
| 派发两种事件 | saved、fresh 都能响应 | 只有 saved 响应 |
| 当前应用也完整终止，再派发 | 只剩 saved | 只剩 saved |

**第一步用的是现成普通对象。** 回调通过旧闭包里的 slot 重新查找子节点。容器占用机制保护框架自己调度的挂载与清空，普通 DOM 对象不会检查访问者是第几次挂载。即使当前 window 已撤销，旧闭包仍可利用预先保存的外槽和节点写进新界面。

**第二步用的是已经完成释放的那次包装。** 对照 [windowListener 的闭包](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L75-L108)和 [fn 的接收者适配](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/utils.ts#L35-L79)。free 已遍历并清空旧 Map，将代理上的方法换回原窗口入口。oldAdd 握着此前的函数，它仍可再向旧 Map 填数据并调用底层 add。下一次 mount 创建的是另一张 Map，新一轮清理不认识这个条目。框架改写一个属性不会追溯更新已经交出去的函数对象。

**第三步才重新访问代理。** q-late 的同代视图又被激活，此时安装的是本轮的新方法。新方法把一条来自旧业务的回调登记为新挂载的资源，因此下次退出能清除它。q-async 的旧视图已被撤销，[Membrane.dispose](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L388-L398)让读取旧代理时报错。另一个同名应用的创建不会复活旧代理。

### 怎样解释“异步上下文归属”

至少要分开记录三个问题。谁发起了工作，执行时从哪份引用取得能力，最后谁拥有写入的目标。q-late 中 fresh 的答案就是第一次挂载、新的插件包装和宿主窗口。这三项并不天然一致。

q-context 还在同步调用、Promise、queueMicrotask、MutationObserver、timeout、动画帧里检查节点创建前后的应用名标志。q-cross 再把宿主、A、宿主、B、宿主、A、宿主放在同一次 Promise 回调里交错创建元素。这些读数都没有 MicroApp 的专用标志。这只能排除某个具体的节点字段，无法说明异步上下文是否得到保留。真正有区分度的证据是 q-late 和 q-async 只改变终止方式就出现不同的函数行为。

### 怎样阻止旧任务提交

q-guard 沿 q-async 的同一时间线，只在第一次 mount 的闭包中加入有效位，退出前设为 false。旧 Promise 仍然执行到检查位置，记录 blocked，随后没有插入、没有新增监听、没有读旧 window 抛错。这个动作没有重排微任务，也没有要求替换全局 Promise。

```js
// 每次挂载重新创建。load 由调用方提供，约定支持 AbortSignal。
function startPanel(root, load, render, reportError) {
  const controller = new AbortController()
  let active = true
  async function refresh() {
    try {
      const value = await load(controller.signal)
      if (!active) return
      render(root, value)
    } catch (error) {
      if (active) reportError(error)
    }
  }
  void refresh()
  return () => {
    if (!active) return
    active = false
    controller.abort()
  }
}
```

这里对两种风险分别处理。能取消的 I/O 收到 signal，不能取消或已经完成的任务还要在提交前验证有效位。只在外层共享一个布尔值，下一次 mount 再把它改成 true，就会放过旧任务。若同一次挂载内还允许搜索词连续变化，还要为每次请求加序号。若 render 内部继续 await，也要在后续提交点检查。

## 5. 沿着一份 unload 请求确认销毁边界

在调试器里断在 `sandbox.inactive()` 或看到代理报错，都不能宣告清理结束。按下表从调用者往里读。

| 阶段 | 源码动作 | 它能证明什么 |
| --- | --- | --- |
| 普通卸载 | [unmount](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L498-L533) 等安装操作结束，释放生效的两阶段 Free，保存恢复任务。[inactive](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/StandardSandbox.ts#L43-L55)锁住写入 | [普通 set](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L157-L213)可以返回成功而没有落笔。旧对象本身仍可能可变 |
| 手动终止整代 | [unloadGeneration](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L281-L343) 先逐出、发出停止与加载中止信号，等已进入的操作结算，尝试卸载仍为 MOUNTED 的实例 | 调度器知道的调用在收尾。应用丢到一边没有返回的 Promise 不在等待清单里 |
| 关闭沙盒控制器 | [TerminalSandboxController](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L180-L218)切断后续调用入口。[内部 dispose](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L403-L445)等待在途安装或卸载，释放仍活动的副作用，丢弃重建列表，逆序调用插件终止钩子 | 不再为旧控制器接受新挂载，普通 unmount 仍可复用的文档代理也在[终止 DOM 插件](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L766-L783)时撤销 |
| 释放执行环境 | [先清理按沙盒登记的转换资产](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L153-L170)，[再终止 Compartment](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L271-L295) | 删脚本接收者、取消待处理的经典求值、释放模块引擎和钩子引用、撤销 Membrane。此步骤不遍历宿主中任意对象的闭包 |
| 清理加载器 | [loadApp.dispose](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L150-L183) 先发资源中止信号，等待沙盒控制器，再清理按 fetch 登记的资源、两个缓存和仍属本代的容器，释放占用 | 资源与模块请求使用[本代的信号](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L102-L111)。业务自行调用的 fetch、SDK 订阅、其他 Realm 的任务，需要各自的取消路径 |

最后一行是包围中间步骤的外层调用。表中按观察层次排列，不要把发出加载中止信号理解为最后才发生。

### 遇到半途失败怎么办

1. [安装时](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L462-L495)按顺序 await 每个插件，拿到 Free 后先入列表才检查是否已被请求终止。一个插件在自己返回 Free 以前就失败，先前已拿到的其他 Free 可以回滚，失败插件自己提前申请的资源仍要自己清掉。内置 [dynamicAppend 的 catch](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/index.ts#L28-L49)展示了这种写法。
2. [释放时](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L108-L151)对安装列表复制、倒序调用，保存第一个异常并继续执行后续 Free。恢复任务按安装顺序放回。某个 Free 自己的内部循环若因为异常中断，外层继续清其他插件也不能补齐这个插件的缺口。
3. [重建时](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L220-L230)成功完成一项再移除它。重复 unmount 不覆盖已经保存的有效重建列表。阅读[倒序释放与正序恢复](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/__tests__/index.test.ts#L192-L234)、[挂载失败回滚](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/__tests__/index.test.ts#L361-L416)和[单项释放失败](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/__tests__/index.test.ts#L420-L455)时，分别列出出错前已安装和已经释放的三列状态。这些是仓库测试源码，本轮未运行上游完整测试套件。

## 6. 哪些问题能在宿主统一做

如果由宿主提供一份挂载期观察能力，可以使用[配置里的 sandbox.plugins](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/types.ts#L73-L89)。下面是按协议编写的教学示例，只管理宿主自己创建的观察器。

```js
function createMeasurementPlugin(onChange) {
  return {
    name: 'panel-measurement',
    mount({ appName, getContainer }) {
      const root = getContainer()
      if (!root) throw new Error('缺少挂载容器')
      let active = true
      const observer = new MutationObserver(records => {
        if (active) onChange(appName, root, records)
      })
      observer.observe(root, { childList: true, subtree: true })
      return () => {
        active = false
        observer.disconnect()
        return async () => {}
      }
    }
  }
}
```

每次 mount 都重新取得真实容器，创建独立观察器，因此 Rebuild 留空。onChange 若再异步发起测量，要把本次挂载的失效判断继续传下去。这个示例不能接管第三方代码另外 new 的观察器，也不解决同名并发时业务结果只按 appName 存储的问题。处理结果时应保留本次 root 与本次挂载身份。

**为什么不直接给所有 Promise 打补丁？** 已经缓存的函数、传入的普通对象、跨应用共享实例和原生观察器都可能绕开单一包装。即便能标出任务从哪次挂载发起，也无法从一次属性读取自动判断它是否有权把结果交给另一代界面。更可靠的切入点是对平台发出的每份能力保留明确的取消方法和结果提交检查。需要原生执行顺序时，这种做法不新增调度层。

## 7. 真正的回归要重复开关

[q-cycles 和 q-freed](../framework-comparison/09-event-lab.md)依次创建三代应用。每次挂载给窗口登记同一种捕获监听，并观察一枚持续存在的宿主元素。每代都完整退出，再派发事件并修改一次该元素的属性。下面的数字是这次修改唤醒了哪些代的观察器。

| 组别 | 第一次退出后 | 第二次退出后 | 第三次退出后 |
| --- | --- | --- | --- |
| q-cycles，依赖框架清理 | 第 1 代 | 第 1、2 代 | 第 1、2、3 代 |
| q-freed，业务配对移除监听并 disconnect | 无 | 无 | 无 |

这两组每代都只安装一条该类型的窗口监听，三个退出阶段都没有收到窗口事件。对同一轮卸载，窗口的登记可以干净，观察器却还在累积。**这是重复响应的证据。** 若要认定内存泄漏，还需移除测试工具保存的额外引用，重复开关后采集堆快照，检查从仍活动的文档、外部目标或宿主缓存到旧组件的持续引用路径。

实际排错时先重复这三个操作。将退出改为普通卸载或完整终止，区分状态恢复与永久释放。将观察目标从宿主长期节点换到一次性业务根，区分观察器仍活着与目标已经更换。将旧回调中的方法从首次保存改成运行时读取，区分旧函数引用与旧代理访问。三次都保留原始调用次数和挂载号。

[回到 qiankun 目录](README.md) · [核对浏览器记录](../framework-comparison/09-event-lab.md) · [下一篇 · 异步执行上下文](14-async-context.md)
