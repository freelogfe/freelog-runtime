# 02 沙盒、模块、DOM 与样式逐层比较

[对照目录](README.md) · [上一篇 · 调度与退出](01-loading-and-lifecycle.md) · [下一篇 · 浏览器证据](03-browser-lab.md)

先让两个应用执行同一段代码。每一行都会碰到不同的边界。

```js
window.localName = 'reader'
if (window.shared) window.shared.color = 'orange'
const menu = document.createElement('div')
document.body.appendChild(menu)
const style = document.createElement('style')
style.textContent = '.menu { padding-right: 13px }'
document.head.appendChild(style)
window.addEventListener('chapter', render)
setInterval(refresh, 1000)
```

## 1. 全局隔离有三个需要区分的对象

| 问题 | MicroApp with | MicroApp iframe | qiankun 默认沙盒 |
| --- | --- | --- | --- |
| 谁创建 JS 对象 | 宿主 Realm | 隐藏的同源执行窗口 | 宿主 Realm |
| 经典脚本如何取得 window | [包装代码](../../packages/micro-app2/src/source/scripts.ts)进入 with 环境，配合代理及常用参数 | 显式传给包装函数的代理 window、self、global、location | [Compartment](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L318) 以实例代理为 this，进入 with 并解构部分名称 |
| 普通新增全局属性 | 一般落在[本地目标](../../packages/micro-app2/src/sandbox/with/window.ts) | 由[执行窗口代理](../../packages/micro-app2/src/sandbox/iframe/window.ts)处理，特殊属性另算 | [Membrane](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L157)写入本地目标，存在兼容白名单 |
| 宿主主动放在 window 的普通对象 | 本次能读到并修改原对象 | 本次没有从同名属性读到该对象 | 本次能读到并修改原对象 |
| 内置构造器 | 与宿主相同 | 本次 Array 与宿主不同 | 与宿主相同 |
| 能否据此隔离宿主传入的引用 | 不能 | 不能，同源桥仍可以传原对象 | 不能 |

**从 JS 引擎看这三列。** with 改变标识符查找，Proxy 控制对目标对象的操作，Realm 决定一组全局对象和内置构造器。即便子代码拿到一个不同的 window，`window.shared.color = …` 的第二次写入仍由 shared 对象接收。因此诊断原型共享看构造器身份，诊断对象共享看实际引用，诊断全局写入看接收者。单独检查 `window !== hostWindow` 得不出这三项结论。

MicroApp iframe 的经典包装还带来一个可观测差异。本次经典脚本里 `window === globalThis` 为 false，换成 iframe 原生 ESM 为 true。形参代理和执行窗口的全局绑定不同。不能把经典脚本记录直接外推给原生模块。

## 2. Vite 产物从哪里开始走不同路径

先猜两个问题。把入口放进带 window 参数的函数，它静态导入的依赖能拿到这个参数吗？入口执行了这个依赖，就能从入口再次导出依赖里的 mount 吗？模块有自己的词法环境，副作用导入也不会转交导出。这两条规则分别决定了沙盒怎么处理模块、构建器怎么保留生命周期。参见[逐步推导](12-sandbox-principles.md)与[两组只改 HTML 属性的实验](12-vite-lab.md)。

```mermaid
flowchart TD
  I["同一份 HTML 中的 module script"] --> M["MicroApp 判断 isTypeModule"]
  I --> Q["qiankun 保留标签并接管模块执行"]
  M --> W["with 开启时不走原生模块分支"]
  M --> F["iframe 或关闭沙盒时走模块路径"]
  F --> B["浏览器按原执行文档加载模块"]
  Q --> R["解析和改写依赖及全局引用"]
  R --> A["无环边直连 Blob URL"]
  R --> C["循环回边等按需使用映射"]
  A --> E["浏览器执行实例模块图"]
  C --> E
```

| 检查项 | MicroApp | qiankun 3.1.0 |
| --- | --- | --- |
| 完整 ESM 语法 | [isTypeModule](../../packages/micro-app2/src/source/scripts.ts#L43)要求 module 且关闭沙盒或启用 iframe。默认 with 包装无法直接容纳普通静态 import/export | [模块转换](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/module.ts)保留 ES 模块求值方式，重写链接关系与部分全局绑定 |
| 静态依赖和动态 import | iframe 原生模块的子依赖由浏览器继续解析，不能假设都会经过自定义文本 loader | [rewrite](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L97)记录静态引用，普通动态 import 进入辅助函数，带类型的导入另有分支 |
| 浏览器缓存与执行实例 | 新 iframe 可以重新建立原生模块环境，外链 CSS 仍可能是引擎缓存 | 模块源码响应可共享，重写后的图与求值状态按实例管理 |
| 经典脚本和 ESM 的函数引用 | 取决于执行窗口以及代理和补丁安装阶段 | 普通全局的模块级解构可能早于挂载补丁。裸调用和成员调用应成对测试 |
| 构建验收 | 检查脚本标签、真实执行窗口、资源 URL、钩子注册 | 检查最终入口导出、依赖图形状、作用域改写、Blob 与映射能力 |

两种 ESM 路线的代价不同。保留执行窗口需要跨窗口 DOM、事件和构造器适配。重建模块图需要处理循环引用、重名、凭据、动态分块和提前绑定。两边都应测试产物，单看 Vite 开发服务器可用没有覆盖这些分支。

## 3. DOM 归属是从哪里推断的

| 动作 | MicroApp | qiankun |
| --- | --- | --- |
| `document.querySelector('#outside')` | 本次 with、iframe 都没有返回宿主对照节点。查 [with document](../../packages/micro-app2/src/sandbox/with/document.ts) 与 [iframe document](../../packages/micro-app2/src/sandbox/iframe/document.ts) | [精确特判](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L225) head、body，其余普通选择器仍可查询真实 document |
| `document.body.appendChild(menu)` | 业务仍可能看到 BODY。共享补丁按应用归属寻找实际插入位置 | body 代理返回当前容器，本次是 MAIN 或 ASIDE |
| `document.head.appendChild(style)` | [共享补丁](../../packages/micro-app2/src/source/patch.ts)结合应用名、节点标记和当前上下文路由资源 | [插入点判定](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L239)优先看接收者当前归属，已转换节点可直通 |
| 普通 CSS | [选择器前缀](../../packages/micro-app2/src/sandbox/scoped_css.ts)默认生效的样本挡住向外规则 | 默认样式仍可能影响宿主，开启 styleIsolation 后[按 appName 生成 @scope](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/container.ts#L23) |
| 动态样式 | 注意节点标记、style 文本、外链转换及移除 | 还要检查样式文本和 CSSOM 补丁、作用域同名及复挂重接 |
| 宿主 CSS 向内 | 本次 7px 边框生效 | 默认和开启样式隔离时均生效 |

用一个菜单验证时，先检查 `container.contains(menu)` 与 menu 的实际父节点，再看 computed style、祖先裁切、z-index 和焦点。即使名称查询正常、颜色正确，菜单仍可能被祖先裁掉。MicroApp 的 iframe 主要提供执行窗口，可见 UI 在宿主文档。它不等同于把整页嵌在独立视口，也不能据此推导安全隔离。

[同名实例实验](03-browser-lab.md)还说明，qiankun 的沙盒身份和 CSS 身份粒度不同。两个 alpha 的模块分别求值，样式根仍相同。MicroApp 在线应用名冲突的行为不同，不能把同名并行那一行直接移到 MicroApp 列。

## 4. 资源清理要关心取得函数的时刻

| 观察 | MicroApp 钩子模式 | qiankun |
| --- | --- | --- |
| 退出后派发同类型四个事件监听 | 本次普通卸载后无响应，复挂恢复 | 本版代理监听清理遍历时改动数组，第 2、4 个仍响应 |
| 同一个裸监听 | 本次普通卸载后无响应 | ESM 样本的裸监听仍响应，经典样本已移除 |
| mount 创建的周期任务 | UMD 普通卸载后仍计时，活动实例直接完整销毁后旧计数停止 | 经典样本两种写法都停，ESM 样本只有 window 成员写法自动停止 |
| 已交给宿主的 Promise 回调 | 放行后仍执行 | 放行后仍执行 |

前两项的原因并不相同。[监听数组清理](../qiankun-v3/07-source/11-effects-and-review.md)是实现缺陷，[模块提前保存函数](../qiankun-v3/06-qiankun/08-effects-and-limits.md)涉及绑定时机。MicroApp 的 UMD 则有意保留部分状态以便恢复。要观察最终清理，需把“活动实例直接销毁”和“先普通卸载再补销毁”分开，[前一轮 twostep](../microapp/03-instance-and-cleanup.md)已有差异。

## 5. 回到本仓库，哪些能力必须显式设计

以下是根据源码作出的接口分析。实验没有替换实际节点的引擎。

| 现有路径 | 技术差异 | 下一次设计验证应保持的行为 |
| --- | --- | --- |
| [PC 入口](../../packages/pc-ui/src/main.tsx)与[移动入口](../../packages/mobile-ui/src/main.tsx) | 自定义 freelogFetch 返回文本，还存在对特定 JS 的 getLibraryEntryUrls 参数处理。qiankun 的资源请求消费 Response 和流 | 入口、经典脚本、动态模块、CSS、前端库分别核对请求上下文、地址、状态和取消。单一路径的文本转换无法证明全部覆盖 |
| [PC 主题](../../packages/pc-ui/src/App.tsx)与[移动主题](../../packages/mobile-ui/src/App.tsx) | 当前主题根据 bundleTool 是否为 vite 选择 iframe。qiankun 依赖生命周期导出和模块图 | 用同一个正式构建验证首屏、动态路由和重挂，记录业务 ready |
| [插件装配](../../packages/freelog-runtime-core/src/structure/widget.ts) | 渲染名关联 bindName、data、更新与卸载。手动加载的句柄、代和样式标识不能直接互换 | 同一展品开两份，退出其中一份，另一份仍可导航、收消息并使用自己的样式 |
| [登录与事件](../../packages/freelog-runtime-core/src/bridge/eventOn.ts) | 登录状态、窗口监听和业务回调由宿主维护。框架自身清理不会自动撤销外部订阅 | 切账号、登录回跳、插件销毁后迟到回调、重复购买意图分别验收 |

可优先借鉴 qiankun 的**容器占用凭证、明确的终止操作和请求持有关系**，以及 MicroApp 把**子位置、可见性和消息方向**分别建模的思路。第三方权限、授权版本和旧回调是否允许提交，仍需由宿主定义。没有任何一个沙盒开关同时满足这些要求。

[下一篇 · 看原始观测与反例](03-browser-lab.md)
