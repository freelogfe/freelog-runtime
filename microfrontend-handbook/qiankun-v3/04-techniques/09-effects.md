# D9 如何约束任务、订阅和长寿命资源

[七篇目录](../README.md)　/　D 篇　隔离方案及其实现原理　/　4 节

左栏 A 翻到 8，右栏 B 仍在 42。关掉 A 后，自动翻页应停止，两栏共用的推送应保留，A 的旧请求即使回来也不能覆盖后来打开的页面。三个现象对应三种不同的责任。

<a id="d9-1"></a>

## D9.1 登记和反向操作

先修　[D2.4 运行后留下什么](02-global-sandbox.md#d2-4)　·　[C12.3 网络与并发](../03-browser/12-navigation-and-io.md#c12-3)

从一条引用链开始。`setInterval(() => page++, 1000)` 调用完成后，浏览器保存的是回调。下一秒访问的是回调闭包里的 page。撤下右栏的 DOM、替换全局对象，都没有解除浏览器与回调的联系。另一个方向也成立，删掉页面节点后，若没有其他可达路径，该节点与自身监听器形成的环并不会单凭循环永久存活。

最容易找到所有者的时刻是创建资源时。给每次挂载准备独立的登记簿，拿到资源就存入释放它所需的反向操作。

| 取得的东西 | 离开当前界面时 | 再打开时 |
| --- | --- | --- |
| 周期任务、动画帧 | 用 ID 清理或取消，阻止回调继续安排下一轮 | 业务决定是否从上次进度重新启动 |
| 窗口监听 | 留下目标、类型、实际函数和捕获位，逐个移除 | 用新挂载的目标重新绑定 |
| Observer 实例 | disconnect，另外处理此前排队的业务动作 | 重新观察新的节点 |
| 独占的请求、Worker、连接 | 发取消信号、terminate 或 close | 新建任务，不能把已结束的连接当作暂停 |
| 共用的批注推送 | 归还这次订阅，不直接关闭整条连接 | 重新订阅，可能要补读历史消息 |

如果业务可改造，就显式传入登记簿。若业务只能照旧调用 window 上的方法，就要在它取得函数前放入实例专用的包装器。这两个方案都需要知道资源是哪一刻取得的。工具库若提前保存原生函数，之后从旧引用调用，改窗口属性就看不见它了。

拆除时先标记关闭，再按安装的逆序逐项调用。新登记若刚好发生在清理过程中，应该直接拒绝或立即释放。某一项抛错仍要继续其他项。已经发给服务端的写请求则需要业务补偿协议，登记簿无法撤回既成事实。

<a id="d9-2"></a>

## D9.2 异步上下文

先修　[D9.1 登记和反向操作](#d9-1)

宿主若把 current 设为当前应用名，希望服务在异步返回时还能读到它，会在最普通的双栏操作里失效。以下代码使用原生 async 函数，在支持顶层 await 的控制台中运行。

```js
let current
const left = Promise.withResolvers()
async function read(who, work) {
  current = who
  await work
  return [who, current]
}
const a = read('A', left.promise)
const b = read('B', Promise.resolve())
left.resolve()
console.log(await Promise.all([a, b]))
```

打印 `[['A','B'], ['B','B']]`。A 和 B 各有参数绑定，外面的 current 却只有一份。B 安排了恢复动作，随后 A 也安排了恢复，两者读到的最后写入都是 B。Promise.all 按传入顺序摆放结果。即便交换谁先完成，先写 A 再写 B 这一事实也不会变。

给同步调用包一层 try/finally，返回 Promise 的那一刻就恢复 current，会恢复得太早。如果改成等 Promise 结束才恢复，两个调用又可能按进入顺序退出，无法依靠后进先出的调用栈复原共享变量。

那就包装所有 then 呢？用一个局部实验检验前提。

```js
const p = Promise.resolve(42)
const original = p.then
let count = 0
p.then = function (...args) {
  count++
  return original.apply(this, args)
}
await p.then(x => x)
await p
console.log(count) // 1
```

第二个 await 对这里同一环境、原构造函数未改变的原生 Promise，可以通过规范内部的反应登记直接安排恢复。只有显式的属性调用被包装捕获。换成普通 thenable，语言又要访问它的 then。Zone.js 一类工具通过覆盖多个异步入口扩大可见范围，具体还要看原生 await 是否经过转换、回调从哪条入口进入、代码是否提前取走了方法。单靠修改公开的 then 无法覆盖每条路径。

如果双方都能改接口，显式传入实例参数最容易记录。若不希望每次业务调用都传名，就在创建服务时闭包绑定身份。两种方式都能保持现有任务的执行次序。

<a id="d9-3"></a>

## D9.3 旧提交防护

先修　[D9.2 异步上下文](#d9-2)

认出了 A，还要看是第几次 A。一次打开里面也可能连续发出两次翻页请求。创建一把只供当前展示位置使用的提交权限，逐步收紧判定条件。

```js
function slot() {
  let active
  return function open(write) {
    const previous = active
    const view = { request: null }
    active = view
    previous?.request?.abort()

    return {
      async show(read) {
        if (active !== view) return
        const last = view.request
        const task = new AbortController()
        view.request = task
        const valid = () => active === view && view.request === task
        last?.abort()
        if (!valid()) return
        try {
          const page = await read(task.signal)
          if (valid()) write(page)
        } finally {
          if (valid()) view.request = null
        }
      },
      close() {
        if (active !== view) return
        active = null
        view.request?.abort()
      }
    }
  }
}
```

两个新对象就是不会重复的挂载编号与请求编号。先替换身份再 abort，因为取消监听可能同步重入。旧结果即使忽略 signal，也必须在写入前重新通过检查。模型让异常返回给调用方，若要显示错误，也要在仍能检查身份的地方做相同判断。finally 也要验身份，免得旧请求把新加载标记清空。

如果两栏共用同一份下载，就要让每个读者有自己的票据。底层控制器由共享服务持有。归还时先从 Set 删除该票据，确实删除成功且剩余数量为零时，才终止底层工作。不要把 A 的信号直接绑定到共用网络连接。

<a id="d9-4"></a>

## D9.4 跨应用能力

先修　[D9.3 旧提交防护](#d9-3)　·　[B5.4 平台能力](../02-isolation/05-resources-and-trust.md#b5-4)　·　[C12.4 持久状态](../03-browser/12-navigation-and-io.md#c12-4)

一次跨应用调用可以拆成四种契约。同步读页码返回数字。异步读正文返回 Promise。事件订阅保存回调并返回只释放该登记的函数。关闭时先使服务失效，再退订，最后丢弃缓存。若外部已经拿到了真实可变对象，清空服务里的指针也收不回旧引用。需要可撤回的写权限时，传入每次都检查会话的函数。

同窗口可直接传函数和对象，但宿主定义的函数仍按自己的定义环境查找变量。跨源窗口若用消息传递，就要约定请求号、挂载号和应答，验证来源窗口与 origin。结构化克隆不能直接把普通函数送过去，可以用订阅编号代替，关闭后让迟到消息找不到有效登记。同步页码若改为读取本地快照，接口还要说明更新滞后，这与同步读取另一窗口的最新值有区别。

### 本章验收

在上面定义 slot 的同一环境中继续运行。

```js
const seen = []
const openA = slot(), openB = slot()
const a = openA(n => seen.push(['A', n]))
const b = openB(n => seen.push(['B', n]))
const slow = Promise.withResolvers()
let signalA
const pending = a.show(s => { signalA = s; return slow.promise })
a.close()
await b.show(async () => 42)
slow.resolve(7)
await pending
await openA(n => seen.push(['新 A', n])).show(async () => 8)
console.log(signalA.aborted, seen)
```

答案是 `true` 和 `[['B',42],['新 A',8]]`。检查第一个值才知道曾要求取消。看到 B 的提交才能证明没有连带关闭。最后让旧读取真的返回，才能检验旧结果是否被拒绝。

---

[← D8 动态 CSS 如何跟随应用一起加载和释放](08-style-pipeline.md)　·　[七篇目录](../README.md)　·　[D10 应用激活与私有历史能否独立实现 →](10-navigation.md)
