# 09 事件与副作用的 108 个实验

[对照目录](README.md) · [读现象与解释](08-events-effects.md) · [React](../foundations/deep/react-events.md) · [Vue](../foundations/deep/vue-events.md)

**两款浏览器各跑 108 个场景，共 216 份记录，2,356 项断言。** 断言按本地固定版本的行为编写，包括错误和残留。一个场景可以包含多次操作。三个资源样本分别测到监听、观察器和定时器残留，不能把断言总数解读成通过的隔离能力数。

## 1. 实验条件与读数

引擎和工具链与[第 51 轮](07-dom-css-lab.md)相同。MicroApp 使用本仓库 `packages/micro-app2/lib/index.esm.js`，qiankun 使用 [3.1.0 的固定提交](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/package.json)从源码构建。两份产物 SHA-256 与上轮一致。Node 22.18、esbuild 0.21.5、ReactDOM 18.3.1 和 Vue 3.5.17 生产版本。Chrome 159.0.8154.113、Edge 139.0.3405.102，均为 Chromium，headless，1440 × 1080，独立临时配置。没有验证其他内核或移动设备。

- `with-` 和 `iframe-` 用 MicroApp 的 renderApp 及 UMD 钩子，`q-` 用 qiankun 的 loadMicroApp 和标准沙盒。除 q-module 使用 ESM，其他应用为经典入口。`native-` 用无框架页面直接执行同一组业务函数。
- 每个场景使用新文档。宿主按序提供 main、aside 和一个长期存在的兄弟节点。入口含并列的 #view 和 #layer。通过宿主提供的测试对象保存记录和部分引用。这一设计允许查询断开后的节点，不能用来证明无观测工具时堆会如何增长。
- 普通退出用 MicroApp 的 `destroy: false` 与 qiankun 句柄的 unmount。完整退出用 `destroy: true` 与 unload。重开时保持应用名、入口和外层容器，记录入口求值序号。只要入口仍是同一份，第二次 mount 就跳过首次注册，避免应用主动重建干扰恢复结论。
- `trace` 是执行顺序，`snap` 是分阶段读数。`registered` 通过 Chromium 调试接口在场景末端读取 window、宿主 document 和保留的节点。只列自定义 52 后缀类型、click、selectionchange。C 为捕获，B 为非捕获，按标志排序，不代表实际调用顺序。没有统计所有原生或框架资源。
- `errors` 和 `console` 分别记录页面与调试接口的错误。q-options 每个浏览器一条预期的 `rawListener is not a function`，由同一错误进入两个通道。其他预期的失败如冻结函数、with 观察代理和撤销后读取在样本内捕获。两个浏览器各阶段核心判定一致，timer 与 frame 的先后顺序不作为断言。

## 2. 组件事件和业务片段

下表 13 个后缀各有 with、iframe、q 三组，共 **39** 个场景。按钮通过 `click()` 触发，这里研究派发语义。[坐标输入和裁切](07-dom-css-lab.md)由上轮验证。

| 后缀 | 操作和关键读数 |
| --- | --- |
| reactplain、react、reactstop | 普通按钮、Portal、Portal 内停止传播。记录宿主 main 和组件 section 的捕获与冒泡。正常两组均为 5 个回调，阻止后 3 个 |
| vueplain、vue、vuestop | 按相同物理位置测试。分别为 5、3、2 个回调。Teleport 组没有原父元素的两个回调 |
| vueoff、vueonce | 移除 prop 与已消费 once 后只换函数。第二次都不调用业务函数。前者观测到一次原生移除，后者没有 |
| vueguard | 第一次按钮处理期间同步给父级添加 click。第一次没有 added，第二次有。两次都能到达宿主冒泡 |
| novel、novelfix | [小说 header](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/components/header/header.tsx#L77-L88)与[原 Effect](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/components/header/header.tsx#L110-L116)。每次提交后点击输入框，focus 进入次数为 1/1/2，改为同轮清理后 1/0/1 |
| comment、commentfix | [评论组件](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/comment-widget/src/components/CommentWidget.vue#L725-L741)的两个真实钩子。立即卸载组件，保持应用运行。原版两个延时函数各进一次，保存并清除句柄后均为零 |

React 使用 createRoot、flushSync，Vue 传播组使用 h、render 和 Teleport。保留 button 引用，在首击、回调更新、渲染树卸载、沙盒完整终止后分别派发。更新前后 button 引用相同，更新期间只临时观察这枚按钮自己的 add/removeEventListener，随后还原。这里未拦截整个原型。

| 稳定元素更新后 | 再点击一次 | 卸载渲染树后脚本点击旧节点 | 完整销毁后再点 |
| --- | --- | --- | --- |
| react | 业务函数版本 2 | 无回调 | 无回调 |
| vue | 业务函数版本 2 | 三组均收到版本 2 | with、q 仍收到，iframe 无可见响应 |
| vueoff、vueonce | 未再触发按钮业务逻辑 | 无回调 | 无回调 |

小说片段移除了类型，输入与面板始终挂着，focus 由计数器代替。完整退出后原 q-novel 的宿主 document 还有两条 click，修正组为零。两条 MicroApp 路径终止后均为零。评论样本只把三份业务处理函数替换为记录函数，使用真实 Vue 组件挂载和卸载。计数无法证明真实页面必然改写状态，没有运行完整主题、插件 UI 或在线平台。

## 3. 登记、共享和移除

本组 **30** 个场景。options、optionfix、multi、shared、implicit、unique、owner、replay 各三条路径。另外有 native-options、native-owner、native-shared、q-multifix、with-hooks、iframe-hooks。

| 后缀 | 怎样触发 | 重点看什么 |
| --- | --- | --- |
| options | 对六个不同窗口类型分别测试 once 移除、signal 后重订、once 内重订、严格函数接收者、冻结函数、handleEvent 对象 | [逐项矩阵](08-events-effects.md)。原生、with、iframe 的前三项次数均为 0/1/2，q 为 1/0/1 |
| optionfix | 显式统一 capture，abort 后再注销，重入时换独立转发函数，使用 currentTarget，冻结函数和对象使用转发函数 | 三条路径业务次数均为 0/1/2，冻结函数及对象均收到事件。该组组合了多项干预，每种使用不同事件名 |
| multi、q-multifix | 四条普通窗口函数注册同一类型。终止后再次派发。修正组按四个原函数主动移除 | q-multi 仍收到 2、4，另两组和修正组均为零 |
| shared | A、B 使用同一个宿主函数，在 window 和 document 各登记一次。各自退出时显式移除 | 每次双开派发总共响 2 次。B 退出后总计 0。原生也如此 |
| implicit | 同样登记，只靠引擎清理 | B 退出后 MicroApp 两组都为零，q 留下共享 document 登记，全部退出后仍响应 |
| unique | 各自建立独立函数，显式移除 | 双开 4 次，关 B 后 A 还响应 2 次，全关为零 |
| owner | 普通严格函数记录 this、currentTarget、应用看到的 window 或 document、宿主真实目标 | iframe 的 document 回调 this 为子文档，currentTarget 为宿主文档。其余对照见原始 trace |
| replay | 同一回调依次注册两个不同类型，分别普通、once。不要先派发。普通卸载复挂后各派发两次 | with 和 iframe 各只响 1 次，q 两者均为 0 |
| hooks | 子应用在 mount 内订阅 mounted、unmount、statechange，宿主在外层 main 捕获 | 两条路径均看到宿主 mounted 及子应用两次 statechange。只有 with 的子应用记录到 mounted-alpha、unmount-alpha |

宿主的 main 是容器的祖先。子元素先断开再派发时，旧祖先可能不在事件路径内。hooks 的外层日志不能用来断言元素本身没有发出 unmount。

## 4. 观察器和重复创建

observer、disconnect、observeinside、pending、cycles、freed 各三条路径，再加 with-hidden、iframe-hidden，共 **20** 个场景。

1. observer 组创建两份观察器。第一份尝试观察应用 document，第二份直接观察宿主兄弟元素。都只监听 data-lab 属性，启用 subtree。活动时、普通退出后、复挂后和完整退出后，各连续切换两次同一属性，等待回调。结束后再变更一次，在同一调用栈读取 takeRecords。
2. disconnect 组在第一次退出时逐一 disconnect，复挂不重新登记。后面三个阶段都无回调。pending 组在同一任务中分别比较“立即断开”“先读取再断开”“保持连接”。各组先读拿到 1 条，只有保持连接的观察器异步交付 1 条。
3. observeinside 组把直接目标改为首轮 #view，沿用原始记录里的 outside 标签。每次只修改当前存在的 #view 一次。UMD 复挂保留同一节点，直接观察器继续响。q 复挂换了节点，只有文档组收到。退出中没有 #view 时跳过变更。
4. hidden 组使用 `'keep-alive': true`，保留并接回原 micro-app 元素，实际观测 afterhidden → aftershow → unmount，业务 mount 和 exit 各一次。隐藏时外部观察器仍收到两条记录。这里没有用普通复挂冒充保活。
5. cycles 组连续三次创建并终止同名应用，每轮登记一条捕获监听和一份外部元素观察器。每次销毁后先派发窗口事件，再改外部属性一次。freed 组主动按相同 capture 注销，并执行 disconnect。

| 直接观察外部元素 | 活动 | 普通退出 | 复挂 | 完整终止 | 最后单独变更并同步取记录 |
| --- | ---: | ---: | ---: | ---: | ---: |
| with | 2 | 2 | 2 | 2 | 1 |
| iframe | 2 | 2 | 2 | 0 | 1 |
| q | 2 | 2 | 2 | 2 | 1 |

with 的文档观察在注册阶段抛 TypeError，故 polled 数组只有直接目标。iframe 的 polled 为 [0, 1]，q 为 [1, 1]，顺序是文档与真实元素。最后一次同步取记录仅证明在测试保留引用的前提下，观察器还能收到变更。三轮销毁后的详细计数见[回收对照](08-events-effects.md)。

## 5. 异步上下文和时间资源

async、late、guard、context、cross、timers 各三条路径，加 q-module，共 **19** 个场景。总计 39 + 30 + 20 + 19 = 108。

| 场景 | 关键条件 | 读数 |
| --- | --- | --- |
| async | 保存旧容器、旧 view、旧节点和窗口登记方法。完整终止后同名重开，再兑现宿主 Promise | 三组都能把旧节点接到新 view。q 的旧方法仍可用，重新读取窗口属性时抛 TypeError |
| late | 只改成普通卸载后复挂 | MicroApp 原 view 仍相同。q 中第一次保存的方法能把响应留到最终终止之后，本次重新取得的方法随本次退出清理 |
| guard | 完整终止时将旧闭包的 active 设为 false | 三组只记录 blocked，无提交和重新订阅 |
| context | 同步、Promise、queueMicrotask、MutationObserver、setTimeout、requestAnimationFrame 里分别创建三枚探针节点 | 按回调名比较，不能假定定时器和帧回调的相对顺序 |
| cross | 在一个宿主 Promise 回调中交替调用 A、B、A 的创建函数，每次后面紧跟一次宿主创建 | with 的宿主标记随 A/B/A 变化，下一次续执行清空。iframe 的应用有标记、宿主没有。q 没有 MicroApp 的标记 |
| timers、q-module | 首次 mount 分别用 window.setInterval 和裸名 setInterval，间隔 16ms，四个阶段各观测 120ms，复挂时不再登记 | 比较阶段内是否增长，不把计数当作帧率 |

| 路径 | 首次活动 | 普通退出后 | 不重订的复挂 | 完整退出后 |
| --- | --- | --- | --- | --- |
| with、iframe 经典脚本 | 两项增长 | 两项增长 | 两项增长 | 两项停止 |
| q 经典脚本 | 两项增长 | 两项停止 | 两项停止 | 两项停止 |
| q 原生模块路径 | 两项增长 | 仅裸名增长 | 仅裸名增长 | 仅裸名增长 |

此处的“停止”严格指观测窗口中未增长。定时器在各独立测试文档结束后不再参与下一组。不能据此断言所有计时器永久销毁。q-module 的差异要与[模块求值的绑定时刻](../qiankun-v3/04-techniques/03-esm-bindings.md)一起读。

## 6. 从实验包复核

本轮独立实验包包含采集脚本、两份原始 JSON、断言和离线报告。仓库内只收教材。解压后使用 `node check.mjs` 即可核对已采集记录。需要重新运行时，在解压目录提供同样的运行时工作区、独立 qiankun 检出和相邻样例仓库，依赖与目录约定见包内 README。

```powershell
$repo = 'D:\appinside\freelog-runtime'
node build.cjs $repo
node run.mjs $repo with-observer iframe-observer q-observer q-multi q-multifix
node check.mjs part-chrome-159.json
```

文件名使用浏览器实际主版本。完整运行时去掉场景名，按需设置 HANDBOOK_BROWSER 指向另一款 Chromium 浏览器。复核时先看一组的 trace 和 snap，再看末端的 registered，最后看错误通道。不要只看合计值。

[返回源码对照](08-events-effects.md) · [下一篇 · 异步上下文与资源所有权](10-async-ownership.md)
