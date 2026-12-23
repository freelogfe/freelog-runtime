# 从一次点按推导原子提交，浏览器到底替我们锁住了什么

[上一课 · Navigation API](native-navigation.md) · [MicroApp](../../microapp/21-precommit.md) · [qiankun 3](../../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3) · [方案对比](../../framework-comparison/22-precommit.md) · [实测记录](../../framework-comparison/23-precommit-lab.md)

读者停在列表 L，点击作品 A。某段代码在渲染详情时读了一次 location.search，结果拿到列表参数。你把更新组件挪到提交之后，另一段监听 currententrychange 的代码又读到了旧列表。

这两个错误刚好相反。理解它们的第一步，是写出我们希望哪些变量同时改变。

## 1. 先在纸上画出四个值

```text
                         浏览器 URL       路由器       DOM      插件局部历史
点击前                       L              L         L          [L]
通过后                       A              A         A          L [A]
拒绝后                       L              L         L          [L]
```

方括号表示游标。还有第五个值不应该动。主题公开历史里的当前位置 H、它的 state 和原本可前进到的作品 D 都要保留。即使四个值最终收敛到 A，D 被截断仍属于隔离失败。

“同时”至少可以有三种验收方法。

| 验收 | 在什么时候读 | 失败例子 |
| --- | --- | --- |
| 最终一致 | 等应用完成或拒绝，再核对各项 | 视图在 A，地址还在 L |
| 帧内一致 | 在浏览器下一次渲染机会读取 URL 与 DOM | 路由器多等两帧才允许切换，第一帧还在列表 |
| 对 JS 观察者原子可见 | 在任意允许执行的回调里读，只允许看到全旧或全新 | currententrychange 里已经是 A，但组件仍在 L |

requestAnimationFrame 给出的读数在绘制之前，不能证明显示屏上出现了相同画面。即使每次抽查的帧都正确，同步监听器仍有机会看到不一致。一条反例就足以推翻最后一项保证。

## 2. 先去掉框架，亲手制造两种错位

在专用本地 HTTP 测试页运行。每次从不带查询串的初始 URL 开始。选 early 或 late，点击打开，再点继续。不要在业务页面试验，旧浏览器可能忽略提交前选项。

```html
<!doctype html>
<meta charset="utf-8">
<select id="order"><option>early</option><option>late</option></select>
<button id="openBook">打开 A</button>
<button id="resume">继续</button>
<p id="screenView">L</p><pre id="output"></pre>
<script type="module">
const $ = id => document.getElementById(id)
const nav = window.navigation
const log = label => {
  const row = [label, location.search || 'L', $('screenView').textContent]
  $('output').textContent += JSON.stringify(row) + '\n'
}
let release
const wait = () => new Promise(resolve => { release = resolve })
$('resume').onclick = () => release?.()
if (!nav) $('openBook').disabled = true
nav?.addEventListener('currententrychange', () => log('当前项变化'))
nav?.addEventListener('navigate', event => {
  if (!event.canIntercept || !event.cancelable || event.navigationType !== 'push') return
  const early = $('order').value === 'early'
  event.intercept({
    async precommitHandler(controller) {
      if (early) {
        $('screenView').textContent = 'A'
        log('等候浏览器')
        await wait()
      }
      controller.redirect(event.destination.url, { history: 'replace' })
    },
    async handler() {
      if (!early) {
        log('等候组件')
        await wait()
        $('screenView').textContent = 'A'
      }
      log('处理完成')
    }
  })
})
$('openBook').onclick = () => {
  $('openBook').disabled = true
  const result = nav.navigate('?book=A')
  for (const phase of ['committed', 'finished']) {
    result[phase].then(() => log(phase), error => log(phase + ' ' + error.name))
  }
}
</script>
```

在支持提交前选项的环境里，early 等候时已经能读到 A 的 DOM，URL 还是 L。late 则先出现新 URL，DOM 仍是 L。把等待时间缩短到零能减小窗口。只要还有同步观察者，问题就没有消失。配套实验把这两次人工等待换成确定的测试步骤，在相同的位置读真实 Vue 和 React 组件。

## 3. 浏览器的提交边界

从 [HTML 的 navigate 事件派发算法](https://html.spec.whatwg.org/multipage/nav-history-apis.html#inner-navigate-event-firing-algorithm)和[提交步骤](https://html.spec.whatwg.org/multipage/nav-history-apis.html#commit-a-navigate-event)抽取本课涉及的同文档 push 路径。

```mermaid
flowchart TD
  A[浏览器派发 navigate] --> B[各监听器同步注册 intercept]
  B --> C[依次调用所有提交前回调]
  C --> D{返回的 Promise 都通过吗}
  D -->|拒绝或中断| E[原提交取消]
  D -->|通过| F[更新真实 URL 和当前历史条目]
  F --> G[派发 currententrychange]
  G --> H[调用普通 handler]
  H --> I{后续工作成功吗}
  I -->|成功| J[导航完成]
  I -->|失败| K[报告失败 已提交地址仍可见]
```

有四个很容易误判的时间点。

1. **派发时。** 在监听器同步执行期间决定是否使用 intercept。先 await 再决定可能错过窗口。提交前回调还要求事件可取消。不能拿一次系统遍历当作普通 push 任意改写。
2. **准备时。** 浏览器依次调用已注册的提交前回调，然后等待它们返回的 Promise。第一个开始执行没有赋予它最终决定权。另一个回调可以稍后拒绝。同一回调里给 DOM 赋的值、发出的请求或修改过的 store 都由应用自己负责。
3. **提交时。** 对本课重定向成 replace 的操作，真实地址在 currententrychange 时已经可见。这个事件是观测点。此时试图通过拒绝普通 handler 阻止提交已经太晚。
4. **完成时。** committed 和 finished 表达两个阶段。Promise 的状态和 .then 回调实际运行也要分开。不要靠先注册一个 .then 就断言它一定比所有事件监听器先执行。

### 一个守卫绕不过去的循环等待

假设 Vue 在 beforeResolve 中等浏览器提交，浏览器又在 precommitHandler 中等待整个 router.push。

```text
浏览器等 router.push 结束
  router.push 等 beforeResolve 放行
    beforeResolve 等 currententrychange
      currententrychange 必须在浏览器结束等待后才有
```

加超时能让失败尽快返回，无法让这次操作正确完成。要拆开两份承诺。

- 第一份准备结果在守卫走到约定停止点时完成。守卫提前拒绝、抛出异常、被替代或实例销毁时，也要让这份等待结束。
- 第二份代表路由器本次操作最终完成。在浏览器确认地址后放行路由。普通 handler 可以等待这份结果，检查重定向、重复导航和已取消的返回值。

这里还有一项前提。你能证明停止点之后没有新的否决者吗？本轮专门在运行时的 beforeResolve 后面又登记一个守卫。第一个等待已经通过，最后的守卫依然可以拒绝。这个条件必须通过接入设计来保证。

## 4. 为什么同一个事件循环也不能保证原子性

JavaScript 在一个普通函数执行途中不会无缘无故切走。但一个函数调用浏览器接口可以同步触发别的监听器。整个过程甚至无需跨越一个任务。

```text
第一个监听器     读 URL=A，路由=L，DOM=L
运行时监听器     调用下一步
后一个监听器     再读 URL、路由、DOM
微任务检查点     Promise 链和部分框架更新继续推进
渲染机会         读取这一刻的 DOM
```

如果“下一步”是 history 4 的同步回调，后一个监听器可能已经看见新画面。如果它是 Vue 2 的 next，路由可以已变，DOM 更新仍待执行。如果放行的只是一个 Vue Router 4 守卫返回的 Promise，路由和 DOM 都可能尚未变化。三条链分别在[帧实验](../../framework-comparison/23-precommit-lab.md)里核对。

为什么不用一个代理让所有读取都返回 A？持有原始 Location、原生 History getter、独立闭包或者 DOM 节点的代码仍能直接观察。把访问器全部替换还会改变对象身份和调用语义。即便只冻结画面，普通 JS 仍能读到不同状态。

## 5. 中断要分清发生在哪一边

| 时间 | 可以做什么 | 仍需处理什么 |
| --- | --- | --- |
| 尚未发布 | 结束准备等待，拒绝放行，取消关联请求，丢弃草稿 | 早已执行的守卫副作用 |
| 浏览器已提交，组件未确认 | 先确认当前条目和操作归属，再决定继续、展示失败或补偿 | 已经触发的监听器和 committed 结果 |
| 新导航 B 已经接替 A | 忽略 A 的迟到结果，结束旧任务 | 旧库是否仍持有可写入真实状态的回调 |
| 组件已显示，后续加载失败 | 保留明确的失败视图，或按业务语义开启新导航 | 返回原页属于第二次变更，不能清除观测历史 |

浏览器的 [AbortSignal 与导航中断](https://html.spec.whatwg.org/multipage/nav-history-apis.html#abort-the-ongoing-navigation)可以通知参与者停止工作。已进入任务队列的普通 Promise 回调仍可能执行。检查操作编号和实例代次要放在写入之前，不能只在发起请求前做一次。也不要通过全局改写 Promise、改变 async 函数返回值或阻塞事件循环来制造“同步”。

## 6. 学完后，先预测再打开回放

1. 守卫拒绝发生在 handler 中，调用者能否同时等到 committed 成功和 finished 拒绝？
2. 把发布逻辑注册成第一个监听器，就能保证所有持有原始对象的观察者都只看到一致结果吗？
3. 页面地址回到了 L，某个 watcher 已经执行两次。应当把它称为取消、补偿，还是从未发生？
4. 插件与主题共用同一文档时，即使成功改成 replace，覆盖的是哪一个窗口的当前条目？

带着这四个问题进入 [MicroApp 的三条路径](../../microapp/21-precommit.md)与 [qiankun 3 的调度](../../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3)。最后对照[宿主接入设计](../../framework-comparison/22-precommit.md)。
