# 21 MicroApp 能把地址、框架路由和组件放在同一次提交里吗

[浏览器提交原理](../foundations/deep/precommit.md) · [上一课的原生导航](20-native-navigation.md) · [qiankun 3](../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3) · [双框架对照](../framework-comparison/22-precommit.md) · [主题与插件实验](../framework-comparison/23-precommit-lab.md)

音乐插件从列表打开歌曲。你在 iframe 的 precommitHandler 里先让插件跳详情，再让浏览器按 replace 提交。歌曲打开了，浏览器也没有丢掉小说主题的前进记录，调用者却收到两个 AbortError。把插件跳转挪到提交后的 handler，两个 Promise 都成功了。再从宿主读取 `micro.router.current.get('alpha')`，它还在列表。

同一目标，换了写入顺序就换了一种错误。要理解它，先画一张能在运行时逐格读数的表。

## 1. 先定义一次成功

上轮已经区分了[链接的真实文档与脚本所属窗口](20-native-navigation.md)。这里再分清五个观察者。设 H1 为主题当前页，H3 为回到 H1 之后仍可以前进到的那一页。插件脚本最初在 `/app/`，组件显示 A，要去 `/B`。

| 观察者 | 从哪里读 | 同一插件跳转成功时希望看到什么 |
| --- | --- | --- |
| 主题 | 顶层 location、history.state 和浏览器历史序列 | 原地址 H1，state.p 仍为 1，前进可以到 H3 |
| 浏览器 | 真实子文档 location、currententrychange、原生 committed 与 finished | 如果承诺原生调用成功，两个 Promise 的结果也要正确。with 没有独立的子文档 |
| 插件代码 | 插件入口捕获的 location | 路径 /B |
| 框架 | micro.router.current，以及框架 beforeEach 中的 to、from | 当前记录 /B，能解释从哪里进入 |
| 组件 | 实际 DOM 文本 | B。守卫拒绝时仍显示 A，不能先触发 B 的业务副作用再假装没去过 |

这里把音视频业务缩成一个可控探针。它走本仓库实际 MicroApp 产物，只在插件的 history.pushState 正常返回后改文字。这样能定位框架内部先后顺序。Vue、React 真正的守卫、渲染时序与现有主题另见[主实验](../framework-comparison/23-precommit-lab.md)。

做一次心算。初态是「地址 A，视图 A」。如果地址先改，谁有机会看见「地址 B，视图 A」？如果组件先改，谁会读到「地址 A，视图 B」？JavaScript 在一次同步调用里也可以进入别人的回调。即使浏览器尚未绘制下一帧，监听器已经有机会读到两个不同的值。要判断是否原子，关键在于中间状态能否被观察和利用。

## 2. 一个容易选错的位置，MicroApp 的 beforeEach

假设宿主要在离开编辑页前询问是否保存。

```js
micro.router.beforeEach(async (to, from, appName) => {
  if (appName === 'alpha' && to.fullPath === '/B') {
    return await confirmLeave()
  }
})
```

如果 confirmLeave 返回 false，跳转会停住吗？先把导航限制为 pure 模式，不使用 Navigation API。插件执行这两行。

```js
history.pushState({ own: '/B' }, '', '/B')
text.textContent = 'B'
```

沿着调用栈读，特别注意第二行什么时候才有机会执行。

1. [createMicroHistory](../../packages/micro-app2/src/sandbox/router/history.ts#L53-L88)先得到目标完整路径。pure 跳过将子路径写到顶层 URL 的分支。路径不同，仍调用 updateMicroLocation。
2. [updateMicroLocation](../../packages/micro-app2/src/sandbox/router/location.ts#L346-L389)保存 from，更新位置，再构造 to。with 改自身的 URL 对象。iframe 调用预先保存的原生 replaceState，把真实子窗口的地址换掉。
3. [executeNavigationGuard](../../packages/micro-app2/src/sandbox/router/api.ts#L188-L233)先写 router.current，再同步调用 before 回调。runGuards 没有读取返回值，也没有等待它。after 回调安排到空闲时机。类型里[回调返回 void](../../packages/micro-app2/typings/global.d.ts#L456-L464)，[注册函数返回的函数](../../packages/micro-app2/typings/global.d.ts#L520-L527)用于移除登记。
4. 正常返回到插件后，才轮到探针更新 DOM。此时即使确认框还没回答，框架已经完成自己的写入。

三套入口的 sync、delayed、thrown 得到一致结果。看一次 frame-delayed 的真实顺序。

```text
采样位置                 子文档路径    框架 current    DOM
调用插件 pushState 前     /app/        /app/          A
进入 micro-before         /B           /B             A
插件 pushState 返回       /B           /B             A
插件写入文本后             /B           /B             B
异步确认返回 false         /B           /B             B
```

同步返回 false 也到 B。若直接抛错，异常能打断插件调用栈里的下一行，已经写入的地址与 current 仍为 /B，DOM 留在 A。**拿框架通知做前置审批，连同步拒绝都无法保证。**

还有一条常见尝试是由宿主改用 `await micro.router.push(...)`。看[宿主导航调用](../../packages/micro-app2/src/sandbox/router/api.ts#L103-L157)，pure 会走到[先更新再派发子应用事件](../../packages/micro-app2/src/sandbox/router/event.ts#L99-L125)。这条路径返回的 Promise 没有等待具体组件路由器的所有守卫、重定向与渲染。本节的实测入口是插件调用，宿主调用的差异来自源码。

## 3. 把 precommitHandler 放在哪个窗口

在真实 Window 上拦截一条允许接管的同源 push，浏览器可以在提交前运行回调，再由 [controller.redirect](https://html.spec.whatwg.org/multipage/nav-history-apis.html#dom-navigationprecommitcontroller-redirect)把这次写入改为 replace。这个选择只作用于本次原生导航。它不会自动排队等待另一个窗口里的操作，也不会自动把框架对 History 的写入加入自己。

| 实测入口 | 插件中 window.navigation 的归属 | 插件创建的可见链接实际导航到哪一层 | 在收到事件的位置直接 redirect 的代价 |
| --- | --- | --- | --- |
| with 经典脚本 | 宿主 | 宿主 | 脚本与点击都可能换掉主题当前地址 |
| frame 经典脚本 | 子窗口 | 宿主 | 脚本只影响子窗口，点击仍可覆盖主题 |
| esm 外部模块，iframe 沙盒 | 子窗口 | 宿主 | 本轮与 frame 的目标一致，模块仍需单独核对其真实全局引用 |

在 Chrome 159 的三个 link 用例中，前进都能到 H3，但 H1 已经被 /B 取代，原本为 1 的 state.p 读不到了。插件脚本仍在 /app/，DOM 还是 A。**前进分支保留与当前主题记录完整是两项独立的验收条件。**

另看 with-early。脚本执行的原生导航对象也在宿主。先改插件的虚拟位置再提交宿主 replace，插件确实显示 B，两份 Promise 也都成功，代价仍是改写 H1。即使保存 state 字段，页面地址也已经改变。

## 4. 把调用限制在子文档，比较两种顺序

以下只看 iframe 脚本直接调用 `window.navigation.navigate('/B')` 的路径。浏览器支持提交前处理，宿主和子窗口都已安装观察器。实验入口只接管目标 /B、/C 的 push，记录内部 replace，不再次接管它。

### 4.1 先让插件写入，再让浏览器提交

忽略日志，frame-early 的关键逻辑相当于下面的代码。

```js
event.intercept({
  precommitHandler(controller) {
    plugin.push('/B')
    controller.redirect(event.destination.url, { history: 'replace' })
  }
})
```

[iframe 的 patchRouter](../../packages/micro-app2/src/sandbox/iframe/router.ts#L24-L46)先保存原生 history.replaceState，之后才改写子窗口的 History。回到第 2 节第 2 步就会发现，pure 下插件的 push 仍可能在同一个真实子窗口发起另一次 replace。

```text
第一次 push     navigate → prepare
插件调用        history.pushState('/B')
第一次导航      signal 已中止
第二次 replace  navigate → currententrychange
框架           current 写入 /B → micro-before
插件           pushState 返回 → 文本 B
旧回调继续       调用 controller.redirect
第一次导航      committed 与 finished 都以 AbortError 拒绝
```

这不是推测出来的竞争。frame-early、esm-early 都有两次 navigate，类型分别为 push、replace。旧回调中的 JavaScript 仍能继续运行，原导航的 handler 已没有执行。最终的 /B 来自第二次写入。因此单看地址与组件都正确，还无法推出最初那次调用成功。

### 4.2 先让浏览器提交，再让插件写入

把调用放到普通 handler，在 frame-follow 和 esm-follow 中得到另一组结果。

```text
prepare                 原生目标改为 replace
currententrychange      真实子窗口 /B，框架 /app/，DOM A
handler                 插件再次 pushState('/B')
组件更新后               真实子窗口 /B，框架 /app/，DOM B
原生调用                 committed 和 finished 均成功
```

为什么漏了一次框架更新？回看[子窗口安装微应用 History 时传入的 location](../../packages/micro-app2/src/sandbox/iframe/router.ts#L30-L35)及[相同路径的短路判断](../../packages/micro-app2/src/sandbox/router/history.ts#L69-L74)。比较用的是已经变为 /B 的子窗口位置。再次写入 /B 时，目标与当前位置相等，updateMicroLocation 根本没有运行。观察记录里也没有 micro-before。

这是一个维护时很容易误诊的反例。等一轮 nextTick 并不会补出一次根本没有安排的框架更新。若自行删掉外层判断，[内部还会比较 from 和 to](../../packages/micro-app2/src/sandbox/router/location.ts#L384-L389)，此时再读 from 已经来不及恢复 /app/。需要在真实地址改变之前保存旧值，提交后用明确的前后状态同步框架记录，同时避免再次写浏览器。

## 5. 守卫拒绝和中断，为什么删掉最近那一条不够

### 拒绝发生得太晚

Chrome 159 的 reject 在任何插件写入前就让 precommitHandler 失败。三套入口都停在 A，H1 和 H3 完整。abort 则先调用插件，再主动抛出 AbortError。with-abort 的宿主导航确实被拒绝，但插件脚本、框架记录和文本都已经是 B。iframe 中还会出现上一节的 replace 重入。三个 abort 用例的原生 Promise 都拒绝，仍没有自动回滚插件。

如果再写回 A 呢？compensate 先更新到 B，隔一个任务后用相同入口重新写回 /app/，最后恢复文本 A。所有五列的最终读数都可恢复。翻开 trace，两个 micro-before 已经依次看见 /app/ → /B、/B → /app/。第二个回调里，框架记录已经回到 /app/，DOM 仍然显示 B。若第一个回调触发埋点或发出业务请求，第二次写入无法自动撤销它。这一实验记录真实通知，未发送业务请求。

### 第一次导航醒来时，第二次已经完成

让 B 的提交前回调等待一个受控 Promise。等到下一个任务再发起 C。等 C 的两个 Promise 都结束后，测试器才放行 B。没有依赖两次请求谁更快。

| Chrome 159 的 frame 用例 | B 恢复时的观测 | 最终真实子地址 | DOM | 框架 current |
| --- | --- | --- | --- | --- |
| unsafe | signal.aborted 为真，序号过期，仍调用插件 | /B | B | /B |
| fenced | 同样的信号与序号，跳过旧写入 | /C | C | /app/ |

B 的两个原生 Promise 都被拒绝，C 的两个都成功。浏览器已经判定赢家，旧的异步函数仍能写回来。fenced 修复了过期回调覆盖 C，框架记录仍受同路径短路影响。with-unsafe 更能看清两个状态源，宿主已经是 /C，插件却回到 /B。

下面是检查点示意。它只适合完全由运行时控制、还未产生可见写入的一段准备工作。

```js
async function prepare(instance, event, controller, target) {
  const generation = instance.generation
  const request = ++instance.request
  const valid = () => !event.signal.aborted &&
    !instance.closed && generation === instance.generation &&
    request === instance.request

  const accepted = await instance.check(target, event.signal)
  if (!valid() || !accepted) {
    throw new DOMException('Navigation cancelled', 'AbortError')
  }
  controller.redirect(target, { history: 'replace' })
}
```

实验的 fenced 只检查 signal 与本次请求序号。上面另加了生命周期检查，供实例销毁和重新挂载时使用。若路由器在 check 内部早已改写状态，等它返回以后才验序号就太晚了。每一个能写入的参与者都需要能停止旧请求。使用同一个全局锁还会把无关插件的切换一并阻塞。

## 6. 哪些地方值得从底层改

先从最小可行的情况入手。对明确归属的普通链接，宿主能在派发期取消默认导航，再决定是否交给该插件现有入口。delegate 与 refuse 用真实组件创建的锚点作为来源，在宿主校验精确节点和可取消性。delegate 在微任务里调用插件，三个入口都保住 H1、state.p 和 H3，并显示 B。refuse 根本没有调用插件，仍显示 A。两款浏览器结果相同。这里没有原生脚本调用方在等待 committed 和 finished，映射和插件入口均由探针明确提供。

若要进一步改造 MicroApp 本身，建议先划分以下职责。这些是设计推导，当前框架并没有这些新的接口。

| 阶段 | 需要掌握的信息 | 何时允许进入下一步 |
| --- | --- | --- |
| 识别 | 真实目标窗口、所属实例、宿主保留入口、导航来源 | 没有归属证据，不把宿主导航归给插件 |
| 准备 | 保存旧路径、路由状态、实例代次。通过适配器执行真正有否决权的检查 | 准备过程能避免外部写入，且结果仍属于最新请求 |
| 写入 | 选择一处负责真实位置。若浏览器将执行 replace，框架就不能再发起一次原生 replace | 遇到 signal 中断或丢失实例所有权，停止尚未执行的动作 |
| 同步 | 使用准备期保存的 from 与确认后的 to 更新框架记录，通知实例，核对视图 | 处理重复通知、重入与异常，明确哪些回调可以读到过渡状态 |
| 失败处理 | 区分尚未提交、已提交但渲染失败和已被新请求接管 | 只允许当前拥有写入权的请求补偿，禁止旧请求覆盖新页面 |

这套拆分能解决框架自己制造的第二次写入、同路径漏通知和部分过期回调。它还不能把 Vue、React、浏览器和第三方监听器变成一起提交的参与者。尤其不要把已有同步 History 方法改成一个等待守卫完成的异步函数。调用者在下一行同步读取 location 的结果会随之变化。

### 两款浏览器对照

| 场景 | Chrome 159 | Edge 139 |
| --- | --- | --- |
| frame-reject，准备时就拒绝 | 回调执行，留在 A，H3 保留 | 回调没有运行，原 push 成功，子地址 /B，DOM A，H3 丢失 |
| frame-follow，提交后同步插件 | replace，DOM B，框架仍在 /app/，H3 保留 | push，DOM B，框架仍在 /app/，H3 丢失 |
| frame-unsafe 与 frame-fenced | B 被中断，可以检验旧任务何时恢复 | 没有挂起 B 的提交前回调，B、C 两次原生 push 都成功。不能据此判断过期检查有效 |
| frame-delegate 与 frame-refuse | 两条策略都保持主题和前进分支 | 相同，未使用 precommitHandler |

仅检测 `event.intercept` 函数存在不够。应在独立测试文档验证准备回调确实运行、拒绝确实不提交、replace 确实不新增历史项。没有验证通过时，不要在真实主题上先放行一次 push 再试图恢复。若无法识别插件现有入口，也不能在取消原操作后承诺等价完成。

## 7. 怎样复核 39 组框架用例

进入实验包的 micro 目录。先核对记录，再按需重采样。Node.js 22，重采样需要本机已有 Chrome 或 Edge 和相同的 MicroApp 构建。

```powershell
node check.cjs
$repo = 'D:/appinside/freelog-runtime'
node run.mjs $repo frame-delayed frame-early frame-follow frame-unsafe frame-fenced frame-compensate frame-link frame-delegate
node check.cjs part-chrome-159.json
```

按实际浏览器更换文件名，可用 HANDBOOK_BROWSER 指定可执行文件。去掉用例名会覆盖对应完整记录，应在实验包副本里操作。check.cjs 使用两个实测版本的行为作为预期，遇到其他版本会提示先检查行为。

- 每个入口运行 sync、delayed、thrown、reject、early、follow、abort、unsafe、fenced、link、delegate、refuse、compensate。with 运行经典脚本，frame 在 iframe 沙盒运行经典脚本，esm 在 iframe 沙盒执行外部模块。全部使用 pure。
- entry.js 暴露真实插件作用域里的 history、location 和 navigation 调用。host.mjs 注册两层监听、框架 beforeEach 和可控等待。run.mjs 在两个回环端口运行，锚点使用浏览器调试协议的鼠标输入。before、after、forward 分别记录页面和实际浏览器历史。
- trace 的最后一列按采样时刻读取 host、raw、script、current、view。paint-model 表示 DOM 文本写入后的同步读数。没有记录合成器帧。测试器等待操作信号后另等 50 ms，再执行公共前进并等 130 ms。时间只用于取样。
- Chrome 159.0.8154.113 的 39 组通过 801 条检查，Edge 139.0.3405.102 的 39 组通过 763 条检查。包括故意触发的错误与中断。两者都是 Chromium。所用 `packages/micro-app2/lib/index.esm.js` 的 SHA-256 为 `e2fbbef4c38ac26a4839f9fea0f0a03832dda81e7f6b73282e851282e72f1a36`。

[继续读 qiankun 3](../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3) · [回到双框架对照](../framework-comparison/22-precommit.md) · [查看真实主题和插件](../framework-comparison/23-precommit-lab.md) · [MicroApp 目录](README.md)
