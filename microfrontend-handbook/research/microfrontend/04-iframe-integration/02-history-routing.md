# 浏览器历史与路由虚拟化，谁拥有后退这一步

[专题入口](README.md) · [上轮跨站窗口](01-iframe-integration.md) · [双项目实测](02-history-routing.validation.md)

**建议将浏览器的可分享地址交给节点宿主，把主题路由状态留在主题站点，把插件的局部导航留在各自窗口。** 这是针对可控制入口的 History 模式 SPA 的候选设计。两套项目已验证主要路径。原生跨文档导航、浏览器事件的可信性和当前页登录取消仍有差异。

可以先做一道判断题。书架进入编辑器，刷新，输入一行尚未保存的文字，按后退。如果用户选择“留在本页”，这行字还在吗？只检查地址栏和书号会漏掉最重要的失败。

## 1. 一次点击里有三种状态

| 状态 | 典型值 | 谁维护 |
| --- | --- | --- |
| 浏览器历史位置 | 第 0、1、2 步 | 浏览器决定当前遍历位置，运行时决定是否再新增条目 |
| 对外可分享地址 | `/v0.5/editor?book=42` | 宿主控制节点前缀和保留参数 |
| 框架视图与路由状态 | 编辑器、Vue 的 position、React 的 idx、组件草稿 | 主题自己的 Window |

一个 iframe 有自己的 Window、Location 和 History。用户却只有一套前进后退按钮。[HTML 会话历史模型](https://html.spec.whatwg.org/multipage/browsing-the-web.html)将子文档参与的导航纳入一条可遍历序列。因此插件可以在完全不改变顶层 URL 的情况下消耗一步。禁止它给宿主发路由消息，只解决了地址栏的写入权。

另一个容易混淆的点是 replace 的对象。宿主执行 [replaceState](https://developer.mozilla.org/en-US/docs/Web/API/History/replaceState) 只替换当前的宿主条目。若变化原本发生在子窗口，不会凭空为过去每一步创建独立宿主条目。联动浏览器历史时，要检查真实内容和文档身份。

### 固定名称为什么不够

[上一轮](01-iframe-integration.validation.md)使用脚本动态创建 iframe。第十四轮只改变创建时机，得到三种行为。

1. `createElement('iframe')` 配合宿主只替换地址。刷新后后退，浏览器索引从 1 到 0，但两个窗口仍在编辑页。加固定 name 结果相同。
2. 在宿主 HTML 中预先写入 iframe，或者先在 HTML 中保留空槽位，延迟 230 ms 再设置 src。刷新后可以退回，但子页时间原点改变，应用重新启动。
3. 宿主独占同文档历史，动态子窗口只保存自己的当前地址。命中子页快照时，刷新后再前进、后退，均沿用刷新后创建的子文档。

前两项是两版 Chromium 的观察，未证明名称分配或内部恢复算法的具体实现。尤其不能根据“静态窗口能恢复”推断它会等待业务授权。后文有反例。

## 2. 主题方案，宿主保存位置，子页保存状态

### 2.1 为什么按条目标识而非地址缓存

```text
第 0 步    k0    /                         书架
第 1 步    k1    /editor?book=42           进入编辑器
第 2 步    k2    /                         再次进入书架
第 3 步    k3    /editor?book=42&…#page-3  再次进入编辑器
```

第 0、2 步 URL 相同，前后关系却不同。再从第 1 步新增一条时，即便仍叫第 2 步，也必须有新标识。实验用随机标识定位快照，用数字位置核对方向和距离。宿主只存 `{slot, pos}` 与节点 URL。主题站点将 `{path, state}` 关联到 slot，框架私有状态不通过消息传给宿主。

### 2.2 启动顺序决定首屏是否正确

1. 宿主识别节点及授权，给合法深链返回壳页面，保留 `/v0.5`，主题只接收允许的内部路径、查询和片段。示例仅支持 `/` 与 `/editor`。
2. 首次进入，宿主为当前条目补充标识，不增加历史。刷新后复用已有标识。真实环境还需保留已有宿主 state 字段，分离平台参数及签名。
3. 实验用临时片段传递启动标识、位置及原片段，入口脚本先恢复真实 URL 和 state，然后 Vite 模块开始执行。不会把内部标识放进节点可分享地址。此法依赖平台控制入口脚本顺序，原生 hash 路由、首屏锚点滚动或抢先读取 location 的脚本需另测。
4. 子窗口先找内存，再读本来源的 [sessionStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage)。命中还要匹配当前路径。浏览器禁用存储、条目过期、来源变化或数据不适合序列化时，按未命中处理。
5. Vue Router 与 React Router 初始化时都能读到本窗口 URL 和还原后的 state。两套项目沿用原构建，不要求开发者改用 Memory Router。

### 2.3 正向导航与回退的时序

| 动作 | 子窗口同步完成 | 随后由宿主处理 |
| --- | --- | --- |
| push | 用原生 replace 更新当前窗口，分配新 key，保存框架传入的 state | 验证直接来源、路径和下一位置，仅增加一条历史 |
| replace | 更新当前 key 的路径和状态 | 仅替换相同 key 与位置的地址 |
| 应用调用 back、forward、go | 发当前 key 和相对距离 | 校验当前条目后执行遍历 |
| 浏览器后退、前进 | 收到目标后还原本窗口 state 与 URL，派发本地 popstate | 先由浏览器选中条目，宿主发送目标 key、位置和路径 |
| 退回后 push 新分支 | 创建新 key，不复用旧分支快照 | 浏览器截断旧前进分支 |

`pushState` 和 `replaceState` 自身不会像回退那样派发 [popstate](https://developer.mozilla.org/en-US/docs/Web/API/Window/popstate_event)。恢复目标时必须先替换状态，再通知框架。否则监听者在同一个回调里读取 location 和 history.state 时会看到两条不同记录。

实验还测了同一调用栈中连续 push 和 back。子窗口本地写入是同步的，宿主通过有序消息先写入，再回退。**这不提供跨窗口同步语义。** 当前调用栈中的 `history.length`、Navigation API 条目、`parent` 观察时机和原生激活状态依然可能不同。注入脚本派发的事件 [isTrusted 为 false](https://developer.mozilla.org/en-US/docs/Web/API/Event/isTrusted)。不要篡改事件属性。

### 2.4 快照缺失时不能丢掉当前输入

直接重载目标页能恢复路由，但用户可能刚在当前页打了字。实验先让宿主退回发起位置，子窗口保持原文档，宿主提示记录已失效。

- 用户取消时不再次发出导航。原组件和输入保持不动。
- 用户明确同意时，检查仍位于原条目，再遍历一次并重建目标窗口。只能恢复 URL 可表达的内容。
- 这个提示是实验中的保守兜底。运行时不知道业务是否真的有未保存数据。连续点击、同时撤销授权、窗口重载、跨站离开和目标失效需要有超时、互斥和终止规则。

实验的内存快照使用结构化复制，只尝试把不超过 16,384 个字符的简单 JSON 状态写入会话存储。原生 state 还可能包含 Date、Map、循环引用等。**不应将任意应用 state 默认持久化。** 上线前应限制可存字段、按节点、版本、用户与实例隔离，清理旧分支，设置容量与失效策略。组件内的任意表单值不在本方案的持久化范围内。

## 3. 插件要有自己的后退边界

假定主题已经从书架进入编辑页。中间插件和最内层插件各点一次编辑。如果都用原生 push，浏览器会前进三步。后退先退的是最内层插件。若产品约定地址栏只表达主题，应该把常用的插件局部导航放进实例自己的内存栈。

| 调用 | 实验中插件窗口的操作 |
| --- | --- |
| pushState | 先让原生 replace 完成本窗口 URL 与 state 更新，再截断旧分支并压入本地记录 |
| replaceState | 只更新当前记录 |
| back、forward、go(非零) | 在本实例范围内查找，越界不操作。命中后恢复 URL 和 state，再派发本地 popstate |
| go(0) | 保留本窗口重新加载语义，本轮没有对重载后的插件栈做持久化 |

只改 pushState 还不够。`location.hash = 'part-2'` 直接触发浏览器导航，在两套项目里都多占 1 步。针对可取消、同文档、片段变化的 push，实验监听 [Navigation API 的 navigate 事件](https://html.spec.whatwg.org/multipage/nav-history-apis.html)，取消默认提交后写入本地栈，并显式发送一次 hashchange。原生 [History 方法不会自动派发 hashchange](https://developer.mozilla.org/en-US/docs/Web/API/Window/hashchange_event)。

这种适配会改变事件时机，不能保证锚点滚动、焦点、URL 编码和所有路由器一致。实验还直接调用了 `location.assign('/')`，新文档照样占用一步。普通链接、原生提交、重定向、Navigation API 自身和绕过实例方法的原生调用都需要另测。**历史虚拟化是兼容层，不能作为安全隔离手段。**

插件本地后退与浏览器后退是产品语义选择。全屏独立业务若预期浏览器后退能退出详情，就应该有明确的顶层路由授权。此处只为普通嵌入式插件选择局部记录。

## 4. 导航守卫为什么需要完整的往返

点击应用内链接时，框架往往能在写入历史前阻止离开。点浏览器后退则可能已经移动了历史位置。子窗口里的 traverse 不一定可取消，本轮捕获的原生子页 traverse 为不可取消。只监听 popstate 并调用 preventDefault 无法提供通用守卫。

### 4.1 Vue Router

在原项目已经创建的路由器上，测试驱动临时注册异步 `beforeEach`，等待 65 ms 后返回 false。守卫只用于验证，运行时桥不读取 Vue 私有对象，也没有修改业务代码。参见 [Vue Router 守卫契约](https://router.vuejs.org/guide/advanced/navigation-guards.html) 与 [4.6.4 的回退处理](https://github.com/vuejs/router/blob/v4.6.4/packages/router/src/router.ts)。

1. 点击“返回书架”，守卫拒绝，仍停在编辑页。
2. 浏览器后退时首先抵达目标条目。主题读到恢复后的 position，才能确定方向与距离。
3. 守卫拒绝时，路由器可能调用 `go(-info.delta)` 补偿这次移动。桥要让补偿走完，并把恢复后的记录传回主题。
4. 若平台自行再补一次，很容易越过编辑页。平台只负责移动和回报，是否允许离开仍交给框架。

### 4.2 React Router

原项目使用 BrowserRouter。React Router 6.30.3 的 [useBlocker 文档](https://reactrouter.com/6.30.3/hooks/use-blocker)明确要求 Data Router。为了测到真正的 blocker，另建一个测试入口，沿用同版本 React、Ant Design、React Router 和原 `Editor.jsx`。原项目构建继续参加其余实验。没有把额外入口包装成原应用已有的能力。

查看 [React Router 对应源码](https://github.com/remix-run/react-router/blob/react-router@6.30.3/packages/router/router.ts) 中的 `shouldBlockNavigation`。被拒绝的 POP 有可用 delta 时，底层先执行反向移动，恢复当前 URL。选择继续离开时，`proceed()` 等待恢复完成再重放原移动。若桥吞掉补偿事件，第二次离开也可能卡住。

| 操作 | 无刷新 | 刷新后静态槽位 | 刷新后快照命中 |
| --- | --- | --- | --- |
| 项目内链接请求离开 | 可拒绝 | 可拒绝 | 可拒绝 |
| 后退时保留刚输入的草稿 | 保留 | 丢失 | 保留 |
| 后退事件 | 原生 | 子文档被重建 | 脚本合成 |

这里的草稿是**整页刷新完成后**输入的。快照没有保存草稿。它保住当前文档，给原有守卫机会拒绝离开。真正离开文档时还要考虑 [beforeunload 的用户激活和移动端限制](https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event)。运行时无法替一个没有守卫的应用判断哪些字段属于未保存业务。

## 5. 登录回跳必须同时设计成功、取消与换号

本地复用 `packages/freelog-runtime-core/src/structure/loginWindow.ts` 的开窗和 URL 构造逻辑。用户站取自 `freelogfe-web-repos/packages/user/src/utils/loginDestination.ts` 及 `src/models/loginPage.ts` 的 `redirectAfterLogin`。账号鉴权、官网兜底和 Cookie 环境使用本地替身。

### PC 新窗口

宿主在确认主题地址后发起统一登录。新窗口使用 `autoClose=1`，省略 `goTo`。登录成功后由宿主查验账号，按原实例回传结果。原文档未离开，输入仍存在。回调和用户变化订阅仍是两种契约，这轮只验证开窗、成功结果与路由，不声称已覆盖所有 SDK 监听者。

### 当前页登录

`packages/mobile-ui/src/App.tsx` 的 `loginInCurrentPage` 使用 `buildAuthUrl(entry, node, window.location.href)`，清理当前页的回调后执行 assign。user 站成功时通常用 [location.replace](https://developer.mozilla.org/en-US/docs/Web/API/Location/replace) 返回目的地。一次 replace 只替换当下的登录条目，原来的编辑页仍在列表里。

```text
初始序列        书架 → 编辑页
assign 去登录   书架 → 编辑页 → 登录页
user 回跳       书架 → 编辑页 → 编辑页
第一次后退      书架 → 编辑页
第二次后退      书架
```

这解释了为什么回跳地址完全正确，用户却觉得后退没反应。**保留现有 assign 路径**更符合当前取消后回原页面的行为。快照方案配合 [replace](https://developer.mozilla.org/en-US/docs/Web/API/Location/replace) 进入登录页，可以让成功后一次退回书架，代价是用户在登录页直接按后退也会越过编辑器。单独改入口还不能解决仅同步地址的静态窗口历史。

上线设计应遵循以下边界。

1. 先确认宿主已提交发起登录的那次路由，再读取顶层地址。实验对地址做相等检查，未处理所有消息竞争。正式桥应携带实例和请求编号，按已确认的历史位置处理，不能使用子页任意指定的跳转 URL。
2. 原始绝对地址只交给 URLSearchParams 编码一次。回传中文、已编码路径和 hash 时逐字核对。不得自动拼回被 user 站有意去掉的路径。
3. 本轮换号对照让模拟服务报告登录前用户 4、登录后用户 7。user 函数只返回节点源。生产应清理旧用户快照、重新鉴权，不能为了恢复页面绕过这个决定。
4. 不通过连续 back 或定时器猜测重复项。用户可能从外站、分享链接或多个同 URL 的条目进入。若必须同时保留取消语义并减少成功后的重复项，应与 user 站约定明确的登录事务和取消返回方案，再做真实微信回归。

## 6. 私密节点的加载边界

实验先正常访问主题，再刷新让宿主模拟拒绝加载。静态 iframe 留空时，在后退前没有请求，后退后子站收到文档和资源请求。采用宿主管历史、未授权不创建窗口的组合后，子站请求为零。

这是两套组合方案的差异。测试子站提供公开文件，未读取真实私密内容，不能由此推断线上存在越权。**前端延迟设置 src 不能承担资源鉴权。** 实际节点应在登录态和授权确定后再创建子窗口，用户切换或授权失效时撤销旧能力。恢复、回跳与缓存命中同样要经授权，资源服务逐请求检查权限。

## 7. 对照现有实现，从哪里开始读

| 文件 | 先找哪个函数 | 工程决策 |
| --- | --- | --- |
| `packages/freelog-runtime-core/src/structure/widget.ts` | `mountApp`、`router-mode` | 将主题与插件的历史权限分开。保留旧加载器用于回退 |
| `packages/micro-app2/src/sandbox/iframe/router.ts` | `patchRouter` | 当前可直接接触 microAppWindow.history。真正跨站时应在子文档自己的入口安装适配 |
| `packages/micro-app2/src/sandbox/router/history.ts` | `createMicroHistory` | 现有 iframe 分支的 go 直接调用 rawHistory.go。插件隔离需要连同遍历方法一起处理 |
| `packages/freelog-runtime-core/src/bridge/eventOn.ts` | `watchLoginOnReturn`、`initWindowListener` | 登录窗口和账号核验由宿主管理，不能让每个插件分别推断 Cookie |
| 实验包 `frame.js` | `boot`、`save`、`travel`、`entry` | 从实际状态变化反查每次写入、遍历、补偿与缺失处理 |

本轮没有修改这些生产文件。实际投产前还需补全权限定界、历史所有权切换、并发消息拒绝与重同步、滚动恢复、页面缓存、WebKit 和微信真机测试。具体数字与复现命令见[实验记录](02-history-routing.validation.md)。
