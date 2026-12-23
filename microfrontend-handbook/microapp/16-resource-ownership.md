# 16 从申请到销毁，谁有权使用这份资源

[MicroApp 专题目录](README.md) · [上一篇 · 异步执行上下文](15-async-context.md) · [第 53 轮实验](../framework-comparison/11-async-lab.md) · [两框架对照](../framework-comparison/10-async-ownership.md)

一个小说主题和一个插件都等着同一本书的签约结果。用户关闭插件，又重新打开。签约成功时，共享的授权流程应该正常结束，仍在阅读的主题应继续读书，第一次打开的插件却不该把结果写进第二次打开的界面。

换一个问题。两个请求都来自同一次挂载，用户先打开第一章再打开第二章，第一章最后返回。此时实例、窗口、应用名和用户全都正确，提交仍然可能错误。

这两种情况要分开处理。**挂载身份解决“谁还活着”，操作身份解决“同一个人发出的哪条指令仍然有效”。** 再加上共享资源本身的生命周期，才能决定什么时候有权关闭连接、取消请求、调用回调或写入界面。

## 1. 读一个资源的完整寿命

| 属于谁 | 例子 | 失效时应该做什么 |
| --- | --- | --- |
| 页面或运行时 | 检测账号变化的公共入口、尚有其他消费者的签约流程 | 移除退出实例的订阅，保留其他消费者 |
| 一次挂载 | 当次 SDK 入口、子插件句柄、该实例独享的请求与窗口监听 | 退出开始就禁止新增登记与界面提交，再逐项撤销持有的资源 |
| 一段可见期 | 布局观察器、绘制循环、定位中的浮层、可见区测量 | 隐藏时停止，显示后按当前根重新建立 |
| 一次操作 | 当前章节、某个搜索框的最近一次输入、某个库的加载尝试 | 被同一目标上的新操作替代后，旧结果不再发布 |

可以为每次挂载新建一个私有对象作为令牌。日志里显示 `alpha1` 和 `alpha2`，实际比较用对象身份。令牌和可写的活动表由宿主持有，插件只拿到绑定了令牌的操作函数。单独的应用名能查找当前应用，却无法识别“这次调用来自上一次打开”。

还有一个独立条件。即使令牌有效，登录用户、授权状态或资源版本也可能已经变了。涉及受限内容，宿主在发起及交付时还需检查相应的会话和授权。客户端的存活判断无法代替服务端授权。

## 2. 先看实验，完整销毁之后旧函数还做了什么

[浏览器实验 warm / cold](../framework-comparison/11-async-lab.md)在本地 MicroApp 构建上同时运行 A 和 B。A1、B1 先向同一个宿主 Promise 注册 then 和 await。关闭 A1，重新打开同名 A2，最后一次性放行。B1 从头到尾保持活动，避免所有沙盒都退出时全局补丁被撤掉。

```mermaid
sequenceDiagram
  participant A as A1
  participant H as 宿主
  participant B as B1
  participant N as A2
  A->>H: 等待 gate，保存本轮提交函数
  B->>H: 等待同一 gate
  H->>A: 撤掉 A1 的提交资格并卸载
  H->>N: 同名重新挂载，分配新令牌
  N->>H: 等待 gate
  H-->>A: 放行旧 then 和 await
  H-->>B: 放行仍有效的 B1
  H-->>N: 放行新一轮
  A->>H: 尝试提交并新增窗口监听
  H->>H: 派发事件，关闭 A2，再派发
```

图里几个放行箭头表示依赖关系，实际只兑现一次。宿主在关闭前撤掉活动表里的旧令牌。`publish` 用闭包中的令牌检查表项，只记录判断结果。实验另行观察 `window.addEventListener`，从而区分**写入被拒绝**与**新的资源也被拒绝**。

| 退出 A1 的方式 | A1 恢复后读到的窗口标记 | A1 的 then / await 提交 | 未保护时，A1 对两次宿主事件的响应 |
| --- | --- | --- | --- |
| with，UMD 普通卸载后复挂 | A2 | 均拒绝 | 有、无 |
| iframe，UMD 普通卸载后复挂 | A2 | 均拒绝 | 有、无 |
| with，完整销毁后重建 | 无标记 | 均拒绝 | 有、有 |
| iframe，完整销毁后重建 | A1 | 均拒绝 | 无、无 |

Chrome 159 和 Edge 139 的这几组记录一致。两种普通复挂都读到了 A2 的标记，说明用 `window.currentId` 判断调用者容易把旧回调当成新回调。完整销毁后两条路径还都记录到了 A1 的 then 和 await 业务输出，读取到的标记却不一样。等宿主重新兑现一个旧 Promise，与在已经移除的窗口上继续跑本地计时器，是不同条件。

两种销毁路径下 A1 新增监听的调用都正常返回。iframe 组没有记录到 A1 的事件业务输出，**不能据此认定底层监听表为空**。本轮测的是调用与触发，真正检查宿主登记请对照[第 52 轮的 cycles 和 late](../framework-comparison/09-event-lab.md)。有一条从外部可达的旧回调，也不等同于已经证明整棵文档树永久泄漏。

再看 warmguard / coldguard。实验在**调用登记入口之前**多做一次 `live()` 判断。A1 的登记变成 denied，B1 和 A2 仍能登记。第一次派发只有 B1 和 A2 打印，A2 退出后只剩 B1。两组保护都没有改变宿主 Promise 的兑现次数。它们是实验增加的保护，当前 MicroApp 没有自动替业务完成这两道检查。

### 沿着销毁反查监听表

1. [with 的 addEventListener](../../packages/micro-app2/src/sandbox/with/window.ts#L249-L263) 和 [iframe 的对应入口](../../packages/micro-app2/src/sandbox/iframe/window.ts#L220-L246)把新记录写入闭包里的 Map，然后对选定目标执行原生登记。此处没有核对“调用者属于第几次 mount”。
2. [with.stop](../../packages/micro-app2/src/sandbox/with/index.ts#L189-L231) 和 [iframe.stop](../../packages/micro-app2/src/sandbox/iframe/index.ts#L208-L247)释放的是**当时已有**的记录。UMD 普通卸载保留沙盒，A2 再退出时有机会覆盖 A1 后来登记的同一张表。新建一个 with 沙盒后，新表不会自动接管旧表。
3. iframe 的[删除操作](../../packages/micro-app2/src/sandbox/iframe/index.ts#L146-L159)又推迟到 defer。宿主 Promise、宿主监听、回调注册表与 iframe 的 DOM 节点分别由不同的引用持有。移除节点不会替宿主遍历这些表。

从治理角度，清理一次只能回答“到这个时刻为止清了什么”。若资源入口仍能被旧引用调用，还要处理清理之后的登记。

## 3. 在生命周期的哪一行关闭入口

用 `await microApp.unmountApp(name)` 返回的时刻做统一分界，会同时遇到过晚和过早的问题。

| 断点 | 本地实现的行为 | 适合放置的保护 |
| --- | --- | --- |
| [unmountApp](../../packages/micro-app2/src/micro_app.ts#L80-L138) | 活动态监听 unmount 或 afterhidden，已隐藏、已卸载、预渲染各有分支 | 宿主先确定要隐藏、卸载还是完整销毁，再撤销相应范围的权限 |
| [真正开始卸载](../../packages/micro-app2/src/create_app.ts#L453-L474) | 先记 UNMOUNT，再求值业务 unmount 的返回值 | 此前关闭普通业务新增入口，保留业务卸载仍需使用的 remove、close 等清理入口 |
| [等待异步卸载](../../packages/micro-app2/src/create_app.ts#L484-L525) | 发出子应用事件，执行全局钩子，识别为 Promise 时先清 DOM 临时作用域，再等结果 | 已退出的页面即使还在等清理，也不能允许迟到的请求重新登记资源 |
| [stop 与清空](../../packages/micro-app2/src/create_app.ts#L534-L599) | 按需搬移节点，stop，通知宿主，清容器和可选的模型记录 | 释放独占资源，删除表项时核对实例，避免旧 finally 删掉新记录 |
| [KeepAlive 隐藏](../../packages/micro-app2/src/create_app.ts#L601-L644) | 已加载路径先发 afterhidden，接着才搬节点、记录并释放部分副作用。仍在加载时可能进入卸载 | 先结束可见期。判断最终进入哪条路径，再决定是否保留挂载 |
| [KeepAlive 显示](../../packages/micro-app2/src/create_app.ts#L647-L698) | 先恢复快照，再发 beforeshow，随后搬回节点并发 aftershow | 建立新的可见期，恢复布局工作前确认节点已接回 |

要区分四种失败条件。

- 普通 thenable 带一个 then 方法，未必通过本地 [isPromise](../../packages/micro-app2/src/libs/utils.ts#L85-L88) 的字符串标签判断。框架不一定等它。
- 业务 unmount **同步抛错**，调用尚未进入 handleUnmounted，外层 catch 记录错误。已识别的 Promise **拒绝**则进入 `.catch` 并调用 nextAction。两条异常路径有不同的清理结果。
- Promise 一直未完成，后面的 stop 可能持续等待。宿主可以先让旧入口失效，记录等待状态。给监控设超时只表示超出预期，不能证明底层已完成。
- UMD 已普通卸载后才请求完整销毁，公开入口可能直接调用 [actionsForCompletelyDestroy](../../packages/micro-app2/src/create_app.ts#L594-L599)。这条路径不再扫描一次 with 的定时器表。需要保证资源在自己所属的挂载结束时有明确处置。

另一个方向也要防。进入 [sandboxReady 后](../../packages/micro-app2/src/create_app.ts#L356-L366) 和 [actionsAfterMounted](../../packages/micro-app2/src/create_app.ts#L373-L408) 时，框架会检查当前是否已卸载。若一个对象已重新进入挂载流程，仅看此刻的状态无法区分哪个异步步骤由前一轮发起。需要同时比较启动时保留的挂载身份。

## 4. 真实业务里的三种不同竞态

### 4.1 同一签约结果，谁可以继续读取小说

[小说阅读器 getAuth](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/screens/reader/reader.tsx#L211-L215) 的控制逻辑很短。等待 `freelogApp.addAuth(id, { immediate: true })`，成功后调用 `getContent()`。把调用链展开，关键步骤都在宿主。

1. [bindName](../../packages/freelog-runtime-core/src/structure/widget.ts#L344-L357)返回 Proxy，取方法时生成闭包，用名字作为第一个实参调用原方法。这样能跨 await 保留来源名字，却没有记录当前是 alpha 的哪次挂载。
2. [addAuth](../../packages/freelog-runtime-core/src/bridge/index.ts#L45-L76)以展品 ID 为键，向 callBacks 数组追加 `resolve、options、widgetName`。两次请求各有兑现入口，可以等待同一次交互。
3. [endEvent](../../packages/freelog-runtime-core/src/bridge/index.ts#L118-L159)成功时逐一 resolve，再移除该展品事件。取消等分支还会遍历更多记录。`eventMap.size === 0` 时，等待者的后续代码仍可能尚未执行。

[auth 与 authguard](../framework-comparison/11-async-lab.md)取出上述阅读器函数与本地桥接片段，A1、B1 同时请求 book，重建 A 后手动交付成功。`getContent` 用记录目标的探针替代，不访问付费正文，不弹出真实签约 UI。

| 交付方式 | A1 的旧结果指向 | B1 的结果指向 | 宿主回调表 |
| --- | --- | --- | --- |
| 只按名字查当前槽位 | A2 | B1 | 清空 |
| 按发起时的实例身份检查 | 拒绝 | B1 | 清空 |

两条沙盒结果一致。这证明按名字寻找当前槽位的风险，无法据此断言线上阅读器已经渲染了错误正文。修复时不应在 A1 退出时直接调用全局 [clearEvent](../../packages/freelog-runtime-core/src/bridge/index.ts#L93-L97)。它清空公共表，可能让 B1 也失去兑现入口。保留共享交互，分别处理等待者。若必须提前结束某个等待者，按 SDK 已约定的取消结果单独结束，不能只把 resolve 从数组移走，让调用方一直 pending。

现有运行时有一个可借鉴的例子。[登录窗口 check](../../packages/freelog-runtime-core/src/structure/loginWindow.ts#L73-L97)在 await 前保存 request，返回后比较 `request !== current`，异常分支同样比较身份。[finish](../../packages/freelog-runtime-core/src/structure/loginWindow.ts#L61-L71)先清当前引用再调用回调，用 finally 释放旧窗口的资源。这种检查可移植到具体的订阅和加载操作，无需改写全局 Promise。本轮没有修改或调用真实登录。

### 4.2 同一实例中，旧文章覆盖新文章

[Markdown 插件 getContent](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【2】markdown-widget/src/views/index.vue#L59-L114)把依赖请求交给 Promise.all，按索引替换图片等引用，最后赋给 `data.content`。Promise.all 保证**一批内部**的结果与输入位置对应。两次独立的 getContent 之间没有这层约束。

在[原片段和增加序号的对照](../framework-comparison/11-async-lab.md)中，同一个 A1 先请求文章 X，再请求文章 Y。实验记录中分别记为 A、B。先放行 Y，后放行 X。with 和 iframe 都先写 Y、再写 X。对同一个内容区域加一次请求序号检查后，先写 Y，再丢弃 X。两次请求始终在同一个实例、同一个 Realm 中，Zone 或应用名都无法解释用户偏好。

这种策略适用于“同一块预览区域保留最后一次选择”。两个列表并行翻页、分段上传和购买订单需要各自的合并或确认逻辑。若底层没有目标区域和业务意图，就不能把整个插件的所有请求统一设成“最后一次获胜”。

### 4.3 父插件已经退出，子插件还在准备挂载

[展品插件](../../packages/freelog-runtime-core/src/structure/widget.ts#L99-L176)可能需要先取依赖树、计算渲染名、获取入口地址，再写入配置并调用 mountApp。[依赖作品插件](../../packages/freelog-runtime-core/src/structure/widget.ts#L209-L257)也有多次等待。进入 [mountApp](../../packages/freelog-runtime-core/src/structure/widget.ts#L273-L341) 后，要等 `microApp.renderApp` 返回，才登记控制器以及父子关系。这里有两个容易遗漏的窗口。

| 父实例关闭时，子实例处在哪一步 | 只遍历已登记子插件的盲点 | 宿主可实施的保护 |
| --- | --- | --- |
| 等待入口或依赖 | 还没有控制器，父子表中找不到它 | 第一次 await 前在父令牌下建待挂载记录，晚到的结果不得覆盖配置或调用 renderApp |
| 元素已经插入，仍在等 mounted | 浏览器里可能已有节点，控制器尚未返回 | 保存本次创建的确切元素或内部实例，检查返回结果和父令牌，过期时只撤回这次挂载 |

[renderApp](../../packages/micro-app2/src/micro_app.ts#L223-L269)在 appendChild 之前登记 mounted 和 error，分别解析为 true 和 false。参数或容器不合法时有直接返回日志的分支。仅依赖其 Promise 成功返回才清理待挂载记录，无法涵盖这些退出情况。当前 mountApp 在 flag 返回后仍会构造并登记包含 `success: flag` 的控制器。以上是源码分析，没有构造真实节点的挂载故障。

当 A1 和 A2 重用同一个渲染名时，旧控制器的 unmount 仍按名字调用框架。旧 finally 里无条件 `unmountApp(name)` 可能命中新实例。若只能使用按名操作的公共 API，宿主应把**同一渲染名**的切换串行化，或分配不同的内部名并保留外部映射。不同插件的网络任务仍可并行。

## 5. 前端库有两套资源需要一起收

在 [PC](../../packages/pc-ui/src/App.tsx#L244-L246) 和 [移动端](../../packages/mobile-ui/src/App.tsx#L283-L285)，宿主创建 FreelogLibrary 实例。[子应用初始化](../../packages/freelog-type/src/index.ts#L55-L89)把调用交给 `rawWindow.FreelogLibrary` 并显式传入当前 window。这里已经存在两份不同的归属信息。

- `env.document.createElement` 经子应用文档创建脚本，决定节点进入哪条 DOM 处理路径。
- `FreelogLibrary.loadLibraryJs` 的函数体由宿主定义。它里面的裸 `setTimeout` 沿宿主词法环境查找。子应用的窗口计时器表不知道这次重试。

### 再拆成四个提交点

| 提交点 | 源码证据 | 失效后需要阻止什么 |
| --- | --- | --- |
| 依赖解析 | [getLibraryEntryUrls](../../packages/freelog-runtime-core/src/freelogLibrary/index.ts#L11-L68)依次等依赖、meta.json 和 JS 地址。部分字段随后按名读取 [widgetsConfig](../../packages/freelog-runtime-core/src/structure/widgetUtils.ts#L61-L68) | 防止前一次依赖结果混入下一次配置。可共享的版本内容和私有会话结果要分开 |
| 脚本入树 | [commonElementHandler](../../packages/micro-app2/src/source/patch.ts#L324-L356)按标记查当前实例，[动态脚本分支](../../packages/micro-app2/src/source/patch.ts#L109-L136)还可能用占位节点替代原标签 | 检查节点的创建者与当前挂载是否一致，保留实际替代节点的映射 |
| 代码执行 | [runDynamicRemoteScript](../../packages/micro-app2/src/source/scripts.ts#L547-L584)对已有源码用 defer，未命中缓存的经典脚本等 [fetchSource](../../packages/micro-app2/src/source/fetch.ts#L10-L24) 后执行并通知原标签 | 在受控执行入口再次核验。单纯删除原标签无法撤销已排队的函数或已经执行的代码 |
| 导出交付 | [loadLibraryJs](../../packages/freelog-runtime-core/src/freelogLibrary/index.ts#L71-L99)读取命名空间、兑现结果、清理导出，未就绪时设 18ms 定时器 | 取消旧重试，防止旧回调读取或清除新任务的导出。对成功、失败、取消都移除监听 |

[框架的 load/error 派发](../../packages/micro-app2/src/source/load_event.ts#L23-L41)和使用者是否处理错误也要分开看。当前库加载器只登记 load。若只有 error，没有进入 handleLoaded，外层 Promise 没有对应的结算路径。`new Promise(async resolve => …)` 还会产生一个没有被外层接收的 async 返回值，执行器内部抛出的异常可能只拒绝这个返回值。增加错误结算时需要明确 SDK 的失败约定，避免悄悄改变调用方原来的返回类型。

### 单独复现一次旧重试拿走新导出

下面使用同一份环境、相同命名空间，两次 load 到达时导出都尚未就绪。随后第二次操作写入导出，第一条定时任务先执行。它模拟命名空间异步出现的交错，不模拟浏览器实际下载时间或完整 UMD 执行。新旧窗口完全分离时，这个共享条件可能不存在。

在仓库根用 Node 22.18 的 ES 模块执行，直接加载本地原类。仅把定时器替换为手动推进的队列，DOM 用能登记回调的对象代替。

```js
import { stripTypeScriptTypes } from 'node:module'
import { readFileSync } from 'node:fs'
const source = readFileSync(
  'packages/freelog-runtime-core/src/freelogLibrary/index.ts', 'utf8'
)
const fakeClock = [
  'export const tasks = []',
  'function setTimeout(fn, ms) { tasks.push({fn, ms}) }',
  ''
].join('\n')
const {FreelogLibrary, tasks} = await import(
  'data:text/javascript,' + encodeURIComponent(fakeClock + stripTypeScriptTypes(source))
)
const tags = []
const env = {
  document: {
    createElement() {
      return {
        addEventListener(type, fn) { this[type] = fn },
        setAttribute() {}
      }
    },
    body: { appendChild(tag) { tags.push(tag) } }
  }
}
const lib = new FreelogLibrary(), meta = {nameSpace: 'Lib'}
const a1 = lib.loadLibraryJs('/a1.js', meta, env)
tags[0].load()
const a2 = lib.loadLibraryJs('/a2.js', meta, env)
tags[1].load()
env.Lib = {version: 2}

let task = tasks.shift()
console.log('registered', typeof tags[0].error, task.ms)
task.fn()
console.log('a1', await a1, 'env', env.Lib)
while (tasks.length) {
  task = tasks.shift()
  console.log(task.ms)
  task.fn()
}
console.log('a2', await a2)
```

本地输出中，第一条定时任务的延迟参数是 18，A1 收到了 `{ version: 2 }`，随后 `env.Lib` 变成 undefined。A2 再经过两条定时任务打印获取失败，结果为 undefined。`registered undefined` 表示假标签没有收到 error 监听。这里证明的是给定交错下的归属错误，没有断言生产资源必然采用这种发布顺序。

修复要在**读取和清空之前**验证加载操作归属。若两个仍然有效的版本都往同一个全局名写，单独检查令牌也辨别不了值的来源。需要在同一环境内按命名空间串行完成“执行、取得导出、清理”，或提供相互独立的导出环境。若库会在任意延迟后再写同一全局名，必须有可识别的完成协议或独立环境，猜测一个更大的等待时间无法保证正确。

## 6. 一个能处理重入和迟到资源的最小模型

以下是教学设计，没有加入运行时。每次挂载新建自己的对象。`keep` 为每次登记生成独立的释放函数，`startUpdate` 只管理一块需要保留最后结果的区域。

```js
function panelScope() {
  const controller = new AbortController()
  const held = new Set()
  let open = true, latest

  function keep(dispose) {
    let used = false
    function release() {
      if (used) return
      used = true
      held.delete(release)
      try { dispose() } catch (error) { console.error(error) }
    }
    if (open) held.add(release)
    else release()
    return release
  }

  function startUpdate() {
    const op = {}
    if (open) latest = op
    return () => open && latest === op
  }

  function close() {
    if (!open) return
    open = false
    latest = undefined
    controller.abort()
    for (const release of [...held].reverse()) release()
  }

  return {keep, startUpdate, close, signal: controller.signal}
}
```

```js
const log = []
const a = panelScope(), b = panelScope()
const x = a.startUpdate(), y = a.startUpdate(), z = b.startUpdate()
log.push(x(), y(), z())
a.keep(() => log.push('first'))
const off = a.keep(() => log.push('last'))
a.signal.addEventListener('abort', () => a.keep(() => log.push('reenter')))
a.close()
a.close()
off()
a.keep(() => log.push('late'))
log.push(y(), z())
console.log(log)
```

Node 22.18 直接执行得到 `false, true, true, reenter, last, first, late, false, true`。可逐个对应以下约束。

1. A 自己的新请求令旧请求失效，B 不受影响。提交前才调用 `y()`，不能在发请求前把布尔值存下来。
2. `close` 在调用 abort 前把 open 设为 false。abort 监听器同步重入 keep 时，释放函数立即执行。先清集合、最后改状态会漏掉这种重入。
3. 先登记的资源可能被后登记的资源依赖，示例按逆序释放。重复 close 和单独再执行 off 都不会重复释放。
4. 资源如果在关闭后才交回，例如一个异步创建的连接，keep 会立即尝试释放。能够提前判断时，优先在启动操作之前拒绝创建，避免先产生一次外部副作用。

模型只管理同步释放函数。若释放本身需要异步等待，应在入口已经关闭后单独记录返回的清理任务，收集各项错误。清理等待不能重新开放普通业务入口。不要在业务 Promise 外再套一个等待所有清理结束的 Promise。

### 接到框架里时，先解决一个隐藏条件

若每次打开都新建绑定了令牌的 SDK 和查询入口，这些旧闭包天然能认出自己的挂载。若 UMD 复挂复用同一个 `window`，旧回调在恢复后**重新取** `window.addEventListener`，读到的可能是新一轮方法。单在方法里检查“这个窗口目前是否活动”会放行旧调用。实验的 guard 使用的是注册时保存的独立对象，这个条件不可省略。

因此，在不修改 Promise、async/await 和原生任务顺序的前提下，可以把以下工作放到运行时。

- **绑定来源**。在分配挂载、SDK、订阅、加载尝试时分配身份。对运行时控制的入口，用普通函数转发，保留原有接收者、同步异常和返回值。绑定订阅时单独记录原函数与撤销句柄。
- **登记真实资源**。独享 fetch 传给它可用的 AbortSignal，观察器保存 disconnect，Worker 保存 terminate，WebSocket 保存 close，帧回调保存取消 ID。共享请求按消费者登记，最后一个退出时才按策略中止底层工作。不能仅因拿到了 Promise 就推断可取消。
- **校验提交**。在创建子实例、执行动态脚本、登记外部监听、消费授权回执或写入当前视图前各核验一次。检查与提交之间如果又经过 await 或可能触发用户回调的重入点，要重新核验。
- **保留原有结果传播**。让旧任务的普通计算、拒绝和 finally 照常执行。撤销的是受控资源上的权限。对过期提交的返回值或错误沿用各 SDK 已约定的行为，需要新增取消语义的地方应明确设计。

完全共享的原始对象、第三方私有状态、跨挂载后才重新读取的公共方法，可能没有可供框架区分的来源。若必须严格阻断这类写入，就要缩小共享范围、提供每次挂载独有的入口，或由持有业务意图的调用方说明操作归属。两种沙盒都无法从一次普通函数调用推断“这次回执是否应由下一次打开的页面继续处理”。
