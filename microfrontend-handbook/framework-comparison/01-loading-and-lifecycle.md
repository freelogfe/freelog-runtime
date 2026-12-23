# 01 同一应用从加载到退出

[对照目录](README.md) · [下一篇 · 隔离机制](02-isolation.md) · [实验记录](03-browser-lab.md)

把需求固定下来。宿主有一块阅读区域，用户打开 alpha，切换章节，关掉再开，随后发布新版本。只看最后出现的画面，两边都可能工作正常。下面依次改变一个条件，比较它们怎样抵达这个结果。

## 1. 首次打开时，调用栈在哪里分叉

| 经过的位置 | 本地 MicroApp | qiankun 3.1.0 |
| --- | --- | --- |
| 业务调用 | `renderApp` 创建并配置自定义元素 | `loadMicroApp` 返回句柄，路由应用也可用 `registerMicroApps` |
| 谁启动加载 | [元素连接](../../packages/micro-app2/src/micro_app_element.ts)检查 name、url 和已有实例 | [手动调用](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L401)选择加载代，或 single-spa 命中活动规则 |
| 入口解析 | [HTMLLoader](../../packages/micro-app2/src/source/loader/html.ts)取得文本，[资源提取](../../packages/micro-app2/src/source/index.ts)分出脚本与样式 | [loader](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/index.ts#L182)消费 Response 流，增量解析并写入当前容器 |
| 执行前条件 | [CreateApp](../../packages/micro-app2/src/create_app.ts)汇合资源分支，还要等沙盒就绪和挂载状态 | [loadApp](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L332)利用入口导出、DOM 写入状态和容器占用协调进度 |
| 子应用约定 | 普通入口可以自行启动。识别到 mount 和 unmount 时进入可复用钩子模式 | 必须找到 bootstrap、mount、unmount，支持可选 update |
| 主应用如何判断完成 | 结合元素事件、renderApp 结果与业务 ready | 结合句柄的各阶段 Promise 与业务 ready |
| 谁拥有可见节点 | 通常为宿主树中元素容器下的内容 | 本次传入的 HTMLElement，由占用器控制写入 |

**关键区别在于框架怎样定义“已完成”。** 上一轮 MicroApp 的 [lostscript](../microapp/04-browser-lab.md) 出现了 mounted 已触发但入口脚本没有成功执行。qiankun 的 [q-stream](03-browser-lab.md) 里脚本执行了，mount 也完成了，尾部节点仍没到。两者的业务验收都应补一个由阅读器自己确认的条件，例如“首章已提交，下一页按钮已可用”。

## 2. 关掉以后，第二次进来复用什么

| 操作 | MicroApp | qiankun |
| --- | --- | --- |
| 普通退出后复挂 | 同地址可复用 CreateApp。普通模式可重跑入口，UMD 可保留钩子闭包 | 同名同入口可选空闲代。重新生成去掉脚本的 HTML，复用入口和 bootstrap |
| 不想丢当前页面 | KeepAlive 隐藏与再显示保留原有内容和应用状态 | 此次分析的手动 unmount 会清空容器。空闲代缓存没有承诺保留同一批 UI 节点 |
| 旧实例在线，想再开一份 | 格式化后的应用名是查找核心。同名活动实例会遇到冲突，通常另分配渲染名 | 手动路径允许在不同元素建立多代。相同元素排队，样式仍要单独验证 |
| 新配置希望强制生效 | 普通卸载再改 iframe，本地实验仍沿用旧模式 | 新参数未必触发冷加载，配置没有参与代的身份比较 |
| 放弃加载结果 | 活动实例 `destroy: true`。已普通卸载后补销毁另有分支 | 句柄 unload 终止整代。按名 unloadMicroApp 影响同名手动各代 |
| 再次打开后 CSS 还是旧的 | 查 sourceCenter 的外链代码和解析信息 | 查复用代、共享响应池、原生 link 请求及最终资源 URL |

对应源码分别是 [MicroApp 的连接判断](../microapp/02-source-and-cache.md)和 [qiankun 的等待与占用](../qiankun-v3/06-qiankun/02-scheduling.md)。不要把 UMD、KeepAlive 与缓存加载结果划等号。可以同时出现“入口只执行一次，DOM 已经换了，某些计时器继续走”。

### 手算一组版本号

服务器每收到一次 HTML 请求就增加一次版号。JS 和 CSS 仍使用同一地址，全部返回 no-store。按首次挂载、普通卸载、复挂、活动中完整释放、再次打开的顺序记录。数值依次为 HTML 版号、JS 版号、CSS 静态上边距。

| 路径 | 首次 | 复挂 | 完整释放后重开 |
| --- | --- | --- | --- |
| MicroApp with / iframe 经典钩子 | 1 / 1 / 1px | 1 / 1 / 1px | 2 / 1 / 1px |
| MicroApp iframe ESM | 1 / 1 / 1px | 1 / 1 / 1px | 2 / 2 / 1px |
| qiankun 经典与无环 ESM | 1 / 1 / 1px | 1 / 1 / 1px | 2 / 2 / 2px |

[MicroApp 的 sourceCenter](../../packages/micro-app2/src/source/source_center.ts) 可跨应用销毁保留外链字节。iframe 内的原生模块由新执行文档加载，经典外链与 CSS 还有各自的引擎缓存。[qiankun 资源池](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/fetch-utils/makeFetchCacheable.ts) 在本次单持有者终态路径失效。默认原生 link 与开启样式隔离时的包装请求也有差别。这里的 no-store 控制浏览器 HTTP 缓存，无法强制应用层丢弃内存中的对象。

**能从底层解决到什么程度？** 同一版本的 HTML、入口、动态分块、CSS 和依赖应形成一致的不可变清单。缓存验证还要区分允许跨用户复用的公共代码与受授权约束的响应。重新创建沙盒解决了执行环境的部分问题，不能代替资源版本管理。

## 3. 地址栏属于谁

给插件调用 `history.pushState({ page: 2 }, '', '/chapter/2')`。把两层问题分开。第一层是插件的 history 写到了哪里，第二层是框架如何决定页面上的应用集合。

| 维度 | MicroApp | qiankun |
| --- | --- | --- |
| 写入 | [代理 history](../../packages/micro-app2/src/sandbox/router/history.ts)按模式计算子位置与宿主位置 | [导航补丁](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/single-spa/src/navigation/navigation-events.ts#L91)围绕真实 pushState、replaceState 协调重路由 |
| 地址栏 | search 可以编码子路径，state 保留地址但写历史，pure 主要维护内部位置，native 两类直接改变路径 | 子应用写真实历史即可影响宿主。字符串规则匹配路径，函数可以检查更复杂条件 |
| 前进后退 | 读取各模式的 URL 或 state，恢复子位置并分发相应事件 | single-spa 重新计算活动集，协调卸载与挂载。仍活动的应用自行处理内部导航 |
| 需要内部导航的插件 | [双端口实验](../microapp/03-instance-and-cleanup.md)里 state 增加历史长度，pure 没有增加 | 可在子应用使用内存路由并显式同步需要分享的状态，属于接入设计 |

qiankun 的 [q-route](03-browser-lab.md) 专门验证同一路由规则两次命中只挂一次。MicroApp 五种模式来自前一轮独立实验。没有在同一场景跑完两边的刷新、登录回跳和多级后退，因此这里不声称浏览器历史全面等价。

## 4. 数据更新、事件和回调能否直接替换

[MicroApp EventCenter](../../packages/micro-app2/src/interact/event_center.ts) 按名字和方向保存数据，异步合并同一轮写入并做浅比较。`setData` 与 `dispatch` 是相反方向。强制派发、自动读取最近值和回执有各自的规则。[qiankun](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L357) 以生命周期输入为主。props 可以携带对象和函数，手动句柄的 update 需要子应用提供相应实现。

| 业务语义 | 要求 | 直接替换时容易漏掉什么 |
| --- | --- | --- |
| 当前登录状态 | 新挂载者能拿到当前值，已有订阅者能感知变化 | update 本身没有自动补读和订阅语义 |
| 点击购买两次 | 两次意图可区分，每次都有完成或取消结果 | 合并状态可能只发生一次通知 |
| 购买过程中切账号 | 返回时确认发起实例、挂载次数、当前用户和授权仍有效 | 原闭包还活着，容器或用户却已变化 |
| 插件退出 | 解绑宿主订阅，让已发出去的能力失效 | 清除框架内部监听不会移除宿主业务表里的函数 |

## 5. 如何给线上故障留下证据

一次故障至少记录四条有时间顺序的事实。先记应用名、资产版本、实例标识和容器引用，再记入口真正求值的时间，随后记 UI 挂载与清理，最后记每个异步结果投递时的身份判断。日志不应包含令牌和付费正文。

以前一轮的 [MicroApp 迟到脚本](../microapp/04-browser-lab.md)为例，旧请求保留了第一次执行的引用，返回时却按同名找到新容器。qiankun 的取消和占用能覆盖部分框架加载，但不能推断任意业务 Promise 都被阻止。[本轮实验](03-browser-lab.md)在两边都记录到了卸载后才执行的 then。**提交结果前再核对当前挂载身份**，是两个路径都需要的约束。

[下一篇 · 把同一行代码逐层拆开](02-isolation.md)
