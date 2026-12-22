# 速查 28 · freelogApp 的 65 个顶层成员

[专题入口](README.md) · [兼容层设计](02-sdk-compatibility.md) · [实验记录与复现](02-sdk-compatibility.validation.md)

按源码对象声明顺序排列。前 24 项来自 `freelog-runtime-api/src/index.ts`，其余 41 项来自 `freelog-runtime-core/src/structure/freelogApp.ts`。两套项目均以 `initFreelogApp()` 取得实际对象，通过解构后调用或字段读取进行核对。

- **同步**包括立即返回 `undefined`、之后才触发回调的方法。**Promise** 指调用方立即拿到 Promise，兑现时间由具体操作决定。**字段**要查内容、对象身份和失效范围。
- **†** 表示存在于运行时对象，但当前 `FreelogApp` 类型未声明。两个版本的 API 文档也缺少对应独立条目。这里列出用于保护旧消费者，不直接扩充对外承诺。
- **主场景**是实验包 `reports/sdk153.json` 和 `sdk136.json` 内的 `group`。按 `app`、`mode`、`group` 筛选，再查 `out.rows[成员名]`。控制方法的 `null` 可表示记录器将无返回值归一化，事件在 `out.events`。文件和请求参数另查 `out.traffic` 及 `requests`。
- 每项都在两种加载器、两个项目、两个浏览器版本下有实际取值或调用记录。独立 Window 另在 `allDenied` 检查全部 65 项被拒绝。主场景相同的记录可共享一次挂载，不能将这些检查点相加当作独立业务场景。

## 1. 展品、集合、文件和任务

| 序 | 顶层成员 | 返回方式 | 能力 | 主场景 | 核对点 |
| ---: | --- | --- | --- | --- | --- |
| 1 | `getExhibitById` | Promise | 展品与统计 | `http` | 直接传入的扩展键保留，403 和业务错误另测 |
| 2 | `getExhibitListById` | Promise | 展品与统计 | `http` | 按模型保留 exhibitIds，剔除多余键 |
| 3 | `getExhibiListAuthById` | Promise | 展品与统计 | `http` | 保留历史拼写，查多个授权展品 |
| 4 | `getExhibitListByPage` | Promise | 展品与统计 | `http` | 按普通分页模型过滤查询 |
| 5 | `getExhibitListAuthByPage` | Promise | 展品与统计 | `http` | 授权分页保留 allInfo，移除 articleType |
| 6 | `getExhibitSignCount` | Promise | 展品与统计 | `http` | 转为 subjectIds 和 subjectType=2 |
| 7 | `getExhibitAuthStatus` | Promise | 展品与统计 | `http` | 强制 authType=4，签约后另核实授权 |
| 8 | `getExhibitAvailable` | Promise | 展品与统计 | `http` | 同一端点，固定 authType=3 |
| 9 | `getExhibitFileStream` | Promise | 文件流 | `streams` | 展品包内路径带 packages，验证只生成 URL 及字节 |
| 10 | `getExhibitDepFileStream` | Promise | 文件流 | `streams` | 加 articles 和 nid，实测签约后读取 |
| 11 | `getExhibitDepInfo` | Promise | 展品与统计 | `http` | 依赖查询传 articleNids |
| 12 | `getExhibitRecommend` | Promise | 展品与统计 | `http` | 路径含展品 ID，查询含推荐指标与数量 |
| 13 | `getCollectionSubListByPage` | Promise | 集合 | `http` | 集合子项分页，路径为 items/page |
| 14 | `getCollectionSubListAuthByPage` | Promise | 集合 | `http` | 授权分页走 items/auth-page |
| 15 | `getCollectionsSubListByPage` | Promise | 集合 | `http` | 首参覆盖查询里的 exhibitIds |
| 16 | `getCollectionSubById` | Promise | 集合 | `http` | itemId 同时出现在路径与查询 |
| 17 | `getCollectionSubListById` | Promise | 集合 | `http` | 用 itemIds 查多项，走 item/list |
| 18 | `getCollectionSubListAuthById` | Promise | 集合 | `http` | 只传 itemIds，走 item/auth-list |
| 19 | `getCollectionSubAuthStatus` | Promise | 集合 | `http` | 用 items/auth 查询子项 |
| 20 | `getCollectionSubFileStream` | Promise | 文件流 | `streams` | 子文件直接接 itemId，路径无 packages |
| 21 | `getCollectionSubDepFileStream` | Promise | 文件流 | `streams` | 仅外层 config.returnUrl 控制是否发请求 |
| 22 | `getCollectionSubDepList` | Promise | 集合 | `http` | 路径含 itemId，params 为空 |
| 23 | `getSignStatistics` | Promise | 展品与统计 | `http` | 默认节点与签约者类型，授权须在服务端核定 |
| 24 | `pushMessage4Task` † | Promise | 任务写入 | `http` | 独立写权限，POST 正文和直连域分开核对 |

## 2. 平台状态、实例入口、登录和授权

| 序 | 顶层成员 | 返回方式 | 能力 | 主场景 | 核对点 |
| ---: | --- | --- | --- | --- | --- |
| 25 | `nodeInfo` | 字段 | 平台字段 | `contract` | 本地节点 ID 与所有者，跨实例同一引用 |
| 26 | `status` † | 字段 | 平台字段 | `contract` | 两个挂载标志，静态样本不证明状态联动 |
| 27 | `mountExhibitWidget` | Promise | 子插件 | `widgets` | 同展品子实例，控制器 11 个键 |
| 28 | `mountArticleWidget` | Promise | 子插件 | `widgets` | 按真实依赖边挂入另一套框架 |
| 29 | `getStaticPath` | 同步 | 实例资料 | `contract` | 两种前导斜线写法读取相同构建分块 |
| 30 | `getSelfWidgetRenderName` | 同步 | 实例资料 | `contract` | 解构后仍返回绑定的公开渲染名 |
| 31 | `callAuth` | 同步 | 签约 | `authorization` | 安装触发函数，之后入队才展示 |
| 32 | `addAuth` | Promise | 签约 | `authorization` | 取消以状态 2 完成，签约成功另测状态 0 |
| 33 | `onLogin` | Promise | 用户会话 | `login` | 等待只表示订阅完成，登录后先于本次回调 |
| 34 | `onUserChange` | 同步 | 用户会话 | `external` | 外部 UID 改变后触发一次，读取时仍是旧缓存 |
| 35 | `callLogin` | 同步 | 用户会话 | `login` | 立即返回，回调状态 0，异步继续读取 |
| 36 | `callRegister` | 同步 | 用户会话 | `register` | 走注册地址，模拟注册后直接登录 |
| 37 | `callLoginOut` | 同步 | 用户会话 | `login` | 发起退出，观察清理与旧闭包失效 |
| 38 | `getCurrentUser` | 同步 | 用户会话 | `login` | 匿名为 null，成功后同步读到同一用户对象 |
| 39 | `setViewport` | 同步 | 宿主页面 | `reload` | 主题可修改缩放，宽度固定，插件调用无效 |

## 3. 存储、属性、依赖、窗口与子级

| 序 | 顶层成员 | 返回方式 | 能力 | 主场景 | 核对点 |
| ---: | --- | --- | --- | --- | --- |
| 40 | `deleteUserData` | Promise | 用户数据 | `login` | DELETE 正文带实例前缀，删除后复读 |
| 41 | `setUserData` | Promise | 用户数据 | `login` | PUT 以公开渲染名和键组成数据键 |
| 42 | `getUserData` | Promise | 用户数据 | `login` | 同名键隔离兄弟实例，空键无请求 |
| 43 | `getSelfProperty` | Promise | 实例资料 | `contract` | 展品写回属性，依赖分支保留原响应 |
| 44 | `getSelfDep` | Promise | 实例资料 | `contract` | 按 parentNid 过滤，回填本实例缓存 |
| 45 | `getSelfPropertyForTheme` | 同步 | 实例资料 | `contract` | 同步读取初始值与后续回填的同一对象 |
| 46 | `getSelfDepForTheme` | 同步 | 实例资料 | `contract` | 同步返回过滤后的同一数组 |
| 47 | `getTopExhibitId` | 同步 | 实例资料 | `contract` | 主展品和依赖子实例的顶层 ID 一致 |
| 48 | `getSelfNid` | 同步 | 实例资料 | `contract` | 根和依赖分别返回自己的 nid |
| 49 | `isUserChange` | 同步 | 用户会话 | `external` | 对比 Cookie 与用户缓存，刷新缓存后恢复 false |
| 50 | `reload` | 同步 | 宿主页面 | `reload` | 主题触发真实文档刷新，插件无动作 |
| 51 | `resultType` | 字段 | 平台字段 | `contract` | 比较整组枚举，取消码为 2 |
| 52 | `getActiveWidget` † | 同步 | 子插件 | `widgets` | 旧列表为空，新列表按直接子级与隐藏状态筛选 |
| 53 | `getAllWidget` † | 同步 | 子插件 | `widgets` | 旧列表为空，新列表按父级返回已挂载名称 |

## 4. 分享、地址、授权面板和状态码

| 序 | 顶层成员 | 返回方式 | 能力 | 主场景 | 核对点 |
| ---: | --- | --- | --- | --- | --- |
| 54 | `getShareUrl` | 同步 | 分享 | `share` | 字符串与对象重载，含子项与中文查询 |
| 55 | `mapShareUrl` | Promise | 分享 | `mapping` | 命中后替换地址并刷新，未命中兑现 true |
| 56 | `updateWechatShare` | Promise | 分享 | `wechat` | 用本机签名及 wx 替身核对回调，另测非微信拒绝 |
| 57 | `getWechatShareURL` | 同步 | 分享 | `share` | 使用传入绝对 URL 的查询并追加节点名 |
| 58 | `assembleUrl` † | 同步 | 路由 | `navigation` | 编码多个路由，忽略空值并保留顺序 |
| 59 | `isWeChatOrQQ` | 同步 | 分享 | `wechat` | 桌面与模拟微信 UA 的分支均执行 |
| 60 | `getCurrentUrl` | 同步 | 路由 | `navigation` | 无参读宿主，带参只替换现有同名路由键 |
| 61 | `closeAuth` | 同步 | 签约 | `authorization` | 仅隐藏 PC 面板，等待项仍在 |
| 62 | `router` † | 字段 | 路由 | `navigation` | 逐测 17 个子项，跨窗口历史和全局操作有差异 |
| 63 | `noAuthCode` † | 字段 | 平台字段 | `contract` | 比较 301 至 307 共 7 项 |
| 64 | `authCode` † | 字段 | 平台字段 | `contract` | 比较 200 至 203 共 4 项 |
| 65 | `errorAuthCode` † | 字段 | 平台字段 | `contract` | 比较 10 个非连续错误码 |

## 5. 哪些结果需要跨场景看

| 入口 | 一起核对 | 观察问题 |
| --- | --- | --- |
| `getExhibitById` | `http`、`contract`、`errors` | 正常响应、业务码 301、HTTP 403、销毁时在途请求 |
| `callLogin`、`callRegister`、`onUserChange` | `login`、`register`、`external`、`resume` | 主动登录、注册直登、其他窗口换号、回调内签约 |
| `getExhibitDepFileStream` | `streams`、`resume` | 参数优先级和授权后读取分别验证。字节样本与私有静态文件使用不同端点 |
| `getSelfProperty` | `contract`、`widgets` | 根展品更新缓存，依赖分支返回原列表 |
| `getActiveWidget`、`getAllWidget` | `widgets` | 同时挂载、隐藏一个、移除一个、销毁父级。旧列表为空 |
| `router` | `navigation`、`routerScope`、`fallback`、`policy` | 17 个子项、历史目标、全局操作、旧引用与预选加载器 |
| `mapShareUrl`、`updateWechatShare` | `mapping`、`share`、`wechat` | 真实刷新、无匹配、非微信先拒绝、模拟微信完成 |
| 所有成员 | `policy`、`allDenied` | 按实例限制、同名重挂、缓存函数、字段读取和拒绝后的网络计数 |

`widgetApi`、挂载返回的控制器、`rawWindow.FreelogLibrary` 和 `router` 内部成员均另算。业务代码在 `freelogApp` 上通过 `Object.keys` 得到空数组，与此清单并不矛盾。
