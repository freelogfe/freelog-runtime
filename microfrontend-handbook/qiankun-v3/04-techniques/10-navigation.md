# D10 应用激活与私有历史能否独立实现

[七篇目录](../README.md)　/　D 篇　隔离方案及其实现原理　/　4 节

产品给出两个要求。读者把书籍链接发给朋友，朋友打开后落在同一章。读者在评论插件里连续查看十条回复，按浏览器返回应直接回书架。要满足这两句话，首先要决定浏览器返回在每一步究竟应该回到哪里。

<a id="d10-1"></a>

## D10.1 路由归属

先修　[C14.4 导航与异步提交](../03-browser/14-bundlers-and-routers.md#c14-4)　·　[D9.3 旧提交防护](09-effects.md#d9-3)

把位置拆成三层。顶层 URL 指明用户可以分享的内容。应用激活规则决定哪些应用应该出现。已经挂载的应用可以在内部继续导航。

```text
浏览器   /shelf  →  /books/12/page/7  →  /books/12/page/8
                         ↓ 激活主题与右栏
插件栈                  /list  →  /comment/31  →  /reply/9
```

现在把右栏的三步也写进真实历史。系统后退就会优先遍历最近的插件记录。改成 hash，记录仍可能出现。改成 replaceState，虽未增加数量，却可能覆盖主题的地址和 state。即使事后改回原地址，已经丢失的前进分支也未必能找回来。

设计一个有鉴别力的测试。在单独标签页依次进入书架、书 A、书 B，后退到 A。此时浏览器本来能前进到 B。在插件内部跳两次并返回一次，再按浏览器前进。如果到不了 B，真实历史已受到影响。只读 history.length 看不出这个错误。

<a id="d10-2"></a>

## D10.2 虚拟历史

先修　[D10.1 路由归属](#d10-1)

给每个插件实例一份数组和一个指针。先处理合法 URL 的解析与边界，随后只改变本实例的数据。下面代码可以原样运行，刻意把 API 起名为 memory，避免与浏览器 History 的事件语义混淆。

```js
function memory(start = '/') {
  const base = new URL('https://plugin.invalid/')
  const list = [{ url: new URL(start, base).href, state: null }]
  let at = 0
  const readers = new Set()
  const read = () => structuredClone(list[at])
  function notify(type) {
    for (const fn of [...readers]) fn(type, read())
  }
  function write(path, state, replace) {
    const url = new URL(path, list[at].url)
    if (url.origin !== base.origin) throw Error('只允许内部地址')
    const item = { url: url.href, state: structuredClone(state) }
    if (replace) list[at] = item
    else { list.splice(at + 1); list.push(item); at++ }
    notify(replace ? 'replace' : 'push')
  }
  return {
    read,
    subscribe(fn) { readers.add(fn); return () => readers.delete(fn) },
    push: (path, state = null) => write(path, state, false),
    replace: (path, state = null) => write(path, state, true),
    go(n) {
      if (!Number.isInteger(n) || !n || !list[at + n]) return
      at += n
      notify('traverse')
    }
  }
}
const r = memory('/list')
const off = r.subscribe((kind, x) => console.log(kind, new URL(x.url).pathname))
r.push('/notes/1')
r.push('2')
r.go(-1)
r.push('/new')
r.go(1)
off()
```

预期依次为 /notes/1、/notes/2、/notes/1、/new。最后一次 go(1) 无事发生。状态复制先于指针改变，给 state 传入无法克隆的函数会失败，不应留下半条新记录。这里内部通知是同步的，go(0) 没有刷新，push 通知也不是原生 popstate。适配路由器时必须尊重对方的调用约定，避免一次业务跳转被重复计数。

再试把它接到一个已经读过真实 location 的旧路由器。若它从真实 location.pathname 读取，却向内存 history 写入，第一次跳转后读回的值就与目标不同。还需处理 search、hash、href、相对 URL、assign、replace、reload 和事件来源。真实 Window 上有浏览器控制的属性和默认行为。仅替换一个 JS 对象覆盖不了全部入口。能改应用时优先注入路由器支持的内存实现。

<a id="d10-3"></a>

## D10.3 原生导航

先修　[D10.2 虚拟历史](#d10-2)　·　[C12.2 浏览器默认动作](../03-browser/12-navigation-and-io.md#c12-2)

假设你还希望普通链接也走私有栈。可以在插件根上对 click 做委托，找到最近的 a，确认事件尚未取消、主键、无修饰、无下载、同窗口且 URL 落在允许范围，再取消默认动作并交给内部路由。不能把浏览器打开新标签的操作也当成内部跳转。

表单还有提交者、校验、有效 action 与请求体。脚本直接设置 location、浏览器刷新与系统返回也不经过根节点 click。把所有链接替换成 div 会丢掉键盘和浏览器交互。想扩大观察面，可以检查 Navigation API 的 navigate 事件。先确认目标是否由本应用负责，再查 canIntercept、cancelable、导航类型与信号。

注意 `intercept` 让浏览器按应用提供的处理器执行导航，它仍然参与浏览器自己的提交过程。把插件的链接一律交给 intercept 不能自动得到一份私有历史。需求是顶层历史完全不动的内部操作，应在原生提交前由插件路由器消费。不能可靠接管时明确保留浏览器行为。

<a id="d10-4"></a>

## D10.4 提交协议

先修　[D10.3 原生导航](#d10-3)

剩下的问题发生在一个目标允许提交，但尚未准备好时。假设在检查登录期间已经把 DOM 切成第 8 页，用户取消登录。恢复 URL 无法自动恢复旧组件的输入框和焦点。一个更好的顺序是先准备数据，再确认导航，最后提交可见界面。

```js
function navigatorFor(stack, allowed, prepare, render) {
  let latest
  return async function go(to) {
    latest?.abort()
    const request = latest = new AbortController()
    const ok = await allowed(to)
    if (request !== latest || !ok) return false
    const view = await prepare(to, request.signal)
    if (request !== latest) return false
    stack.push(to)
    if (request !== latest) return false
    render(view)
    return true
  }
}
```

这段内存栈例子只解决迟到和部分重入。prepare 应保持旧视图可用，调用者处理拒绝。同步订阅可能在 push 内触发下一次导航，render 也可能抛错。需要更强保证时，把指针和视图模型放进同一份不可变状态，完成所有可能失败的准备后再发布一次，明确界面失败时的恢复策略。

原生导航的提交点由浏览器掌握。支持相应功能且允许取消的事件中，`precommitHandler` 可在提交前做守卫和准备，拒绝时不提交，必要时按条件重定向。`handler` 负责提交之后的工作。每次异步返回仍需检查 signal 和目标。守卫若依赖已经更新的真实地址，就会要求一个尚未发生的事实，应该改为读取目标参数。参见 [MDN 对提交前处理的说明](https://developer.mozilla.org/en-US/docs/Web/API/NavigateEvent/intercept)。

实际核对时，在 navigate、准备完成、currententrychange、路由器通知、组件提交、下一帧各记录 URL、驱动器、DOM 和私有指针。旧浏览器可能忽略新选项，不能仅靠调用没有抛错判断生效。用一次可控的推迟和一次拒绝测能力，未确认时保留框架自身的守卫。不要承诺所有脚本在每个观察点都能看见四者同步。

### 本章验收

模拟慢 8、快 9，先完成 9，再放行 8。最终应停在 9，8 没有生成记录。拒绝守卫时没有新项。整页登录回跳只携带经校验的主题地址与必要的恢复标识，原来的函数不能跨文档复活。最后执行第一节的前进分支测试，验证插件操作没有损坏浏览器本来的回程。

---

[← D9 如何约束任务、订阅和长寿命资源](09-effects.md)　·　[七篇目录](../README.md)　·　[E1 搭出一个能启动和关闭应用的宿主 →](../05-build/01-registry.md)
