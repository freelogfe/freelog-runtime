# 10 iframe 沙盒的三个窗口引用与两套事件记录

[MicroApp 目录](README.md) · [上一篇 · with 绑定](09-with-bindings.md) · [浏览器记录](../framework-comparison/05-js-lab.md)

先猜三个结果。宿主数组在 iframe 内做 instanceof 能通过吗？两个 iframe 使用同一个 SDK 构造器会互相影响吗？一个声明为 once 的回调，在应用关掉重开后还能执行吗？本地这三个实验的答案都是“能”。原因各不相同。

## 1. 先确认浏览器在哪里执行原文

[IframeSandbox](../../packages/micro-app2/src/sandbox/iframe/index.ts#L94) 建立隐藏 iframe，拿到 contentWindow，等待执行文档准备好，再装配窗口、文档和事件补丁。把宿主窗口记为 H，执行窗口记为 F，包装 F 的代理记为 P。可见节点仍主要由宿主文档承载，详见[沙盒总图](01-sandbox.md)。

| 实验语句 | iframe 外部经典脚本 | iframe 原生外部 ESM |
| --- | --- | --- |
| 代码交给谁 | [经典包装](../../packages/micro-app2/src/source/scripts.ts#L682)显式传 window、self、global、location，this 指定为 P | [外链模块分支](../../packages/micro-app2/src/source/scripts.ts#L621)设置真实 script.src，浏览器解析依赖 |
| `window` | 形参 P | 执行窗口的全局绑定 F |
| `globalThis` | 沿执行环境取到 F | F |
| `window === globalThis` | false | true |
| 顶层 this | 本次等于 P | undefined |
| 普通函数没有接收者时 | 是否严格还受包装方式影响 | 模块代码天然严格 |

[iframe/window.ts](../../packages/micro-app2/src/sandbox/iframe/window.ts#L154) 的 get 对 location、别名、自建属性及配置项分支处理。经典脚本写 `window.x` 时可触发 P 的 set，通常把值放进 F。原生模块里相同拼写可能直接落到 F。已经安装在 F 自身、原型或文档上的补丁仍然可以生效。

### 为什么第二个脚本能读值，第一次调用的 this 却不同

重复[上一篇](09-with-bindings.md)的严格函数测试。`window.probe50()` 取 P 作接收者。`probe50()` 在 F 的全局环境找到了同一函数，普通全局标识符调用不会像 with 环境那样提供对象接收者。严格函数内部 this 为 undefined。`const f = window.probe50` 再调用 f，结果也为 undefined。

同样，把 `window.Date` 临时改为 Date 的本地子类，第一份脚本内的裸 Date 就已等于新值。iframe 经典包装没有把 Date 列为形参。上一课默认 with 模式的第一份脚本仍保留进入函数时的 Date。两者都能在第二份脚本看见新值。

## 2. 跨 Realm 的 instanceof 有方向

这里的 Realm 是一套全局环境和内置对象。独立窗口通常各有自己的 Array 和 Array.prototype。拿同一份数据做四项测试，不能用一条 instanceof 推断所有权。

| 检查 | 默认 with | iframe 经典 |
| --- | --- | --- |
| 子应用 Array 等于宿主 Array | true | false |
| 子应用判断宿主数组 `instanceof Array` | true | true |
| 宿主判断子应用数组 `instanceof Array` | true | false |
| 子应用调用 `Array.isArray(宿主数组)` | true | true |

第二行是框架刻意做的兼容。[iframe 窗口补丁](../../packages/micro-app2/src/sandbox/iframe/window.ts#L94) 对符合条件的执行窗口构造器定义 `Symbol.hasInstance`，先尝试宿主同名构造器，再通过[本地原型链检查](../../packages/micro-app2/src/libs/utils.ts#L736)。宿主的 Array 没有得到对称补丁，反向检查可以失败。语言规则见 [instanceof、Symbol.hasInstance 与不同 Realm](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/instanceof)。

数据接口如果只要求数组，直接检查 Array.isArray。若 SDK 依赖某个类的品牌、静态字段或私有状态，则需要确认是哪个构造器创建对象。仅让 instanceof 通过不会把对象转换成另一个 Realm 创建的实例。

## 3. 真实片段实验　为什么 A 调到了 B 的 store

[播客主题的路由代码](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/main.js#L23-L41)给 VueRouter.prototype 写入 push 和 myPush。myPush 是箭头函数，内部引用模块里的 router、store。创建两个窗口只能确保各自拥有一套内置对象，应用拿到哪个 VueRouter 仍由依赖交付方式决定。

```mermaid
flowchart LR
  A["A 的 router"] --> P["共用 VueRouter.prototype"]
  B["B 的 router"] --> P
  P --> M["后一次写入的 myPush"]
  M --> S["B 的 router 与 store"]
```

实验按固定提交提取这段原型修改代码，用最小 Router 和带 commit 记录的 store 代替完整框架。按 A 启动 → A 调一次 → B 启动 → A 再调 → B 退出 → A 第三次调用的顺序执行。三个地址都不同。

| 唯一改变的条件 | 第一次提交 | 第二次提交 | B 退出后第三次提交 |
| --- | --- | --- | --- |
| 两个实例各自创建 Router 类 | A | A | A |
| 宿主向两边交出同一个 Router 类 | A | B | B |

with 和 iframe 都得到上表。B 在共享原型上留下指向其词法环境的函数，A 再次从原型取方法时就会进入 B。B 的卸载样本没有恢复原型，A 仍持有访问这份原型的路径。**这是条件复现。** 没有证明线上播客打包时实际共享 VueRouter。诊断真实故障应先比较两个构造器与原型是否严格相等，再确认方法在第几次挂载被替换。

治理上可以把带实例状态的操作放在路由实例或独立适配对象内。共享依赖尽可能只共享无实例状态的部分。即使业务在退出时写回旧方法，也要处理 A、B 按不同次序退出，否则可能覆盖尚在使用者的版本。

## 4. 监听为何有时删不掉，有时又回来

以三个不同的普通自定义事件为例，只在入口第一次 mount 登记。每个事件用一个全新的函数。第一次派发后，再派发一次，然后普通卸载、复挂、从活动状态完整销毁。每个阶段均由宿主向真实窗口派发相同的三种事件。

| 普通注册 / capture 注册 / once 注册 | 首次派发 | 第二次 | 普通卸载后 | 复挂后 | 完整销毁后 |
| --- | --- | --- | --- | --- | --- |
| with，依赖框架清理 | 三者 | 普通、capture | capture | 三者 | capture |
| iframe，依赖框架清理 | 三者 | 普通、capture | capture | 三者 | 无 |
| 两条路径，业务用原函数和匹配选项显式移除 | 三者 | 普通、capture | 无 | 无 | 无 |

最后一行刻意不在复挂时重新登记，用来验证旧记录已经消失。正常业务仍可每次 mount 注册、每次 unmount 释放。

1. **目标选在哪里。** [with 的 getEventTarget](../../packages/micro-app2/src/sandbox/with/window.ts#L233) 与 [iframe 的 getEventTarget](../../packages/micro-app2/src/sandbox/iframe/window.ts#L224) 把本次普通事件交给宿主窗口。popstate、hashchange 等在[专属列表](../../packages/micro-app2/src/constants.ts#L104)中，with 有容器时可走应用根，iframe 走执行窗口。不能用普通自定义事件的数字断言播客的 popstate 一定泄漏。
2. **谁知道它已经触发。** [with 登记](../../packages/micro-app2/src/sandbox/with/window.ts#L249)和 [iframe 登记](../../packages/micro-app2/src/sandbox/iframe/window.ts#L233)用 type 对应的 Set 保存函数，选项保存在函数属性上。原生 once 触发后浏览器会移除监听，框架集合仍可能留着它。
3. **为什么 capture 留着。** [with release](../../packages/micro-app2/src/sandbox/with/window.ts#L347) 和 [iframe release](../../packages/micro-app2/src/sandbox/iframe/window.ts#L302) 的批量移除没有带上原 capture。按 [DOM 监听移除规则](https://dom.spec.whatwg.org/#dom-eventtarget-removeeventlistener)，事件类型、回调身份和 capture 必须匹配。只传前两项默认按 false 移除。
4. **为什么 once 又执行。** 两套 UMD 记录与恢复逻辑会把仍在快照中的函数重新注册，产生一次新的原生 once。iframe 完整销毁组观察不到 capture 再次响应，这一结果不能证明所有外部闭包已经释放。

可考虑的引擎改法是按目标、类型、回调和 capture 记录独立条目，跟踪 once 消费和 signal 取消，只恢复仍有效的登记。必须补测同一函数同时用于多个类型、相反 capture、重复挂卸以及回调内部主动注销。这里仅给出设计与验收条件。

## 5. 原生模块交给谁管理

[isTypeModule](../../packages/micro-app2/src/source/scripts.ts#L43) 结合标签类型、是否开沙盒和 iframe 选项决定后续路径。进入原生外部模块后，浏览器负责该执行文档里的模块记录与依赖求值。实验用两条静态依赖和动态 import 指向同一份 store，首次从 0 开始，UMD 复挂从 1 开始，完整销毁再建后回到 0。循环 import 只要把读取推迟到初始化后就能返回 ABA，提前读取未初始化绑定则抛 ReferenceError。

所以“使用 iframe”仍要继续问三件事。当前是否真走原生模块，执行窗口有没有被复用，依赖对象又是谁交出的。三者分别决定加载、状态延续和引用共享。

[返回 MicroApp](README.md) · [横向对照与真实主题片段](../framework-comparison/04-js-semantics.md)
