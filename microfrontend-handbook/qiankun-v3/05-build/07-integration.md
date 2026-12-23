# E7 接入真实 Vue 和 React，检验教学内核

[七篇目录](../README.md)　/　E 篇　从零组装微前端内核　/　4 节

同一份阅读器在源码、生产 ESM、生产普通脚本里各运行一次。再让两套组件树真正打开选择器、对话框和抽屉。这次关心的不只是画面正常，还要回答**哪些工作由浏览器完成，哪些由教学内核完成，哪些需要应用主动配合**。

以下记录来自本机 Chrome 159。为方便复跑，实验使用单一阅读器业务和两个真实的框架组件入口。Vue、React 及 UI 库由宿主用本地 UMD 文件提供，实验没有把任意第三方项目及其所有框架依赖重新沙盒化。F 篇另用 qiankun 的真实 API 做对照。

<a id="e7-1"></a>

## E7.1 建立可重复的测试项目

先修　[E6.4 集成退出](06-ownership-and-navigation.md#e6-4)　·　[C14.3 前端路由的驱动器](../03-browser/14-bundlers-and-routers.md#c14-3)

从仓库根目录执行。使用已有 Node.js 22 和项目安装的依赖。浏览器回归自己启动临时端口、独立配置目录，结束会关闭。最后一条启动可手动操作的页面，由你按 Ctrl+C 结束。

```powershell
node --test microfrontend-handbook/qiankun-v3/05-build/lab/kernel.test.mjs
node microfrontend-handbook/qiankun-v3/05-build/lab/browser-check.mjs
node microfrontend-handbook/qiankun-v3/05-build/lab/serve.mjs
```

要复跑 Element Plus，启动前将 `ELEMENT_PLUS_ROOT` 指向本机已安装的 element-plus 包目录，其中应包含 dist/index.full.min.js 和 dist/index.css。本次运行使用旁边工程已经安装的包。若同样放在当前仓库的相邻目录，可先运行下行。

```powershell
$env:ELEMENT_PLUS_ROOT = (Resolve-Path ../freelog-admin-repo/node_modules/element-plus).Path
```

没有该包时自动跳过 Vue 组件组并明确打印，基础三组和 React 仍可运行。需要指定 Chromium 时用 HANDBOOK_BROWSER 指向本机浏览器程序。服务器默认 [127.0.0.1:4377](http://127.0.0.1:4377/)，可用 READER_PORT 改端口。

| 本次组合 | 版本与职责 |
| --- | --- |
| Node 22.18.0、Vite 5.4.3 | 从已安装的 pc-ui 依赖解析构建器，内存中生成生产格式 |
| es-module-lexer 1.5.4 | 使用其 JS 版本扫描说明符 |
| Vue 3.5.44、Element Plus 2.10.0 | Vue 从 docs-new 加载，挂载到每栏独立的组件根 |
| React、React DOM 18.3.1、Ant Design 5.20.6 | 从 pc-ui 加载，分别建立 React 根 |

顺着 [serve.mjs](lab/serve.mjs) 看三份响应。source.html 保留原始模块，直接由本地 HTTP 服务提供，用于观察未经合并的图，不包含 Vite 开发服务器的 HMR。esm.html 通过 Vite 构建，保留入口导出，生成 main、实现分块和动态批注分块。classic.html 使用 IIFE、全局名 Reader 和 inlineDynamicImports，结果为单文件。服务器启动会打印实际文件名。改了源码要重新启动。

同一个 [组件入口](lab/widgets.mjs) 按参数分别创建 Vue 和 React 组件。先单独跑两栏 Vue、两栏 React，再混合。若只跑混合，可能漏掉同一组件库重复注册或同名缓存的问题。

<a id="e7-2"></a>

## E7.2 JS 对照组

先修　[E7.1 建立可重复的测试项目](#e7-1)

在三种入口上按同一顺序走一遍。打开控制台，同时查看 Network、Elements 和日志。自动化步骤可在 [browser-check.mjs](lab/browser-check.mjs) 中按 mode 查找。

| 动作 | 本机三种入口的结果 | 证据意义 |
| --- | --- | --- |
| 首次出现两栏 | H、A、B 为 90、7、42，别名比较为真 | 初始化没有相互覆盖 |
| A 翻一页 | 90、8、42 | 页码写入未串栏 |
| A、B、A 分别打开批注 | 8、42、8，各自求值计数为 1 | 延迟读取指向本栏，重复点击不多执行一次 |
| A 后退再前进 | 7 再 8，浏览器历史长度不变 | 路由器私有指针生效，外层仍需另测前进分支 |
| 旧请求挂起、关闭 A、重开、放行 | 新 A 为 7，B 为 42 | 旧请求没有更改新界面 |
| 新 A 再发起并放行 | 新 A 为 99 | 排除所有结果都被忽略 |

对比源码的 store 与 label，环中定义的是函数，读取发生在初始化之后。要制造提前读取，在 label 顶层增加 `export const early = page` 并在源码模式重试。保留错误栈，比较生产构建中是否仍有相同的图和读取时机。这个改动是故障练习，不包含在正常通过统计内。

再尝试在模块求值时保存 `const saved = document.querySelector`，然后在按钮回调里使用。实验使用闭包绑定到 box 的查询函数。真实浏览器原生方法和框架重绑定方式可能不同，必须另测。不要把这个视图的行为推给真实 Document。

<a id="e7-3"></a>

## E7.3 DOM 与 CSS 对照组

先修　[E7.2 JS 对照组](#e7-2)

组件区有自己的“选页预览”，它用于检验本地组件状态，和上方阅读器页码分开。两栏先后选择第 8 页，检查选择菜单确实出现在相应的实例浮层根，避免误点另一栏隐藏的选项。然后打开批注对话框，等待动画完成，确认 activeElement 是该根下的输入框。关闭后打开目录抽屉，确认焦点移到目录按钮。

本机完整配置分别运行了 ESM 的 Vue 双开、React 双开、Vue 与 React 混合，以及 Classic 的混合模式。四组均能在对应根找到选项、对话框与抽屉，选页正确，打开后的焦点检查通过。对话框开着时由测试控制器直接请求关闭 A，旧浮层根消失，B 的预览仍为 8，新 A 的预览回到 7。这里验证的是宿主强制退出，不代表用户能用鼠标点穿模态遮罩。

检查宿主和两栏的同名 .reader-value。宿主计算色为 rgb(32, 56, 49)，两栏均为 rgb(0, 100, 92)。这是应用静态规则没有改掉宿主文字的一项证据。组件库依赖由宿主共享，Element Plus 全局 CSS 和 Ant Design 运行时样式并未因此获得完整隔离。

<a id="e7-4"></a>

## E7.4 压力与回归

先修　[E7.3 DOM 与 CSS 对照组](#e7-3)　·　[B5.5 形成验收总表](../02-isolation/05-resources-and-trust.md#b5-5)

同一页固定 B，连续 20 次执行 A 挂起请求、关闭、重开、等待真实页码与组件根就绪、放行旧请求。每回新 A 仍为 7。自动化最后一行五个数字表示什么？

```text
[20, 2, 2, 0, 2]
  │  │  │  │  └ 窗口中仍登记的教学模块入口数
  │  │  │  └ 浏览器 history.length 增量
  │  │  └ 仍连接的阅读区根
  │  └ 仍连接的浮层根
  └ 完成的轮数
```

数字稳定只说明这几个对象集合没有随每次重开增长。每次构造的模块记录、合并的映射、隐藏引用和组件库缓存都要另查。检查内存时先做预热，再固定工作量，释放测试脚本里保存的节点，比较多轮回收后的保留路径。性能要单独采集交互到下一次绘制的延迟和长任务分布，不能从功能断言推出流畅度。

调度器另有七组 Node 测试，覆盖初始化失败、部分挂载回滚、清理失败等。等待任务由测试显式放行，用于验证时序，没有测量弱网速度。

### 本章验收

关掉源码后指出三条边界。模块状态分开靠每实例图和闭包。弹层正确归属靠组件库接受目标容器。旧结果失效靠本次凭证和提交检查。请分别删掉其中一项，预测第一个会失败的观察点，再运行对应一组。带着这三条预测进入 F 篇，逐个判断 qiankun 自己接管了什么。

---

[← E6 把路由、通信和资源释放接起来](06-ownership-and-navigation.md)　·　[七篇目录](../README.md)　·　[F1 qiankun 把哪些工作交给了谁 →](../06-qiankun/01-architecture.md)
