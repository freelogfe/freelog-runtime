# 07 从 Compartment 到 Membrane，逐步执行经典脚本

[qiankun 目录](README.md) · [前置 · 沙盒全貌](03-sandbox.md) · [下一篇 · ESM 全局绑定](08-module-bindings.md)

从一个可以验证的问题出发。`window.counter50 = 1` 运行之后，框架为什么知道最后写入的是 counter50，却不知道 `window.config.page++` 更新了哪个页码？要回答它，先分开**谁包代码、谁持有属性、谁让浏览器真正执行**。

## 1. 四个对象，两个入口

```mermaid
flowchart TD
  Host["loadApp 或独立使用者"] --> C["createSandbox 控制器"]
  C --> S["StandardSandbox 定义窗口别名"]
  S -->|继承| K["Compartment 转换经典脚本，按需建模块引擎"]
  K -->|持有| M["Membrane 管理可撤销的全局视图"]
  M --> P["代理 P"]
  P --> T["每个实例自己的目标 T"]
  P --> H["外部窗口 H，按条件回退"]
  K --> F["transformClassicScript 返回字符串"]
  K --> E["evaluateScript 调度一个 script"]
```

- [Compartment 构造器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L82)保存源码转换函数，创建 Membrane，在真实窗口登记本实例的经典脚本接收者，并准备模块引擎参数。模块引擎到首次需要时才创建。这个类名对应项目自身实现，没有新建浏览器 Realm。
- [StandardSandbox](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/StandardSandbox.ts#L40) 继承 Compartment。它过滤保留名，定义 window、self、globalThis、top、parent、eval、hasOwnProperty 和 document 等行为。普通 Compartment 只做基础工作。
- [Membrane](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L141) 调用 `Proxy.revocable(T, handler)` 得到代理 P 和撤销函数。H 默认为宿主 window，可以由 incubatorContext 指定。这里的 target 是由 globals 创建的本地对象。
- [控制器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L322) 把上述实例和动态 DOM、监听器、计时器、恢复工作组合起来。直接 new StandardSandbox 可以测试 JS 行为，但还没走完 loadMicroApp 的安装流程。

### 两个同名为“执行脚本”的操作其实返回什么

| 调用 | 会直接执行原文吗 | 输出和收尾 |
| --- | --- | --- |
| [transformClassicScript](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L301) | 否 | 同步返回包装后的代码文本。HTML 加载器可继续使用原来的 script 节点 |
| [evaluateScript](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L180) | 会请求浏览器执行 | 自建 script、标记原生直通、设置 Blob URL。以 load、error 或取消收尾，移除节点并撤销该 URL，返回 Promise<void> |

常规装载还要看 [loader](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/index.ts#L219) 与 [script 转换器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/script.ts#L209)。外链会取源码再填 Blob URL，内联可改 textContent。调试器若只在 evaluateScript 下断点，普通装载很可能完全不停。script 的 load 信号也不能充当业务初始化成功的证明。

## 2. 做一个只含 JS 的最小实验

```js
// 从本地 packages/sandbox/src/index.ts 单独打包后导入
const log = []
const globals = { note50: row => log.push(row) }
const base = new Compartment({ name: 'base', globals })
const app = new StandardSandbox('reader', globals)
const source = 'note50([this === window, self === window, this === globalThis]); 123'
const code = app.transformClassicScript(source)
const result1 = await base.evaluateScript(source)
const result2 = await app.evaluateScript(source)
```

[实验 q-core](../framework-comparison/05-js-lab.md) 在独立顶层页面得到这些值。

| 操作 | this 等于 window | self 等于 window | this 等于 globalThis |
| --- | --- | --- | --- |
| 仅转换 | 未执行 | 未执行 | 未执行 |
| 基础 Compartment 求值 | false | true | false |
| StandardSandbox 求值 | true | true | true |

两个 result 都是 undefined。脚本末尾的 123 没有成为 API 的返回值。基础类的 this 已指向 P，但 window 等浏览器名尚未建立标准自引用，读取可以回落到 H。子类才把常用别名接回 P。例子结束后应调用两者的 dispose。

再看 [prepareClassicScript](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L318)。先按顺序运行 transforms，再组织保留名称、源码和调试标记。以下结构省略宿主接收者索引和错误处理。

```js
// 生成代码的结构示意
(function (view) {
  if (!view) return
  (function () {
    with (this) {
      const { window, self, globalThis, Date } = this
      // 放入转换后的原始脚本
    }
  }).call(view)
})(receiver)
```

查名时先查当前块的词法绑定，再查 with 环境。此处 with 的对象就是 P。遇到不在解构列表中的 `shelf50`，有机会先走 P.has。遇到 `window.shelf50`，先取局部绑定 window 的值 P，再走 P.get。两种语法可以得到同一数值，但途中触发的代理操作不同。

## 3. 用一笔读写追踪六种陷阱

实验预设 H.shelf50 为 host。T 里没有同名属性，默认配置，普通可写属性，无特殊名单。

1. **裸赋值。** `shelf50 = 'bare'` 进入 [has](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L264)。T 没有但 H 有，with 对象环境命中。还要查 `Symbol.unscopables` 判断这个名字是否可见。实验名没有被排除。
2. **写入。** [set](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L157) 发现 H 已有可配置的可写属性，在 T 建立自有数据属性，保留相应枚举和配置语义。记入 modifications、更新 latestSetProp、通知订阅者。H 保持 host。
3. **再次读取。** [get](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L214) 优先处理显式全局、内部键、白名单、需要原接收者的 getter 等。普通属性优先去 T，缺失再看 H。此时裸读和成员读都得到 bare。
4. **查描述符。** [getOwnPropertyDescriptor](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L269) 记录属性来自 T 还是 H。若要向调用者报告不可配置属性，按需把对应描述符落实到 T，满足 [Proxy 描述符约束](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy/Proxy/getOwnPropertyDescriptor)。
5. **重新定义。** [defineProperty](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L308) 根据来源决定写入目标。某些来自外部窗口的描述符会回到外部窗口定义。诊断库的属性补丁时，要从它此前的描述符读取开始追。
6. **删除。** [deleteProperty](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L335) 处理自己的属性、修改记录与订阅通知。删除 T 上普通遮蔽属性后，后续读取可能再次看到 H 的旧值。枚举另由 ownKeys 合并两侧的键。

这六步解释的是普通属性的主路径和相邻分支。不能假设每次 set 都会落到 T。`System` 和 `__cjsWrapper` 有专门的兼容分支，开发构建还有额外条目。`has` 也不会认领所有未知名字。

### 最容易漏掉的边界是第二个点号

```js
window.config.page++
```

若 get 返回 H.config 的原引用，后续读取 page、加一、写入 page 都发生在那个对象上。Membrane 没有递归代理这个对象，latestSetProp 也无法指示哪一页变了。引入一个新的代理窗口不会自动把构造器、原型、Map 或闭包里的引用复制一份。[播客主题案例](../framework-comparison/04-js-semantics.md)展示了这种共享对方法调用的影响。

## 4. 三种看起来像配置错误的 JS 行为

### 4.1 普通对象为什么变成了数字

[createMembraneTarget](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L404) 使用[描述符识别](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L73)。对象带有 value、writable、get、set、configurable、enumerable 中任一键时，可能被按属性描述符处理。

```js
const page = { value: 7, unit: 'pages' }
const app = new StandardSandbox('reader', {
  plain50: page,
  wrapped50: { value: page, configurable: true, writable: true }
})
```

实测 `app.globalThis.plain50` 是数字 7，`app.globalThis.wrapped50 === page` 为 true。包一层描述符明确了属性本身要保存的值。第二种写法仍共享同一个 page 对象。

### 4.2 为什么方法可调用，跨沙盒比较却不同

对于需要合法 Window 接收者的方法，直接拿代理当 this 可能触发浏览器的接收者检查。[rebindTarget2Fn](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/utils.ts#L18) 识别函数、已有绑定和可构造性，必要时创建包装。包装用目标对象调用原函数，直接参数中恰好等于代理接收者的部分也可替换为目标。没有递归遍历任意对象图。

缓存按目标、接收者和原函数区分。两个 StandardSandbox 的 Array 相等。同一视图两次读取 atob 相等，跨视图的 atob 不相等。调用 `atob('Ym9vaw==')` 得到 book。业务函数、冻结属性、构造器各有其他路径，不能推断所有函数都被 bind。

### 4.3 为什么 set 返回成功，计数器仍然没变

| q-core 顺序 | 观测 | 解释 |
| --- | --- | --- |
| 代理写 counter50 为 1，定义 file50，再删除 file50 | 订阅记录为 counter50、file50、file50，latestSetProp 仍是 counter50 | 修改通知与最后一次普通赋值服务于不同逻辑 |
| inactive 后 Reflect.set 写入 2 | 返回 true，实际值仍为 1，无新增通知 | set 在锁定分支吞掉普通赋值 |
| active 后写入 3，取消订阅，再写 4 | 实际值 4，通知只多一次 | 订阅结束不影响后续写入 |
| dispose 后读取保存的 P | TypeError | 可撤销代理已经失效 |
| dispose 后再次请求求值 | compartment-disposed | 执行器自身也拒绝新操作 |

[锁定和撤销](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L379) 有不同作用。锁主要影响普通 set，不能据此推导所有反射操作、对象引用和浏览器任务都被冻结。终止时 [Compartment.dispose](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L275) 先移除经典脚本接收者，取消待完成求值，释放模块引擎，最终撤销代理。仍被外界持有的独立对象和纯函数可以继续存在，见[模块销毁实验](09-module-graph.md)。

## 5. 为什么沙盒还要有控制器

[安装顺序](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L368)决定入口求值时能拿到哪些函数。启动钩子先注册，挂载钩子在 mount 路径再装。退出时先释放挂载阶段，再释放启动阶段，每阶段内逆序释放。[releaseSideEffects](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L114) 另把恢复操作保存为正序，重挂时让依赖先恢复。终止时要等已进入的异步安装交回释放函数，避免安装完成时所有者已经消失。

到这里可以回答开头的问题。代理知道的是经过自己陷阱的操作。执行器知道的是自己调度的脚本和模块。控制器知道的是插件登记过的工作。要判断某次调用能否自动清理，还差最后一个条件，**业务取得调用函数时，负责记录它的补丁已经安装了吗？**

[继续 · 模块里有四类不同的绑定](08-module-bindings.md)
