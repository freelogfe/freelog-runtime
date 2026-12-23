# MicroApp 原理、两套沙盒与源码实验

[手册首页](../README.md) · [qiankun 3 原理课](../qiankun-v3/README.md) · [最后的三路对照](../framework-comparison/12-sandbox-principles.md)

小说阅读器在第 7 章，音乐播到第 42 秒，宿主书架滚动位置是 90。三个作者都写了 `window.progress55`。作为运行时开发者，你要让三份代码在同一页运行，彼此不抢进度。现在再把其中一份脚本的 `window.` 去掉，结果还会一样吗？

**先解决这道题，再打开框架。** 你将自己搭出两套最小模型，再带着预测读本地 `packages/micro-app2`，最后把相同脚本交给 qiankun 3 验证。

[浏览器基础](../foundations/deep/sandbox-execution.md) · [从零开始 · 两个插件共用一页，怎样各自记住进度 →](00-principles.md) · [Vite 对照实验](../framework-comparison/12-vite-lab.md)

配套的 `microapp-principles.html` 可以离线打开。第 1、2 页运行精简模型，第 3、4 页回放框架观测。实验包独立提供，手头只有仓库也可以直接运行下文的原生示例。

## 第一遍　先只用浏览器

| 顺序 | 你亲手做的事 | 读完要能独立解释 |
| --- | --- | --- |
| 1 | [让两个脚本互相覆盖，再试恢复旧值、传入独立 window](00-principles.md) | 为什么 DOM 容器分开，脚本仍能写到同一处 |
| 2 | [用普通对象、with、函数参数与 Proxy 造第一套沙盒](09-with-bindings.md) | 为什么改成成员赋值能改变下一次裸读？为什么有的写入退出时没被登记？ |
| 3 | [用两个同源 iframe 造第二套，把阅读器按钮搬回宿主](10-iframe-realm.md) | 为什么函数仍读子窗口，点击却冒泡到父页面？另一个 Realm 能隔开哪些对象？ |

两个模型都能实现“阅读器 7、播放器 42、宿主 90”。关键是看它们**怎么做到，以及只改哪个条件就会失效**。

```text
with  路线    沿用宿主的执行环境 → 在源码外围增加名字查找层 → 通过代理读写窗口
iframe 路线   另建子窗口的执行环境 → 在子文档里创建函数 → 把页面操作接回宿主
                         ↓
共同问题      节点属于谁？谁能查到它？谁持有回调？插件关闭后谁来释放？
```

## 第二遍　看本地 MicroApp 怎样把模型做成框架

1. [两套沙盒如何接回一个 HTML 入口](01-sandbox.md)。从最终要显示的一行文字倒推，找出执行窗口、语法、包装和插入位置。
2. [同一份程序，为什么下载一次却能执行多次](02-source-and-cache.md)。把原文、编译结果、闭包和组件实例分开，再追到缓存与预渲染。
3. [关闭了阅读器，为什么旧回调还能翻页](03-instance-and-cleanup.md)。先用独立的订阅模型复现，再比较普通应用、UMD、保活与完整销毁。

### 专项深入

| 问题 | 先复现 | 再看底层 |
| --- | --- | --- |
| 右侧的菜单为什么插到了左侧 | [11 节点创建、查询与插入](11-dom-ownership.md) | [12 选择器、动态 CSS 和卸载](12-css-lifecycle.md) |
| 同一按键为何触发两次 | [13 监听的目标与身份](13-event-listeners.md) | [14 观察器、定时器和迟到的回调](14-async-effects.md) |
| 同名插件重建，旧操作为什么仍能继续 | [15 异步上下文与事件队列](15-async-context.md) | [16 资源归属、签约与前端库](16-resource-ownership.md) |
| 插件切页后，为什么要多按一次后退 | [先手写两种历史适配器](../foundations/deep/microfrontend-routing.md) | [17 路由模式、恢复和局部返回](17-routing.md) · [与 qiankun 对照](../framework-comparison/14-routing.md) |
| 旧插件坚持用 createWebHistory，怎么接管后退 | [虚拟历史实现](../foundations/deep/virtual-history.md) · [导航守卫](../foundations/deep/router-guards.md) | [18 经典脚本与 iframe 原生模块](18-virtual-history.md) · [对照实验](../framework-comparison/17-virtual-history-lab.md) |
| 插件的异步分块为何读到了宿主窗口 | [模块图与全局环境](../foundations/deep/native-esm.md) | [19 原生 ESM 的三条路径](19-native-esm.md) · [方案对照](../framework-comparison/18-native-esm.md) |
| iframe 里的插件为何刷新了主题 | [浏览器原生导航](../foundations/deep/native-navigation.md) | [20 链接与表单的真实归属](20-native-navigation.md) · [方案对照](../framework-comparison/20-native-navigation.md) |
| 地址和画面都对，为什么框架记录还在上一页 | [原子提交](../foundations/deep/precommit.md) | [21 守卫、重入与中断](21-precommit.md) · [提交机制对照](../framework-comparison/22-precommit.md) |

## 第三遍　把同一份业务代码交给 qiankun 3

先在纸上写下预测，再打开对照。以下每行只改一个主要条件。

| 条件 | 要回答的问题 |
| --- | --- |
| 把 `progress55 = 7` 换成 `var progress55 = 7` | with 放在函数外和放在函数内有什么区别？ |
| 把属性换成模块里的 `let progress` | 为什么一个靠子文档，一个靠模块图？ |
| 把根元素查询换成 `document.querySelector('.spot')` | 为什么变量都读对了，关 A 还是会移除 B 的进度标签？ |
| 把关闭前读数换成关闭后旧闭包再读 | 为什么会分别读到原值、宿主值、空值或抛出异常？ |

**[读完整原理对比](../framework-comparison/12-sandbox-principles.md) · [复核双插件实验与原始数据格式](../framework-comparison/13-sandbox-lab.md)**

## 全书主课与故障检索

上面的学习顺序按原理安排。文件编号为原有检索编号。纯数字 `13.md` 至 `18.md` 是全书主课，带英文或中文标题的文件是独立专题。主课用现成的阅读器实验训练从现象定位到实现。

| 主课 | 带着问题进源码 |
| --- | --- |
| [13 启动](13.md) → [14 资源](14.md) | 自定义元素如何交给 CreateApp？HTML、CSS 和 JS 在哪一步汇合？ |
| [15 执行](15.md) → [16 DOM](16.md) | 谁执行脚本，谁拥有可见节点？ |
| [17 历史记录](17.md) → [18 消息与清理](18.md) | 退出后谁仍能收到消息、改变页面？ |

### 已经有故障时

| 要查什么 | 对应材料 |
| --- | --- |
| 基础沙盒与加载差异 | [17 组原始对照](01-sandbox.validation.md) · [04 双浏览器复核](04-browser-lab.md) |
| 真实应用的构建和回归 | [05 从 Vite、Vue 产物到引擎](05-设计与实现对照.md) · [06 引擎测试矩阵](06-引擎实验矩阵.md) |
| 上游与 Freelog 的区别 | [07 版本基线](07-版本基线.md) · [08 本地维护与发布](08-维护与发布.md) |

## 读源码时，随手画出五个对象

```mermaid
flowchart LR
  E["页面里的 micro-app 元素"] -->|"按 name 查找"| A["CreateApp 实例"]
  A -->|"container"| E
  A --> S["沙盒和副作用记录"]
  A -->|"资源地址集合"| R["sourceCenter 中的脚本和样式"]
  S -->|"按应用名和方向"| M["EventCenter 数据与监听"]
  R -->|"脚本延后返回"| J["仍持有旧实例的回调"]
  J -->|"执行时按名称找容器"| A
```

这个图表示一次可能的查找过程。重新挂载以后，图中同名的 CreateApp 可以已经换成另一份对象。KeepAlive 和预渲染时，container 也可能临时指向一个脱离页面的 div。

| 谁保留引用 | 主键或实际持有物 | 可以比谁活得更久 |
| --- | --- | --- |
| 自定义元素 | 宿主创建的那一个节点 | 隐藏后宿主仍可握着旧元素 |
| `appInstanceMap` | 格式化后的应用名 → CreateApp | 普通卸载后仍可保留应用，之后再接受新容器 |
| `sourceCenter` | 资源地址 → 代码、按应用名划分的解析信息 | 移除一个应用后，外部脚本和样式仍可留在当前宿主页 |
| `EventCenter` | 应用名与消息方向 → 数据、监听集合 | 清空监听后，最新数据仍可能保留 |
| 浏览器与宿主 | 计时器、Promise、原生监听、宿主闭包 | DOM 消失以后，已交出的回调仍可能执行 |

## 维护时的阅读路线

- 接到故障后，先用本专题的对照场景复现，再去[源码索引](../reference/13-术语与源码索引.md)查文件。把版本、实例名、资源 URL、当前容器和最后一次异步返回都记下来。
- 回到 Freelog 时，读[主题与插件装配](../freelog/19.md)。这里有意移除了业务框架和授权依赖，便于单独判断引擎责任。

[回到第一课](00-principles.md) · [对照 qiankun 3](../framework-comparison/12-sandbox-principles.md) · [延伸 · JavaScript 隔离与生命周期](../research/microfrontend/05-javascript-sandbox/README.md)
