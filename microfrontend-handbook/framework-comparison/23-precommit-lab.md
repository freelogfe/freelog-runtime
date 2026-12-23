# 23 从一次插件跳转还原浏览器、守卫和渲染时序

[浏览器原理](../foundations/deep/precommit.md) · [MicroApp 39 组](../microapp/21-precommit.md) · [qiankun 3 的 18 组](../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3) · [接入与对照](22-precommit.md)

本轮配套 `precommit.html` 和 `precommit.zip`。前者离线重放主实验和帧实验。后者包含运行脚本、逐事件记录、两套框架的独立实验和验证程序。以下给出无需打开工具也能复核的读数。L 表示列表，A 为详情 60，B 为详情 61。H 和 D 分别表示外层小说首页和作品 77。

## 1. 第一遍只看 Markdown

先选 Chrome 159 主实验，按下表顺序查看三组场景。点击时间线中的行即可回到对应事件。

| 场景 | 定位到 | 真正的 location | 路由器 | 组件 DOM | 插件局部栈 |
| --- | --- | --- | --- | --- | --- |
| widget-early-pause | raf | L | A | A | L、A |
| widget-after-pause | raf | A | L | L | L |
| widget-gate-pause | raf | L | L | L | L |
| widget-gate-pause | entry-first | A | L | L | L |
| widget-gate-pause | finished | A | A | A | L、A |

第一组已经让路由器执行完毕，浏览器仍在等待。第二组先允许提交，再故意暂停普通 handler。第三组在提交前让路由器停住。前两组用了人为等待以稳定复现差异。第三组在 entry-first 读到的中间状态来自真实事件顺序。

### 把第三组还原成一条时间线

下表的序号来自本轮打包的 chrome-159.json。重新采集请按事件名和操作号查询。表中 committed 和 finished 表示监听两份 Promise 结果的回调真正运行的时刻。

| 序号 | 事件 | 观察 |
| ---: | --- | --- |
| 8 | prepared | 已到达暂停点，原守卫执行了一次 |
| 9 | raf | 仍是 L。测试器此时允许下一步 resume |
| 12 | entry-first | 浏览器已经按 replace 提交 A，插件仍在 L |
| 13 | entry-last | 同一次事件后面的监听器仍读到 L 的组件 |
| 14 | handler | 开始等待本次路由调用的完整结果 |
| 15 | committed | 原生提交 Promise 成功，DOM 还是 L |
| 16 | resume | 暂停点继续，此处是路由器放行日志，和测试操作同名 |
| 20 | return | 路由器返回结果，接下来核对真实组件 |
| 21 | mutation | MutationObserver 回调读到详情 DOM，真实地址已是 A |
| 24 | finished | 原生完成 Promise 成功，四份读数相符 |

切换到同组下方的操作表。执行 back 回 L，forward 返回 A，最后调用顶层 history.forward() 到 D。不能把上面任意一行的局部变化，与下面一整步完成后的顶层快照当作同一时刻。

## 2. 开始实验前建立一个能发现历史污染的环境

1. 每例打开新标签页，启动一次性同源探测框架。请求本身指定 replace，再由提交前回调指定 replace，记录 invoked、mode、same 和 supported。单靠没有增加条目无法证明回调执行。
2. 宿主小说路由基址为 /v0.5。先建立书架 S 与首页 H，再进入 /v0.5/detail?id=77#spot，真实后退到 H。H 的 state 带有 owner=H59。沿用上一轮数据便于比较。
3. 装载一个独立同源子文档。先保存子窗口原生 History.state getter 与 replaceState，在该 Realm 的原型上接入局部历史，再执行业务路由。真实 Location 和 navigation 保留。不同场景选择是否暂缓本次地址镜像。
4. 每步读取顶层路由、DOM、state、调试协议 Page.getNavigationHistory 的条目与游标。插件额外读取真实地址、应用路由、DOM、局部条目和 navigation.currentEntry。最后做一次公共前进。
5. 主题保持 H 且 D 仍然可达，才满足公开历史这一项。仍需分别检查拒绝时的栈、成功时的组件和 Promise。比如 widget-early-peer 保住了 D，应用却已经泄漏被否决的目标。

## 3. 哪些代码来自真实项目

| 项目 | 来源 | 怎样接入，结论限在哪里 |
| --- | --- | --- |
| novel | [小说](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/router/index.tsx)，React 17.0.2、React Router DOM 5.3.4、history 4.10.1 | 原匹配结构。普通构建保留 history。gate 和 auto 另做库适配构建，hook 标记可见 |
| podcast | [播客](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/router/index.js)，Vue 2.6.14、Vue Router 3.5.3 | 取原 history 模式路由。暂停 beforeResolve 的 next，观察 ensureURL |
| music | [音乐历史版](https://github.com/freelogfe/freelog-sample-themes/blob/09515c222f0a7c3de2052d48319db751669ca7bd/【7】music-theme/src/router/index.ts)，Vue 3.3.4、Vue Router 4.6.3 | 提取该提交路由源码，使用实验 store。主要操作调用 router.push，没有证明自定义 myPush 的所有 store 写入可回滚 |
| widget | [Markdown](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【2】markdown-widget/src/router/index.ts)，Vue 3.3.4、Vue Router 4.2.4 | 用于晚登记守卫、显式补偿和并发反例 |
| share | [旧分享路由](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【1】share-widget/src/router/index.ts) | 使用原路由表与 Markdown 同一套 Vue 依赖。与主分享成品不同 |

五个样例的业务视图替换为真实框架渲染的路径探针，路由器引用由测试启动器提供。小说还在宿主中承担公开路由。运行时不会天然取得任意应用闭包里的 router。history 适配由 build-apps.cjs 在单独的测试副本完成，只包裹已知 4.10.1 的 PUSH 确认回调，没有修改原工作树。

### 现成构建另测

| 记录 | 实际操作 | 结果与限制 |
| --- | --- | --- |
| dist-auto-pause | 执行 Markdown 原 dist，从已挂载根取 Vue 实例与 $router，进入 /?n=1，再后退、前进 | 原文 hello-58 保留。Chrome 等待后提交，Edge 走局部降级。验证同一业务视图的查询变化 |
| dist-auto-deny | 同一构建挂拒绝守卫 | 路由和局部历史保持起点。原生两份 Promise 拒绝 |
| reactdist-local-classic | 执行小说旧 build，点组件自己的书架按钮，再退回前进 | DOM 依次指示首页、书架、首页、书架。没有给这个成品包安装确认回调适配 |
| sharebuild-local-classic | 执行[主分享插件](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/main-share-widget/src/main.ts)的本机 Vite dist，点原关闭按钮 | 从 Album 58 到关闭回调标记 closed。只验证没有破坏原交互，不能据此宣称多级路由已经覆盖 |

这些构建保留磁盘上的业务 JS。HTML 加入启动器并移除部分资源引用，账户、SDK、正文及分享数据是测试替身。成品版本与目前仓库源码可能不同，见[制品基线](19-native-esm-lab.md)。没有访问真实登录、签约、支付或生产授权。

## 4. 第二遍专门做故障注入

### 4.1 为什么多个守卫不能靠注册顺序保证安全

选择 widget-early-peer 和 widget-gate-peer。第二个 navigate 监听器同样登记 precommitHandler，等测试器明确放行才拒绝。

- early 组最先出现组件 mutation，接着第二个参与者否决。committed 与 finished 都拒绝。真实地址仍为 L，应用和局部栈却已到 A。
- gate 组两个参与者也都运行了。收到否决后，运行时结束等待并给路由器拒绝结果。原地址、路由、DOM、局部栈一致。测试守卫计数 effects 仍为 1，证明已执行的普通 JS 不会自动撤销。
- 继续选 widget-gate-late。这里把拒绝放在**同一路由器**中，登记在运行时 beforeResolve 之后。浏览器已到 A，路由确认才失败。committed 成功，finished 拒绝。另一位浏览器参与者和另一位路由守卫的执行位置完全不同。

### 4.2 A 尚未完成又点 B

选择 widget-gate-race。按动作 a → b → resume → public 观察。先等 A 到达准备点并取得一次 rAF 读数，再发 B，最后尝试让旧操作继续。另选 widget-early-race。

| 策略 | A 的两个结果 | B 的两个结果 | 最终真实地址 | 局部栈 |
| --- | --- | --- | --- | --- |
| 暂缓最终放行 | 都以 AbortError 拒绝 | 都成功 | B | L、B |
| 提前更新应用 | 都以 AbortError 拒绝 | 都成功 | B | L、A、B |

两组最后画面都是 B。第二组回退路径上却多了一个被取消的 A。插件不污染公共历史只是第一道检查。

gate-interrupt 另测没有 B 接替时主动停止等待。gate-postfail 则让普通 handler 在组件成功之后抛错。前者保持 L，后者仍在 A，committed 成功而 finished 以 Error 拒绝。不要把任意 finished 失败都解释成浏览器没有动过。

### 4.3 真实的补偿竞态

| ID | 依次执行 | 最后观察 |
| --- | --- | --- |
| widget-after-repair | A 已提交，路由拒绝，当前操作仍拥有失败项，替换回旧地址 | URL 和组件回 L，失败结果仍然留在日志中 |
| widget-after-unsafe | A 失败，B 完成，A 的补偿无条件执行 | 真实地址 L，路由器、组件和局部位置仍为 B |
| widget-after-stale | 相同顺序，先判断当前操作与原生条目 id 等条件 | 记录 skipped，地址和应用均在 B |
| podcast-after-deny | 浏览器先到 A，旧版守卫执行 next(false) | 实际地址 A，组件 L，局部历史出现两个 L。只恢复地址无法修复已经多出的局部条目 |

明确范围。竞态用两个不同的目标和手动控制的完成顺序。原型没有证明任意数量并发、同地址重入、多个插件并行、跨窗口卸载、缓存恢复和所有守卫重定向都安全。实验的 muted 标志仅用于已知调用范围，不能据此吞掉同一窗口的无关历史写入。

## 5. 第三遍切换到帧实验

Chrome 159 和 Chromium 145 各跑五套路由乘三种放行方式。这两组都支持本实验的提交前回调。浏览器当前项事件里先记录 entry-first，再放行或安排放行，后一个监听器记录 entry-last。同时记录两个微任务观察点和连续三次 requestAnimationFrame。

| 方式 | entry-first | entry-last | 第一次 rAF | 第三次 rAF |
| --- | --- | --- | --- | --- |
| micro，微任务放行 | A 地址、旧路由、旧 DOM | 三者同左 | 全部为 A | 全部为 A |
| immediate，小说 | 同上 | 全部为 A | 全部为 A | 全部为 A |
| immediate，播客 | 同上 | A 地址、新路由、旧 DOM | 全部为 A | 全部为 A |
| immediate，三个 Vue Router 4 项目 | 同上 | A 地址、旧路由、旧 DOM | 全部为 A | 全部为 A |
| delayed，等第二次 rAF 采样后再放行 | 同上 | A 地址、旧路由、旧 DOM | A 地址、旧路由、旧 DOM | 全部为 A |

两个版本的 30 组在 entry-first 都暴露过中间值。20 组非人为跨帧等待的样例在首个 rAF 读到一致 DOM。另 10 组在头两次采样仍有差异。这里只记录 JavaScript 可见的 DOM，不测显示器实际出帧、主线程卡顿或视觉闪烁概率。

## 6. 浏览器能力与降级

[Chrome 141 的发布说明](https://developer.chrome.com/release-notes/141)介绍了提交前等待。实际接入不要只看 UA 或是否存在 intercept。本轮 Edge 139 能接管普通导航，忽略了提交前选项。

| 在回放里切换同一个 ID | Chrome 159 | Edge 139 |
| --- | --- | --- |
| widget-gate-pause | 先准备，提交 replace，D 保留 | 强行接管的负对照。跳过准备，提交 push，D 丢失 |
| widget-auto-link | 使用暂停点，保住 D，局部可后退前进 | 取消已知链接后走局部路由，保住 D，局部可后退前进 |
| dist-auto-pause | 成功时两个原生 Promise 都正常完成 | 插件完成局部详情查询，原生调用却返回两份 AbortError |
| widget-local-direct | 原 router.push 写局部历史 | 同样可以工作，不需要提交前回调 |

Chrome 的 80 组主实验均保留 D。Edge 仅 24 组保留，正好是 local 和 auto 组。其余 56 组故意强行运行依赖新选项的路径，用于证明错误探测的后果。这些数字不能作为市场兼容率。没有 Navigation API 的环境需要另做入口降级，本次宿主和诊断脚本本身使用了该接口。

## 7. 实验账本与复现

| 实验 | 浏览器 | 场景 | 检查 |
| --- | --- | ---: | ---: |
| 主实验 | Chrome 159.0.8154.113 | 80 | 2,904 |
| 主实验 | Edge 139.0.3405.102 | 80 | 2,773 |
| 帧实验 | Chrome 159.0.8154.113、Chromium 145.0.7632.6 | 15 + 15 | 511 + 511 |
| MicroApp | Chrome 159、Edge 139 | 39 + 39 | 801 + 763 |
| qiankun 3 | Chrome 159、Edge 139 | 18 + 18 | 363 + 331 |
| 合计 | 三个 Chromium 版本 | **304** | **8,957** |

检查通过包含预期失败。主实验每浏览器 332 个操作快照。两份帧实验各 45 个操作快照。离线页面共 3,738 条事件记录，包含成功、错误、测量点和受控操作。微前端框架的两份分章用例使用小型组件定位框架自身的机制。五个样例主矩阵使用独立子文档原型，不能将它们算作在每个框架里重复跑过的业务用例。

### 按源文件调试

1. 在解压目录使用 Node 22 执行 `node check.mjs`。在 micro 和 qiankun 子目录分别执行 `node check.cjs`。这三步只读记录。
2. 先查 cases.mjs 找场景。run.mjs 启动独立标签页，host.mjs 造主题分支，probe.js 查提交前能力，serve.mjs 提供回环文档与本地构建。
3. 在 boot.js 按 guard、waitGate、suspend、enter、precommitHandler、entry-first、handler 顺序下断点。局部历史在 kernel.mjs，真实样例接入在 panel.mjs。对比 prepare-frames.cjs 对放行时机的改动。
4. 读 JSON 的 cases、trace、steps。tx 是探针记录操作时关联的编号，部分全局事件使用当时的 active，不能仅凭编号推断每次异步回调的因果关系。结合目标、事件类型、路由返回值与实际条目核对。
5. 复跑需要既有样例仓库、依赖和部分历史成品，具体命令见实验包 README。全量运行写入同版本 JSON，建议使用解压副本。`node report.cjs` 生成回放，`node inspect.mjs` 以 1440 和 390 两种宽度核对全部事件。

使用本机无头桌面浏览器。实验控制等待与否决，不把固定等待时间当成生产导航完成条件。未实测 Firefox、Safari、iPhone 微信和 Android WebView。未改变产品的登录、资源加载、路由或主题插件代码。

[回看架构选择](22-precommit.md) · [从浏览器开始](../foundations/deep/precommit.md) · [返回目录](README.md)
