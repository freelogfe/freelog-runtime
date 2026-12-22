# MicroApp 源码、实验与维护

[手册首页](../README.md) · [微前端基础与隔离](../research/microfrontend/README.md) · [两套框架对照](../framework-comparison/README.md)

这里集中维护本地 `packages/micro-app2` 的分析。**13 至 18 是全书课号，01 至 10 是本目录专题号。** 初学先走六课，已有基础可直接查专题。

**专读 JavaScript 沙盒**　从 [01 两套沙盒全貌](01-sandbox.md) 进入 [09 with 名称查找](09-with-bindings.md) 与 [10 iframe 对象和事件](10-iframe-realm.md)，最后用[两个主题片段](../framework-comparison/04-js-semantics.md)检验推导。

| 主课 | 带着问题进源码 |
| --- | --- |
| [13 启动](13.md) → [14 资源](14.md) | 自定义元素如何交给 CreateApp？HTML、CSS 和 JS 在哪一步汇合？ |
| [15 执行](15.md) → [16 DOM](16.md) | 谁执行脚本，谁拥有可见节点？ |
| [17 历史记录](17.md) → [18 消息与清理](18.md) | 退出后谁仍能收到消息、改变页面？ |

## 沿一次应用换版追踪对象

**假如刚刚销毁的插件，仍能把一条消息发给刚打开的同名插件，应该先查哪个文件？**

先把子应用命名为 alpha。它有一个入口、一份样式、一个显示版本号的节点和一个稍后才加载的脚本。第一次打开页面，脚本请求发出。用户关闭插件，很快又打开同名插件。现在才交付上一份脚本。沿着这个过程，看清框架怎样识别应用、选择执行环境、查找 DOM、路由消息和释放资源。

## 从哪篇开始

| 编号 | 阅读目标 | 读完后能解释的现象 |
| --- | --- | --- |
| 01 | [两套 JS 沙盒的源码](01-sandbox.md) · [17 组对照](01-sandbox.validation.md) | 页面看得见的 DOM 和执行 JavaScript 的窗口可以分开 |
| 02 | [从入口加载到第二次执行](02-source-and-cache.md) | 为什么 HTML 已是第二版，JS 和 CSS 还是第一版？为什么旧脚本会找到新页面？ |
| 03 | [路由、通信、状态保留与退出](03-instance-and-cleanup.md) | 为什么卸载返回了 true，计时器仍在走？为什么收到的消息比发送次数少？ |
| 04 | [双浏览器实验与复核](04-browser-lab.md) | 用 25 组场景分别验证 with 与 iframe，逐步排除缓存、时序和应用名复用 |
| 05 | [设计与实现对照](05-设计与实现对照.md) | 从 Vite、Vue 产物追到具体的引擎分支 |
| 06 | [引擎实验矩阵](06-引擎实验矩阵.md) | 按改动选择双实例、导航、隐藏与销毁的回归范围 |
| 07 | [版本基线](07-版本基线.md) | 区分上游文档、发布包和本地分支 |
| 08 | [维护与发布](08-维护与发布.md) | 追踪 Freelog 路径改造与构建产物 |
| 09 | [逐行执行 with 沙盒](09-with-bindings.md) | 解释同名裸变量、窗口属性、函数 this 和闭包为何走不同路径 |
| 10 | [iframe、对象身份与事件恢复](10-iframe-realm.md) | 复现原型共享、跨窗口 instanceof、capture 残留和 once 恢复 |

第 48 轮核对 [MicroApp v1.0.0-rc.8](https://github.com/jd-opensource/micro-app/tree/v1.0.0-rc.8) 和本地 `packages/micro-app2`。浏览器运行本地构建。上游差异及构建与源码的核对方式见[第 47 轮记录](01-sandbox.validation.md)。以下结论仅覆盖所读版本和相应测试条件。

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

[延伸 · JavaScript 隔离与生命周期](../research/microfrontend/05-javascript-sandbox/README.md) · [开始 · 两套沙盒](01-sandbox.md)
