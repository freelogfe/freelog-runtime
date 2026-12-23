# 06 导航、通信、退出和失败恢复

[目录](README.md) · [上一篇 · DOM 与 CSS](05-dom-css.md) · [横向对照](../framework-comparison/README.md)

同一个阅读器从第 1 章切到第 2 章，随后回到书架，再重新打开第 3 章。框架可能只挂载两次。要解释这个计数，需要先把 URL、应用是否活动、组件是否更新和加载结果是否还在分开。

## 先手动拆掉一个沙盒

暂时不用路由和框架。下面有一个对象、一棵页面子树、一个监听器和一个计数器。假设页面关了，哪一项会自动消失？在普通空白页运行，操作只发生在独立的测试元素和事件目标上。

```js
{
  const bus = new EventTarget()
  const stats = { count: 0 }
  const { proxy, revoke } = Proxy.revocable({ chapter: 7 }, {})
  const panel = document.createElement('section')
  document.body.append(panel)

  function onNext() {
    stats.count++
    panel.textContent = String(stats.count)
  }
  bus.addEventListener('next', onNext)
  const next = () => bus.dispatchEvent(new Event('next'))
  next()
  console.log(panel.isConnected, stats.count)      // true 1

  panel.remove()
  next()
  console.log(panel.isConnected, panel.textContent) // false "2"

  revoke()
  try { console.log(proxy.chapter) }
  catch (error) { console.log(error.name) }         // TypeError
  next()
  console.log(stats.count)                         // 3

  bus.removeEventListener('next', onNext)
  next()
  console.log(stats.count)                         // 3
}
```

```text
document → panel                   remove 切断这条关系
宿主 bus → onNext → panel、stats    回调还可以修改已分离的节点
proxy → 目标对象                    revoke 使后续代理访问失效
```

这三条关系可以独立存在。回调中没有任何一步需要重新经过 proxy，撤销代理无法使计数停止。把 `onNext` 改成先读 `proxy.chapter`，撤销后下一次会在回调内部抛错，**回调还是被调用了**。只有把监听从实际目标上移除，才能阻止后续正常派发调用它。实验刻意保留局部引用，不能据此推断何时发生垃圾回收。

### 给阅读器设计两种退出

第一种，用户只是暂时回书架，稍后还要回来。希望保留模块代码和可复用状态，但停止这一屏的监听和计时器。第二种，用户换了书或换了账号，原来拿到的操作能力也要失效。两个目标决定了为什么框架区分“结束一次挂载”和“终止整份执行环境”。

设想在课程 00 里创建的阅读器连续打开两次。每次运行入口时创建一个计数变量，每次挂载时给变量加一。

```js
function evaluateReader() {
  let visits = 0
  return {
    mount() { return ++visits },
    unmount() { /* 回收这一屏拥有的资源 */ }
  }
}

const first = evaluateReader()
console.log(first.mount())            // 1
first.unmount()
console.log(first.mount())            // 2
first.unmount()
console.log(evaluateReader().mount()) // 1
```

决定第二次读 2 还是 1 的是**拿回旧闭包还是重新求值**。这个模型还没有考虑真实框架中的重建失败、缓存淘汰或并发占用，先用它区分挂载与求值。后面看路由时只追两个问题。哪次地址变化要求结束这一屏？结束之后，有谁还持有原闭包？

## 1. 从 pushState 到应用切换

[导航监听](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/navigation/navigation-events.ts#L91) 包装原生 pushState 和 replaceState。先调用原方法，再比较 URL。默认 `urlRerouteOnly` 为 true，只有 URL 变化才补发带 singleSpa 标志的 popstate。仅改变 state 保持 URL 不变，不会命中这个默认的补发条件。原生前进后退、hashchange 另有事件入口。框架还会保存部分路由监听器，控制它们在重路由过程中的调用时机。

[应用活动判定](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/applications/apps.ts#L407) 支持函数或路径，数组按“任一成立”判断。字符串规则转为非精确路径匹配，构造被匹配的路径时去掉 search。依赖特定查询参数的激活条件可用函数明确表达。

[reroute](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/navigation/reroute.ts#L162) 计算需要加载、卸载、挂载和终止的应用。旧应用退出时，新的加载和初始化可以并行，真正挂载需要等旧应用退出并再次核对是否仍应活动。同元素仍受容器占用约束。切换中又发生导航时，必须以最后一次判定为准。

| 本轮路径 | `activeRule: '/watch'` | 观察到的应用级动作 |
| --- | --- | --- |
| /watch/1 | 命中 | 求值、bootstrap、第一次 mount |
| /watch/2?x=22 | 仍命中 | 没有追加一次应用挂载 |
| /home | 离开 | unmount |
| /watch/3 | 再命中 | 复用已求值入口，第二次 mount |
| /home | 离开 | 第二次 unmount，实验随后显式 unloadApplication |

地址内的章节变化要由子路由或业务输入处理。[historyListener](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/historyListener.ts) 主要接管存在的 `window.g_history.listen`，没有为每个插件造一套独立的历史。一个嵌入组件调用真实 pushState，仍可能改变整个宿主的后退路径。

## 2. 把初始化信息和变化信息分开送

| 时点 | 传入什么 | 注意事项 |
| --- | --- | --- |
| bootstrap | [冻结的 name、entry](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L78) | 同一加载结果只初始化一次，别在这里捕获首位用户的能力 |
| mount | 本次 props 和框架注入的 container | 绑定可见 UI、订阅宿主状态，保留取消函数 |
| update | 调用方更新的输入 | [没有自动追加 container](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L595)，子应用要实现 update，调用前检查句柄 |
| unmount | 生命周期 props 与当前 container | 先使旧异步结果失效，再解绑监听并销毁 UI 根 |

例如宿主将 `getSessionSummary` 和 `subscribeSession` 作为 props 传入。子应用挂载后读取一次公开摘要，保存订阅返回的释放函数，卸载时调用它。宿主在调用时验证该能力是否仍属于当前挂载。传递对象或函数会共享引用，不能把卸载视为自动撤销所有已发送的能力。

[当前公共入口](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/index.ts) 没有旧教程常写的 `initGlobalState` 导出。手动加载可通过 props、可选 update 和自行约定的订阅协议通信。[UI 绑定公共层](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/ui-bindings/shared/src/index.ts#L91) 仍把 name、entry、容器和 props 交给 loadMicroApp，组件封装不会自动增加消息语义。

## 3. 关闭时究竟调用哪一个方法

| 动作 | 操作范围 | 下一次打开 |
| --- | --- | --- |
| `handle.unmount()` | 当前挂载，正常执行卸载链 | 同一代仍可复挂 |
| 空闲缓存回收 | 处于空闲的加载结果 | 已有公开句柄的 mount 可重新建立内部周期 |
| `handle.unload()` | 主动终止所属整代，包括共享它的其他句柄 | 需要重新 loadMicroApp |
| `unloadMicroApp(name)` | 手动管理表中该名字下的各代 | 不影响其他名字的手动加载记录 |
| `unloadApplication(name)` | single-spa 管理的注册应用 | 注册仍在，路由若仍命中可能立即重新加载 |

[公开句柄](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L357) 上最初的 loadPromise、bootstrapPromise、mountPromise、unmountPromise 描述第一轮。再次挂载应 await 本次 `handle.mount()`，不要重新等待第一次已经完成的 mountPromise。主动卸载后重用旧句柄和自动淘汰后重用旧句柄的行为也不同。

## 4. 完整退出为什么可能还要等

[unloadGeneration](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L281) 先从可复用表摘掉这一代，发出停止和加载取消信号。接着等待已进入的操作完成，对仍处于 MOUNTED 的 parcel 补做 unmount，最后执行 dispose、清空内部引用并报告失败。

正常卸载链的顺序为 **beforeUnmount → 业务 unmount → 沙盒 unmount → afterUnmount → 在仍持有占用时清容器并释放**。因此 afterUnmount 能看见的 DOM 与 await 整个卸载后的 DOM 可能不同。

| 失败位置 | 处理与残余风险 |
| --- | --- |
| 等容器、流式获取、重播 HTML | 框架等待可观察取消信号。加载出错触发 dispose，保留首个失败原因 |
| 业务 mount 已进入后收到取消 | 无法强制打断用户 JS。需等已进入函数收尾，避免下一任在旧逻辑尚未结束时写入同一节点 |
| mount、update、unmount 钩子抛错 | [保护包装](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L424) 尝试拆补丁并释放占用。取消挂载且已经拿到占用时，保留给后续卸载链收尾 |
| 用户函数一直不返回 | 加载时限没有覆盖所有业务生命周期。外部超时报告不代表业务已经停止 |
| 外部任务保存了闭包 | 依赖业务取消和过期检查，浏览器中的监听或计时器可能继续调用旧函数 |

[错误处理导出](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/errorHandler.ts) 接到 single-spa 的错误通道。排查时一起保留句柄 Promise 的拒绝、生命周期阶段、元素引用、最后一次导航和下载状态。看到错误日志还不足以证明旧容器已交接。

## 5. 自测

1. 只改变查询参数，阅读器没再 mount。先检查活动规则是否始终成立，再看内部路由是否处理了参数。
2. 配置变了但第二次没有用新的 fetch。回到[实例复用条件](01-orchestration.md)，确认是否仍命中同一代。
3. 新页面收到了旧账号的异步结果。分别检查网络响应、模块闭包、宿主订阅和结果提交前的身份校验。只清 HTML 不能处理这四处引用。

[继续 · 01 由谁决定挂载与复用](01-orchestration.md) · [追踪晚到的任务](13-async-effects.md) · [回到源码导读](README.md) · [用同一份阅读器对照两个框架](../framework-comparison/README.md)
