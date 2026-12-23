# 01 两条入口、实例复用与容器占用

[目录](README.md) · [下一篇 · 流式加载](02-loader.md)

先在页面放一个 `<main>` 和一个 `<aside>`。阅读器 alpha 占着 main，用户又点击打开。第二个阅读器会复用、等待，还是并行出现？答案取决于调用入口、元素引用和前一个实例的状态。

## 先从一个会丢界面的顺序推导调度约束

假设阅读器 A 的退出包含一段关闭动画，等它结束才清空旧内容。宿主把同一个 main 立刻交给 B。按下列顺序在浏览器运行。

```js
{
  const slot = document.createElement('main')
  slot.textContent = '阅读器 A'
  const finishA = () => slot.replaceChildren()
  slot.textContent = '评论 B'
  finishA()
  console.log(slot.textContent) // 空字符串
}
```

即使 A、B 各有完美的全局代理，两个函数操作的仍是同一个元素。A 的清理删掉了 B 刚写好的内容。最容易想到的修正是“先清理，再让 B 用这个位置”。把 B 的下载也等到 A 退出才开始又浪费了网络并行。于是拆出**可以并行的准备**与**需要独占的写入**。

```text
时间 ───────────────────────────────────────────→
A     [使用 main][退出动画][清理 main]
B                [获取资源………………][占用 main][挂载]
C     [使用 aside，和 main 没有同元素冲突…………………]
```

这还只解决了容器。若 A 和 B 复用上一课同一个 `evaluateReader()` 的返回值，即便容器不同，它们仍可能争用同一份模块变量、窗口视图和释放表。反过来，给 A 和 B 各自重新求值，也解决不了上面清空同一元素的问题。

所以要分别问**是否复用这份执行结果**以及**谁有权在此刻写这个元素**。在 qiankun 的手动加载路径中，前者涉及 Generation，后者涉及容器占用。下文再看具体判定。

## 1. 先选谁来决定挂载

### 地址驱动

```js
import { registerMicroApps, start } from 'qiankun'

registerMicroApps([{
  name: 'alpha',
  entry: '/reader/',
  container: document.querySelector('main'),
  activeRule: '/watch',
  configuration: { sandbox: { styleIsolation: true } },
  props: { shelf: 'recent' }
}])
start()
```

[registerMicroApps](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/registerMicroApps.ts#L15) 过滤已经登记的名字，传给本仓库的 `@qiankunjs/single-spa`。`activeRule` 变成 `activeWhen`，`props` 变成 `customProps`。加载函数先指示 loading，等待框架启动，再把 `loadApp` 返回的工厂应用到容器。即使初始 URL 命中了应用，启动信号仍有意义。

`start(opts)` 的变量类型是 `StartOpts`，传给 single-spa。该版本路由应用的沙盒、请求和转换器看单个应用的 `configuration`。不要照旧版示例把所有加载配置塞给 `start`。同一次传入的重复 name 也别依赖过滤器兜底，过滤时比较的是先前的注册表。

### 组件或业务驱动

```js
import { loadMicroApp } from 'qiankun'

const box = document.querySelector('main')
const spec = { name: 'alpha', entry: '/reader/', container: box }
const a = loadMicroApp({ ...spec, props: { chapter: 1 } })
await a.mountPromise
const b = loadMicroApp({ ...spec, props: { chapter: 2 } })
await a.unmount()
await b.mountPromise
await b.unload()
```

[loadMicroAppCycle](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L401) 先选代，必要时启动 `loadApp`，框架还未启动就调用 `start()`，再经 [createHandle](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L470) 创建根 parcel。返回句柄时，不保证入口已经加载。上例调换两个 await 的顺序会形成等待环。B 在等 A 退出，业务却打算等 B 挂完才关闭 A。

`mountPromise` 代表这一次 parcel 的挂载结果。它没有承诺异步数据、图片和动画已经完成，也没有承诺 HTML 尾部一定写完。[下一篇](02-loader.md)用延迟尾部复现这个差别。

## 2. 把复用算法手算一遍

[findGeneration](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L159) 先按 name 取列表，再按 `generation.entry === entry` 筛选。这里做字符串比较。相对和绝对写法即使最终命中同一网络地址，也可能得到不同代。

| 优先级 | 条件 | 结果 |
| --- | --- | --- |
| 1 | 本代最近使用的容器或其队列中有同一个元素 | 加到这一代的队列，等待先前操作结束 |
| 2 | 已加载、无实例、无容器占用、加载阶段结束 | 优先最近空闲的一代，可以换容器 |
| 3 | 加载阶段已结束，所有仍在跟踪的实例最后一个请求均为 unmount | 选最近进入这类状态的一代，等待前任结束 |
| 4 | 其余代仍在别处工作，或没有候选 | 冷加载，另建执行环境 |

有两个常见误判。

- **传入了新 props，就会重新初始化。** 同一代共享 `bootstrapped.promise`、入口闭包及沙盒。bootstrap 只收冻结的 `{ name, entry }`。每次 mount 另外拿这次的 props 和容器。
- **改了 fetch 或沙盒选项，就会重新加载。** 配置、生命周期钩子、账号和权限都没有参加上述筛选。选中旧代就沿用原加载工厂。若加载策略必须改变，应先终止相关代，并核对所有共享者。

[空闲缓存](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/idleInstanceCache.ts#L6) 默认全局 8 份，每组 name 与 entry 最多 2 份，空闲期 5 分钟。只统计真正空闲的代。超限和到期时先从查找结构摘除，再异步释放。持有旧句柄的调用方还要区分自动淘汰和主动 unload，详见[退出篇](06-lifecycle.md)。

## 3. 为什么还要第二层队列

一代的队列只能保护同一组脚本闭包。假设 alpha 和 beta 要先后写入同一个 main，它们根本不在同一个队列。[containerOccupancy](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/containerOccupancy.ts#L34) 用 `WeakMap<HTMLElement, …>` 以元素为键，按先来先得分发独立的占用凭证。取消等待会移除等待者，重复 release 不会放走下一任。

```mermaid
sequenceDiagram
  participant A as alpha
  participant C as main
  participant B as beta
  A->>C: 获取加载期占用并写入 HTML
  B->>C: 申请同一元素并排队
  A->>C: 入口已就绪，首挂接手仍打开的占用
  A->>C: 完成业务卸载和清空，释放
  C-->>B: 授予下一份占用
  B->>C: 初始化新内容
```

图画的是首挂赶上流尾未完成的分支，另有三种路径。

1. **写完得早。** 加载阶段满足释放条件后放开，挂载前再申请。中间可能已有别的应用初始化容器。`initializedContainers` 里的令牌会暴露这个变化。
2. **首挂接手。** 同一元素、加载占用仍在、尚未接手过，复用当前凭证。否则应用会等自己写完才允许挂载。[接手判断](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L485)只允许发生一次。
3. **中途失败。** 挂载、更新或卸载链中断，要释放仍持有的凭证。旧清理只能在自己仍持有时清空 DOM，避免误删后继。[失败保护](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L400)也记录了外部生命周期超时可能绕过钩子错误处理的限制。

加载预算从拿到容器后开始计时。开发环境等待约 3 秒的提示只帮助定位没有退出的前任。把 `loadTimeout` 调大无法修复等待环。

## 4. 用实测反推哪一层在排队

[实验 q-queue](../framework-comparison/03-browser-lab.md) 先把 A 挂在 main。同名、同入口的 B 也要用 main。100 毫秒后 B 的状态已是 MOUNTING，业务 mount 仍只有一次。A 卸载后 B 复用第一次求值的函数。B 没退出时，C 在 aside 挂载，入口求值和 bootstrap 都增加到两次。终止 B 的代之后，C 的节点仍在。

这个实验直接证明同代等待和不同元素并行。跨名字争同元素来自占用器源码，另见[仓库的容器占用测试](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/__tests__/containerOccupancy.test.ts)。观察到 MOUNTING 时，同时记录元素引用、队列里的前任、该前任最后一次请求和占用者，才能区分正在排队和已经进入业务函数。

[下一篇 · 为什么入口执行时页面还没写完](02-loader.md)
