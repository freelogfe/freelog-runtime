# 04 双浏览器实验与复核

[专题入口](README.md) · [入口与缓存](02-source-and-cache.md) · [通信与退出](03-instance-and-cleanup.md)

**一共 25 个场景。** 每个场景分别加载 with 与 iframe，每个浏览器得到 50 份记录。Chrome 159.0.8154.110 和 Edge 139.0.3405.102 均符合下列观测，包括预期的错误和未完成路径。两者都属于 Chromium 家族。

## 1. 先复现最有区分度的一组实验

打开随研究独立交付的 `microapp-lifecycle.html`，先选“旧脚本迟到，新实例同名”。看左栏的 release，接着对比另外两组。报告显示已采集的记录，无需访问网络。

| 只改变交付时机或新实例名 | with 的旧脚本是否执行 | 旧脚本查到的当前节点 | 消息是否送到当前容器 |
| --- | --- | --- | --- |
| dynamic，原实例仍在 | 是 | 第一版，严格相等 | 是 |
| late，先销毁再同名挂载 | 是 | 第二版，严格相等 | 是 |
| other，先销毁再改名挂载 | 是 | 没有查到 | 否 |

iframe 在第一组执行了脚本并找到第一版。在后两组都记录到 loader，但 240 ms 内没有观察到 exec 和 up。三组均由本机服务器正常返回资源。等待发生在宿主取到文本之后、向框架返回之前。

在两份浏览器记录中，`with-late` 的关键事件子序列如下。中间省略与判断无关的事件。

```json
[
  ["held", "/later.js"],
  ["dropResult", true],
  ["boot", 2, "alpha", 1, "with"],
  ["renderResult", true],
  ["release"],
  ["exec", "/later.js", "alpha"],
  ["context", null, "2", true],
  ["loaded", 1],
  ["up", {"source":"prior-request","edition":"2"}, true]
]
```

- boot 的 2 是入口第二次执行。后面的 1 是 JS 文件中嵌入的版号。这个场景复用了同一个外链地址。
- context 的 null 表示旧窗口的实验标记已经不存在。字符串 2 来自查询所得节点的 HTML 版号。最后的 true 表示它与宿主在当前容器重新查得的节点是同一个对象。
- loaded 的 1 来自第一次插入脚本时建立的回调。up 的 true 表示事件的 currentTarget 等于宿主当前插槽里的微应用元素。

**对照的意义。** 只看旧脚本执行无法说明影响了下一代。只看名称相同也无法说明收到事件的是新容器。节点身份、事件接收元素和改名组共同排除了这两种歧义。

## 2. 所有场景与原始键名

记录的场景键统一加 `with-` 或 `iframe-` 前缀。以下序号与离线报告下拉列表一致。

| 序号 | 场景后缀 | 输入与结果 | 核对字段 |
| --- | --- | --- | --- |
| 01 | late | 同名换代，旧脚本延后交付，见上表 | context、up、afterGate |
| 02 | other | 第二个实例改为 beta，beta 未收到旧消息 | afterGate 中分别按 beta 与 alpha 读取子应用上行数据 |
| 03 | dynamic | 正常交付。动态样式命中目标 11px，宿主对照为 0px | dynamicStyle、exec、loaded、styleOutside |
| 04 | source | 同址重发两版 HTML，外链脚本和 CSS 各只请求一次，第二次仍读到旧版 | network、boot、view |
| 05 | versioned | 外链带版本参数，两版各取一次，第二版为 2、2、2px | network、boot、view |
| 06 | order | 快 async 先交付，慢 defer 先执行 | deliver、release、exec |
| 07 | lostscript | 外部经典入口脚本 404，mounted 一次，boot 零次 | console、observed |
| 08 | ordinary | 普通卸载后同址重挂，入口执行两次，HTML 请求一次 | retired、return |
| 09 | swap | 普通卸载后修改 iframe 选项，重挂仍沿用原有模式 | 两次 boot 最后一列 |
| 10 | fresh | 活动实例完整销毁后重挂，新选项生效 | retired.all、boot |
| 11 | keep | 隐藏期间计时器持续，监听恢复时补读最新值 | away、back、aftershow |
| 12 | umd | 入口一次、挂载钩子两次，普通卸载与最终销毁清理不同 | mount、unmount、retired |
| 13 | twostep | 普通卸载后补做 destroy，with 仍在计时，两边都能读到 away | lastData、continues |
| 14 | pending | 暂缓完成卸载，放行后才触发正式收尾 | waiting、gate-resolved、later |
| 15 | reject | 两个钩子分别返回拒绝的 Promise，框架仍走完对应流程 | console、life |
| 16 | throw | 卸载同步抛错，外层等待未完成，最终登记仍在 | early、later、final |
| 17 | message | 上下行各合并两次更新，修改嵌套值不触发新通知 | sync、data、step、up、channels |
| 18 | prefetch1 | 提前获取，未进入 loader | before.loaders |
| 19 | prefetch2 | 提前执行 loader，未执行业务入口 | before.boot |
| 20 | prefetch3 | 真实插槽没有节点，入口已执行 | before.point、before.boot |
| 21 | search | 编码路径进入查询参数，后退恢复 | push.url、back.inside |
| 22 | state | 地址不变，历史长度增加一，后退恢复 | historySize、hostState |
| 23 | pure | 宿主历史未增加，子路径改变 | enter、push |
| 24 | native | 宿主地址改变，子脚本读到宿主来源 | push.inside |
| 25 | native-scope | 宿主地址改变，子脚本读到子入口来源 | push.inside |

## 3. 怎样读状态和网络记录

| 字段 | 记录方法 | 注意 |
| --- | --- | --- |
| trace | 宿主和子脚本向同一份数组追加事件 | 序号代表顺序，两栏的相同序号没有同时发生的含义 |
| network | 本机服务器记录收到的入口、JS 和 CSS 请求 | 已排除测试页面、引擎、空执行文档等基础请求。此处不统计网络缓存命中耗时 |
| fetch、deliver、loader | 框架进入宿主 fetch、宿主返回文本、脚本处理插件执行 | 三者均不能单独证明业务入口已经执行 |
| all、active、visible | getAllApps、默认 getActiveApps、排除隐藏与预渲染后的 getActiveApps | visible 是按框架状态过滤的列表，不代表像素一定可见 |
| frames、patch | 保存的原始查询方法统计 iframe，比较 Node.prototype.appendChild 身份 | 只测这个 DOM 方法，未用它代替全部原型检查 |
| inside | 子脚本读到的路径、history.state.page、来源类别 | host 与 app 使用不同端口，读取的是框架提供给经典脚本的位置 |
| tickers、callbacks | 20 ms 间隔计时器，在 112 ms 的采样窗口比较增量并派发事件 | twostep 的最后一次额外采样为 150 ms。无增量不能证明长期内存已经回收 |

## 4. 如何从解压包复跑

独立实验包 `microapp-lifecycle-lab.zip` 保留宿主、业务脚本、运行器、断言、报告模板和两份原始记录。使用 Node.js 22.18.0。先在解压目录核对归档，以下操作不访问平台。

```powershell
node check.mjs
node report.mjs
node ui.mjs
```

在新副本中重新采集。传入的是仓库根目录，运行器只读取 `packages/micro-app2/lib/index.esm.js`，不会改动运行时。脚本按浏览器产品名与主版本号写入文件。其他版本运行后，请将命令参数改为实际生成的文件名。

```powershell
node run.mjs D:\appinside\freelog-runtime
$env:HANDBOOK_BROWSER = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
node run.mjs D:\appinside\freelog-runtime
node check.mjs chrome-159.json edg-139.json
node report.mjs chrome-159.json edg-139.json
```

只复跑迟到组时，可在仓库路径后追加 `with-dynamic with-late with-other iframe-dynamic iframe-late iframe-other`。部分采集用 part 前缀另存，不适用要求 50 组完整数据的校验脚本。

- 服务器只绑定回环地址，运行器创建独立浏览器配置，每组重新导航到新的宿主文档。所有路由场景安排在前面，减小同一标签页的历史列表增长对长度读数的干扰。后退结果仍以 URL、子路径与事件共同判断。
- 引擎 SHA-256 为 `e2fbbef4c38ac26a4839f9fea0f0a03832dda81e7f6b73282e851282e72f1a36`。版本核对见[前一轮](01-sandbox.validation.md)。另行运行 `node microfrontend-handbook/scripts/check-routing.mjs --check`，仓库已有的七项路由检查通过。
- 本轮是本地合成的经典脚本实验，没有运行线上主题、用户登录、签约或真实付费资源。未覆盖所有 SSR、原生模块、嵌套应用、长时间堆保留和 Safari 行为。实验复现的差异应先用真实业务的挂载参数和产物再次确认。

[返回专题](README.md) · [回到第 18 课](18.md) · [下一篇 · 设计与实现对照](05-设计与实现对照.md)
