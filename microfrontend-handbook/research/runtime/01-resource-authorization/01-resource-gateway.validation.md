# 同源资源网关双项目实测，哪些请求可以透明分流

[专题入口](README.md) · [完整架构与源码路径](01-resource-gateway.md) · [上一轮的根路径失败样本](../../microfrontend/05-javascript-sandbox/04-window-runtime.validation.md)

下一轮继续看[展品换版、签约重载、换号与库依赖归属](02-authorization-lifecycle.md)和[真实授权链观测](02-authorization-lifecycle.validation.md)。

**这两套项目均可保持构建产物原样。** 独立子文档加同源网关能解决单个应用的根路径资源、路由懒加载和 CSS 相对路径，也能分开不同插件的同名文件。在同一文档里混用多个前端库时，仍要区分模块导入、经典脚本调用和普通网络请求。

本轮只在回环地址运行。实际执行了本地 SDK、文件 URL 构造、部分登录代码、直接依赖过滤和前端库加载器。服务器上的用户、授权结果、展品内容映射和补充库为实验数据。没有连接线上用户站、文件服务或授权接口。

## 1. 我们怎样判定加载成功

两个项目均进入真实 `/editor?case=select` 懒加载路由。通过浏览器输入打开 Select，选择 Beta，再读取页面自身的输出。启用网关与不注册 Service Worker 的对照都执行这套动作。去掉模块探针再做一次，结果相同。

| 项目 | 业务构建 | 无网关 | 保留原地址的网关 | 去掉测试探针后启用网关 |
| --- | --- | --- | --- | --- |
| Vue 3.5.34 + Element Plus 2.14.0 | Vue Router 4.6.4，Vite 5.4.21 | Beta | Beta | Beta |
| React 18.3.1 + Ant Design 5.20.6 | React Router 6.30.3，Vite 5.4.21 | Beta | Beta | Beta |

两套 dist 的 10 个文件逐一核对 SHA-256。服务器只在返回的 HTML 中加入同源接入脚本、按组选择的探针或 Import Map。业务 JS、CSS 和原模块标签保持原样。`legacy` 是同源单项目静态服务对照，没有启动真实 PC 或移动端壳。需要对照本地微前端框架时，读[第 22 轮](../../microfrontend/05-javascript-sandbox/04-window-runtime.validation.md)。

### 测试矩阵

Windows、Node 22.18.0、1200 × 840 CSS px。Chromium 153.0.8010.12 用 Headless Shell，136.0.7103.25 用完整浏览器无头模式。每个浏览器使用隔离临时配置、随机回环端口。每一行记录一组操作，不把预期失败的对照换算为成功率。

| 组别 | 每个浏览器的记录数 | 实验键 |
| --- | --- | --- |
| 原组件点击以及移除探针 | 8 | click、bare，mapped 和 legacy |
| 模块身份 | 4 | identity，raw 和 mapped |
| 双实例、重启、刷新和恢复 | 8 | pair、restart、reload、recover |
| 真实路径契约、拒绝、依赖授权、换代 | 8 | contract、negative、dep、revoke |
| 经典前端库 | 4 | original、adapted |
| 同文档中的 ESM 库 | 4 | shared、scoped |
| 登录、注册、当前页回跳 | 12 | login、register、return，legacy 和 mapped |
| 合计 | 48 | 两版本共 96 条 |

校验脚本还把每条有明确映射的内部资源记录还原为原展品文件 API 的参数，调用抽取出的两个文件函数并比较路径和查询。每版 428 次，共 856 次，含重复请求和拒绝对照。这是路径一致性检查，不是 856 次线上授权。

## 2. 只改返回方式，为什么 React 会报错

### 控制变量

同一项目、原 HTML 标签、同一组依赖、相同响应字节。两组均由窄作用域 Service Worker 转发。`raw` 直接返回内部 fetch 得到的 Response，`mapped` 用通过检查的响应流新建 Response，保留浏览器发起请求时的逻辑地址。

| 观测 | raw 透传上游 | mapped 保留逻辑地址 |
| --- | --- | --- |
| 探针 import.meta.url 路径 | `/_bytes/a/assets/palette.mjs` | `/assets/palette.mjs` |
| 同文件的直接 import 与相对 import | 两个命名空间对象 | 同一个对象 |
| 计数模块顶层求值 | 2 次 | 1 次 |
| 两个项目各自的真实入口 JS 请求 | 2 次 | 1 次 |
| 两个项目各自的 Editor JS 请求 | 2 次 | 1 次 |
| Vue Select 节点 | 出现 | 出现 |
| React Select 节点 | 未出现，报 #321 | 出现并通过独立点击验证 |

以 React 项目为例，宿主看到的内部路径可能相同，但前两条带有工作线程的观测标记，后两条由内部地址直接发起。还要核对浏览器的 URL 和模块身份。

```text
入口 index-CLcBkBxo.js
  预载 Editor-C_13VyKN.js
  动态导入 Editor-C_13VyKN.js
    回引 index-CLcBkBxo.js
```

在 raw 路径，后两项又被请求。观察到 [React #321](https://react.dev/errors/321)，官方解释涉及无效 Hook 调用，存在多份 React 是可能原因之一。错误编号本身不能证明原因。本轮还观察到同一探针初始化两次、真实入口和分块重复取回，以及保留地址后重复请求与错误一起消失。这些证据支持模块身份分裂的判断。实际执行次数通过探针计数，业务入口只统计请求，没有在 React 源码内插桩。

## 3. 同名资源能分开到哪一层

### 3.1 两份文档同时运行

设 Vue 为顶层展品，React 为另一个展品中的依赖插件，随后交换二者顺序。两者都请求 `/assets/token.mjs`，宿主也发出同样的请求。

| 请求方 | 文件映射 | 实际读到的值 |
| --- | --- | --- |
| 不受控宿主 | 原宿主路径 | host |
| 文档 a | `/exhibits/ex-one/packages/assets/token.mjs` | vue-a |
| 文档 b | `/exhibits/ex-two/articles/plugin/packages/assets/token.mjs` | react-b |

换序后，文档 a 和 b 分别得到 react-a 和 vue-b。静态依赖、相对动态导入和 JSON 分别读到各自内容。每个子应用都保留了自己的路由、顶层展品 ID 和 nid。两文档持有不同客户端标识。

### 3.2 动态样式及查询参数

1. 确认入口 CSS 和 Editor 懒加载样式均抵达服务。两套项目恰好有同名 Editor CSS，因此又加了内容明确不同的样式对照。
2. 探针添加 `/assets/sheet/main.css`。其中相对导入 `./color.css`，实际读取 `#trigger` 的 `--theme` 值为对应实例标签。
3. 背景引用 `../stamp.svg?sz=16`，同时检查计算样式中的 URL 和服务器收到的图片路径。
4. `/assets/info.json?key=a%2Fb&x=1&x=2` 保留转义字符、重复参数和顺序。对照调用原 freelogFetch 中需要重组 file 域地址的分支，该示例的查询串丢失。这里只确认命中的具体重组分支，原函数未改。

### 3.3 同一文档中的两个 ESM 库

补充两个测试模块，分别属于 lib 与 flat。两者都导入 `/assets/token.mjs`，并对同一个 JSON 绝对路径调用 fetch。两套原应用均运行这个对照。以下列 Vue 作为首个应用的值。

| 操作 | 只有文档分流 | 加入 Import Map scopes |
| --- | --- | --- |
| 应用本身读取 token | vue-a | vue-a |
| lib 静态与动态 import | vue-a | vue-a-lib |
| flat 静态与动态 import | vue-a | vue-a-flat |
| 两个库 fetch 同一 JSON | 都是 vue-a | 仍都是 vue-a |
| 模块执行时 currentScript | 均为空 | 均为空 |

结论分两步。先利用不同文档区分插件，再用导入方 URL 区分同文档的 ESM 依赖。普通 fetch 不按 Import Map 解析。不能仅靠文件扩展名、最近执行过的脚本或前一个请求的次序推断调用者。

## 4. 经典前端库的四个坑

运行仓库中的 FreelogLibrary 类，使用原 `initFreelogApp` 为调用补上子 Window。实验提供同名但不同父节点的库、平铺和分目录入口、不带样式的包、一个文件不存在的库。原 getSelfDep 及原 SDK 的直接依赖视图始终保持相同。

| 行为 | 原实现 | 实验适配 |
| --- | --- | --- |
| 平铺 JS 与 CSS | 命名空间取值成功，读取后置空，样式生效 | 相同 |
| JS 为 js/index.js，CSS 为 css/index.css | 请求 js/css/index.css，规则未命中 | 请求 css/index.css，命中本应用标签 |
| meta.json 不带 css | 生成以 /undefined 结尾的字符串 | 不提供 CSS 地址 |
| 显式传 lib 为消费者查找 book/font | 未找到 | 找到 child |
| 经典脚本同步调用同名依赖 | 命中应用直接依赖 side | 根据已登记的脚本 URL 找到 child |
| 延迟 20 毫秒的无上下文调用 | side | 仍是 side |
| JS 文件不存在 | 400 毫秒观察期内 pending | 拒绝，得到 Error |

原类的 loadLibraryCss 返回 void，不能把调用返回当作 CSS 就绪。这里通过读取实际计算样式确认。脚本 Promise 反例也只说明这次观察期内未完成，不能据此给出所有浏览器中的挂起时长。

本轮两个版本里，紧接脚本的 Promise 微任务碰巧还能找到当前脚本，定时器不能。不能据此将 `document.currentScript` 作为通用异步上下文。实验故意保留了会选中 side 的对照，生产不应据此授权旁支。对于未知来源的同名依赖，优先在发布阶段识别并留在兼容通道。

## 5. 授权如何随资源加载变化

### 5.1 元数据和字节要分别检查

`returnUrl: true` 的两次调用没有触发网络替身。原授权查询函数分别给出 authType 4 和 3，依赖详情保留 `articleNids=lib,flat`。这部分只测试仓库原函数的输入输出。

下表记录本地服务返回的受控结果。不存在真实签约或扣费。

| 条件 | 观测 |
| --- | --- |
| 先取 lib 的 meta.json，再撤销该库 | 元数据 200，后来请求 JS 得到 403 |
| lib 被拒后，请求 flat 和当前应用 JSON | 均为 200 |
| 错把 root 当成 child 的直接父节点 | 403 |
| 文件未列入清单 | 404 |
| JS 地址返回 HTML | 网关报告 415，import 抛 TypeError |
| 资源返回指向登录页的重定向 | 实验网关报告 502，未发生 /login 请求 |
| 本地业务状态从 401、900 恢复到 200 | 文件 HTTP 状态依次为 403、403、200 |

### 5.2 一条请求横跨撤权和续期

| 顺序 | 操作 | 实际结果 |
| --- | --- | --- |
| 1 | 导入 protected.mjs | 成功，返回当前标签 |
| 2 | 启动延时 450 毫秒的 slow.mjs，服务收到后撤权 | 入站业务码 200，发送前为 301，HTTP 403 |
| 3 | 再次导入第 1 步的 URL | 仍得原值，服务器累计只收到一次 |
| 4 | 首次导入 future.mjs | 服务拒绝，动态导入抛 TypeError |
| 5 | 恢复授权，在同文档重试相同 URL | 两版均仍抛 TypeError，没有新请求 |
| 6 | 同文档添加不同查询串 | 新 URL 在有效授权下成功 |
| 7 | 不改应用版本，重建文档后访问第 4 步的原 URL | 重新发出请求并成功 |
| 8 | 切换模拟会话，旧文档访问另一个未请求的地址 | 旧代被拒绝 |
| 9 | 新文档使用新会话与版本 | 成功，得到新标签 |

第 5 步是两个指定浏览器版本在本实验里的观测，不能当成所有浏览器对所有网络失败的规则。网络失败、解析错误和求值异常要分开研究。参考 [HTML 模块获取算法](https://html.spec.whatwg.org/multipage/webappapis.html#fetch-a-single-module-script)和 [import 的缓存说明](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/import#module_namespace_object)。

第 6 步只用于区分缓存与授权。给所有模块不断拼新参数会制造更多模块实例，也不保留旧模块的身份。统一登录或签约完成后，若需丢弃旧模块状态，用新实例启动比强改 URL 更容易保持一致。

## 6. 登录与既有请求有没有被劫持

### 对照条件

使用原 buildAuthUrl、createLoginWindow、watchLoginOnReturn、窗口监听、bindName、callLogin 和 loginFinished 的相关代码。URL 配置对 dev、test、prod 分别做静态字符串核对。浏览器点击宿主试验按钮，登录组从子窗口 SDK 发起 callLogin，注册组直接调用原窗口控制器的 register 入口。用户页只访问本机的 `/login` 和 `/logon`，模拟写入 Cookie、关闭和读取会话。

| 入口 | 无网关与启用网关共同观察到的结果 |
| --- | --- |
| 登录弹窗 | 登录 UI 事件 → waiting → checking → 状态释放 → onLogin → 本次回调收到 0 |
| 注册弹窗 | waiting → checking → 状态释放 → 注册完成回调收到 0 |
| 当前页登录 | goTo 解码一次完全等于原顶层 URL，保留 `?book=one%2Ftwo&lang=zh#shelf`，返回后组件可用 |
| 原服务路径 | GET、POST、旧展品路径和合集路径均按原请求到达本地对照服务 |

窗口登录和注册校验 `autoClose=1` 且没有 goTo。当前页流程反过来。登录组登记了 onUserChange，实测本次成功轨迹没有另外触发它。`bridge/eventOn.ts` 检查到待完成登录时优先运行检查函数并返回。调用方仍应遵守[已有的通知契约](../../microfrontend/05-javascript-sandbox/03-realm-bridge.validation.md)，不能假设所有通知都同时触发。

**尚未验证的部分**包括用户域与文件域的真实跨域 Cookie、私密节点、签约 UI 内发起登录、微信和 Safari、登录窗口被拦截、退出后重新登录与生产文件凭据。实验没有部署新规则，现有线上登录和资源链没有被改动。

## 7. 工作线程重启与子页面刷新

| 操作 | 看到的变化 | 结论 |
| --- | --- | --- |
| CDP 停止当前实验的 Service Worker | 客户端标记保持一份，工作线程标记出现两代，随后分块探针与样式正常 | 消失的是工作线程内存，当前文档仍有效 |
| SPA 用 replaceState 转到 /editor | 原来的受控文档仍可取到该实例资源 | 路由变化本身没有重建文档 |
| 子窗口从 /editor 直接 reload | 进入新文档，失去控制并命中 404 | 仅靠子入口的 scope 无法覆盖完整刷新 |
| 对已登记的 iframe 编辑路由提供专用恢复页 | 宿主校验槽位后重新进入受控入口一次，组件和资源恢复 | 该路由可由底层处理，尚未覆盖任意深链和守卫 |

## 8. 复现及阅读原始数据

打开配套的离线报告切换项目与版本。展开每页原始数据可查看请求路径、状态、客户端和工作线程的短标记、回调顺序、错误与计算样式。实验包里无需安装 npm 依赖。

```powershell
node check.mjs
node make-report.mjs
node report-test.mjs
node bench.mjs identity-test identity vue,react raw,mapped
node bench.mjs isolated pair,restart,reload,recover vue,react mapped
node bench.mjs graph original,adapted,shared,scoped vue,react mapped
node bench.mjs expiry negative,dep,revoke vue,react mapped
node bench.mjs sessions login,register,return vue,react legacy,mapped
```

- `platform.mjs` 从 12 个源文件抽取平台逻辑，`extract.mjs` 沿用上一轮的 SDK 和运行时抽取。`platform.mjs <仓库目录> --verify` 重新生成并核对本轮平台脚本，还会检查原 14 个来源文件摘要。两份清单有重叠。
- `lab.mjs` 保存展品、会话、版本与依赖样例，`sw.js` 实现请求分流，`host.js` 控制登录、接入和库适配，`probe.mjs` 观察页面。
- `matrix.mjs` 和 `rerun.mjs` 定义重跑方式。`reports/gateway153.json`、`reports/gateway136.json` 保存完整矩阵。`check.mjs` 核对全部组合、哈希、文件路径、反例及行为。`ok` 只表示采集完成。
- 首轮原样透传触发 React 异常后，探针改为在组件未挂载时只读取模块身份。静态对照也分开了宿主哨兵文件与应用文件，随后两版完整重采。没有把异常场景剔除。

建议下一次只推进一条真实开发环境链路。选一个可控的顶层主题和有不同授权条件的依赖，核对未签约、签约成功、续期、退出和换账号时真实文件服务返回的内容、状态与版本，再判断服务端是否已有足够信息提供网关。
