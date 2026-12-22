# freelogApp 的 65 个顶层成员如何接入跨窗口通信

[架构与语义](03-realm-bridge.md) · [实测记录](03-realm-bridge.validation.md) · [专题首页](README.md)

用 `packages/freelog-runtime-api/src/index.ts` 的 24 个导出和 `packages/freelog-runtime-core/src/structure/freelogApp.ts` 的 41 个成员合并，取初始化时的顶层键。包括数据、数组和 router 等嵌套对象。本轮没有穷举 router 下的每个方法、随后动态添加的成员、widgetApi 或 FreelogLibrary。

**怎么读证据列。** 样本覆盖表示在本轮至少执行过一次选定的调用或读取，仅对相应输入负责。容器与控制器模拟表示复用控制器方法和事件中心，替换实际挂载。静态分类表示按源码推导接入方式，尚无本轮端到端结果。编号按接入类别分组。

| 范围 | 项数 |
| --- | ---: |
| 方法与字段样本 | 16 |
| 容器与控制器模拟 | 1 |
| 静态分类 | 48 |

## 1. 启动信息与本地判断

随初始化下发实例数据与常量。依赖运行环境的判断需和宿主保持一致。

| 序号 | 顶层成员 | 本轮证据 |
| ---: | --- | --- |
| 1 | `getStaticPath` | 样本覆盖 |
| 2 | `getSelfWidgetRenderName` | 样本覆盖 |
| 3 | `getSelfNid` | 样本覆盖 |
| 4 | `getTopExhibitId` | 样本覆盖 |
| 5 | `resultType` | 静态分类 |
| 6 | `noAuthCode` | 静态分类 |
| 7 | `authCode` | 静态分类 |
| 8 | `errorAuthCode` | 静态分类 |
| 9 | `isWeChatOrQQ` | 静态分类 |

## 2. 可变对象与配置

同一版本复用本地引用。不能透明复现跨窗口原地写入。

| 序号 | 顶层成员 | 本轮证据 |
| ---: | --- | --- |
| 10 | `nodeInfo` | 样本覆盖 |
| 11 | `status` | 静态分类 |
| 12 | `getSelfPropertyForTheme` | 样本覆盖 |
| 13 | `getSelfDepForTheme` | 样本覆盖 |
| 14 | `getCurrentUser` | 样本覆盖 |

## 3. 实时状态与地址

明确读取时点。必须同步读取宿主最新值的接口保留直连。

| 序号 | 顶层成员 | 本轮证据 |
| ---: | --- | --- |
| 15 | `getCurrentUrl` | 样本覆盖 |
| 16 | `isUserChange` | 样本覆盖 |
| 17 | `getActiveWidget` | 静态分类 |
| 18 | `getAllWidget` | 静态分类 |
| 19 | `assembleUrl` | 静态分类 |
| 20 | `getShareUrl` | 静态分类 |
| 21 | `getWechatShareURL` | 静态分类 |

## 4. 登录与事件

按接口区分一次回调、常驻数组、触发后清空的数组。保留现有返回类型。

| 序号 | 顶层成员 | 本轮证据 |
| ---: | --- | --- |
| 22 | `callLogin` | 样本覆盖 |
| 23 | `callRegister` | 样本覆盖 |
| 24 | `callLoginOut` | 静态分类 |
| 25 | `onUserChange` | 样本覆盖 |
| 26 | `onLogin` | 样本覆盖 |

## 5. 宿主界面与路由

区分同步副作用和可排队命令。router 为嵌套对象，需逐方法核对。

| 序号 | 顶层成员 | 本轮证据 |
| ---: | --- | --- |
| 27 | `router` | 静态分类 |
| 28 | `callAuth` | 静态分类 |
| 29 | `setViewport` | 静态分类 |
| 30 | `reload` | 静态分类 |
| 31 | `closeAuth` | 静态分类 |

## 6. 插件及控制器

容器留在本地。挂载握手、控制器身份与双向事件需要专用协议。

| 序号 | 顶层成员 | 本轮证据 |
| ---: | --- | --- |
| 32 | `mountArticleWidget` | 静态分类 |
| 33 | `mountExhibitWidget` | 容器与控制器模拟 |

## 7. 分享与第三方 SDK

检查配置中的函数、宿主地址、第三方 SDK 依赖和回调时点。

| 序号 | 顶层成员 | 本轮证据 |
| ---: | --- | --- |
| 34 | `updateWechatShare` | 静态分类 |
| 35 | `mapShareUrl` | 静态分类 |

## 8. 共享签约

一个展品可有多个申请者，按实例和文档代移除单个等待者。

| 序号 | 顶层成员 | 本轮证据 |
| ---: | --- | --- |
| 36 | `addAuth` | 样本覆盖 |

## 9. 用户与自身数据

检查数据键前缀、权限范围、宿主缓存更新和响应形状。

| 序号 | 顶层成员 | 本轮证据 |
| ---: | --- | --- |
| 37 | `deleteUserData` | 静态分类 |
| 38 | `setUserData` | 静态分类 |
| 39 | `getUserData` | 静态分类 |
| 40 | `getSelfProperty` | 静态分类 |
| 41 | `getSelfDep` | 静态分类 |

## 10. 文件与下载

检查 URL 返回模式、Blob、进度函数、授权与取消。

| 序号 | 顶层成员 | 本轮证据 |
| ---: | --- | --- |
| 42 | `getExhibitFileStream` | 静态分类 |
| 43 | `getExhibitDepFileStream` | 静态分类 |
| 44 | `getCollectionSubFileStream` | 静态分类 |
| 45 | `getCollectionSubDepFileStream` | 静态分类 |

## 11. 展品、合集及任务请求

可按接口设计可复制参数、响应和错误。先确认调用方是否使用完整 Axios 结果。

| 序号 | 顶层成员 | 本轮证据 |
| ---: | --- | --- |
| 46 | `getExhibitById` | 样本覆盖 |
| 47 | `getExhibitListById` | 静态分类 |
| 48 | `getExhibiListAuthById` | 静态分类 |
| 49 | `getExhibitListByPage` | 静态分类 |
| 50 | `getExhibitListAuthByPage` | 静态分类 |
| 51 | `getExhibitSignCount` | 静态分类 |
| 52 | `getExhibitAuthStatus` | 静态分类 |
| 53 | `getExhibitAvailable` | 静态分类 |
| 54 | `getExhibitDepInfo` | 静态分类 |
| 55 | `getExhibitRecommend` | 静态分类 |
| 56 | `getCollectionSubListByPage` | 静态分类 |
| 57 | `getCollectionSubListAuthByPage` | 静态分类 |
| 58 | `getCollectionsSubListByPage` | 静态分类 |
| 59 | `getCollectionSubById` | 静态分类 |
| 60 | `getCollectionSubListById` | 静态分类 |
| 61 | `getCollectionSubListAuthById` | 静态分类 |
| 62 | `getCollectionSubAuthStatus` | 静态分类 |
| 63 | `getCollectionSubDepList` | 静态分类 |
| 64 | `getSignStatistics` | 静态分类 |
| 65 | `pushMessage4Task` | 静态分类 |

## 12. 怎样在源码变动后复核

1. 资料包的 `extract.mjs` 按当前两个对象的源码格式抽取键名，生成 `members.json`。它同时保留原始文件的 SHA-256。若导出改为动态拼接或复杂展开，需要先更新抽取规则。
2. `scope.json` 每个顶层成员一条记录，列出类别、范围和建议。`check.mjs` 对比排序后的完整列表，漏掉、重复或新增成员都会触发差异。
3. 按真实调用检查返回类型、同步异常、回调次数、对象身份、授权和释放时点。尤其检查文件流配置内的进度回调、共享签约、分享 SDK 及路由嵌套对象。
4. 变更运行路径前，用现有主题、插件以及实际登录环境回归。此表不代表已上线的兼容承诺。
