# G2 还原 single-spa 的状态机与调度循环

[七篇目录](../README.md)　/　G 篇　qiankun 3.1.0 源码验证与维护　/　4 节

<a id="g2-1"></a>

## G2.1 应用与生命周期

先修　[G1.3 手动路径](01-entrypoints.md#g1-3)　·　[F2.4 异常与退出](../06-qiankun/02-scheduling.md#f2-4)

从 `packages/single-spa/src` 开始。下面所有文件都相对此目录。先把应用表看成“上一次做到哪一步”的记录。`applications/apps.ts:96-157` 将名称、加载函数、激活条件、参数和初始状态登记在一起。`applications/app.helpers.ts:28-39` 区分 isActive 与 shouldBeActive。前者只问是否 MOUNTED，后者用此刻的地址询问激活函数。刚从阅读器退回书架时，两者可以分别为 true 与 false。

`getAppChanges` 在 `applications/apps.ts:32-74` 逐项比较，得到四个工作集合。再看下表中的成功出口。例如从加载转入初始化的条件是代码及生命周期已经交付，退出挂载的条件是当前确实占有一份已挂载状态。一次请求经过函数入口，只表示调度器准备尝试这一步。状态不符时，函数可以直接交回应用对象。表中省略了过渡态，每一行都可以在对应的生命周期函数内看到进入前检查和执行时的状态赋值。

| 旧状态和请求 | 动作与成功出口 | 文件 |
| --- | --- | --- |
| NOT_LOADED 且匹配 | load → NOT_BOOTSTRAPPED | `lifecycles/load.ts:8-110` |
| NOT_BOOTSTRAPPED 且仍匹配 | bootstrap → NOT_MOUNTED | `lifecycles/bootstrap.ts:7-40` |
| NOT_MOUNTED 且仍匹配 | mount → MOUNTED | `lifecycles/mount.ts:11-44` |
| 已挂载且手动请求更新 | update → MOUNTED | `lifecycles/update.ts:7-35` |
| MOUNTED 且不再匹配 | unmount → NOT_MOUNTED | `lifecycles/unmount.ts:7-55` |
| 已登记释放且允许释放 | unload → NOT_LOADED | `lifecycles/unload.ts:16-94` |

这不是一条从头跑到尾的固定流水线。仍在加载可以复用正在等的 loadPromise。已经初始化的应用再次出现，bootstrap 的条件不成立，会直接交回原对象。地址从第 7 页改成第 8 页时若前后都匹配，四个集合都可能为空。表中的 update 是 Parcel 操作，并不属于路由变化集合。

<a id="g2-2"></a>

## G2.2 导航调度

先修　[G2.1 应用与生命周期](#g2-1)

`navigation/navigation-events.ts:85-185` 的 patchHistoryApi 先注册自己的导航监听，再包装后续的 add/removeEventListener。符合条件的新 popstate 与 hashchange 函数监听可以先保存起来。包装后的 pushState 调用原方法，再按新旧地址决定是否派发合成 popstate。默认只改 state 而不改地址，不产生这次合成事件。真实地址已经改变，保存的监听却还没收到通知。

把 `navigation/reroute.ts:32-70,129-226,383-393` 的 reroute 和 tryToInitAndMount 放到两条时间线上读。设原先挂载的是书架，目标是 A。

```text
旧书架    unmount → 有释放请求才 unload ─┐
                                        ├→ 退出工作结束 → 允许新应用挂载
新 A     load → 复查激活 → bootstrap ────┘               再复查激活
导航监听                                  退出后回放，不等新应用全部完成
```

两边可以并行准备。同一容器有额外的写入互斥，实际开始工作还可能更晚。开始切换前若 before-routing-event 的取消请求成立，调度器用原 replaceState 恢复旧地址再静默调度，跳过普通的监听回放。它无法倒转已经发生的外部请求。

做一次可控的快速切换。在 A 的 bootstrap 里等一个由宿主控制的 Promise，确认进入后连续推入两个带标识的地址，最后放行。

```js
history.pushState({ to: '/notes' }, '', '/notes')
history.pushState({ to: '/shelf' }, '', '/shelf')
releaseBootstrap()
```

3.1.0 本地实验的关键记录如下，事件列保留当次目标，右栏为处理时实际读取的 pathname。

```text
reader.bootstrap       /read/7
第一轮结束              /shelf    reader = NOT_MOUNTED
listener /notes        /shelf
listener /shelf        /shelf
第二轮结束              /shelf    无应用变更
再次进入 /read/8        /read/8   reader.mount，未重跑入口
```

原因在同文件 257-313 行。忙时保存每个等待者的 resolve、reject 和事件参数。正常收尾后，新一轮拿这批等待者一起按当前地址计算，回放时仍逐份传递事件参数。调用者可以收到同一轮的挂载结果。保留两个事件不会强迫调度器挂一次笔记应用。

<a id="g2-3"></a>

## G2.3 手动挂载

先修　[G2.2 导航调度](#g2-2)

看 `parcels/mount-parcel.ts:24-118,151-256`。mountRootParcel 把根对象设为拥有者，配置可以异步取得。验证函数并登记到拥有者的 parcels 后，首次 Promise 链依次调用 bootstrap 与 mount。外部对象返回的是阶段完成通知，不把内部的应用对象交给调用者。配置有 update 才在取得配置后补上方法，后续更新接在 currentTask 后。

跟一次 `initial: 42`。`lifecycles/prop.helpers.ts:12-38` 的 getProps 复制自定义参数，再写入名称及绑定到拥有者的 mountParcel，Parcel 还多出 unmountSelf。qiankun 再包一层，真正给阅读器的 mount 加上本次容器。内部的 domElement 可以是满足 Parcel 接口的占位元素。检查 B 为什么没画出来，要看业务拿到的 container。

首次挂载用 hardFail 让错误沿 Promise 抛给调用者。直接读此文件还会看到，原生 Parcel 后续 mount 检查 NOT_MOUNTED，调用的参数也不同。外层 qiankun 另有排队和错误记录，不能拿这段直接预测每一次公开句柄调用。

<a id="g2-4"></a>

## G2.4 失败与诊断

先修　[G2.3 手动挂载](#g2-3)

把 A 改成写出页码后立即抛错。`lifecycles/mount.ts:45-67` 的异常分支先临时写入 MOUNTED，使只接受已挂载对象的 toUnmountPromise 愿意尝试清理。无论补偿成功与否，都进入失败处理。`applications/app-errors.ts:12-32,53-93` 负责错误归属和状态转换。实测路由应用依次记录画出 7、unmount、移除文字、全局错误、SKIP_BECAUSE_BROKEN。手动首次挂载则在相同清理动作之后看到 mountPromise 拒绝。临时状态不能证明用户看见过完整一帧。

再把故障移到入口。`lifecycles/load.ts:108-133` 会区分被标记为用户契约错误的失败与一般加载失败。后者记为 LOAD_ERROR，下一次匹配检查距失败至少 200 毫秒才有资格重试。没有定时器保证届时自动再发请求。`applications/timeouts.ts:21-48,102-160` 的 reasonableTime 默认在初始化 4 秒、挂载等阶段 3 秒达到相应限值后报告超时并继续等。配置成超时拒绝依然不等于底层业务停止执行。

最后把故障撤掉，在入口请求中切回书架再放行。A 停在 NOT_BOOTSTRAPPED，此时调用默认 unloadApplication。`applications/apps.ts:185-263` 的立即释放流程会串起 unmount 与 unload，随后兑现外层请求。但前者只处理 MOUNTED，`lifecycles/unload.ts:16-50` 的正常释放许可列表又没有 NOT_BOOTSTRAPPED。两步都能原样返回，登记的释放意愿仍在。实测下一次进入无需加载，真正挂载再离开才回到 NOT_LOADED。

### 本章验收

三组实验各检查一对容易混淆的结果。快速导航有两次监听回放、零次笔记挂载。挂载抛错有一次补偿，路由应用看全局报告，手动首次挂载看拒绝。过早释放可以先收到成功，随后仍用同一份入口。把地址、应用状态、入口求值次数和业务钩子放在同一份日志里，四项才能互相校验。

<details>
<summary>本章源码定位 · 展开文件范围</summary>

分开跟踪应用与 Parcel。声明、性能工具和兼容代码只在相关分支查证。

- `packages/single-spa/src/applications/app-errors.ts`
- `packages/single-spa/src/applications/app.helpers.ts`
- `packages/single-spa/src/applications/apps.ts`
- `packages/single-spa/src/applications/timeouts.ts`
- `packages/single-spa/src/declarations.d.ts`
- `packages/single-spa/src/devtools/devtools.ts`
- `packages/single-spa/src/devtools/profiler-api.ts`
- `packages/single-spa/src/devtools/profiler.ts`
- `packages/single-spa/src/index.ts`
- `packages/single-spa/src/jquery-support.ts`
- `packages/single-spa/src/lifecycles/bootstrap.ts`
- `packages/single-spa/src/lifecycles/lifecycle.helpers.ts`
- `packages/single-spa/src/lifecycles/load.ts`
- `packages/single-spa/src/lifecycles/mount.ts`
- `packages/single-spa/src/lifecycles/prop.helpers.ts`
- `packages/single-spa/src/lifecycles/unload.ts`
- `packages/single-spa/src/lifecycles/unmount.ts`
- `packages/single-spa/src/lifecycles/update.ts`
- `packages/single-spa/src/navigation/navigation-events.ts`
- `packages/single-spa/src/navigation/reroute.ts`
- `packages/single-spa/src/parcels/mount-parcel.ts`
- `packages/single-spa/src/single-spa.profile.ts`
- `packages/single-spa/src/single-spa.ts`
- `packages/single-spa/src/start.ts`
- `packages/single-spa/src/utils/runtime-environment.ts`
- `packages/single-spa/src/window-globals.d.ts`

</details>

---

[← G1 从宿主调用定位框架入口](01-entrypoints.md)　·　[七篇目录](../README.md)　·　[G3 谁持有运行环境和容器 →](03-orchestration.md)
