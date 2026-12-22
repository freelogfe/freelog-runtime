# 116 条记录，验证两套前端项目的隔离、兼容和回收

[专题首页](README.md) · [Realm 原理与架构选择](02-realm-isolation.md) · [上一轮 JS 资源实验](01-side-effects.validation.md)

下一轮把这些差异带回现有 [freelogApp 通信入口](03-realm-bridge.md)，用[双项目验证](03-realm-bridge.validation.md)检查同步返回、回调顺序与对象身份。

**先做一道判断题。** 宿主保留四次 `iframe.contentWindow` 的返回值。四次切换后，有几份旧文档还活着？本轮得到两个答案。连续导航同一个 iframe 时为 0，每次都移除并重建时为 4。仅仅把“退出”换一种实现，内存结果就变了。

## 1. 复核条件

- 直接运行原 Vue 3.5.34、Vue Router 4.6.4、Element Plus 2.14.0 和 React 18.3.1、React Router 6.30.3、Ant Design 5.20.6 两套 Vite 构建。入口、懒加载编辑器及样式等 10 个产物均核对 SHA-256。
- 服务器以构建 HTML 为模板插入实验脚本。同窗 Proxy 组用自己的启动函数 import 原始入口，其他组保留原生模块脚本。双项目并行时为第二个挂载点让出 `#app`。原始文件、项目源码、运行时产品代码都没有改动。
- Windows、Node.js 22.18、桌面无头 Chromium 153.0.8010.12 与 136.0.7103.25。宿主 1200 × 840。所有服务在本机回环地址，宿主使用 127.0.0.1，跨站组两个应用分别使用 localhost 的不同端口。
- full 组使用真实浏览器输入点击 Select 和 Beta，读取原项目 output。其他专项由探针执行。检查了原型的无害测试标记，没有覆盖现有方法。每条记录使用新页面与新的本地服务。

| 模式 | JS 在哪里执行 | DOM 在哪里 | 实验目的 |
| --- | --- | --- | --- |
| raw | 顶层窗口 | 顶层 | 原生基线 |
| proxy | 顶层窗口，经典脚本加 with 和 Proxy | 顶层 | 测试同窗代理的能力边界 |
| realm | 同源 iframe | 原 iframe | 单独分离 Realm 的效果 |
| site | 跨站 iframe | 原 iframe | 加入同源策略边界 |
| borrow | 同源 iframe | 应用根移到宿主 | 检查借用 DOM 后的断点 |
| align | 同源 iframe | 根留在宿主，原窗口对齐并裁剪 | 检查浮层几何修复能恢复什么 |

每版 58 条。full 12 条、pair 6 条、navigation 4 条、context 2 条、reuse 8 条、cache 4 条、原窗口换代 14 条、移除重建 8 条。两版共 116 条，含预期反例。不能把校验通过解释为全部方案都满足要求。

## 2. 同窗口代理到底隔离了哪些行为

在应用里分别向 window、globalThis 写入值，在 Array、Object、HTMLElement 的原型上分别加一个可配置的测试标记。再在真实宿主上读回。以宿主是否能看到应用效果为判据。

| 测试 | raw | proxy | realm | site |
| --- | --- | --- | --- | --- |
| 宿主可见两次普通属性写入 | 是 | 否 | 否 | 否 |
| 宿主可见原型标记数 | 3 | 3 | 0 | 0 |
| 宿主可见原生模块运行计数 | 3 | 3 | 0 | 0 |
| 宿主可见二次脚本写入 | 是 | 是 | 否 | 否 |
| 宿主可见同名自定义元素 | 是 | 是 | 否 | 否 |
| 宿主能读到本次 sessionStorage 值 | 是 | 是 | 是 | 否 |
| 应用能直接读宿主文档 | 是 | 是 | 是 | 否 |

同源独立窗口分开了内建对象和模块状态。两个窗口仍然共享该顶层浏览上下文中同源的会话存储。这里没有对 Cookie 和登录凭据做实测。

### 2.1 代码执行顺序和语义分开测

`order` 探针的代码真的经由相应脚本路径执行。每组得到同样的顺序。

```text
sync → end → then → micro → await → timer
```

| 补充断言 | 原生及独立窗口 | 同窗 Proxy |
| --- | --- | --- |
| 第一段脚本的 var 出现在该窗口属性上 | 是 | 否 |
| 第二段能读到第一段声明的 let | number | undefined |
| 第一段创建的闭包仍能读到局部值 | 2 | 2 |
| 普通函数定时器的 this 等于代码中的 window | 是 | 否 |
| 原生模块中的 globalThis 等于脚本暴露的 window | 是 | 否 |

这些差异对应实验代理的函数包装与对象转发方式。不同代理可以修复部分项目，仍需独立验证原生模块、内建对象与文档身份。

### 2.2 复用前一代编译的函数

在同一 iframe 的第一代通过子窗口 Function 创建一个函数，切到新的 HTTP 文档，分别调用原函数与在新窗口重新编译的同一份文本。

| 调用方式 | this 指向新窗口 | Array 属于新代 | 字面量数组通过新代 instanceof | Promise 属于新代 |
| --- | --- | --- | --- | --- |
| 旧函数调用 .call(新窗口) | 是 | 否 | 否 | 否 |
| 新窗口重新创建 | 是 | 是 | 是 | 是 |

旧函数创建的数组仍通过原构造器判断。另用一个本地 API 代理验证克隆，得到 DataCloneError。这个独立实验复现了函数环境和代理对象的限制，没有把 micro-app2 所有脚本加载路径归到同一个分支。

## 3. 让两个项目真的同时存在

先启动 Vue 作为 A，再启动 React 作为 B。交换 A、B 后再运行。每个应用都先等编辑器懒加载完成。代理组用两个不同的容器承载项目，不额外修改框架和 SDK 代码。

- A 和 B 各加载独立 Day.js 1.11.13 UMD 副本和自定义扩展。另用本地 SDK 样本模拟单例初始化、事件订阅和主动退出。
- 两边写相同的全局名、同一个数组原型标记，尝试定义同名自定义元素，并从宿主导入完全相同的共享模块绝对 URL。该探针单独允许 CORS 加载。
- 再次读取 A。随后解除 A 的 SDK 监听并移除其窗口或挂载节点，向 B 发送一次事件。此处没有宣称框架完整卸载。

| B 启动后的读数 | 同窗 Proxy | 同源独立窗口 | 跨站 iframe |
| --- | --- | --- | --- |
| A 的全局名与 Day.js 扩展 | A / A | A / A | A / A |
| A 看到的数组原型标记 | B | A | A |
| A 累计收到事件 | 2 | 1 | 1 |
| 第二次定义同名元素 | NotSupportedError | 成功 | 成功 |
| B 导入模块时的登记序号 | 2 | 1 | 1 |
| A 退出后 B 看到的模块列表 | A,B | B | B |
| B 最后的事件计数 | 2 | 2 | 2 |

即使 Day.js 能各自保存配置，同一个 window 上的 addEventListener、customElements 和原生模块仍有独立的共享规则。最后一行核对 B 的事件没有被误删。

## 4. 跨窗口的对象、类型和点击

同源时，宿主拿子窗口创建的数组直接做 `instanceof Array` 得到 false，`Array.isArray` 得到 true。直接引用的 Date 也没有通过宿主 Date 判断，自定义实例的方法还在。跨站直接读取被浏览器拒绝。

同源消息与跨站消息两组都在宿主收到属于本地 Realm 的 Array 与 Date。自定义方法不随数据复制。函数和 DOM 节点用 structuredClone 单独验证，均为 DataCloneError。

### 4.1 节点归属的三项检查

根节点迁移后，宿主能查到触发器，原文档的查询找不到它。对同一个触发器测得以下结果。

```js
trigger.ownerDocument === host.document         // true
trigger instanceof host.HTMLElement             // false
trigger instanceof originalWindow.HTMLElement   // true
```

### 4.2 打开 Select，实际能不能选中

两版在这个固定视口下观测一致。数字是点击目标中心距宿主视口顶部的 CSS 像素。

| 实验 | Vue 选项 Y | React 选项 Y | 两套项目的最终值 |
| --- | ---: | ---: | --- |
| 原生、Proxy、同源独立、跨站独立 | 392 | 378 | Beta |
| 直接搬走应用根，原 iframe 仍按文档流排在下方 | 2278 | 2264 | 空 |
| 将原 iframe 对齐顶层视口并按浮层范围裁剪 | 392 | 378 | Beta |

失败组刻意保留原窗口在下面，以便量出两个坐标系的偏移。它证明直接搬根节点不够。对齐组逐帧扫描原 body 的可见矩形并求包围盒，属于单浮层正对照，不建议按此扫描方式直接上线。它没有改变 instanceof 的读数。上一轮已有更完整的[多插件与焦点验证](../04-iframe-integration/06-dom-ownership.validation.md)。

## 5. 模块缓存与新页面

### 5.1 同一文档内重复加载

探针入口和依赖都有独立计数。每次调用同时把两者加一，返回实际读数。

| 导入目标 | 入口计数 | 依赖计数 | 入口命名空间 |
| --- | ---: | ---: | --- |
| `/entry.mjs` | 1 | 1 | 首次取得 |
| `/entry.mjs` | 2 | 2 | 与上次相同 |
| `/entry.mjs?v=2` | 1 | 3 | 新对象 |
| `/entry.mjs#part` | 1 | 4 | 新对象 |

本机响应使用 no-store。相同依赖只在服务端出现一次请求。分别导入六个带不同查询参数的入口，释放探针持有的强引用后请求 GC。单窗口与 Proxy 组都有六份导出状态可以访问。堆路径包含模块记录和保存导出值的 Cell。这一项统计的是对象，不是六份旧文档。

`reuse` 组进一步操作真实 Vite 入口。首次确认 Select 存在，取到入口模块，移除根节点下的内容，再次导入入口。四种模式都得到同一个命名空间，组件没有自动出现。此处有意仅移除 DOM，用于判断模块是否重新执行，不能替代 Vue 和 React 的正式卸载。

### 5.2 换成新文档

同源与跨站组都使用同一个 iframe 元素导航到第二份 HTTP 文档。第一次调用均重新得到 [1, 1]。同源组还直接核对 Array 构造器已经变化，原窗口的普通属性不在新全局上，sessionStorage 仍可读。

保留的窗口句柄与当前 contentWindow 相等。把旧代消息输入宿主验证器，仅看窗口和来源会通过，加入文档代后拒绝。错误来源和错误窗口也被拒绝。这里使用本地条件重放，没有测真实登录服务器的消息时序。

## 6. 内存回收实验

每种策略换代四次。每次在当前文档上标记唯一编号，宿主只额外保存待测的一类对象。等待新项目组件就绪，随后通过浏览器调试协议执行两次回收，读取 WeakRef，并解析堆快照中的强引用路径。清除宿主保存的样本后重新回收。

这组需要直接读取旧文档，使用的是**同源独立窗口**。每一行均在 Vue、React 以及两个浏览器版本分别核对，下面是每次的旧文档数。

| 宿主保留的内容 | 原 iframe 导航 | 移除并新建 iframe | 释放样本后 |
| --- | ---: | ---: | ---: |
| 旧窗口句柄 | 0 | 4 | 0 |
| 旧函数 | 4 | 4 | 0 |
| 模块命名空间 | 4 | 4 | 0 |
| 在宿主复制的数据 | 0 | 0 | 0 |
| DOM 节点 | 4 | 未测 | 0 |
| 含数组、Date 与自定义实例的数据对象 | 4 | 未测 | 0 |
| 原 Array 构造器 | 4 | 未测 | 0 |

```text
原始对象组    宿主数组 → Object → NativeContext → Window → HTMLDocument
DOM 节点组   宿主数组 → div#trigger → HTMLDocument
删除窗口组    宿主数组 → Window → HTMLDocument
```

这里简化了快照末段的节点名称。宿主引用表的长度始终为 4，导航组的四个窗口句柄指向同一个仍活动的 WindowProxy。移除重建组的句柄分别指向四个旧窗口。**同一张表、相同的条目数，保留的对象图可以完全不同。**

无法从这些计数推出其他引擎的回收时间，也没有用宿主堆证明跨站子进程内存已释放。判断标准是本轮标记的对象是否仍有可达路径。整机内存、渲染进程是否退出、平台代办任务是否结束还要分别核对。

## 7. 自己复算

随本轮交付的 `realm-report.html` 内嵌全部 JSON 和 24 张截图。浏览器选项切换的是数据，图片均来自 153 版。`realm-lab.zip` 提供原构建、脚本、离线报告和说明。

1. 在解压目录使用 Node.js 22.18。先检查已有数据与原构建，生成报告。

```sh
node check.mjs
node make-report.mjs
```

2. 将 `HANDBOOK_BROWSER` 设为本机 Chromium 可执行文件。下列命令分别重跑完整页面、并行双项目、窗口句柄与对象回收、跨代函数和模块缓存。按第一个参数写入 reports 目录。

```sh
node bench.mjs views full vue,react raw,proxy,realm,site,borrow,align
node bench.mjs concurrent pair vue,react proxy,realm,site
node bench.mjs handles keep-handle,drop-handle,keep-object,keep-clone vue,react realm
node bench.mjs constructor context vue,react realm
node bench.mjs imports cache vue,react raw,proxy
```

3. `matrix.mjs` 定义矩阵，`check.mjs` 判断语义、业务值和内存反例，`reports/realm153.json` 与 `reports/realm136.json` 可按 group、app、mode 查找。快照仅保存路径摘要。完整重跑请看资料包 README。

调试中修正了代理包装的字符串换行、动态导入的基准地址、根节点迁移后探针查找位置和不可见列表的命中范围。一次调试中动态导入错误指向前一页面的端口，正式代理驱动传入完整 URL，未把这次现象作为浏览器的通用结论。最终按完整组合重新采集。

**尚未覆盖** WebKit、Firefox、iPhone 微信、跨站授权与资源加载、真实支付或登录 SDK、严格 CSP 下的动态编译、复杂嵌套浮层和长期生产流量。两版 Chromium 属于同一个引擎。研究覆盖到此处的机制和特定项目，未修改生产代码。
