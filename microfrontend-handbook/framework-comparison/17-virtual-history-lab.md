# 17 怎么证明旧插件没有动过浏览器历史

[手写虚拟历史](../foundations/deep/virtual-history.md) · [普通浏览器的守卫基线](../foundations/deep/router-guards.md) · [MicroApp](../microapp/18-virtual-history.md) · [qiankun 3](../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3) · [结论和架构](16-virtual-history.md)

先想一个反例。主题从首页 H 进入作品 D，再后退到 H，这时 D 还在前进方向。如果插件偷偷 push 了一个同址条目，地址栏仍是 H，历史长度也可能不变。现在点浏览器前进，已经找不到 D 了。

所以先埋一条**本来应该能走的路**，再动插件。要同时观察真实浏览器、插件局部栈、路由库、画面四份证据。可以用随本轮交付的离线回放 `virtual-history.html` 查看逐步快照，或直接在 `virtual-history.zip` 中对照下文的场景名读取 JSON。

## 1. 先用三条记录学会判读

### 第一条，插件的返回究竟让谁回去了

| 操作 | `with-widget-original` 原样 pure | `with-widget-core` 加入局部历史 |
| --- | --- | --- |
| 打开插件前 | 书架 S → **首页 H** → 作品 D | **首页 H** → 作品 D |
| 插件连续 push 两次 | 主题仍在 H，插件到 /two | 主题仍在 H，插件到 /two |
| 让插件自己的路由器 back | **主题退到 S** | 主题仍在 H，插件回 /one |
| 之后执行该组的 public-next | 公共路径回 H | 公共路径进 D，插件仍在 /two |

控制组专门加了一项 S，避免错误的后退直接离开测试页。两组最后一步前的动作不完全相同，core 中间还包含一次局部前进和两次拒绝。判断是否误退先对齐 back 这一刻。控制组的 `panel.session` 没接入插件，读它会看到始终不动的占位对象。应读 `panel.app`、`theme.visible` 和 `index`。把前缀换成 frame 可复核另一种沙盒。

### 第二条，为什么确认框没关时两个 URL 不一样

选 `q-dist-async`。在 `pending` 和 `resolve-no` 间来回切换。

| 数据来源 | pending | resolve-no |
| --- | --- | --- |
| 浏览器 `path` | /v0.5/home | /v0.5/home |
| 虚拟地址 `panel.session.url` | /?n=1 | /?n=2 |
| Vue 当前路由 `panel.app.route` | /?n=2 | /?n=2 |
| Markdown 实际渲染文本 `panel.app.visible` | hello-57 | hello-57 |

先从第二项退到第一项，守卫暂时没回答。Vue 还保留先前确认的第二项。拒绝后查看 `session.calls`，会看到路由器请求恢复。这个包的页面始终渲染同一段正文，必须额外检查路由器对象。实验用延迟兑现的 Promise 控制答复，没有真的弹确认框。

### 第三条，恢复了页面还要检查下一次前进

分别打开 `frame-podcast-multi`、`frame-music-multi` 和 `frame-novel-multi`。把不同业务 URL 简写成 A、B、C、D。四项均由当前实例创建。

```text
             拒绝前       先遍历到      拒绝后          再前进
Vue Router 3  A B [C] D    [A] B C D     A [C]           A [C]
Vue Router 4  A B [C] D    [A] B C D     A B [C] D       A B C [D]
history 4     A B [C] D    [A] B C D     A B [C] D       A B C [D]
```

中间的 A 可以从 `session.calls` 的 pop 记录读出。采样结束时应用早已回到 C。Vue Router 3 的 push 在 A 后重建 C，主动丢弃 B、C、D 原有分支。先读[原生基线](../foundations/deep/router-guards.md)，再判断框架要不要介入。三个版本在本例都没有动宿主原有的前进目标。

## 2. 到底用了哪些应用

| 代号 | 实际运行的部分 | 不能据此推断的部分 |
| --- | --- | --- |
| reactdist | 本地小说 build 原有的 React 脚本、书架按钮和页面组件，作为嵌入面板打开。实验器点 DOM，再调局部 go，查两类页面元素 | HTML 去掉 link，SDK 返回本地账户与空列表。没测视觉、登录和该包内的离开确认 |
| dist | 本地 Markdown 旧 dist 的入口、vendor 与懒加载 JS。读取已挂载 Vue 应用的 router，安装实验守卫，走查询串 | 该包只有根路由。用固定文本，不能代表所有现行源码行为 |
| novel | [小说的 React 路由表与 Router JSX](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/router/index.tsx)，React 17、React Router DOM 5.3.4、history 4.10.1。也作为每组的公开主题 | 视图替换成输出路由的组件，守卫由实验器用 block 注册 |
| podcast | [播客的路由定义](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/router/index.js)，Vue 2.6.14 与 Vue Router 3.5.3 | 保留浏览器历史模式，组件换为可读的探针 |
| music | [音乐指定提交的路由与扩展方法](https://github.com/freelogfe/freelog-sample-themes/blob/09515c222f0a7c3de2052d48319db751669ca7bd/【7】music-theme/src/router/index.ts)，Vue 3.3.4 与 Vue Router 4.6.3 | 用本机依赖组合，替身 store 和视图，未验证播放 |
| widget、share | [Markdown](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【2】markdown-widget/src/router/index.ts) 与 [分享](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【1】share-widget/src/router/index.ts) 的路由定义，Vue 3.3.4 与 Vue Router 4.2.4 | 共用 Markdown 安装的库。给通配路由传测试路径，原产品不一定有这些菜单 |
| probe | 手写探针，直接调用浏览器接口 | 不运行路由库，专门区分内核和框架入口 |

两份现成构建产物的 JS 文件保留原内容。MicroApp 实验通过 loader 在执行时包装经典脚本，qiankun 通过全局绑定和插件安装，另提供入口生命周期与所需的 microApp 数据接口。**“原包无需重编译”和“运行时没有做适配”是两件事。** 整包与路由夹具的证据各有用途。

### 版本指纹

下列是本次输入的 SHA-256。源码仓库的提交无法证明本机历史产物来自同一次构建。复测时可用 `Get-FileHash` 检查。

```text
MicroApp lib/index.esm.js        e2fbbef4c38ac26a4839f9fea0f0a03832dda81e7f6b73282e851282e72f1a36
qiankun.js                       4afc60644f4b759349f877810dfefa4b0d672ca163103515bc5325b63ca51f72
app.6fedd7e2.js                  918e37f5cdbdae16c10b9f56937cf46c4ed55a41feb2eafa2c7e76bc2e5f3e57
chunk-vendors.8fed520a.js        06a263761f105d69660ee0a6bd41e813273eba944dfd481cd87004f172f982ee
chunk-5551a7e9.4ceccf1c.js       abc93d9a69901cda940c1e0346dc3580c6a8896cb569200fcd37713c8d389690
2.79a9b917.chunk.js              1c5b263e23ffa411009b6e8caa737c32594a8756d2d5c6a41d4670e652594f6b
main.3aa66c27.chunk.js           f4e0ceb5ba09876e28bee7b567b8b0ce41820294fdaa286040406f34f7a3234a
```

## 3. 场景怎么数，哪些路径一起测过

每组名称按 **接入方式、样例、动作序列** 拼接。with 和 frame 分别表示本地 MicroApp 的 with 与 iframe 沙盒，主题用 native，插件用 pure 再加实验适配。q 使用 qiankun 3 的 loadMicroApp。主矩阵都是经典脚本，原生 ESM 在分章单测。

| 后缀 | 每种接入的样例 | 核心判据 |
| --- | --- | --- |
| core | novel、podcast、music、widget、share、dist | 两次 push，局部后退与前进，分别拒绝 push 和后退，公共前进再后退 |
| multi | novel、podcast、music、widget | 返回两步被拒后还能去哪里 |
| branch | novel、widget | 后退后另开分支，前进越界，replace 不增项，go(-99) 不退出宿主 |
| pair | novel、widget | 加入第二个分享插件，交错操作，检查两个栈与公共主题 |
| life | novel、widget | 排入 go 后立即销毁、同名重挂，旧引用写入抛 InvalidStateError |
| front | novel、widget | 前进被拒后反向恢复 |
| async | widget、podcast、dist | 拒绝异步返回前后的局部地址、确认路由与公共位置 |
| race | widget | 先挂起一次 push，另一次导航完成才放行旧请求，检查旧结果没有覆盖新页面 |
| screen | reactdist | 点击书架后的页面与局部、公共回放 |
| contract | probe | 相对地址、拷贝、跨源与克隆异常、hash 事件、文档入口和重载请求 |

每种接入共 24 组。另有 with、frame 各一组未接入局部历史的 original 负对照。Chrome 159.0.8154.113、Edge 139.0.3405.102 **各 74 组、529 份快照、6,579 条断言**，合计 13,158 条。通过包含按预期复现的问题。补充实验每浏览器另计 [MicroApp 23 组](../microapp/18-virtual-history.md)、[qiankun 12 组](../qiankun-v3/06-qiankun/08-effects-and-limits.md#f8-3)、[普通页面守卫 14 组](../foundations/deep/router-guards.md)。

## 4. 复核证据，顺着一次失败找原因

1. 先看 `cases.mjs` 和 `host.mjs`。`before` 是挂插件前的宿主状态，`init` 是挂载后的首个快照。宿主先经真实 back 预留前进记录。`pops` 可能已有这一条，按增量检查。
2. 对比 `entries`、`index`、`path`、`state`、`theme.visible`。前两项来自 CDP 的 Page.getNavigationHistory，索引可能包括空白页，按首个快照算相对位置。`entries` 只记录 URL，不包含每个历史位置的所有私有数据。宿主当前项还单独比较 state。
3. 进入 `kernel.mjs`。`items` 和 `slot` 给出局部栈，`calls` 是累计操作，`events` 是局部通知。对比相邻快照时只读新增部分。`panel.app.route` 是已确认位置，`visible` 是画面证据。`attempts` 和 `outcomes` 帮助区分拒绝、取消与异常。
4. 看 `network` 和 `wraps`。前者记录请求，后者记录 MicroApp 模块 loader 见到的脚本。Markdown 的入口、vendor 和懒加载三份都要出现。仅看首个入口生效会漏掉分块重新捕获原生对象的问题。
5. 最后读 `check.mjs`。每一步先等待 75 ms 取样，显式公共前进和后退另轮询路径与主题视图，最多 2.2 秒。曾出现浏览器已前进而主题尚未渲染的采样，改为等待两者一致后整体重跑。这里没有测量点击延时，也没有捕获每一个中间帧。

### 解压实验包后只检查记录

```powershell
node check.mjs
foreach ($name in @('micro','qiankun','guards')) {
  Push-Location -LiteralPath $name
  node check.cjs
  Pop-Location
}
node report.cjs
```

### 使用本地工作树重新跑浏览器

在实验包副本里用 Node 22 操作。需要相邻主题、插件仓库和本地旧包，详见实验包 README。构建 qiankun 时若缺少指定依赖压缩包会访问 npm 并校验 lock 中的摘要。浏览器实验使用回环服务和独立临时配置。

```powershell
$repo = 'D:/appinside/freelog-runtime'
node build.cjs $repo
node build-apps.cjs $repo
node build-music.cjs $repo
node run.mjs $repo with-widget-original frame-podcast-multi q-dist-async with-reactdist-screen
node check.mjs part-chrome-159.json
```

末行换成实际生成的文件名。不传场景名会运行完整矩阵并覆盖对应浏览器记录。实验包保留脚本与结果，不含主题构建、商业资源或浏览器。

## 5. 下一次验收还需要什么

- 两个浏览器都基于 Chromium，不能外推到 Safari、Firefox、iPhone 微信的系统侧滑和手势。
- `public-next` 与 `public-prev` 由真实 History API 触发。硬件返回键、浏览器工具栏和操作系统手势要分别验收。插件自己的返回按钮才应该消耗本地栈。
- 整包接入验证的是受控脚本路径。原生 ESM、文档链接、表单默认提交、嵌套浏览上下文与外部页面跳转需要逐入口验证。`probe-contract` 只记录跨文档请求，未替插件实现刷新与离站。
- 两个实例交错和显式销毁已经覆盖。恢复后台页面、跨版本保留会话、真实统一登录与签约回跳未接入。本次没有改动线上或本地运行时代码。

[回到接入对照](16-virtual-history.md) · [回到框架专题](README.md)

[下一轮 · 原生模块与插件路由归属](18-native-esm.md)
