# 03 路由、通信、状态保留与退出

[专题入口](README.md) · [上篇 · 入口与缓存](02-source-and-cache.md) · [浏览器记录](04-browser-lab.md)

**当 alpha 从页面消失，哪些东西还在？** 分开观察浏览器历史、数据通道、实例登记、DOM、沙盒和计时器。它们有各自的更新时机。

## 1. 路由先看写入，再看回放

实验将宿主和应用资源放到同一台机器的不同端口，便于区分代理 location 返回哪一侧的来源。iframe 执行文档仍与宿主同源。用同一份经典脚本调用下列方法。

```js
history.pushState({ page: 2 }, '', '/chapter/2?k=v')
```

[history.ts](../../packages/micro-app2/src/sandbox/router/history.ts) 的 `createMicroHistory` 先按照子位置解析目标。除 pure 外，再由 [core.ts](../../packages/micro-app2/src/sandbox/router/core.ts) 分别计算写给浏览器的 URL 和 state。最后更新子应用看到的位置。读取 `location.origin` 还要看 [location.ts](../../packages/micro-app2/src/sandbox/router/location.ts) 的特殊属性分支。

| 模式 | 宿主地址变化 | 宿主历史长度变化 | 子应用读到 page | 经典脚本读到的 origin |
| --- | --- | ---: | --- | --- |
| search | 查询参数里增加或更新 alpha 的编码路径 | +1 | 2 | 子入口 |
| state | 地址不变 | +1 | 2 | 子入口 |
| pure | 地址不变 | 0 | 本次未读到 | 子入口 |
| native | 直接使用目标路径 | +1 | 2 | 宿主 |
| native-scope | 直接使用目标路径 | +1 | 2 | 子入口 |

五组都能在子应用内部读到目标 pathname 和 search。**地址栏没变，也可能消耗一次用户后退。** 这在 state 组可以直接复现。native 与 native-scope 在同源演示中看起来很像，两个端口让来源差异可见。代理返回的地址不会改变脚本真实执行环境的安全来源。

### 浏览器后退时

1. [event.ts](../../packages/micro-app2/src/sandbox/router/event.ts) 的 `addHistoryListener` 排除隐藏、预渲染和仅供浏览器处理的事件。
2. 对两种 native 模式还要看历史条目是否有 state，以及是否有本应用的路由记录。空 state、其他应用的 state 和自己的 state 可能走不同分支。
3. `getMicroPathFromURL` 在 search 下读查询参数，其他模式优先取 `__MICRO_APP_STATE__[name].fullPath`。两种 native 模式可以回退到真实地址。
4. 框架延后调用 `updateMicroLocationWithEvent`，再向对应的窗口或代理派发事件。观察点应包括子位置和子事件次数。

本次用真实浏览器后退验证四个产生宿主历史项的模式。每组都恢复初始位置，子应用各收到一次 popstate。pure 没有新增宿主项，为避免离开测试页，不调用宿主后退。另用仓库[路由实验](../labs/routing.md)覆盖双应用和不同 state 归属。

## 2. 消息中心保存的是什么

[interact/index.ts](../../packages/micro-app2/src/interact/index.ts) 为每个名字构造两个方向的事件键。另有独立的 global 通道。

| 数据方向 | 写入 | 读取同一方向的数据 |
| --- | --- | --- |
| 宿主 → alpha | 宿主 `setData('alpha', value)` | 子应用 `getData()` 或宿主 `getData('alpha', true)` |
| alpha → 宿主 | 子应用 `dispatch(value)` | 宿主 `getData('alpha')` 或子应用 `getData(false)` |

这两个方向的默认读取参数不同。开始调试前先写出事件键，再读 [event_center.ts](../../packages/micro-app2/src/interact/event_center.ts) 的 `eventList`、`tempData`、`queue` 和 `recordStep`。

### 一次连续发送

```js
const box = { n: 1 }
microApp.setData('alpha', { box, value: 1 }, afterA)
microApp.setData('alpha', { second: 2 }, afterB)
```

- 同一轮同步代码结束前，监听次数为 0。数据被浅合并到临时对象，通道只入队一次，回执函数分别登记。
- 延后处理时，子监听收到一次包含三个字段的数据。监听返回字符串，afterA 和 afterB 都收到对应回执。
- 下一轮只把 `box.n` 改成 9，再传原 box。已经缓存的数据读到 9，但引用未变，浅比较抑制通知，本次普通回执也没有执行。
- 再调用 `forceSetData` 后才有第二次子监听。子应用连续 dispatch 两个不同字段，宿主收到一次合并后的 datachange，两个发送回执都执行。

[上游数据通信说明](https://github.com/jd-opensource/micro-app/blob/v1.0.0-rc.8/docs/zh-cn/data.md)也描述了浅比较。若产品要求每个动作都必须到达，例如两次独立购买意图，就需要独立请求标识、处理结果和幂等逻辑。状态合并机制不能承担可靠命令队列的职责。

## 3. 别把普通应用、UMD 和 KeepAlive 画成同一条生命周期

[UMD 模式](https://github.com/jd-opensource/micro-app/blob/v1.0.0-rc.8/docs/zh-cn/umd.md)在此版本依赖对挂载与卸载函数的识别。读 [CreateApp.mount](../../packages/micro-app2/src/create_app.ts) 中的 `actionsBeforeExecScripts` 与 `markUmdMode`。普通应用恢复时通常会重新执行入口。识别了两个钩子的应用可以保留原来的闭包，下一次调用 mount。构建文件名里出现 UMD 无法证明框架识别成功。

[KeepAlive](https://github.com/jd-opensource/micro-app/blob/v1.0.0-rc.8/docs/zh-cn/keep-alive.md)描述隐藏与再显示，和是否登记 UMD 钩子属于不同判断。本轮分别用普通应用保活与 UMD 普通卸载做对照。

| 刚离开页面 | 普通卸载 | UMD 普通卸载 | KeepAlive 隐藏 |
| --- | --- | --- | --- |
| `getAllApps()` 还有 alpha | 有 | 有 | 有 |
| 默认 `getActiveApps()` 还有 alpha | 无 | 无 | 有 |
| 排除隐藏后的活动列表 | 无 | 无 | 无 |
| 只有该应用时，公共 appendChild 补丁 | 已恢复 | 已恢复 | 仍在 |
| iframe 组执行窗口 | 已移除 | 保留 | 保留 |
| 再次显示后的入口累计次数 | 2 | 1 | 1 |
| 再次显示后的 mounted 累计次数 | 2 | 2 | 1 |

### 恢复前最容易漏掉的一次回调

实验在入口注册 `addDataListener(fn, true)`。离开前发送 first，离开期间发送 away，回来后再发送 back。

```text
KeepAlive    first → afterhidden → 暂停监听 → 收到 away → beforeshow → aftershow → back
UMD          first → unmount    → 暂停监听 → 收到 away → 第二次 mount → back
```

这里的 away 是恢复订阅时补读的最新值。隐藏或卸载期间的采样窗口里，数据回调和自定义事件计数都为零，计时器仍继续。恢复过程由 `rebuildDataCenterSnapshot` 重新登记监听，原有 autoTrigger 标记被保留。因此新一轮 mount 尚未执行时，监听已经可能运行。若回调依赖新组件的 ref，需要等视图就绪再提交。

## 4. 为什么 UMD 卸载钩子同步抛错更麻烦

按 [create_app.ts](../../packages/micro-app2/src/create_app.ts) 中的实际求值顺序阅读。下方省去参数和日志，只保留控制流。

```js
setAppState(UNMOUNT)
try {
  handleUnmounted(options, unmountHook?.(data))
} catch (error) {
  logError(error)
}
```

函数实参必须先求值。钩子如果直接 throw，外围 catch 记录错误，`handleUnmounted` 这一次没有进入。若它成功返回 Promise，控制权已交给 `handleUnmounted`，后者对 resolve 和 reject 都有收尾分支。

| 受控输入 | 实际观察 | 能得出的结论 |
| --- | --- | --- |
| 钩子返回暂不完成的 Promise | 120 ms 时应用已不在活动列表，公共补丁尚未恢复。放行后才发出 unmount | 状态改成 UNMOUNT 早于清理完成 |
| mount 和 unmount 各返回拒绝的 Promise | 控制台记录两次错误，两个生命周期仍触发，两个外层操作都返回 true | 需要另外收集业务初始化和清理错误 |
| unmount 同步抛错 | 先等待 120 ms，再等待 320 ms，外层仍未完成。应用登记和补丁仍在，iframe 组还留有执行窗口 | 本版这条分支未进入正常收尾，不能把活动列表为空当作释放凭证 |

计时窗口只用于识别是否仍在等待。宿主给 Promise 设置超时，无法代替 `sandBox.stop`、移除监听或归还引用。

## 5. 为什么追加一次 destroy 不能等同于最初就选择销毁

先在运行中的 UMD 应用上调用完整销毁，再看另一个实验。

```js
await microApp.unmountApp('alpha')
microApp.setData('alpha', { value: 'away' })
// 等消息中心完成本轮分发
await microApp.unmountApp('alpha', { destroy: true })
```

[unmountApp](../../packages/micro-app2/src/micro_app.ts) 根据调用时的状态分流。

- **从活动中销毁**。正常卸载流程进入 `actionsAfterUnmounted`，向沙盒 stop 传入 destroy，也让 clearData 生效。实验中最终销毁活动 UMD 实例后，两个沙盒的计时器都停止。
- **先普通卸载**。with 的 [releaseGlobalEffect](../../packages/micro-app2/src/sandbox/with/index.ts) 在 UMD 且未销毁时不要求清掉定时器。[windowEffect.release](../../packages/micro-app2/src/sandbox/with/window.ts) 因而保留这组浏览器任务。iframe 的 UMD 也保留执行窗口，准备复用。
- **随后销毁已卸载对象**。在实验这条分支上直接调用 `actionsForCompletelyDestroy`，删除 iframe、登记和内联脚本信息。没有再次走完整 stop。两组实验的实例表都已清空，查询宿主发给 alpha 的数据仍能读到 away。with 组在之后 150 ms 内继续计时，iframe 组未观察到继续计时。

这是一条可以复现的**清理差异**。不能仅凭短期计数推导浏览器堆永久泄漏。对维护者而言，至少要分别验收登记、窗口、数据、定时器和后续回调。

## 6. 放回 Freelog，先查哪些地方

| 现象 | 第一个本地检查点 | 需要补的证据 |
| --- | --- | --- |
| 同一展品的两个插件互相影响 | [widget.ts](../../packages/freelog-runtime-core/src/structure/widget.ts) 生成的 widgetRenderName、seq 与容器 | 同时记录实例名、展品或依赖身份、挂载代次、最终 URL |
| 回到页面后 SDK 回调先于组件执行 | [数据监听恢复](../../packages/micro-app2/src/interact/index.ts) | 把恢复订阅、补读数据、mount、框架提交分别记时 |
| 主题更新后仍出现旧界面 | [入口和静态资源](02-source-and-cache.md) | 查实际最终请求地址、loader 次数、执行标记和当前沙盒 |
| 插件关闭后仍收到消息 | [旧脚本迟到实验](04-browser-lab.md) | 分辨活跃实例的数据、隐藏实例补读、旧请求回调，以及旧名字指到新容器的情况 |

这里给出的是故障定位顺序。当前实验没有连接线上 Freelog 服务，也没有更改运行时。对应修复应先锁定失败场景，再确认正常重挂、预加载、保活与邻居应用不受影响。

[继续 · 实验与复核](04-browser-lab.md)
