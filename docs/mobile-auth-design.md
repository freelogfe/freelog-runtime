# 移动端统一登录设计

## 打开策略

所有移动端入口统一使用 user 站点认证。移动端微信内通过 `callLogin` 在当前页打开 `/login`。其他移动浏览器（含 QQ 内置浏览器）优先新开页。浏览器拒绝开窗或窗口导航失败时，运行时直接在当前页打开登录（`FRW-4917`）。原节点保留时，由发起认证的主题或插件管理购买、签约等操作的上下文。

游客可在点击处理函数中调用 `callRegister`，同步打开同环境 user 站点的 `/logon`。桌面和移动浏览器优先打开独立窗口或标签页。微信内直接在当前页打开，注册开窗受阻时也自动回退到当前页。登录和注册共用活动的认证窗口及待完成的请求。

微信分流对应 `FLRT-181` 和 user 接入文档 `FRW-4899`。运行时按 `MicroMessenger` 识别微信，在调用 `window.open` 前切换到当前页流程。这样无需依赖微信是否返回窗口句柄，也不会先打开 `about:blank`。

PC 原页在等待登录时保持可交互。主题或插件可以自行限制跳转，也负责判断返回后能否继续原操作。开窗被拦截或会话检查失败时，PC 在页面角落提供恢复入口。

私密节点直接整页打开统一登录，回跳后由节点重新判断访问权限。过去的页内私密登录隐藏注册和找回入口，统一页显示自己的标准导航。登录成功后，只有符合原权限条件的用户才能进入私密节点。[移动端入口](../packages/mobile-ui/src/App.tsx#L468) · [私密节点](../packages/mobile-ui/src/views/_outAuth/nodePrivate.tsx#L6)

## user 站点契约

核对基线为 `freelogfe-web-repos` 的 `dev@0.19.2`，提交 `d675d85c1`。浏览器里的部署版本需要在 dev 联调时确认。

| 入口形态 | 路径 | URL 参数 | 建立会话后 |
| --- | --- | --- | --- |
| PC 子窗口、移动端新标签页 | 登录 `/login`，注册 `/logon` | `autoClose=1`，省略 `goTo` | user 页尝试关闭认证页，原节点重新查询会话 |
| 当前页登录或注册 | 登录 `/login`，注册 `/logon` | `goTo` 为原节点完整地址，由 `URLSearchParams` 编码一次，省略 `autoClose` | user 页导航回原地址，运行时重新启动 |

两种入口都可附带 `title`、`desc`、`cover`。运行时通过 `baseInfo.HOST` 选择 `urls.userSignIn` 或 `urls.userLogin`。dev、test、prod 分别使用 `user.devfreelog.com`、`user.testfreelog.com`、`user.freelog.cn`。测试应从对应环境的节点域名发起。当前 `localhost` 会按正式环境处理。[环境识别](../packages/freelog-runtime-api/src/config/env.ts#L4) · [用户站点地址](../packages/freelog-runtime-api/src/config/urls.ts#L14)

- **微信**。`FRW-4894` 已补上回到 `/login` 的参数，`autoClose=1` 可以独立传递。PC 和移动端新标签页均无需提供 `goTo`。扫码入口在登录页窄屏布局中隐藏，微信返回契约仍需在可用的桌面路径实测。
- **回跳地址**。`FRW-4895` 仅接受一次 URL 编码。整页跳转方案保留节点的完整路径、查询和片段。微信、QQ 的节点地址可能是 `share.<环境域名>`，需要保留其中的 `nodename` 等参数。
- **注册**。注册成功后，`/logon` 尝试自动登录。当前基线的自动登录分支已支持 `goTo` 回跳，独立注册页可能仍保持打开。user 站点需在自动登录成功后处理 `autoClose`，并在 `/logon` 挂载时查询服务端会话，以便已登录时按入口参数完成返回。邀请码分支继续优先。即使注册页未自动关闭，用户切回原节点时，运行时也可确认会话。
- **找回和修改密码**。找回密码后回到 `/login`，重新登录成功才算认证完成。已经登录的用户修改密码走 user 的 `/logged/setting` 中的安全设置，独立于这次 `callLogin`。

证据入口位于 user 仓库的 `packages/user/src/pages/login/index.tsx`、`packages/user/src/models/logonPage.ts`、`packages/user/src/utils/loginDestination.ts` 和 `packages/user/src/pages/logged/setting/Security/index.tsx`。运行时微信、QQ 分享壳地址见[分享入口](../packages/freelog-runtime-core/src/structure/share.ts#L14)。

## 原节点保留时的流程

```mermaid
sequenceDiagram
    participant T as 主题或插件
    participant R as 运行时
    participant U as user 认证页
    participant A as Freelog 账号 API
    T->>R: callLogin(callback) 或 callRegister(callback)
    R->>U: 点击时同步打开 /login 或 /logon，带 autoClose=1
    U->>A: 建立同环境会话
    U-->>R: 子页关闭或用户回到原标签页
    R->>A: 查询 /v2/users/current
    A-->>R: 返回有效用户
    R->>R: 更新用户及 isOwner
    R-->>T: 执行 onLogin 成功监听及调用回调
    T->>T: 按当前页面和操作决定后续动作
```

1. **打开页**。在主题或插件点击触发的同步调用链中执行 `window.open`。授权处理器可能在异步检查后请求登录，此时也先尝试打开新页。移动端认证和桌面端注册在开窗失败后进入当前页流程。桌面端登录沿用恢复入口。浏览器可能自行决定新标签页形态。[WebKit 用户激活](https://webkit.org/blog/13862/the-user-activation-api/) · [HTML 新开页面规则](https://html.spec.whatwg.org/multipage/document-sequences.html#the-rules-for-choosing-a-navigable)
2. **登记认证请求**。每个节点页面同一时刻只维护一个认证窗口。再次发起登录或注册会聚焦现有窗口，保留最先打开时的认证入口和节点展示参数。开窗受阻且尚无窗口时，另一种入口可接替打开目标。排队的回调共用最终会话结果。
3. **回到节点时检查**。复用 `watchLoginOnReturn` 的 `visibilitychange`、`focus` 和 `pageshow`。存在活动请求且页面可见时检查。移动端检测到子页关闭后也会在原页可见时查询。用携带同环境凭据的 `getCurrentUser()` 请求服务端。`freelogAuth.getUserInfo()` 可能返回内存缓存，适合初始化读取。`uid` 的差异用于触发检查，成功以服务端会话为准。[返回监听](../packages/freelog-runtime-core/src/bridge/eventOn.ts#L25) · [真实会话接口](../packages/freelog-runtime-api/src/index.ts#L12) · [用户缓存](../packages/freelog-runtime-core/src/structure/user.ts#L14)
4. **交付一次结果**。同一请求最多同时进行一次会话查询，旧请求的响应不能结算新请求。`loginFinished` 在成功时先更新 SDK 用户，再执行 `onLogin` 成功监听及待完成的 `callLogin`、`callRegister` 回调。无调用回调且无成功监听时刷新节点。授权处理器沿用已有完成路径。请求结束时释放临时监听及窗口句柄。[移动端完成逻辑](../packages/mobile-ui/src/App.tsx) · [PC 完成逻辑](../packages/pc-ui/src/App.tsx)

### 结果与页面状态

| 观察到的情况 | 认证结果 | 运行时动作 |
| --- | --- | --- |
| 服务端确认有效用户 | `SUCCESS` | 写入身份，结算回调，尝试关闭仍打开的认证页 |
| 用户回到节点，认证页仍可用，服务端明确未登录 | 继续等待 | 保留本次请求，用户可以回到认证页继续或关闭认证页 |
| 浏览器报告认证页关闭，重新查询明确未登录 | `USER_CANCEL` | 确认未登录后结算取消，授权入口恢复原界面 |
| 用户通过桌面端恢复提示主动取消请求 | `USER_CANCEL` | 结算取消并释放认证窗口 |
| `getCurrentUser()` 失败 | 可重试 | 保留本次请求，返回节点时可重查会话 |
| 原节点刷新、关闭或被系统回收 | 原回调随文档销毁 | 回到节点后重新读取会话。后续操作由主题或插件重新发起 |

正常等待过程中，运行时无需渲染遮罩。原页如果只是切换主题内路由，回调可能还有效。发起者需要核对页面、对应展品和本次操作是否仍有效，再继续购买或签约。

## 当前页认证流程

1. 移动端微信和私密节点直接在当前页登录，其他移动浏览器在开窗失败后回退到当前页。显式注册在微信内和开窗失败后使用当前页。
2. 清理临时检查和待完成的调用回调，通过 `location.assign()` 跳到同环境 `/login` 或 `/logon`。用 `URLSearchParams` 将原节点完整地址编码为 `goTo`，省略 `autoClose`。重复请求共用此次导航。浏览器后退恢复原节点时，可以重新发起认证。
3. 建立会话后，user 导航回 `goTo`。节点初始化时重新读取服务端会话，主题或插件可调用 `freelogApp.getCurrentUser()` 读取用户。旧页面的内存回调随页面销毁。购买或签约由用户重新触发，或者由主题基于自己持久化的业务状态决定如何继续。

如果某个内置浏览器同时要求统一登录和返回原页面后继续执行旧回调，仅靠整页回跳无法实现。这类续做需要由主题提供可恢复的业务上下文，作为后续单独设计。

## `onUserChange` 兼容性

节点发起登录或注册时，临时监听优先确认会话，同一变化由 `onLogin` 和发起调用的回调交付。主题或插件应在其中一处处理同一项后续操作。没有活动认证请求时，节点按现有方式比较 `uid` 与缓存身份，并通知 `onUserChange`。这个订阅沿用原有一次触发后清空队列的行为。

只订阅 `onUserChange` 的组件，如果由同一节点的其他组件完成登录、且节点不刷新，可能继续显示旧用户状态。这与原移动端页内登录的边界一致。活动客户端的该订阅会整页刷新，而它自己的登录回调会跳转页面，因此在主动登录完成后再补发一次 `onUserChange` 会改变这些消费者的行为。第一版沿用已有通知语义。[主题插件 API](../packages/docs/api/user.md#onuserchange) · [运行时分流](../packages/freelog-runtime-core/src/bridge/eventOn.ts#L35)

## 实现位置

| 位置 | 实现 |
| --- | --- |
| [移动端 App](../packages/mobile-ui/src/App.tsx) | 登录与授权处理器共用入口。注册选择 `/logon`。两种入口在微信和开窗失败时走当前页，独立窗口均复用 `loginFinished` |
| [PC App](../packages/pc-ui/src/App.tsx) | 登录沿用恢复入口，注册在微信和开窗失败时走当前页。独立窗口均复用 `loginFinished` |
| [运行时认证控制器](../packages/freelog-runtime-core/src/structure/loginWindow.ts) | PC 和移动端共用 URL 构造、窗口状态及服务端会话检查。UI 决定如何处理开窗失败和检查失败 |
| [移动端私密节点](../packages/mobile-ui/src/views/_outAuth/nodePrivate.tsx) | 登录按钮进入当前页统一登录，回跳后走原有节点权限检查 |
| user 站点 | 已有微信参数透传和注册 `goTo` 回跳。注册自动关窗和挂载时的服务端会话检查由 user 站点补齐 |

本次改动覆盖 Runtime 的注册入口和会话交付。音乐主题按钮迁移与发布独立进行。注册完整回跳的 dev 端到端验收依赖 user 站点部署对应支持。

先在 dev 验证两条打开路径。本地构建时按 `freelog-runtime-api`、`freelog-runtime-core`、`mobile-ui` 的顺序运行 `pnpm --filter <包名> build`，前两个包的产物用于 UI 构建。进入 test 和 prod 前验证用户返回节点后可以重新发起购买或签约。

## dev 验收清单

| 场景 | 预期 |
| --- | --- |
| iOS Safari、Android Chrome，密码与验证码登录 | 打开统一页，原页可操作，返回后用户与节点所有者状态正确，登录结果只交付一次 |
| iPhone 微信打开节点书架，从现有入口调用 `callLogin` | 当前页直接进入统一登录，过程没有空白页。链接带 `goTo` 并省略 `autoClose`，解析后与原书架地址一致，包括 `nodename`、查询和 `#`。登录后回书架并读取新登录态 |
| QQ 内置浏览器及其他浏览器开窗失败 | 优先尝试新开页，失败即在当前页打开统一登录，回跳保留分享壳和节点路由 |
| 游客点签约或付款，开窗被拦截 | 一次点击触发一次当前页登录，直接进入统一登录流程，回到展品后可重新发起操作 |
| 暂时切回节点、关窗取消、网络失败后重试 | 提前切回时保留请求。确认关闭且无会话时结算取消。网络恢复后重复点击原登录入口可重查请求 |
| 桌面和普通移动浏览器点击注册 | 打开同环境 `/logon` 并携带 `autoClose=1`，省略 `goTo`。自动登录后，关窗或切回节点可确认会话。回调只交付一次，执行时可读取当前用户 |
| 微信注册或注册开窗受阻 | 当前页打开 `/logon`，携带编码一次的完整 `goTo`，省略 `autoClose`。自动登录后回到原节点，初始化可读到用户。原回调随旧页面销毁 |
| 找回后登录、桌面微信扫码回跳 | 找回密码后先登录。桌面微信扫码回到带 `autoClose` 的登录页 |
| 商品 A 点击登录后转到商品 B，或节点被浏览器重新加载 | 运行时同步登录态，主题仅在原操作仍有效时继续；不会恢复已销毁的 JS 回调 |
| 认证期间前台恢复事件连续触发，重复点击或交替点击登录和注册 | 复用已打开的窗口，保留首个入口。同一时刻只进行一次会话查询，每个待完成回调只交付一次 |
| 在其他浏览器标签页登录或切换账号 | 无活动请求时按原语义触发 `onUserChange`；有活动请求时以服务端当前会话结算 |
| 私密节点：所有者、其他账号、取消 | 所有者登录后可以进入；其他账号仍看到私密提示；取消留在原页面 |
| dev、test、prod 的入口与回跳 | user 页与会话 API 属于同一环境；保留原页的路径不带 `goTo`，整页回跳的 `goTo` 只编码一次 |
