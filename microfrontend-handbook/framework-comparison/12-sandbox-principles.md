# 12 同一份插件，MicroApp with、iframe 与 qiankun 3 究竟隔开了什么

[对照目录](README.md) · [MicroApp 原理](../microapp/00-principles.md) · [qiankun 原理](../qiankun-v3/00-principles.md) · [复核本轮实验](13-sandbox-lab.md)

阅读器 A 读到第 7 章，播放器 B 播到第 42 秒，宿主书架的位置是 90。两个插件分别显示自己的进度，关闭阅读器后播放器应该还能用。

这篇课的目标是让你**只看一段业务代码，就能预测它先碰到哪种隔离机制、哪一步可能越出那层机制**。先关掉源码编辑器，把纸分成三列，分别记下阅读器、播放器和宿主的读数。

## 1. 从同一段业务代码开始

```js
// A 的入口，B 把 7 换成 42
window.progress55 = 7
const read = () => [progress55, window.progress55]

// 挂载阶段
const output = document.createElement('span')
document.querySelector('.spot').appendChild(output)
```

三条路径有四项共同工作。创建函数时决定名字从哪里找，读写时确定对象，挂载时确定目标树，退出时结束本次使用。它们把工作分在了不同位置。

| 问题 | MicroApp with | MicroApp iframe | qiankun 3.1.0 标准沙盒 |
| --- | --- | --- | --- |
| 业务 JS 由哪个环境执行 | 宿主 Realm | 隐藏同源窗口的 Realm | 宿主 Realm |
| 普通经典脚本的起点 | with 包住业务函数，常用名称传参 | 子窗口中执行包装函数，给 window 等少量名字传参 | 包装函数里面放 with 和局部解构 |
| 谁响应普通裸名字 | 本地对象 T 有机会先回答 | 子窗口的全局环境，另考虑局部绑定 | 代理 P 的 has 可以同时看到本地和宿主 |
| 谁响应 `window.x` | 应用窗口代理 | 经典脚本使用代理，原生模块另走子窗口环境 | 对应实例的全局视图 |
| 状态若在某个被导入的模块内 | 本地默认路径不能原样处理所测静态 import | 由子文档的原生模块加载机制管理 | 各实例借助模块图转换获得独立模块身份 |
| 本例可见节点最终放在哪 | 宿主应用容器 | 宿主应用容器 | 宿主文档，具体容器取决于实际插入目标 |

下文使用 H 表示宿主，T 表示某应用保存本地属性的对象，P 表示该应用拿到的代理。两套框架中的 P、T 是各自的对象，仅借用相同字母方便作图。以下声明与赋值的对照只针对测试用的普通键，不适用于 location、top、保留名和兼容名单。

## 2. 用纸笔执行一次 with，先看括号在哪里

把两边的生成物缩减到一句读写所需的层次。左侧的 T 和 P 是两份不同身份的对象。右侧 with 的对象就是 P。

```text
MicroApp with                             qiankun 经典脚本

with (T) {                                (function () {
  (function (window, Date, ...) {            with (this) {
    业务代码                                   const {window, Date, ...} = this
  }).call(P, window, Date, ...)               业务代码
}                                           }
                                          }).call(P)
```

这张图是省略细节的结构图。实际文本可查 [MicroApp bindScope](../../packages/micro-app2/src/source/scripts.ts#L670-L685) 和 [qiankun prepareClassicScript](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L319-L330)。

### 第一个差别　谁能看见宿主已有的键

让宿主先执行 `window.progress55 = 90`。把两边业务改成**无声明的简单赋值**，A 先写 7，B 后写 42。每份脚本保留一个读函数。最后三列分别是两边读函数给出的 `[裸名字, window 属性]` 和宿主自己读到的数。

| 运行方式 | A 读数 | B 读数 | 宿主 |
| --- | --- | --- | ---: |
| MicroApp 默认 with | **[42, 42]** | [42, 42] | **42** |
| MicroApp with，预设 scopeProperties | [7, 7] | [42, 42] | 90 |
| MicroApp iframe | [7, 7] | [42, 42] | 90 |
| qiankun 经典脚本 | [7, 7] | [42, 42] | 90 |

逐行手算。

1. **默认 with**。内层函数没有名为 progress55 的参数或局部声明。with 问 T。T 里也没有。即使 P 的 get 本来能从 H 读到这个键，此次裸查找也没走 P。外层最终在 H 找到了 90，A 改成 7，B 又改成 42。
2. **预置名称**。[setScopeProperties](../../packages/micro-app2/src/sandbox/with/index.ts#L529-L537) 在执行前给 T 放了同名键，即使其值为 undefined，属性依然存在。A、B 各自在自己的 T 停下。裸写可以不经过 P.set。
3. **iframe**。应用代码在各自子窗口求值。普通进度键由各自全局环境承接。父文档是否已经写了 90，不会让它成为子文档同名的普通全局属性。
4. **qiankun**。P 看到 H 已有这个键，[has 接手](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L261-L267)，[set 在本地落值](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L157-L204)。A、B 看到的是各自的 7 和 42。

**现在只删掉宿主的初始化。** 默认 with 两边仍读 42，宿主也变成 42。qiankun 却变成 A 读 7、B 读 42、宿主读 **7**。A 写时 H、T 均无该键，普通非严格简单赋值落到宿主。B 写时 H 已有 A 创建的键，B 的 P 于是接手。只检查两个插件的界面会漏掉宿主已经改变这件事。

### 第二个差别　var 在对象环境的哪一边

恢复宿主初值 90。把两边的简单赋值改成 `var progress55 = 7` 和 `var progress55 = 42`，先别看表，画出变量声明所在的函数边界。

| 运行方式 | A 读数 | B 读数 | 宿主 |
| --- | --- | --- | ---: |
| MicroApp 默认 with | [7, 90] | [42, 90] | 90 |
| MicroApp with，预设名称 | [7, 空] | [42, 空] | 90 |
| MicroApp iframe | [7, 空] | [42, 空] | 90 |
| qiankun 经典脚本 | [7, 7] | [42, 42] | 90 |

“空”表示探针把 null 或 undefined 统一记作空。此处没有对原型上的其他属性做测试。

MicroApp 的过程很短。业务自己的函数先提供了局部 var，读取它时无须到外面的 with。显式窗口读取则要看 P 能否向宿主回退。iframe 也有自己的经典函数包装，拥有另一个 Realm 并不意味着函数内的 var 就一定变成它的全局属性。

qiankun 需要拆成两个时刻。创建包装函数时建立 var 绑定，**执行初始化表达式时再解析写入目标**。后一步先遇到 with(P)，宿主恰好有该键，于是命中 P。改成 let 后，块级绑定会先于 with。对照[可运行的两种嵌套模型](../qiankun-v3/03-sandbox.md)和[MicroApp 手写版本](../microapp/09-with-bindings.md)。

### 第三个差别　为何一次函数调用也受嵌套方式影响

定义一个普通的严格函数返回 this。分别用 `window.f()`、裸 `f()`、`const g = window.f` 后 `g()` 调用。要问的首先是，读到的是成员引用、来自 with 的引用，还是局部变量。

- 成员调用通常带上基对象 P。局部别名调用这个严格函数时 this 是 undefined。
- 裸调用如果被 with 的对象环境接手，[WithBaseObject](https://tc39.es/ecma262/#sec-object-environment-records-withbaseobject) 可以提供调用接收者。MicroApp 中可能是 T，qiankun 中可能是 P。函数本体相同，这两个对象仍然不相等。
- iframe 的裸调用另看子窗口的全局绑定。不能只凭 `this !== window` 就推测它也经过了 with。

调用对照来自[经典脚本课](../qiankun-v3/03-sandbox.md)与本轮 [with 专项](../microapp/09-with-bindings.md)。原生 DOM 函数还可能被框架绑定到真实接收者，不能把这个普通业务函数的结果泛化给 fetch 等 API。

## 3. 全改成 window.progress55，是否就完成了隔离

改成显式写，三条路径都得到 A 为 7、B 为 42、宿主为 90。在 MicroApp 默认 with 中，显式写通过 P 在 T 上建立属性，后续裸读也能从 T 取值。把单个属性的成功推广到对象会得到错误结论。

### 对照一　宿主主动交给两个插件同一个对象

```js
// 由宿主决定交给谁。MicroApp 走 data，qiankun 走 props。
const bus = { position: 90 }
const readerInput = { bus }
const playerInput = { bus }
readerInput.bus.position = 7
playerInput.bus.position = 42
```

两种输入对象彼此独立，但内部的 bus 引用仍然相同。真实框架组都实测了严格相等和最终读数。下列三项是 A、B、宿主各自读出的 bus.position。

| 宿主交付策略 | MicroApp with | MicroApp iframe | qiankun |
| --- | --- | --- | --- |
| 原样共享 bus | 42 / 42 / 42 | 42 / 42 / 42 | 42 / 42 / 42 |
| 每位各得一份 `{ ...bus }` | 7 / 42 / 90 | 7 / 42 / 90 | 7 / 42 / 90 |

只复制一层就够用，是因为实验里的 position 是数字。配置项里如果还有可变对象，仍需逐项决定是共享、复制，还是只发给插件一个受控函数。把同源 iframe 换成另一种 JS 沙盒也不能替平台做这个决定。

### 对照二　到底谁拥有 Array 和 DOM

应用创建 span，宿主记录收到的 Array、节点和容器。浏览器原生 getRootNode 在引擎启动前保存。测试没有开启 Shadow DOM。

| 观测 | MicroApp with | MicroApp iframe | qiankun 经典脚本 |
| --- | --- | --- | --- |
| 应用 Array 与宿主相等 | 是 | 否 | 是 |
| 应用拿到的 document 与宿主严格相等 | 否 | 否 | 否 |
| 在该节点直接调用 getRootNode 得到宿主 document | 是 | 否 | 是 |
| 宿主用保留的原方法调用，得到宿主 document | 是 | 是 | 是 |

**对象身份不等和物理位置不同是两个判断。** [iframe 的元素补丁](../../packages/micro-app2/src/sandbox/iframe/element.ts#L165-L188) 会让业务看到自己的执行文档。展示位置需要宿主实查容器。两种 MicroApp 模式交换先后混合挂载也做了对照，每个插件的构造器身份仍跟随自身执行环境。

## 4. 一个实际故障，播放器的数字正确，关闭阅读器却连按钮一起消失

宿主是 main 和 aside，两个应用的 HTML 都有 `<div class="spot"></div>`。每个应用各创建一个 span，以下称它为进度标签。业务代码只做最普通的查找和插入。

```js
const spot = document.querySelector('.spot')
spot.appendChild(output)
```

| 条件 | A 的进度标签 | B 的进度标签 | 完整关闭 A 后 B 标签仍连接 |
| --- | --- | --- | --- |
| MicroApp with，现场查询 | main | aside | 是 |
| MicroApp iframe，现场查询 | main | aside | 是 |
| qiankun，现场查询 | main | **main** | **否** |
| 三种路径都从自己的明确容器查找 | main | aside | 是 |

先排掉一个误判。B 的读取函数仍能返回 42。它没有因此变成 A 的函数，也没有因此被卸载。出错发生在两份节点被放进同一棵将被移除的子树时。

- MicroApp with 在现场取得文档方法时设置临时归属，再走[宿主查询补丁](../../packages/micro-app2/src/source/patch.ts#L702-L733)。iframe 的[文档查询方法](../../packages/micro-app2/src/sandbox/iframe/document.ts#L117-L153)携带应用名。在这次调用中分别找到了自己的节点。缓存方法、跨应用重入和共享 body 需要另测，[前一组实验证明它们有不同结果](../microapp/15-async-context.md)。
- qiankun 的[标准文档包装](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L225-L245)对准确的 head、body 查询有特殊处理。普通 .spot 选择器转给真实文档，首先匹配 main 中的 .spot。代理存在，普通查询的起点仍是整份文档。
- 受控组直接用明确根元素查询。qiankun 从 mount 的 container 取得，MicroApp 在测试 data 中显式传入各自宿主元素。结果表明**给出起点**可以解决这个具体问题。若把已查错的元素继续传给 Vue Teleport 或 React Portal，组件库只会使用它拿到的目标。

样式还要独立推演。MicroApp 本地默认的[选择器前缀](../../packages/micro-app2/src/sandbox/scoped_css.ts#L483)限制部分子应用样式命中范围。qiankun 这版 [styleIsolation 默认关闭](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L249-L265)，开启后可用 [CSS @scope 等转换](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/style.ts#L134-L164)。本节验证的是元素实际落点，CSS 隔离不会把放错位置的节点自动搬回去。详见[两边样式与弹层实测](06-dom-css.md)。

## 5. 把插件换成 Vite 输出的模块，为什么要另做一套判断

让 reader 和 player 的入口地址不同，两边却静态导入同一个 `/lib/clock.js`。歌词模块通过动态 import 加载，再导入同一个 clock。时钟保留在模块顶层，窗口上保留每个应用的编号 7 或 42。

```js
// /lib/clock.js
let progress = 0
export const tick = () => ++progress
export const measure = () => [progress, window.progress55]
```

只让 A 走一拍。正确结果应该是 A 读到 [1,7]，B 读到 [0,42]。还必须保证每一位看到的歌词与自己的控制条相同。

| 原样模块输入 | A 控制条 | B 控制条 | A、B 歌词 | 时钟文件请求 | 业务 Array 等于宿主 |
| --- | --- | --- | --- | ---: | --- |
| 同一宿主文档直接 import | [1,42] | [1,42] | [1,42] / [1,42] | 1 | 是 |
| MicroApp 默认 with | 入口解析失败 | 未继续启动 | 未执行 | 0 | 无读数 |
| MicroApp iframe | [1,7] | [0,42] | [1,7] / [0,42] | 2 | 否 |
| qiankun 3 | [1,7] | [0,42] | [1,7] / [0,42] | 1 | 是 |

理解四行结果，要画两条轴。

```text
                            谁保存模块内的 progress       谁给出 window.progress55
同文档原生 import             同一模块实例                   同一宿主窗口
MicroApp iframe              各子文档的模块实例             各子窗口
qiankun 3                    各实例转换后的模块图           各应用的全局视图
```

1. 同文档的两个入口仍可导入同一份模块记录。只给入口文件换 URL，不足以隔离共享依赖。
2. MicroApp [isTypeModule](../../packages/micro-app2/src/source/scripts.ts#L43-L46) 要求模块标记成立，且关闭沙盒或选择 iframe。默认 with 对本次入口走到 Function，未经转换的静态 import 不能在此语法位置解析。失败发生在 clock 请求之前。构建为经典脚本的交付物属于另一项测试。
3. iframe 下浏览器在不同文档的加载环境中处理模块。两个入口的 tick 函数不相同，A 的进度没有写到 B。[浏览器的模块映射](https://html.spec.whatwg.org/multipage/webappapis.html#module-map)与 HTTP 缓存是不同层次。此处设置了 no-store，记录的是这次服务器实际收到的请求。
4. qiankun 分开了获取资源与交给浏览器执行的模块身份。[识别并改写依赖](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L97-L204)、[每份引擎自己的模块记录](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L820-L867)、[发布模块图](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1164-L1217)和[全局绑定](../qiankun-v3/08-module-bindings.md)共同起作用。只请求一次的依赖最终产生了两份不同 tick。漏掉懒加载边会怎样，可在[双播放器实验](../qiankun-v3/04-esm.md)单独验证。

## 6. 页面关闭后，哪个动作真正失效

这一组实验让宿主故意保存 A 的读函数。完整关闭它，保留 B，再调用旧函数。要把**仍能调用**与**读到了原来的数据**分开。

| A 之前的写法 | A 存活时 | A 完整退出后，旧读函数的结果 |
| --- | --- | --- |
| 默认 with，成员写 | [7,7] | [90,90] |
| 预置键的 with，裸写 | [7,7] | [7,7] |
| 预置键的 with，成员写 | [7,7] | [90,空] |
| iframe，成员写 | [7,7] | [7,7] |
| qiankun，成员写 | [7,7] | TypeError |

**第三行是最好的自测题。** 预置键的裸写可直接修改 T。显式成员写则会走 P，进入 [injectedKeys 登记](../../packages/micro-app2/src/sandbox/with/window.ts#L105-L130)。[销毁时删除登记过的键](../../packages/micro-app2/src/sandbox/with/index.ts#L207-L223)。T 失去键，裸读继续走到宿主 90。但 P 仍知道它是指定的局部键，[get 不再回退](../../packages/micro-app2/src/sandbox/with/window.ts#L90-L104)，所以右边读空。两种写法在打开时完全一致，清理时才分叉。

iframe 的 7 来自被刻意保留的旧闭包。不能因此断言文档仍连接、计时器仍在运行或发生了堆泄漏。qiankun 的 TypeError 表明旧代码已开始执行，在重新访问撤销过的视图时发生异常，不代表所有已保存能力都被撤回。比较之前的[异步授权实验](10-async-ownership.md)，旧回调还能进入独立保存的宿主函数。

**普通退出更要区分状态。** MicroApp 保活重显走 aftershow，UMD 复挂可能沿用原来的闭包，销毁与再次调用 unmount 的行为还受当前状态影响。qiankun 的手动加载可以复用同一代，全代 unload 的影响可能超过一次挂载。按这两个问题选择后续材料。

- [哪个节点在隐藏、普通卸载和销毁后仍然连接，谁接收新数据](../microapp/03-instance-and-cleanup.md)
- [同名双开时，旧句柄到底能终止谁](../qiankun-v3/15-resource-ownership.md)

## 7. 带回 Freelog，如何判断应在哪一层解决问题

| 真实需求 | 第一手证据 | 决策 |
| --- | --- | --- |
| 老插件依赖裸写，宿主已有同名属性 | 同时记录 H、A、B 的值，比较 T 上的键是否预置 | 已知普通键可以验证 scopeProperties。能改业务时改为明确的局部状态或显式应用接口 |
| 交付物包含原生静态 import 和懒加载 | 先看最终 HTML 与 JS，再看 clock 和歌词来自哪个模块实例 | 保持现有本地 MicroApp 时，先验证同源 iframe 路径。评估 qiankun 时另测依赖重写、动态导入和部署策略 |
| 第三方组件改写内建原型 | 检验构造器身份以及传入的对象究竟从哪边创建 | iframe 提供不同的内建对象，但跨窗口引用仍要单独约束。[播客片段](04-js-semantics.md)给出了反例 |
| 弹窗查到别的插件，或关 A 时 B 也消失 | 两个容器分别 contains，读实际父节点和样式匹配 | 优先传入确定的根和浮层目标，再处理选择器与裁切 |
| 签约、登录后旧页面继续动作 | 记录哪次挂载拿到哪一个回调，恢复后最后操作的对象是谁 | 保留原有 Promise 结算语义。在平台掌握的资源入口与最终提交点核对有效身份 |

最后做一道综合题。两个插件都能独立读到进度，是否已经证明沙盒可用？至少还要让它们分别读同一份依赖、使用相同选择器、收到宿主主动交付的对象，再销毁一个，观察另一个。每一项都能暴露前面实验无法证明的边界。

[查看完整输入、复现步骤与观测限制 →](13-sandbox-lab.md) · [返回 MicroApp](../microapp/README.md) · [返回 qiankun](../qiankun-v3/README.md)
