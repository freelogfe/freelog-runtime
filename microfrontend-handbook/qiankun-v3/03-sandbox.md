# 03 经典脚本、全局代理与副作用

[目录](README.md) · [上一篇 · 加载](02-loader.md) · [下一篇 · ESM](04-esm.md)

**源码深读**　[分开运行 Compartment 与 StandardSandbox，追踪 Membrane 的六种陷阱](07-compartment-membrane.md)。

先让宿主执行 `window.settings = { theme: 'blue' }`。子应用依次执行四句。请分别指出写入对象、执行环境和谁有能力撤销。

```js
window.readerName = 'alpha'
window.settings.theme = 'orange'
window.addEventListener('chapter', render)
window.setInterval(refresh, 1000)
```

第一句主要由代理处理。第二句拿到对象后，写入的是对象自己的属性。第三、四句会调用函数并把工作交给浏览器。即使把代理丢弃，浏览器仍可能持有回调。沙盒需要同时解决标识符解析、属性读写、原生 API 接收者、资源登记与退出。

## 1. 从 createSandbox 拆到四层

| 层 | 对象 | 负责的边界 |
| --- | --- | --- |
| 生命周期控制器 | [createSandbox](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L253) | 选择有无容器的预设，组织插件安装、回滚、恢复、终止 |
| 浏览器全局语义 | [StandardSandbox](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/StandardSandbox.ts#L40) | 定义 window、self、globalThis、document 等保留名称和 active、inactive |
| 代码求值 | [Compartment](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L301) | 对经典脚本做转换、建立执行包装，按需构造单独的模块引擎 |
| 属性访问 | [Membrane](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L157) | 使用可撤销 Proxy，处理读写、枚举、描述符和函数绑定 |

这里使用宿主的 JS 执行环境。创建一个全局代理不会另造一套 Array、Object、Promise 或原型。实验里子应用传来的 Array 与宿主构造器相等。`createSandbox` 单独使用且无容器时可以只选择 JS 补丁。`loadApp` 正常路径传入真实容器，才有下篇之外的 [DOM 行为](05-dom-css.md)。

## 2. 代理如何进入经典脚本的名称查找

[外部脚本转换](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/script.ts#L179) 取回源码，调用转换函数，将包装后的外部代码放入 Blob，再把 URL 交给 script 元素。内联分支直接改 textContent。Blob URL 解决浏览器从哪里拿到改写代码，变量能看见谁取决于包装层。

下面是省略转换钩子、常用变量和调试映射的教学模型。这里的 with 在框架生成的非严格经典脚本中使用，不能直接粘到 ES 模块里执行。

```js
// 教学模型
function run(view) {
  if (!view) return
  (function () {
    with (this) {
      const { window, self, globalThis } = this
      // 插入子应用代码
    }
  }).call(view)
}
```

[prepareClassicScript](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L318) 在进入包装前读取本实例的全局视图。已销毁而找不到接收者时直接返回，避免非严格函数把空接收者替换成真正的 window。还活着时有三层判断。

1. 函数的 this 由 call 传入。`var` 留在包装函数作用域，另一个脚本不会自然拿到同一个顶层局部变量。
2. with 增加对象环境。查裸标识符会涉及 `has` 和 `Symbol.unscopables`。代理检查本地与宿主是否有这个名字。没有命中时还会向外查找。不能把所有未声明赋值都当成 `window.x = …`。
3. 框架对部分保留名生成局部解构。原文开头的 `'use strict'` 已嵌在包装块内，不再处于该函数的指令序言位置。源码自带的内部严格函数另算。

顶层宿主下，window、self、globalThis 以及 top、parent 的常见读取回到代理。宿主本身位于 iframe 时，top 和 parent 有不同处理。标准全局还保留了宿主 eval 绑定。这些行为是兼容性决策，不能给第三方代码提供独立安全域。

## 3. 对照一张属性读写表

| 表达式 | 代理实际要做的事 | 可观察后果 |
| --- | --- | --- |
| `window.readerName = 'alpha'` | 常规新属性写入本地目标，记录 modifications、latestSetProp，通知订阅者 | 本次宿主的同名新属性仍为空 |
| `window.settings.theme = 'orange'` | get 从宿主取回原对象，之后的 theme 赋值不再经过 window 的 set | 宿主对象改变，卸载不会自动还原 |
| `window.fetch(...)` | 处理原生函数的合法接收者，部分 API 绑定到原生窗口 | 拿到可调用函数，不代表请求归沙盒回收 |
| `Object.keys(window)` | 合并两侧键，过滤内部键，继续核对描述符 | 枚举出来不代表属性属于子应用 |
| `Object.defineProperty(...)` | 根据先前描述符的来源选择定义目标，部分路径可落到宿主 | 不能只审 set |
| `window.System` 等兼容变量 | [兼容名单](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L28)允许特定读写走宿主，开发构建另有条目 | 生产和开发要分开验证 |

[描述符处理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L269)值得逐步调试。若代理声称一个属性不可配置，代理目标也必须满足相应约束。实现按需把宿主的不可配置属性物化到目标，记录 getter 和描述符来源。读到函数还要考虑冻结属性、原生函数和已绑定函数，随意返回新的 bind 结果会破坏引用一致性。

## 4. 副作用是谁登记的

看[补丁列表](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/index.ts#L13)，把安装时刻画在业务调用之前。

| 入口 | 什么时候装 | 释放函数能做什么 |
| --- | --- | --- |
| dynamicAppend | 沙盒 bootstrap 和 mount | 管理特定插入点，重挂时重接部分动态样式 |
| [interval](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/interval.ts) | mount | 记录通过该包装函数创建的 interval ID，退出清理 |
| [windowListener](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts) | mount | 登记代理 window 上的监听、capture 及 once 包装，退出按记录移除 |
| [historyListener](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/historyListener.ts) | mount | 处理已有 `window.g_history.listen` 的订阅和恢复 |

`inactive()` 锁定常规 set 路径，锁定时 set 可以返回成功但不落笔。它没有取消已经进入队列的 Promise，也没有冻结拿到的嵌套对象。普通 unmount 先释放挂载阶段，再释放启动阶段，保留需要恢复的工作。[dispose](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L403) 等待正在进行的操作，丢弃恢复记录，终止插件与执行环境。已经被原生监听持有的函数仍可能活着。

## 5. 用四个监听还原一次漏清

```js
// 在业务 mount 中，每个序号对应一个新函数
for (let i = 1; i <= 4; i++) {
  window.addEventListener('sample49', () => report(i))
}
```

[浏览器记录](../framework-comparison/03-browser-lab.md)显示，挂载期按 1、2、3、4 收到。卸载后再发同一事件，仍收到 2、4。单独一个事件只放一个监听，退出后已经收不到。跟进 [free](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L96) 和 [removeCacheListener](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L32) 可以手算出这个结果。

| forEach 即将访问的索引 | 访问前 | 本轮操作 |
| --- | --- | --- |
| 0 | 1、2、3、4 | 调用代理 remove，splice 删除 1，2 移到索引 0 |
| 1 | 2、3、4 | 此时读到 3，删除后剩 2、4 |
| 2、3 | 2、4 | 两个位置都已不存在，跳过 |

随后清空 Map 也无法补上两次原生 remove。可测试的修正方向是遍历副本，或用已登记的实际 listener 与原生 remove 逐项拆除。改动前需复测 once、capture、重复注册、手动提前删除、同类型多实例，以及连续两次挂卸。本轮只记录证据，没有改框架。

还有一个不同的问题。ESM 里只有一个监听，若用裸 `addEventListener` 注册，卸载后也可能触发。这个结果无法由上述数组遍历解释。接下来查[模块求值时究竟保存了哪个函数](04-esm.md)。
