# qiankun 3.1.0　从设计一个微前端框架到读懂它的实现

书架左栏正在读第 7 页。用户点击“对照阅读”，右栏打开同一个阅读器，停在第 42 页。左边翻页，右边不能跟着变。关掉右边再打开，有些东西应该复用，有些必须从头开始。

这套课从这一次操作讲起。先决定框架和应用各管什么，再看浏览器给了哪些能力。等你能解释为什么要分两条脚本路线，再亲手把它们写出来。最后才打开 qiankun 的源码。

**[开始第一课　主应用只知道一个网址，怎样接入阅读器？](00-principles.md)**

## 六篇主线

| 顺序 | 要回答的问题 | 读完能做什么 |
| --- | --- | --- |
| 一　[架构设计](00-principles.md) | 书架、qiankun、single-spa 和阅读器如何配合 | 画出从网页地址到可装卸应用的过程 |
| 二　[技术背景](02-loader.md) | 浏览器怎样运行普通脚本和原生模块 | 区分作用域、属性、模块记录和 DOM |
| 三　[方案选择与权衡](06-design.md) | 为什么经典脚本能用 with，ESM 却要重建依赖关系 | 解释每种办法的前提和代价 |
| 四　[实现原理](07-compartment-membrane.md) | 怎样隔离脚本、界面与副作用 | 预测一条写入落到谁身上，判断关闭时该清什么 |
| 五　[示例实现](21-classic-lab.md) | 怎样亲手做出两个执行器 | 运行最小沙箱，再用真实 Vue 项目验证 |
| 六　[框架源码分析](25-source-entry.md) | qiankun 具体在哪一步落实这些决定 | 沿一次加载、翻页和销毁选择断点 |

每课末尾的“下一课”沿主线前进。Vite 分块与插件路由为选读，读完会回到原来的位置。

## 逐课目录

**一　架构设计**

[00 架构边界与协作](00-principles.md)　·　[01 加载、挂载与销毁](01-orchestration.md)

**二　技术背景**

[02 HTML 与脚本执行时机](02-loader.md)　·　[03 名字、属性和 this](03-sandbox.md)　·　[04 ES 模块的作用域和身份](04-esm.md)　·　[05 组件树、DOM 与 CSS](05-dom-css.md)

**三　方案选择与权衡**

[06A 为什么选择两条脚本路线](06-design.md)　·　[06B 环境、资源与复用](06-lifecycle.md)

**四　实现原理**

[07 with 与窗口代理](07-compartment-membrane.md)　·　[08 ESM 全局绑定](08-module-bindings.md)　·　[09A 静态导入、动态导入与循环](09-module-graph.md)　·　[10 文档视图和弹层](10-dom-ownership.md)　·　[11 样式隔离](11-css-lifecycle.md)　·　[12 事件委托](12-event-listeners.md)　·　[13 副作用清理](13-async-effects.md)　·　[14 异步上下文](14-async-context.md)　·　[15 实例所有权](15-resource-ownership.md)

**五　示例实现**

[21 实现 Classic 沙箱](21-classic-lab.md)　·　[22 实现 ESM 加载器](22-esm-lab.md)　·　[23 循环与初始化](23-cycle-lab.md)　·　[24 Vue 双栏实测](24-vite-reader.md)

**六　框架源码分析**

[25 入口和流式加载](25-source-entry.md)　·　[26 经典脚本执行](26-source-sandbox.md)　·　[27 模块引擎](27-source-esm.md)　·　[28 生命周期与回收](28-source-lifecycle.md)

**选读　按问题查阅**

[09B Vite 开发与构建](09-vite-lab.md)　·　[16 应用激活](16-routing.md)　·　[17 插件历史](17-virtual-history.md)　·　[18 路由器与模块缓存](18-native-esm.md)　·　[19 原生导航](19-native-navigation.md)　·　[20 守卫与提交](20-precommit.md)

## 版本与证据

对应本地 `qiankun/docs/zh-CN/` 和仓库标签 `v3.1.0`（`0a4121cd`）。官方 [运行模型](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/concepts/architecture.md) 说明应用能依赖的契约，[运行时实现](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/internals/index.md) 说明这个版本怎样做到。各课末尾可直接核对相关原文。

第 21 至 23 课的实现是独立教学模型。第 24 课记录了本地构建与浏览器实测。路由选读区分了内置能力与书架可以自行增加的设计。书架是贯穿案例，不表示现有 Freelog 运行时已经改用 qiankun。
