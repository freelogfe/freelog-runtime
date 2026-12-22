# 跨窗口通信实验，调用写法没变，结果和时序还一样吗

[专题首页](README.md) · [架构设计](03-realm-bridge.md) · [65 个顶层成员清单](03-realm-bridge.inventory.md) · [执行环境实验](02-realm-isolation.validation.md)

下一步把原 SDK 放进两个完整应用，对照[同源独立窗口架构](04-window-runtime.md)和[现有 iframe 沙盒的行为](04-window-runtime.validation.md)。

本轮最值得检查的是一个登录反例。先登记 onLogin，回调里排入一个微任务，再登记两个 callLogin 完成回调。将三次回调分别跨窗口发送，微任务插入了两组回调之间。把一次登录结果和用户版本合并发送后，顺序恢复。另一条 Promise 实验却表明，这种修复不能普遍恢复应用与宿主之间的微任务先后。

## 1. 先看实测范围

- 原项目为 Vue 3.5.34、Vue Router 4.6.4、Element Plus 2.14.0 和 React 18.3.1、React Router 6.30.3、Ant Design 5.20.6。核对两套 Vite 工程 10 个构建产物的 SHA-256，未改动项目代码。
- 本地服务在输出的 HTML 中接管启动，先准备通信入口，再导入原始应用，等待真实编辑器懒加载。测试脚本在同一个应用窗口按现有 SDK 写法操作。真实 Select 的点击与选中值由浏览器输入协议和原页面输出核对。原项目没有怎样调用业务 API 的假定，调用由实验脚本加入。
- `extract.mjs` 从 14 份本地源码抽取需要的片段，保留文件哈希，使用 Node.js 删除 TypeScript 类型。使用真实的 initFreelogApp、bindName、部分用户和实例方法、getExhibitById 外层、登录完成函数、签约等待和结束逻辑、控制器方法、EventCenter。PC 和移动端登录完成函数移除空白后核对一致。
- 替换边界包括 Cookie 读取、网络请求、登录 UI、真实刷新、授权 UI 和子插件实际挂载。用户 7、13、42 是本地测试值。进度、响应中不可克隆的字段与故意失败的错误均可控。宿主窗口只尝试打开空白页并立即关闭。
- Windows、Node.js 22.18。桌面 Chromium 153.0.8010.12 和 136.0.7103.25，视口 1200 × 840。宿主 127.0.0.1，同源子页与宿主同端口，跨站子页 localhost，各用独立端口。

| 实验模式 | 作用 |
| --- | --- |
| direct | 同源调用原 bindName 对象，未额外清理登录监听 |
| tracked | 同源直连，额外按实例和文档代清除回调与签约登记 |
| rpc | 跨站，统一把方法调用变成请求，作为反例 |
| bridge | 跨站，使用本地同步方法、状态快照、受限的消息请求、回调编号、同批派发和本地事件中心 |
| split | 与分类桥接对照，把同轮回调拆为单独消息 |
| handles | 给已知的两个数据对象分配编号，复用并撤销代理 |

每个浏览器版本的主矩阵 94 条。基础类型、Promise、对象共 24 条，登录分组 8 条，用户状态、控制器、取消、外部变化、仅监听、乱序与双插件共 42 条，点击和开窗 12 条，退出回收 6 条，对象编号 2 条。每版再用另一种浏览器程序补 12 条开窗对照，总计 **212 条**。它们包含预期失败的实现，不能当作 212 个接口通过，或用来推算线上成功率。

## 2. 同步读取、引用身份和异常

| 断言 | 同源两组 | 统一异步 | 分类桥接 |
| --- | --- | --- | --- |
| getStaticPath 直接返回 | string | Promise | string |
| 未登录时 getCurrentUser 直接返回 | null | Promise | null |
| 无账号变化时 isUserChange 直接返回 | false | Promise | false |
| 在原有 if 分支中被当成真 | 否 | 是 | 否 |
| 路径参数传入 Symbol | 同步 TypeError | 返回后拒绝，DataCloneError | 同步 TypeError |
| 两次读取顶层方法相等 | 否 | 否 | 否 |

每组均核对窗口入口、SDK 导出和初始化结果引用一致。直接克隆 API 代理、函数和 Promise 均得到 DataCloneError。另构造一个自动生成 then 的错误代理，Promise.resolve 将其当作 thenable 处理，最终得到 absorbed。正式对照没有为不存在的 then 生成远程方法。

### 2.1 账号与 URL 的可见时间

1. 初始化用户 7，原地加 isLogin。再次同步同一版本时，直连和分类桥接都保持原引用，读得字段。
2. 检查宿主对象。直连能看到新增字段，分类桥接没有看到。这个区别会影响其他调用者。
3. 单独改变宿主侧模拟 Cookie 和地址，不通知子窗口，立即读取。直连发现账号变化与新 URL，分类桥接仍得到旧值。
4. 再取快照，两者都看到变化。把当前用户更新为 13 并交付新版本，旧用户引用不再等于新用户对象。

### 2.2 数据副本与可撤销代理

让两次读取返回同一对象图，含共享字段与循环引用。用第一次的 owner 作为 Map 键，再拿第二次的 owner 查找。

| 结果 | 同源直接对象 | 跨站普通克隆 | 跨站编号代理 |
| --- | --- | --- | --- |
| 同一条结果中的两个引用相等 | 是 | 是 | 是 |
| 自引用指回原图根对象 | 是 | 是 | 是 |
| 不同结果中的 owner 相等 | 是 | 否 | 是 |
| 第二次的对象命中第一次的键 | 是 | 否 | 是 |

代理组把本地 name 改成 local，宿主仍为 same。再次加载后同一个代理读回 same。释放后反向对象表从 2 项降到 0。读取旧代理抛 TypeError，宿主访问旧编号返回 InvalidStateError，再取对象分配新编号。

此处只处理已知对象图。没有让任意类的访问器、私有字段、描述符、迭代器、同步写穿或 Map 对象跨窗口共享。

## 3. Promise 的可观察差异

对真实 getExhibitById 外层注入可以立即返回的请求替身。同时登记 then、finally、await、一条 queueMicrotask 和一个独立 Promise 链。两套项目在两版 Chromium 中得到以下轨迹。

```text
同源直连与同源按实例清理
begin → end → then → micro → peer-1 → finally → peer-2 → peer-3 → await

跨站统一异步与分类桥接
begin → end → micro → peer-1 → peer-2 → peer-3 → then → await → finally
```

同源的 Promise 来自宿主，在项目窗口中 `p instanceof Promise` 为 false。跨站重新创建的本地 Promise 得到 true。两边最终都得到 fast。这里测的是立即完成这一种输入，不能把顺序外推为所有网络延迟下的统一规律。

| 场景 | 同源直连 | 统一异步 | 分类桥接 |
| --- | --- | --- | --- |
| 错误 | 宿主 TypeError | 本地重建 TypeError | 本地重建 TypeError |
| 带配置函数和 request 的响应 | 保留原对象 | DataCloneError | 返回 data、status 副本 |
| 同步产生一次进度通知 | before → 10 → after → done | 参数克隆失败 | before → after → 10 → done |

真实下载不一定同步触发进度。本轮特意把通知放在调用返回前，用于验证任何要求同栈回调的接口都不能套用普通远程消息。

乱序实验先发 slow、quick，后完成 quick，两个调用方按 quick、slow 收到自己的结果。再发 late，重建应用后发 fresh。分类桥接拒绝一次旧代回包，新页面只收到 fresh，完成后待处理表为空。该实验由服务端替身主动结算，尚未验证永久不返回的任务。

## 4. 登录、注册和用户变化

### 4.1 保持同一轮通知内部顺序

登记一次 onLogin、两次相同的 onUserChange 函数、两次登录完成回调。登录订阅内部再排一个微任务。成功后每个回调立即读用户。数字 0 是成功状态码，7 是用户 ID。

```text
同源原调用、同源按实例清理、跨站同批通知
login:7 → result:0:7 → result:0:7 → micro

跨站各发一条消息
login:7 → micro → result:0:7 → result:0:7
```

两次登记模拟多个调用方，不能解释为需要打开两个真实登录窗口。登录完成时没有额外触发 onUserChange。随后模拟外部用户变化，重复登记的同一函数得到两次通知。再次触发时没有新的调用，原数组已经消费。

### 4.2 取消、外部变化、仅监听三条分支

| 输入 | 实测 |
| --- | --- |
| 从注册入口发起两次，再取消 | 先执行一次错误订阅，再分别收到状态码 2，用户为 null |
| 取消后又完成一次登录 | 仍有登录成功订阅，旧的两次注册完成回调没有再执行 |
| 外部变化前 uid 与缓存一致 | 没有通知 |
| 外部 uid 改变，重复登记同一回调 | 两次都读到 isUserChange 为 true，当前用户缓存仍为 null |
| 只登记 onUserChange，callLogin 不传回调 | 登录完成函数选择 reload，本轮未收到 onUserChange |

最后一行直接验证登录完成分支，用记录器替代真实刷新。外部变化通过显式调用抽取的 notifyUserChange 进入，没有模拟手机系统切换、真实共享 Cookie 和所有浏览器窗口事件。

### 4.3 浏览器输入与用户激活

用浏览器协议点击原项目 Select，监听器调用 callLogin，宿主在登录 UI 入口尝试打开本地空白窗口。另加一组在点击监听里先开窗、关闭，再发起登录。最后点击 Beta，两个项目仍能读到 Beta，回调拿到成功和用户 7。

| 运行程序 | 立即发起时宿主激活 / 开窗 | 先开过一次时宿主激活 / 再开窗 |
| --- | --- | --- |
| Chromium 136、153 完整程序的无头模式 | 有 / 成功 | 无 / 被拦截 |
| 136、153 Headless Shell | 有 / 成功 | 无 / 成功 |

同源与跨站在这个立即调用样本里结果一致。主矩阵使用 153 Shell 和 136 完整程序，发现差异后补测另两种组合。这里不能把程序差异误当成版本差异，也不能用精简 Shell 保证产品一定能开窗。没有测试登录站点、真实授权或停顿后的用户手势。

## 5. 控制器、双向数据和共享签约

控制器测试使用原项目触发器作容器，替换实际的子插件挂载。原 DOM 和含函数的控制器直接克隆均失败。分类桥接只传槽位编号，本地获取相同控制器两次，控制器及方法引用保持一致。

```text
缓存已有 count=1
第一次 addDataListener(fn, true)   同步收到 1
第二次 addDataListener(fn, true)   同步收到 1
同步代码继续                         记下 after
子端同一轮发送 2、3                 合并后只收到 3
removeDataListener(fn)
子端再发送 4                        监听不执行，getData 读到 4
```

反向发送单独检查。父控制器调用 setData({from:'parent'}) 后，发送侧记录到这份数据，父控制器的 getData 仍然返回上一次子端缓存。实验没有覆盖自动触发时的全部重入场景和真实跨站挂载。

Vue、React 同时在线，互换 A、B 的顺序，两个实例请求同一展品签约。宿主分别取到实例 nid 100 和 101。

| 策略 | 开始等待 | 移除 A 后 | B 结果 | 完成后 |
| --- | ---: | ---: | --- | ---: |
| 原始回调表 | 2 | 2 | 成功，展品 item | 0 |
| 同源按实例清理 | 2 | 1 | 成功，展品 item | 0 |
| 跨站分类桥接 | 2 | 1 | 成功，展品 item | 0 |

只验证永久退出时移除旧等待项。生产中还必须处理最后一个等待者离开、业务 UI 关闭、授权失败及仍有其他消费者持有 Promise 的情况。不能把清理规则用于仍活着的页面。

## 6. 回收旧回调和文档

每轮先用登录成功、失败、用户变化回调捕获当前文档，再删除并重建子窗口。共替换四次。两次请求 GC 后检查宿主队列和堆快照标记。

| 策略 | 登录成功残留 | 失败残留 | 用户变化残留 | 标记旧文档可达路径 |
| --- | ---: | ---: | ---: | ---: |
| 保留原生数组，没有额外清理 | 4 | 4 | 4 | 4 |
| 同源按登记归属清理 | 0 | 0 | 0 | 0 |
| 跨站分类桥接 | 0 | 0 | 0 | 未测子进程 |

同源组的一条实际路径末段为 `Context → loginCallback 数组 → 匿名回调 → Context → HTMLDocument`。快照只保留提取的路径。此实验故意让业务函数持有文档，证明长期登记可以延长旧页面寿命。没有启动完整生产运行时，不能直接据此估算线上泄漏规模。

## 7. 复现与边界

打开随本轮交付的 `bridge-report.html`。七个页签可切换项目、版本、策略和原始记录，最后一页可搜索成员。12 张界面截图来自 153 Shell。`bridge-lab.zip` 内含原构建、抽取脚本、来源哈希和实验数据。

在解压目录使用 Node.js 22.18，先检查全部结果。配置环境变量 `HANDBOOK_BROWSER` 后可以单独重跑以下分组，按第一个参数输出 JSON。

```sh
node check.mjs
node make-report.mjs
node bench.mjs compare basics,promises,objects vue,react direct,tracked,bridge,rpc
node bench.mjs callbacks login vue,react direct,tracked,bridge,split
node bench.mjs references handles vue,react handles
node bench.mjs exit control,race,pair,retire vue,react direct,tracked,bridge
```

`ok` 只表示采集结束。`check.mjs` 除了检查完整矩阵，还逐项核对错误类型、轨迹、数据方向、签约等待项、界面结果和回收证据。`reports/bridge153.json` 与 `reports/bridge136.json` 是主矩阵，`browser153.json` 和 `shell136.json` 是开窗对照。完整命令和程序选择见包内 README。

调试时校正了模拟控制器的 unmountApp 方法和事件载荷。完整复跑中 136 Shell 有一次在加载项目文件前就绪超时。改用高位随机回环端口后完整重采该开窗对照，未把超时归因于某个接口。

尚未覆盖 WebKit、Firefox、微信真机、真实登录与 Cookie、真实签约与资源授权、跨站多层插件、恶劣网络、宿主重启和完整第三方 SDK。不能将两个 Chromium 版本的结论当作所有浏览器的兼容保证。
