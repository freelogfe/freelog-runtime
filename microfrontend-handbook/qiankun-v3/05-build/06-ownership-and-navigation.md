# E6 把路由、通信和资源释放接起来

[七篇目录](../README.md)　/　E 篇　从零组装微前端内核　/　4 节

在实验页让左栏等第 99 页，立即关闭并重开左栏，然后放行。为什么旧请求明明成功了，新书仍停在 7？

把完成一件工作所需的条件写出来。结果属于这一份实例、属于仍在使用的这次挂载、属于当前用户和当前业务意图，并且资源授权仍然有效。只检查其中一个条件，其他变化都可能让旧结果混进来。

<a id="e6-1"></a>

## E6.1 统一所有者

先修　[E5.4 动态与重挂](05-dom-and-css.md#e5-4)　·　[D9.4 跨应用能力](../04-techniques/09-effects.md#d9-4)

先追实验中的真实路径。点击“等第 99 页”，宿主的 delayed 把 Promise 的完成函数保存在 pending。阅读器在 await 处暂停。用户关闭后，slot 立即更换 ticket，旧 signal 同时失效。随后才轮到组件卸载、环境清理、根节点移除。重开后，旧完成函数仍在 pending，用户点击“放行”时它仍能触发续体。

```js
// app.mjs 中的关键路径
const value = await ctx.delayed()
if (ctx.valid()) await history.push(value)
```

这里有意选择不能取消的模拟任务。旧 ctx 的 valid 关闭在原先的 ticket 上，新实例即使同名同位置也不会得到同一对象。若去掉检查，旧回调可能修改断开树里的旧按钮。只看新页面仍显示 7 就下结论会犯错，还应该检查旧回调是否调用过保存接口。所有对外提交都要做相应的有效性判断。

给这套设计增加 KeepAlive 时，要把实例资源和挂载资源分成两层。实例存模块状态、可复用定义和账户范围。每次显示新建监听、浮层、可见任务和挂载凭证。临时停用时只结束第二层，恢复时再建。最终销毁两层都收回。实验里的“重开”走完整销毁再创建，不能当作验证 KeepAlive 已实现。

<a id="e6-2"></a>

## E6.2 主题与插件导航

先修　[E6.1 统一所有者](#e6-1)　·　[D10.4 提交协议](../04-techniques/10-navigation.md#d10-4)

[history.mjs](lab/history.mjs) 把 D10 的通用栈缩小成页码。A 与 B 各调用 pages 一次。每次 push 先递增导航序号，再等守卫。go 或 stop 使之前的守卫失效。

```js
const { pages } = await import('/history.mjs')
const seen = []
const stack = pages(7, n => seen.push(n))
const wait = Promise.withResolvers()
const slow = stack.push(8, () => wait.promise)
await stack.push(9)
wait.resolve(true)
console.log(await slow, stack.read(), seen) // false 9 [9]
```

旧的 8 没有出现在历史里。把指针退回 7，再推入 10，前进也找不到 9。这些动作没有读写顶层 window.history。守卫收到的参数是目标页，避免读取尚未提交的当前页。

真实网站还需要公开地址。可以把主题的公开选择留在宿主，让它在有效的路由提交后调用 slot.open。以下为接线示意，实验页的查询串仅用来选择构建物。

```js
async function followAddress(slot, current) {
  const url = new URL(location.href)
  const page = Number(url.searchParams.get('page'))
  if (!Number.isSafeInteger(page) || page < 1) return slot.close()
  return slot.open('reader', { start: page, delayed: current.delayed })
}
// 首次调用一次。pushState 成功后由发起方显式调用，遍历时监听 popstate。
// 离开主题时解除订阅，刷新时由服务器把合法深链送回相同入口。
```

若一次操作须先登录，原窗口仍在时重新核对会话和当前意图再续办。整页回跳则重新建立状态，只从已校验的本地路由和业务标识恢复，不能重放任意回跳地址或旧的购买函数。本实验不连接线上登录、签约和授权服务。

<a id="e6-3"></a>

## E6.3 通信与失效

先修　[E6.2 主题与插件导航](#e6-2)

给宿主加一个会话编号。用户退出、账号切换、授权失效时由相应的受信任服务通知宿主更新编号，再拒绝来自旧编号的结果。把这个检查放在宿主的能力函数中，而不只依赖插件自律。

```js
function progressCapability(ctx, session, store) {
  const issued = session.generation
  return async page => {
    if (!ctx.valid() || issued !== session.generation) return false
    const next = await store.prepare(page)
    if (!ctx.valid() || issued !== session.generation) return false
    store.commitLocal(next)
    return true
  }
}
```

假设 prepare 在第一个检查后暂停。账号切换发生在中间，第二个检查能挡下旧本地提交。若 prepare 本身已经把进度发给服务器，后面的 if 撤不回请求。写入接口还需要在服务端验证用户、资源与请求条件。订阅型 SDK 应返回可解除的函数，直接登记在 ctx.onClose。同步快照、长寿命订阅和不可撤销动作要分开设计。

<a id="e6-4"></a>

## E6.4 集成退出

先修　[E6.3 通信与失效](#e6-3)　·　[E4.4 交付生命周期](04-script-runners.md#e4-4)

把清理顺序用一条实际失败路径核对。surface 创建 section 和 overlay 后马上登记删除动作。模块执行器再登记窗口槽位和各个地址。调度器拿到实例后登记 dispose，在调用 mount 前登记 unmount。挂载期间按钮监听和 UI 根继续登记。逆序关闭时，最后登记的组件最先退出，DOM 根最后才删。

若两份样式共享一个下载，退出一栏只退它的订阅。若只剩一个使用者，才考虑中止传输。若某个清理本身抛错，lifetime 会尽量继续执行并汇总。对照 kernel.test.mjs，把失败分别放在 bootstrap、mount 和清理内，核实哪些动作已经取得、哪些从未开始。

还有一个有意保留的成本。实验里的 pending 由宿主保存，直到用户点放行或整个页面结束。不断发起又不放行就会持续保留完成函数。阻止写错和释放内存是两个验收项。生产任务需要有结束条件、取消接口或明确的上限。

### 本章验收

连续做“左栏请求、重开、放行”。第一次仍为 7，再让新左栏主动请求并放行，应变成 99。右栏仍能从 42 翻到 43。检查真实地址没因翻页而改变。最后把上面会话编号在 await 期间增加，预期 commitLocal 计数为零。说明最后一项为什么只能验证本地提交。

---

[← E5 让真实页面能同时承载两份应用](05-dom-and-css.md)　·　[七篇目录](../README.md)　·　[E7 接入真实 Vue 和 React，检验教学内核 →](07-integration.md)
