# 21 插件真的打开了详情吗，主题还能前进吗

[导航原理](../foundations/deep/native-navigation.md) · [MicroApp 95 组](../microapp/20-native-navigation.md) · [qiankun 3 的 37 组](../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3) · [架构对照](20-native-navigation.md)

打开配套的 `native-navigation.html` 可离线回放主实验，`native-navigation.zip` 提供原型、两套框架探针、原始记录及复核程序。手册正文也列出关键操作和结果。案例 ID 与 `cases.mjs`、JSON 一致。

## 1. 先复现一个不容易发现的错误

在「普通链接」选择 Markdown。初始是小说主题 H，浏览器前进可以打开 D。插件显示列表。每组从同一个初态重新开始。

| 选中记录 | 点击 /detail?id=59 后的子文档 | 插件视图 | 主题当前地址 | 再按公共前进 |
| --- | --- | --- | --- | --- |
| raw-widget | 1 → 2，服务端收到 GET | 详情 | H | 仍为 H |
| intercept-widget | 仍为 1，URL 已变，handler 读到新地址 | 仍为列表 | H | 仍为 H |
| bridge-widget | 仍为 1，走原路由 | 详情，局部后退和前进都正确 | H | D |
| deny-widget | 仍为 1，守卫拒绝 | 列表，局部栈只有起点 | H | D |

对照 raw 和 bridge。只截「插件详情打开」与「顶层地址没变」两张图，无法区分两者。再对照 intercept。它没有请求详情文档，依然丢了 D。**检测网络请求、检测文档重载、检测历史污染，需要三份证据。**

### 如何制造可见的损失

1. 在新的标签页打开实验宿主。先点击宿主按钮建立真实输入条件。把当前项替换为书架 S，再 push 到首页 H。H 带有 `{ owner: 'H59' }`。
2. 在基址为 `/v0.5` 的小说主题中进入 D，真正调用后退回到 H。确认 React 路由器和画面均已回到 /home。再创建子框架。
3. 读取调试协议 Page.getNavigationHistory。末三项应为 `/v0.5/shelf`、`/v0.5/home`、`/v0.5/detail?id=77#spot`，游标在 H。更早的 about:blank 保留在原始记录里。
4. 每一步读取顶层 state、URL、路由、画面、游标和历史列表，同时读取插件文档序号、路由器、实际 DOM、局部条目和事件。跨源后只核对另一端口请求及限定来源窗口与 origin 的确认消息。
5. 标有 public 的动作调用真实顶层 history.forward()。后退专项目的不同，有些只检查历史列表和当前游标。不要把所有场景说成逐项按过前进。

## 2. 哪些是现有应用，哪些是实验条件

### 五份项目路由

| ID 后缀 | 样例项目与库 | 在样例里验证什么 |
| --- | --- | --- |
| novel | [小说路由](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/router/index.tsx)，React 17.0.2、React Router DOM 5.3.4、history 4.10.1 | createBrowserHistory、block 的 PUSH 与 POP，外层主题和内层各一份 |
| podcast | [播客路由](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/router/index.js)，Vue 2.6.14、Vue Router 3.5.3 | history 模式、next(false)、查询串重新编码 |
| music | [音乐历史版本](https://github.com/freelogfe/freelog-sample-themes/blob/09515c222f0a7c3de2052d48319db751669ca7bd/【7】music-theme/src/router/index.ts)，Vue 3.3.4、Vue Router 4.6.3 | 保留浏览器路由与扩展逻辑，使用测试 store |
| widget | [Markdown](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【2】markdown-widget/src/router/index.ts)，Vue 3.3.4、Vue Router 4.2.4 | 路由表、拒绝、延迟守卫、表单与连续返回 |
| share | [旧分享插件](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【1】share-widget/src/router/index.ts)，复用 Markdown 的 Vue 安装 | 同样的动作走另一份插件路由表 |

取出项目路由，用真实库构建成浏览器 ESM。业务视图换成显示路由的探针，入口交给测试器一个路由器引用。每个项目对照 raw、intercept、bridge、opaque、deny、deny-opaque 和 get。普通链接、GET/POST 按钮、跨端口页面和刷新命令由测试器加在面板上，方便发出完全相同的操作。主题做插件测试时运行在子窗口里。**五份都是路由集成验证，不能推断五套完整业务工程无需任何适配。**

### 三份实际构建

| 记录 | 做了什么 | 看到了什么 |
| --- | --- | --- |
| classic-react | 注入实验启动器，执行小说历史 build 的原 JS。触发原组件的书架按钮，再走子窗口后退、前进和测试栏 #note | DOM 指示首页 → 书架 → 首页 → 书架 → 书架，末尾地址 /shelf#note。公共前进到 D |
| classic-md | 执行 Markdown 旧 dist，从已挂载 Vue 根取路由器，调用 /?n=1、后退、前进、片段 | 路由 / → /?n=1 → / → /?n=1 → /?n=1#note。实际正文一直为 hello-58 |
| native-bridge | 在同一旧包点测试栏 /detail?id=59 | 路由值进入详情，组件正文为空。后退恢复 hello-58，前进又为空。D 保留 |
| modal-sharebuild | 读取[主分享组件](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/main-share-widget/src/main.ts)的 Vite 入口，触发自身关闭按钮，另测片段 | 显示 Album 58 → 关闭回调标记 closed。测试栏片段变为 /real#note，D 保留 |

native-bridge 是必要的负对照。路由器接受 URL 不保证有这个业务页。主分享包也不能代替有多级页面的路由插件。旧构建的业务 JS 文件没有修改，实验 HTML 去掉部分资源引用，加入启动器、模拟 SDK、固定账户、内容与数据。原制品和源码版本可能不同，参见[构建基线与前一轮记录](19-native-esm-lab.md)。没有访问生产登录、支付或授权服务。

### 三组相互独立的证据

| 每个浏览器 | 场景数 | 检查次数 | 覆盖面 |
| --- | ---: | ---: | --- |
| 主实验 | 156 | 5,083 | 同源独立文档原型、路由器与浏览器，共 523 个快照 |
| MicroApp | 95 | 2,070 | 当前仓库 lib 的 with、iframe 经典脚本、外部 ESM 和真实子树对照 |
| qiankun 3 | 37 | 1,027 | 固定提交构建，默认对象、注入替身、链接与 single-spa 调度 |

Chrome 159.0.8154.113 和 Edge 139.0.3405.102 分别执行了这三组，合计 576 组、16,360 条检查。断言包含复现已知失败。主实验保留 D 的记录数分别为 112 和 111，唯一不同的 ID 是 precommit-reject。拦住操作却未完成请求也会保留 D，这个计数不能当作兼容率。没有在每个框架内部各跑一遍主矩阵。

## 3. 先选择拦截位置，再选择完成方式

`boot.js` 在子文档应用代码启动前取得原生 replaceState。bridge、opaque 和 pass 改该窗口 History 原型的方法和访问器，把浏览器地址镜像成局部当前项。原始对象身份保留，局部返回由任务驱动，派发本地事件。它没有模拟所有浏览器细节。其余策略没有启用局部栈，看到 slot 为 0 也不能据此断定浏览器没有移动。

| 成对检查 | 结果 |
| --- | --- |
| safe-veto 与 raw-widget | 应用自己取消 click 时，没有后续 navigate。普通链接默认动作则到达子窗口 |
| safe-assign 与 safe-replace | 对本轮已知详情映射，前者局部游标到 1，后者在 0 替换。两者都不请求新文档 |
| intercept-reject 与 precommit-reject | handler 执行时已提交，抛错仍丢 D。Chrome 执行 precommit 并拒绝，D 保留。Edge 139 未执行该回调，执行了普通 handler，D 消失 |
| no-navigation 与 no-api-fragment | 仅关闭子窗口 navigate 监听，普通链接和片段都能丢 D。该对照仍运行在提供 Navigation API 的浏览器 |
| deny-async 与 form-reject | Markdown 延迟守卫最终拒绝，返回失败类型 4。GET 目标被路由拒绝时栈仍只有起点，未发送文档请求 |
| safe-nav-push 与 route-cancel-signature | 原生 committed、finished 均拒绝为 AbortError。前者局部转场成功，后者守卫拒绝。原生 Promise 无法代表替代动作的结果 |

再查 deny-opaque-novel、deny-opaque-podcast、deny-opaque-music。opaque 直接写局部目标并派发合成 popstate。小说地址变了但视图没动，播客多出两个条目，音乐游标回到首页却残留一个可前进的目标。切回 deny-novel、deny-podcast、deny-music，原路由器参与后拒绝时都只有起始项。具体原因见[适配与补偿机制](20-native-navigation.md)。

### 补充实验，提交前改写 push

配套回放第三页的场景名以 `redirect-` 开头，压缩包 `redirect/` 下的记录去掉这一前缀。每浏览器另跑 22 组、87 个快照。加上前三组实验，两款浏览器一共 620 组、17,556 条检查。这里的 sync 表示协调两次状态更新，函数本身仍然是异步的。

| 原始 ID | 具体做法 | Chrome 159 |
| --- | --- | --- |
| plain-项目名 | 在 precommitHandler 内把目标地址按 replace 提交 | 五个样例都保住 D，两个原生 Promise 成功，插件地址进入详情但画面仍在原页 |
| sync-项目名 | 从 navigation.navigate 发起，提交前调用原路由器，暂缓真实地址镜像，再 redirect | 五个样例都保住 D，局部后退、前进和画面正确，两个原生 Promise 成功 |
| link-项目名 | 相同处理，改由用户点击普通链接 | 五个样例都保住 D，局部后退和前进可用 |
| deny-项目名 | 在原路由器内拒绝进入详情 | 五个样例都保持原地址、原画面、单个局部条目。原生 Promise 拒绝，播客返回 Error，其余为 AbortError |
| delayed-deny | Markdown 延迟守卫，下一步才拒绝 | 等待期没有收到 committed，拒绝后两份 Promise 都以 AbortError 结束 |
| unsuppressed | 不暂停局部栈向原生 replaceState 的镜像 | 地址、画面和 D 均正确，原生 Promise 却因重入而失败 |

Edge 139 的 22 组均未执行提交前回调，原 push 提交，D 全部丢失。即使写了拒绝守卫，守卫也没机会运行。Chrome 159 的 10 组 sync 和 link 在 before-commit 采样点均观察到真实 URL 仍为起点，局部栈和组件 DOM 已是详情。这直接解释了为什么只能承诺部分可观察行为一致。

在实验包根运行 `node check-redirect.mjs` 单独复核。`prepare-redirect.cjs` 基于主原型与 `before-commit.js` 生成补充版本。重跑方法见包内 README。测试刻意在不支持回调的浏览器也执行了相同的 intercept 作为负对照，产品不能这样探测用户的真实历史。

## 4. 表单要盯住接收端

实验表单默认 GET，action 为 `/detail?old=1`。两个同名字段 q 分别是空格分隔的 A B 和「二」。GET 按钮携带 send=go。另一按钮覆盖为 POST，目标 /submit，携带 send=save。

```text
GET 请求目标    /detail?q=A+B&q=%E4%BA%8C&send=go
POST 正文       q=A+B&q=%E4%BA%8C&send=save
直接 submit     q=A+B&q=%E4%BA%8C
```

| 操作 | 事件和请求证据 | D |
| --- | --- | --- |
| raw-control-get | 目标中旧查询被表单查询替代，重复字段都在。GET 加载新文档 | 丢失 |
| get-widget、get-podcast | 提取浏览器已算出的目标后交给路由，未发送 GET 文档请求。播客把空格写成 %20，Markdown 使用 + | 保留 |
| raw-control-post、raw-control-request | 点击或 requestSubmit(button) 都有 submit、BUTTON。formData 为 null，服务器仍各收到一次带 send=save 的 POST | 丢失 |
| doc-post | 仅凭 formData 为空推断 GET。取消后 replace，实发 GET /submit，正文消失 | 保留，业务失败 |
| checked-post、checked-request | 核对按钮的有效方法后放行，各发一次正确 POST | 丢失 |
| reverse-get、checked-get-override | 表单默认 POST，按钮改 GET，formData 却非空。两者均实际 GET，后者用替换加载 | 前者丢失，后者保留 |
| safe-post、safe-request | 主动取消，服务器收到零次 POST | 保留，未提交 |
| receipt-post、receipt-request | 在 submit 时指定新建的命名 iframe，每例收到一次 POST 和 POST result。原插件文档仍在 | 保留，响应位置改变 |
| raw-control-direct、receipt-direct | 直接 form.submit()，无 submit 事件，来源是 FORM，无按钮字段。接收框架策略没有运行 | 丢失 |
| raw-control-invalid | 必填值为空，有 invalid，没有 submit、导航或请求 | 保留 |

其中 checked 只演示按钮覆盖的修正。完整系统还要核对字段、文件、编码、服务端重定向和响应展示位置。receipt 的结论仅覆盖本地同源接收页面。实际登录、签约或购买流程不能用「取消后猜一次请求」替代。

## 5. 真刷新、换文档和跳出插件

| 记录 | 实际变化 | 应当如何解释 |
| --- | --- | --- |
| raw-control-reload、raw-control-zero、raw-control-nav-reload | 分别调用 location.reload()、history.go(0)、navigation.reload()，均重新请求 /，子文档序号到 2 | 真实重载可以保留 D，同时会重建应用 |
| safe-reload、safe-nav-reload、safe-zero | 前两者取消导航，后者仅记录 request-reload。原文档仍在 | 没有执行刷新。不能以保留 D 作为刷新成功的依据 |
| frame-reload | 先路由到 /detail?id=44 再允许子窗口刷新，文档 1 → 2，路由仍为详情，局部游标 1 → 0 | 当前 URL 可恢复，插件以前的列表项已不在内存栈 |
| frame-skip | 相同起点，取消刷新，文档 1、局部游标 1 | 只是留在原地 |
| real-reload | CDP Page.reload 触发顶层重新请求 H，插件从 / 重新装载，公共前进仍到 D | 不可用脚本子窗口的取消测试推断顶层刷新行为 |
| raw-control-article、cancel-control-article、checked-article | 依次为请求新文章并丢 D、保住 D 但没有文章、用 replace 加载文章并保留 D | 第三种已换文档，不再有原插件 JS 堆 |
| raw-control-foreign、safe-foreign | 第二端口实际收到请求并回信，或在原文档取消而无请求。事件 canIntercept 为假、cancelable 为真 | 此处跨源仅改变端口，不能外推为跨站登录实测 |
| safe-top、target-top-safe | 同源 _top 首次直接进入 /top。第二次在目标宿主单独配置策略后取消，留在 H | 子窗口监听无法单独覆盖改投其他窗口的导航 |

safe 是探针中的策略前缀。它涵盖主动拒绝、仅记意图和实际完成三类，不能根据名称判断操作结果。业务要分别给出允许原生执行、局部完成、明确拒绝三种可见结果。

## 6. 返回输入必须分开做

先用局部路由进入详情 44。记录顶层 navigate 事件、插件画面，以及浏览器到底遍历了哪一项。

| 输入 | 对照记录 | 这两款桌面浏览器的结果 |
| --- | --- | --- |
| 脚本 history.back()、navigation.back() | allow-return-script、allow-return-nav-back | 主题 H → S，插件仍为详情，userInitiated 为假 |
| Page.navigateToHistoryEntry 选择上一项 | allow-return-cdp、child-return-cdp | 顶层收到遍历，userInitiated 为真。只让子窗口尝试取消无效 |
| Input.dispatchMouseEvent 注入 back 侧键 | allow-return-mouse、cancel-return-mouse | 放行到 S，顶层有资格并取消则留 H |
| 注入 Alt + 左方向键 | allow-return-key | 当前无头环境没有触发顶层遍历，不计作成功拦截 |
| 子框架已产生真实条目，再后退 | traverse-child-ui、child-local-mouse | 仅子文档收到 traverse，canIntercept 为真，cancelable 为假。子页回到 /，顶层仍为 H，D 早已丢失 |

### 连续两次，保持输入来源不变

| 记录 | 第一次 | 第二次 | 说明 |
| --- | --- | --- | --- |
| twice-cdp | 可取消，留 H | 不可取消，到 S | 没有为第二次遍历再注入鼠标输入 |
| twice-mouse | 可取消，留 H | 可取消，留 H | 每次都有一次新的鼠标侧键输入 |
| return-script-twice | 可取消，留 H | 可取消，留 H | 两次来自脚本，不能代替系统输入 |
| smart-cdp | 优先退出插件详情 | 主题回 S | 一层面板看似满足预期 |
| smart-two | 插件详情 44 → 59 | 仍想优先退插件，事件却不可取消，主题回 S | 局部还可以后退，浏览器不再允许拦下 |
| smart-back-guard | 取消主题遍历，局部返回被守卫拒绝 | 主题回 S，插件仍为详情 59 | 不能假设拒绝操作会返还历史操作激活资格 |
| smart-back-forward | 主题留 H，插件回列表 | 公共前进到 D | 取消后没有向主题补写占位项 |

这里的 smart 是一条特意实现的实验策略。只有方向向后且插件游标大于零才尝试取消，成功后微任务调用子窗口 history.back()。记录中 preferLocal 是策略意愿，denied 才是该监听器执行后看到的取消结果。区别见[历史操作激活机制](https://html.spec.whatwg.org/multipage/interaction.html#history-action-activation)。

### iPhone 与微信验收表，尚未执行

在同一设备分别用 Safari、微信内置浏览器操作。先从一个真实前页进入 H，建立可前进的 D，再打开插件列表和两层详情。另做一次只有 H、没有前页的对照。手势与调试日志均要标记容器、系统及版本。

| 动作 | 需要同时观察 | 必须排除的误判 |
| --- | --- | --- |
| 从边缘滑到一半再撤回 | 顶层和插件的 URL、画面、游标、是否收到事件 | 手势动画不等于遍历已提交，不能提前回退插件 |
| 滑到底，紧接再滑一次 | 分别记录两次目标、cancelable、defaultPrevented、hasUAVisualTransition 和页面是否隐藏 | 首次可取消不能推断第二次可取消，不能让主题与插件同退一步 |
| 返回遇到拒绝和延迟守卫 | 记录完成前后的实际视图、当前面板、代次和下一次返回 | 旧守卫完成后不得更改已离开的页面 |
| 微信左上角返回、关闭、无前页侧滑 | 记录 pagehide、pageshow、是否仍有可见网页及微信窗口 | 页面不再可见时区分容器关闭、切后台与文档导航 |
| 从原书架进入统一登录，完成后回跳，再刷新或恢复 | 书架深链、主题前进、登录态、插件是否重新装载 | 不重放购买请求，不吞掉统一登录，不把重建声称为原回调仍在 |

验收日志用测试编号关联，避免记录登录凭据、表单正文和完整回跳参数。本轮桌面实验没有证明 iOS、Android、微信、Safari、Firefox、系统动画或往返缓存行为。

## 7. 从原始数据复核

```text
cases.mjs        场景、策略、守卫、动作
run.mjs          独立标签页、输入、采样与历史列表
serve.mjs        两个回环端口、文档、表单接收端和历史构建
host.mjs         小说主题、S/H/D、返回策略、跨源确认
boot.js          真实窗口早期安装、默认动作、提交与取消
kernel.mjs       局部栈、镜像和局部事件
panel.mjs        路由器、守卫、测试栏与实际 DOM 读数
check.mjs        结果断言，包含所有有意复现的反例
micro/ qiankun/  分章框架探针与各自的两份记录
```

1. 解压后用 Node 22 运行 `node check.mjs`，再在 micro 和 qiankun 目录内分别运行 `node check.cjs`。这一步只读记录，不需要安装业务工程。
2. 打开 chrome-159.json 或 edg-139.json，查 `cases["doc-post"]`。在 steps[1].log 找第一个 navigate，核对 source、effective、form、decision、prevented。log 是累计事件，不能把多次导航通知直接当作多个请求。
3. 用 `network.slice(steps[0].n, steps[1].n)` 对照这一动作实际新增的服务器记录。再看插件 id、url、route、view、slot、items、ops 和顶层 entries、index、state。空字符串视图和无法访问跨源文档的空字段有不同含义。
4. 要重新构建，按压缩包 README 里的路径、提交和依赖说明执行。可只运行 `node run.mjs $repo raw-widget bridge-widget doc-post smart-two`，再检查生成的 part 文件。报告由 `node report.cjs` 生成，`node inspect.mjs` 核对两种显示宽度。离线页面只重放记录，不能用它测当前设备对 API 的支持。

本轮使用 1440 × 1080 的无头桌面窗口。宿主先激活，测试栏链接与表单按钮用调试协议输入，原组件按钮通过 DOM click() 调用。普通操作后等待 145 ms，关闭、书架和顶层重载等待 480 ms，再检查可读取状态。这里是离散采样，不能证明每一帧没有闪动，也不能比较性能。各策略的插件数据与业务响应均来自实验环境。

[回到方案选择](20-native-navigation.md) · [阅读原理](../foundations/deep/native-navigation.md) · [返回对照目录](README.md)

[下一轮 · precommitHandler 与路由器的原子提交](22-precommit.md)
