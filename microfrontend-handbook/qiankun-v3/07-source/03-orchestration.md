# G3 谁持有运行环境和容器

[七篇目录](../README.md)　/　G 篇　qiankun 3.1.0 源码验证与维护　/　4 节

<a id="g3-1"></a>

## G3.1 候选选择

先修　[G2.3 手动挂载](02-single-spa.md#g2-3)　·　[F3.4 两路完成与重挂](../06-qiankun/03-html-entry.md#f3-4)

A、B 使用相同的 reader 名称和入口。两边各有一个组件根，一份程序若只保存一个根变量，同时服务两栏就会互相覆盖。但 B 已经退出时，保留它的模块可以省去再次求值。要兼顾两者，先分清四个对象。以下路径相对 `packages/qiankun/src`。

```text
name + entry       找到多份可能复用的程序
Generation         一次 loadApp 产生的配置工厂、沙盒、初始化结果
Instance           某次请求创建的 Parcel、参数、队列位置
HTMLElement        真正会被写入的对象
```

`apis/loadMicroApp.ts:131-186` 的 findGeneration 有明确的先后顺序。先在同名同入口中查当前目标或已排队的元素，命中就加入同一队列。否则优先选最近完全空闲的，再选所有使用者都请求了卸载且加载占用已结束的。若 A 仍在阅读，B 是全新元素，又没有空闲项，就要重新加载。`core/loadApp.ts:133,774-787` 的 genInstanceId 按名称递增。编号反映到达此处的新建次数，不是当前打开的栏数。

两个看似相似的等待发生在不同层次。`apis/loadMicroApp.ts:226-269` 的 request 串起同一句柄的 mount 和 unmount，失败后下一项仍能检查当时状态。471-549 行的 createHandle 让同一份程序的后来者等共享 bootstrap，再等队列中前驱的 done。前驱的卸载请求刚发出时，它的组件还可能持有全局根。选中了它的程序也不允许立即并发挂载。

完全退出且没有在途操作与容器占用才有资格进空闲表。`core/idleInstanceCache.ts:6-61` 默认同名同入口最多两份，总共八份，五分钟后可淘汰。淘汰先从候选中移除，再异步清理。`apis/loadMicroApp.ts:81-126,357-398` 区分自动回收和显式卸载，前者允许保留句柄重建。加载或初始化失败还会记录一秒的冷却窗口，新建时等剩余时间，取消不算失败。

<a id="g3-2"></a>

## G3.2 容器互斥

先修　[G3.1 候选选择](#g3-1)

即使用不同名字让两个应用绝不复用程序，也不能让它们同时清空同一个元素。`core/containerOccupancy.ts:32-113` 的 acquireContainer 用元素引用做 WeakMap 键，每次准入发一个带 held 的对象。重复 release 只生效一次，后继按排队先后接手。等待者收到 abort 从队列中删除。开发环境等得久会警告，不能靠这条警告强行夺走正在使用的 DOM。

在 `core/loadApp.ts:187-225,297-325,485-503` 给同一容器画两段占用，第一段保护流式写入，第二段保护挂载到卸载。若没有第一段，旧应用在退出时可能删掉新应用刚写的根。若始终等 unmount 才归还第一段，路由复查决定不挂载的应用可能永远等不到 unmount。

```text
情形一  加载取得元素 → 入口结果与 DOM 阶段都结束 → 归还
        稍后 mount → 重新排队取得元素 → 卸载归还
情形二  加载取得元素 → 入口先交出函数，HTML 尾部仍在写
        首次 mount 仍用原元素 → 接手现有占用 → 卸载归还
```

第二种情形中，自己排在自己后面会把挂载卡到尾部结束，尾部卡住就无法继续。只有原元素、仍有效且未被接手的加载占用能转交一次。转交后两路信号到齐也不能再归还它。启用正数加载预算还需等待加载准备结束。取消时另走清理路径。元素已被占用时可提前预热入口，加载预算从取得占用后才开始。

<a id="g3-3"></a>

## G3.3 装配生命周期

先修　[G3.2 容器互斥](#g3-2)

沿 `core/loadApp.ts:74-111,230-286,328-372` 追一次 B。初始化时只冻结名称和入口，给普通资源与模块各建一个请求包装，准备容器与沙盒。先启动 loadEntry，再将内置钩子与宿主钩子依次组合、等待 beforeLoad。宿主钩子完成不是入口第一行执行的前提。

假设入口为 `https://books.example/r/index.html?v=3`。同文件 738-749 行的 calcPublicPath 去掉查询和最后一段，得到 `https://books.example/r/`。`addons/engineFlag.ts:8-24` 设置运行标志，`addons/runtimePublicPath.ts:9-37` 在加载时注入路径，卸载前恢复或删除路径，下次挂载前再注入。业务 unmount 读取标志时，内置 beforeUnmount 已可能将其删除。

`core/loadApp.ts:687-736` 的 getLifecyclesFromExports依次验证入口值、default、沙盒最近写入值、按应用名取的全局值。必须同时具备 bootstrap、mount、unmount 函数。通过后得到可针对不同元素创建生命周期的函数。461-581 行把各步骤组装成链。

```text
一次初始化   bootstrap({ name, entry })
本次挂载     开启提示 → 取得元素 → 必要时重放 HTML → 激活沙盒
             → beforeMount → mount({ ...props, container }) → afterMount → 结束提示
本次退出     beforeUnmount → 已进入业务挂载才调用 unmount
             → 停用沙盒 → afterUnmount → 仍持有时清空并归还
```

B 的 initial 为 42。即使 props 里伪造一个同名 container，最后覆盖它的也是实际元素。首次挂载前若有其他应用短暂使用过这里，非空不能证明根仍属于 B。515-539、622-664 行比较这一次加载专属的初始化标记。多次挂载或标记不符时，`utils.ts:39-49` 去掉脚本和预取、预加载链接，重放入口结构并等待写入结束。这样不会把业务顶层再执行一次。

<a id="g3-4"></a>

## G3.4 失败释放

先修　[G3.3 装配生命周期](#g3-3)

假设等 B 的入口时点击永久关闭。`apis/loadMicroApp.ts:281-347` 的 unloadGeneration 首先退出复用表，发出停止和加载取消信号。正在等容器的请求可立即移除，尚未完成的框架加载可停止等待，已经进入的业务生命周期却必须等它返回。清理过程反复等已登记操作结束，对仍处于 MOUNTED 的 Parcel 发起卸载，即使这次挂载因为取消只执行了空操作。

若错误来自正常挂载链，`core/loadApp.ts:402-455,588-605` 给各钩子包了失败处理。普通异常会尝试停用沙盒、失效自己的初始化标记、交还占用，保留原错误。update 也受保护，参数却没有自动补上 container。因为更新失败的 Parcel 可能已经无法普通卸载，`apis/loadMicroApp.ts:626-647` 还要将它从等待队列退出，发起整份程序的清理。取消发生在已经拿到挂载占用之后则保留它，让后续卸载清完再放。否则新应用刚写好，旧应用的清场才到。外部调度器自行判定超时且业务钩子没有抛错时，这层捕获未必触发。

最后核对 149-185 行的 dispose。重复调用共享清理 Promise。先停计时与请求，再销毁沙盒，嵌套 finally 处理资产、请求池、仍带自己标记的加载容器和剩余占用。上层也在 finally 中清空队列、参数与配置引用，记录的清理错误仍会向外报告。这里无法替业务中止没有接入信号的任务。

### 本章验收

正常复用可画成 `B 退出 → 交还旧元素 → 空闲程序仍持有模块 → C 使用同一程序 → 在新元素重放结构`。取消加载可画成 `B 移出候选 → 取消等待 → 排空已进入的操作 → 必要时卸载 → dispose → 清引用`。把前驱退出、入口返回、业务 mount 分别延迟，检查后来者既不会提前覆盖，也不会被一次已结束的失败永久阻塞。若业务自己永不返回，最后一条保证不成立。

<details>
<summary>本章源码定位 · 展开文件范围</summary>

用手动挂载复用入口，沿核心编排核实容器、实例与生命周期。注册路径从 G1 进入。

- `packages/qiankun/src/addons/engineFlag.ts`
- `packages/qiankun/src/addons/index.ts`
- `packages/qiankun/src/addons/runtimePublicPath.ts`
- `packages/qiankun/src/apis/loadMicroApp.ts`
- `packages/qiankun/src/core/containerOccupancy.ts`
- `packages/qiankun/src/core/idleInstanceCache.ts`
- `packages/qiankun/src/core/loadApp.ts`
- `packages/qiankun/src/error.ts`
- `packages/qiankun/src/utils.ts`

</details>

---

[← G2 还原 single-spa 的状态机与调度循环](02-single-spa.md)　·　[七篇目录](../README.md)　·　[G4 流式解析如何保持节点顺序 →](04-html-stream.md)
