# qiankun 3.1.0 源码导读

[手册首页](../README.md) · [两套框架对照](../framework-comparison/README.md) · [浏览器记录](../framework-comparison/03-browser-lab.md)

**同一个阅读器关了又开，为什么入口脚本只执行一次，界面却重新创建了两次？** 追踪四种对象，就能解释这个现象。它们还决定了第二次打开能否换容器、换配置、换用户。

| 看见的对象 | 内部负责什么 | 生命周期 |
| --- | --- | --- |
| 入口地址 `entry` | 找 HTML，作为资源地址解析的起点 | 地址相同，服务器内容仍可能变化 |
| 一代加载结果 `Generation` | 手动加载时持有入口求值结果、沙盒和共享的初始化进度 | 从冷加载到终止或淘汰，可能经历多次挂载 |
| 调用句柄和内部 parcel | 表示调用者这次挂载、更新、卸载的操作 | 同一代可先后服务多个句柄 |
| 容器元素 | 承载实际 DOM，按元素引用排队 | 同一个选择器再次查询可能得到新元素 |

这里的“代”对应源码中的 `Generation`，仅用于手动加载路径。路由注册由 single-spa 保存应用状态。不要把两张状态表合并成一张。

## 阅读顺序

| 序号 | 带着问题读 | 最值得停下来的地方 |
| --- | --- | --- |
| 01 | [两条入口、实例复用与容器占用](01-orchestration.md) | 为什么在同一位置再开一次，第二个 mount 会等？ |
| 02 | [流式 HTML、资源请求与生命周期](02-loader.md) | 为什么 beforeLoad 还在等，子脚本已经执行？ |
| 03 | [经典脚本、全局代理与副作用](03-sandbox.md) | 一次属性写入、一次对象修改、一次监听，分别由谁记录？ |
| 04 | [原生 ESM、模块图与构建接入](04-esm.md) | 为什么把一个函数名前面的 window 去掉，退出结果可能改变？ |
| 05 | [DOM、动态资源和 CSS 作用域](05-dom-css.md) | 为什么 body 已指向容器，普通查询仍能看到宿主？ |
| 06 | [导航、通信、退出和失败恢复](06-lifecycle.md) | 跳转、更新、停止和终止各改变了什么？ |
| 07 | [逐步执行 Compartment 与 Membrane](07-compartment-membrane.md) | 为什么同一个 set 返回 true，值却没有变化？ |
| 08 | [ESM 名字改写与绑定时机](08-module-bindings.md) | 为什么预先配置全局标志反而读到旧值？遇到同名声明如何处理？ |
| 09 | [ESM 模块图、循环依赖与回收](09-module-graph.md) | 两次导入为何只执行一次？环能链接为何仍报错？失败后是否会重试？ |

**专读 JavaScript 沙盒**　先看 03、04 的装配方式，再顺读 07 至 09 并核对[浏览器实验](../framework-comparison/05-js-lab.md)。后面三篇把沙盒包直调和完整框架运行分开验证。

先在 [01](01-orchestration.md) 画出对象，再沿 [02](02-loader.md) 的时间线读下去。查白屏先看入口导出，查样式先看插入点，查重复回调先看函数引用取得的时刻。

## 一张图看懂分工

```mermaid
flowchart TD
  R["registerMicroApps + start"] --> S["single-spa 按活动规则调度"]
  M["loadMicroApp"] --> G["选择一代并排队"]
  S --> L["loadApp 获取容器并装配资源"]
  G --> L
  L --> H["loader 流式写入 HTML"]
  L --> B["sandbox 创建全局视图与补丁"]
  H --> T["shared 转换资源节点"]
  B --> T
  T --> C["经典脚本包装"]
  T --> E["ESM 模块图"]
  C --> F["发现生命周期导出"]
  E --> F
  F --> P["bootstrap 与 mount"]
  P --> U["unmount 后允许复挂"]
  U --> P
  U --> D["unload 终止并释放"]
```

图中画的是正常冷启动。复挂复用已求值的函数，通常跳过入口求值和 bootstrap。两条入口均可先启动下载，真正写容器时才受占用规则约束。

## 版本与源码定位

本地独立仓库 `D:\appinside\freelog-runtime\qiankun`，标签 `v3.1.0`，提交 `0a4121cda4af4608729dadc83c2c4a879cd4513e`。文中源码链接固定在该提交。没有这个目录也能按链接查文件。要在本机断点跟踪，取链接中提交号之后的相对路径，在该仓库下打开。

| 本地位置 | 本次版本 | 建议第一处断点 |
| --- | --- | --- |
| [packages/qiankun](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/package.json) | 3.1.0 | [loadApp](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L69) 连接入口、沙盒、容器和生命周期 |
| [packages/single-spa](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/package.json) | 1.0.0 | [reroute](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/navigation/reroute.ts) 与 [mountRootParcel](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/parcels/mount-parcel.ts) |
| [packages/loader](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/package.json) | 1.0.1 | [loadEntry](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/index.ts) 观察入口就绪与文档写完 |
| [packages/sandbox](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/package.json) | 1.1.0 | [createSandbox](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts) 观察钩子何时安装与释放 |
| [packages/shared](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/package.json) | 1.1.0 | [资源转换](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/index.ts) 与 [模块引擎](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts) |
| [packages/bundler-plugin](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/bundler-plugin/package.json) | 1.0.1 | [Vite 产物处理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/bundler-plugin/src/vite/index.ts) |

复核版本可在运行时仓库根目录执行 `git -C qiankun describe --tags --always` 和 `git -C qiankun rev-parse HEAD`。从[公共导出](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/index.ts)判断有哪些 API，再查实装。旧文中的 HTML 入口库、全局状态 API、快照沙盒和隔离开关需要逐一核实。文中区分源码推导、仓库用例和本次运行结果，引用用例只表明存在该测试。

[开始阅读 01 · 两条入口](01-orchestration.md)
