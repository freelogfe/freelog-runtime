# 12 同一行代码，为什么在 MicroApp 和 qiankun 里读出三个答案

[手册的沙盒起点](../foundations/deep/sandbox-execution.md) · [单独推导 MicroApp](../microapp/00-principles.md) · [单独推导 qiankun 3](../qiankun-v3/01-architecture/01-micro-frontends.md) · [Vite 实验](12-vite-lab.md) · [经典双插件实验](13-sandbox-lab.md)

**qiankun 只用 with 吗？** 本课使用的 qiankun 3.1.0 标准沙盒有两种执行办法。经典脚本用函数和 with 改变名字查找，用代理控制窗口属性。ES 模块不能放到 with 里，于是它在加载阶段为每个应用重建可独立执行的模块图，再给每个需要的模块提供一组局部绑定。浏览器仍然负责真正的模块链接和求值。两条路径都可以用到同一个应用的窗口代理。

**MicroApp 呢？** 仓库中的 micro-app2 默认把经典脚本放进宿主里的函数，配合 with 和窗口代理。选择 iframe 后，代码可以在另一个窗口的执行环境中运行。经典脚本仍有少量参数替换，外部原生模块则由子文档加载。显示给用户的节点仍可能挂到宿主页面。

如果你只能记住这两段描述，还不能判断一个插件到底会不会串数据。下面从一个能重复得到的故障倒推两套设计。正文不用打开框架源码。

## 1. 先遇到一个猜不对的结果

书架宿主已有 `window.progress55 = 90`。阅读器 A 表示第 7 章，播放器 B 表示第 42 秒，分别在自己的挂载代码里写 `window.progress55 = 7` 和 `window.progress55 = 42`。他们刚好用了同一个工具模块。

```js
// clock.js
let progress = 0
export const tick = () => ++progress
export const measure = () => [
  progress,
  window.progress55,
  typeof progress55 === 'undefined' ? null : progress55
]
```

两个应用挂载完成后，只在 A 调用一次 tick，再分别调用 measure。前两项看起来很好猜。第三项为什么还要读一遍？

| 同一份业务源代码 | A 的三个值 | B 的三个值 | 宿主 |
| --- | --- | --- | ---: |
| 同一页直接导入两个 Vite 模块入口 | [1, 42, 42] | [1, 42, 42] | 42 |
| MicroApp with，Vite 开发入口 | 脚本解析失败 | 未启动 | 不据此判断 |
| MicroApp iframe，Vite 开发入口 | [1, 7, 7] | [0, 42, 42] | 90 |
| qiankun 3，Vite 开发入口 | **[1, 7, 90]** | **[0, 42, 90]** | 90 |
| qiankun 3，同一源码分别打成经典 IIFE | **[1, 7, 7]** | **[0, 42, 42]** | 90 |

表中项目是为隔离变量专门制作的一对小插件，使用真实 Vite 5.4.3 和真实框架加载。业务源文件相同，开发入口与 IIFE 的打包方式和生命周期交付方式不同。[实验输入、构建方法与原始对照](12-vite-lab.md)另外成篇。

要解释表格，必须分开做三道题。

1. `progress` 是 clock.js 里声明的变量。两个应用到底执行了几份 clock？
2. `window.progress55` 先解析 window，再读取该对象的属性。每次调用拿到哪个对象？
3. `progress55` 没写 window。名字在当前模块里没有声明时，下一层环境是谁？

**这三问没有任何一问能由“打开了沙盒”直接回答。** 我们先去掉模块，只解决第三问和第二问，再把第一问加回来。

先把下面这张图当成路线图。沿着一条线，始终追问两件事，谁给这段代码建立执行环境，谁给下一份依赖建立执行环境。

```mermaid
flowchart TD
  A["交付的 JS 要按什么语法解析"] --> B["经典脚本"]
  A --> C["原生 ES 模块"]
  B --> D["MicroApp with · 宿主创建函数"]
  B --> E["MicroApp iframe · 子窗口创建函数"]
  B --> F["qiankun · 宿主创建函数"]
  D --> G["应用对象参与裸名查找，函数参数传入代理"]
  E --> H["全局环境属于子窗口，部分名字来自参数"]
  F --> I["代理参与裸名查找，块内绑定窗口视图"]
  C --> J["MicroApp iframe"]
  C --> K["qiankun 模块引擎"]
  C --> L["本地 MicroApp with"]
  J --> M["每个子文档有自己的模块映射表"]
  K --> N["每个应用生成不同的模块地址，并注入选中的局部名字"]
  L --> O["若送入普通函数编译，静态 import 或 import.meta 解析失败"]
```

图里最容易漏掉的是从左边跳到右边的情况。经典入口里也能调用 `import()`。入口函数受 with 影响，后来加载的模块却有自己的词法环境。第 4 节会解释为什么要沿着依赖再走一次。

## 2. 回到经典脚本，自己设计两种 with

### 2.1 给两个应用各发一个对象，够不够

```js
function mount(window) {
  window.progress55 = 7
  return () => window.progress55
}
const a = {}
const read = mount(a)
```

上面能工作。mount 内部参数就叫 window，函数先找到它。现在把写入改成 `progress55 = 7`。引擎查找的是另一个名字，根本没有读过 window。就算把 a 换成拥有十个拦截器的 Proxy，这个过程也不会自动经过它。

要支持已经写好的老脚本，需要多做一步。让自由标识符在向外找到 host 之前，先询问一个与本应用相关的对象。非严格经典脚本可以用 with 插入这样一层。

下文用 H 指宿主真实窗口，T 指某个应用保存属性的对象，P 指面向代码的代理。A 和 B 分别有自己的 T、P。只讨论 progress55 这种普通可写键。location、top 和框架保留名有额外规则。

### 2.2 关键选择是 with 里面放谁

想象宿主已经有 90，应用对象 T 还是空的。应用希望“没写过的属性能读宿主，写入只改自己”。这对应三个独立决定。

| 代理操作 | 它回答的问题 | 一种可能的策略 |
| --- | --- | --- |
| has | 这个名字要不要在这一层停下来 | 自己或宿主有该普通键就接手 |
| get | 既然来读属性，从哪取值 | 自己优先，再读宿主 |
| set | 既然来写属性，写在哪 | 写自己的 T |

注意，引擎只会询问放进 with 的那个对象。下面两个精简模型保留了真实框架对这道题最重要的嵌套关系，省去缓存名单和框架私有字段。

```text
MicroApp 经典 with                     qiankun 3 经典脚本

with (T) {                             (function () {
  (function (window) {                   with (this) {
    业务脚本                                 const {window} = this
  }).call(P, P)                            业务脚本
}                                        }
                                       }).call(P)
```

左侧先进入 T 的对象环境，再创建业务函数。函数里的参数和局部声明更近。右侧先进入普通函数，再在里面加入 P 的对象环境。业务块里还有一份解构出的局部 window，典型情况下它指向 P。

现在逐条执行 `progress55 = 7`。这是无声明的普通非严格赋值。

**左侧。** 函数内没有同名声明。T 上也没有这个键。名字继续向外，到宿主找到原来的 90，于是宿主变成 7。P 的 get 即使能读到宿主的值，在这条写入中也没有机会做决定。

**右侧。** 块内没有这个同名声明。with 询问 P 的 has，P 发现宿主已有这个键，决定自己接住。执行赋值时交给 P 的 set，把 7 写入自己的 T。宿主仍是 90。

再让播放器写 42。A 的闭包仍按当初保存的环境查找，读到的值却可能变化。闭包保留的是查找路径和绑定，不能让可变值自动停留在某一刻。

| 只改变一个条件 | A 回读 [裸名, 属性] | B 回读 | 宿主 | 必须解释的原因 |
| --- | --- | --- | --- | --- |
| MicroApp 默认 with | [42,42] | [42,42] | 42 | 两次都跳过空的 T |
| MicroApp 给 T 预置同名键 | [7,7] | [42,42] | 90 | 值是 undefined 也算键存在，裸名在每个 T 停下 |
| qiankun 经典脚本 | [7,7] | [42,42] | 90 | P 能代表宿主已有的普通键接收赋值 |
| 两种实现都改用 window.progress55 | [7,7] | [42,42] | 90 | window 已明确指向各自的代理 |

### 2.3 一个能检查你是否真的理解 has 的反例

删掉宿主初始化。qiankun 经典脚本的 A、B 各自显示 7 和 42。猜一下宿主有没有新增属性。

答案是 **宿主留下 7**。A 第一次写时，H、T 都没有这个名字，P 没接住。非严格简单赋值令外层真实全局出现该键。B 开始时条件已经改变，它的代理能看见这个名字，于是把 42 存进 B 自己的 T。A 后来仍能读到宿主的 7。

因此仅测试两个插件显示正确会漏掉一次外部写入。也不能粗暴地把 has 改成总返回 true。这样会把原本应当从外层取得的名字也接走，连宿主传入的辅助变量、未知标识符的报错方式都可能发生变化。

### 2.4 如果开发者写的是 var，结论为什么又变了

恢复宿主 90。用 `var progress55 = 7` 替代无声明写入。先把“声明在哪”和“执行等号时写到哪”分开。

- MicroApp 内层函数提供 var 绑定，执行初始化时先找到这个绑定。局部是 7，window 对象并未获得这个键，默认策略向宿主读到 90。
- qiankun 的 var 也属于函数。可是初始化表达式在 with 的内部执行，寻找写入目标时先遇到 P。H 已有同名键，P 接住后把 7 放到本地。这个例子中裸名和属性都读到 7。换成块内 let，块级绑定更近，不能套用这个预测。
- MicroApp iframe 经典脚本也有函数包装。局部 var 不会自动变成子窗口属性。父窗口的 90 也不会自动进入子窗口。

| var 版本 | A | B | H |
| --- | --- | --- | ---: |
| MicroApp 默认 with | [7,90] | [42,90] | 90 |
| MicroApp 预置键 | [7,空] | [42,空] | 90 |
| MicroApp iframe 经典入口 | [7,空] | [42,空] | 90 |
| qiankun 经典入口 | [7,7] | [42,42] | 90 |

“空”是测量程序统一表示的 null 或 undefined。以上经典实验和开头的 ESM 三元组使用不同读数格式。

### 2.5 读到同一个函数，还差一次调用

假设 f 是返回 this 的严格普通函数。`window.f()` 的接收者取决于 window。先写 `const g = window.f` 再调用 `g()`，普通局部变量调用的 this 是 undefined。裸 `f()` 如果由 with 对象环境提供，那个对象可以成为接收者。左边可能是 T，右边可能是 P。浏览器原生方法还可能要求特定的真实接收者。因此框架会对部分方法做额外绑定。不能看到一次 get 就认为函数行为已经完全一致。

## 3. 换成 iframe，究竟换掉了什么

经典 with 必须逐个决定哪些名字能接手。另一种想法是让浏览器为每个应用创建一套真正的全局环境。把同源 iframe 当作代码执行的窗口，再让两份业务分别在那里创建函数。

```text
宿主 H        Array_H        DOM 中有 main、aside
  ├─ 子窗口 A  Array_A        在 A 创建的函数保持 A 的环境
  └─ 子窗口 B  Array_B        在 B 创建的函数保持 B 的环境
```

三个 Array 构造器可以互不相同。把 A 的函数传到宿主，再由宿主调用，函数体里的自由名字仍按 A 的创建环境解析。反过来，把 H 创建的 SDK 函数塞进 A，也不会让它重生为 A 创建的函数。

MicroApp 还有第二项需求，要让应用像页面的一部分参与排版。它为此把执行位置和展示位置拆开。框架可以在子窗口创建代码，让代理提供应用所需的 location、window 等，再把可见节点接入宿主容器。由此得出一个看似矛盾的预测，按钮回调里的 Array 属于子窗口，按钮却能在宿主 DOM 树里被找到。

| 经典入口中的观察 | MicroApp with | MicroApp iframe | qiankun 3 |
| --- | --- | --- | --- |
| Array 与宿主相同 | 是 | 否 | 是 |
| 业务拿到的 document 与宿主严格相同 | 否 | 否 | 否 |
| 业务节点直接调用 getRootNode 得到宿主 document | 是 | 否 | 是 |
| 宿主预先保存原生方法，再对该节点调用得到宿主 document | 是 | 是 | 是 |

最后两行的差异来自框架对元素访问的补丁。调试时应该分别记录函数创建位置、属性访问返回值与实际容器。换独立窗口能分开许多内建对象，但同源代码可以互传引用，不能据此宣称获得了对恶意插件的安全隔离。

## 4. 现在把 clock.js 拆出来，亲手推导 ESM 方案

### 4.1 哪些条件一换，经典方案就不成立

原来的经典脚本中，编译器可以把工具函数打在业务函数的同一个函数体里。现在把它改成文件间的静态依赖和点击后才加载的歌词。

```js
// reader/entry.js，player 的入口引用相同的两个文件
import { tick, measure } from '../lib/clock.js'
export const showLyrics = async () => (await import('../lib/lyrics.js')).line()
```

```js
// lib/lyrics.js
import { measure } from './clock.js'
export const line = () => measure()
```

如果仍打算给整个入口加上一对 with 和函数括号，第一步就会失败。静态 import 声明不允许出现在普通函数体内。换成真正的模块解析也不允许用 with，因为模块代码自动采用严格模式。这是两处独立的语法约束。

也许可以在包装函数中调用 import(url)。这个调用合法。可是它只把“加载哪个模块”的请求交给浏览器。目标模块在实例化时有自己的环境，无法从调用者继承那个局部 window 参数。[浏览器实验三](../foundations/deep/sandbox-execution.md)直接跑出了这个结果。

### 4.2 只给入口追加应用名，为什么会失败

```text
/reader/entry.js?app=A  ── ../lib/clock.js ──→ /lib/clock.js
/player/entry.js?app=B  ── ../lib/clock.js ──→ /lib/clock.js
```

自己用 `new URL('../lib/clock.js', 'https://demo.test/reader/entry.js?app=A')` 算一次。相对路径解析不会把入口的查询参数自动复制给依赖。同一文档、同一解析后 URL、同一模块类型，浏览器复用同一份模块记录。两个入口都握着同一个 tick，A 加一后 B 自然也读到 1。

如果给每条 import 都随机加参数又会怎样？A 的控制条和 A 的歌词可能导入两份 clock。一边显示 1，另一边仍是 0。正确的要求同时包含共享和分离。

```text
同一实例内      A 的控制条 ──→ clock_A ←── A 的歌词
另一实例内      B 的控制条 ──→ clock_B ←── B 的歌词
实例之间        clock_A 和 clock_B 不是同一份可变状态
```

这就是为什么需要一张由实例管理的模块图。图中的点是需要执行的模块，线是导入关系。它让第二个导入者知道应该复用哪一个点，也让另一个应用知道不能复用哪一个点。

### 4.3 两个独立问题，四种可能结果

假设只看 measure 的前两项，第一项来自模块里的 progress，第二项来自 window 属性。在纸上分别开关这两种隔离。

| 模块内计数 | 窗口属性 | A 预期 | B 预期 | 示例 |
| --- | --- | --- | --- | --- |
| 共享 | 共享 | [1,42] | [1,42] | 同一文档直接 import |
| 各自独立 | 共享 | [1,42] | [0,42] | 每个应用拥有模块副本，副本仍访问宿主 window |
| 共享 | 各自独立 | [1,7] | [1,42] | 共用计数服务，各入口自己读取本地窗口 |
| 各自独立 | 各自独立 | [1,7] | [0,42] | 满足前两项要求 |

中间两行是控制变量的设计推演。第三行特意让入口自己读窗口。如果共用的 measure 函数内部固化了一份 window 引用，调用它的两个入口不会各自替它换掉 window。预测结果时必须先确定读取发生在哪个文件。

### 4.4 MicroApp 选择让浏览器天然分开两张图

在 iframe 模式下加载本次外部模块，两个子文档分别具有自己的模块映射。URL 可以完全相同，A 文档和 B 文档各自建立 clock 记录。A 在稍后加载歌词时，歌词仍能找到 A 文档此前加载过的 clock。

```text
子文档 A 内部   /lib/clock.js → 记录 A → progress_A
子文档 B 内部   /lib/clock.js → 记录 B → progress_B
```

真实模块的全局环境也各属子窗口，因而 A 的 window.progress55 和裸名 progress55 都读到 7。经典入口里的代理 location 等参数未必存在于原生模块里，路由和 SDK 入口仍要另验。

默认 with 路径在当前仓库分支中没有为这个模块入口保留相同的原生执行方式。Vite 开发输出与生产分块中仍有静态 import，交给函数编译器时会报语法错误。把同一份源代码打成没有静态依赖的经典 IIFE 后可以运行。改变结果的条件是交付形态。

### 4.5 qiankun 选择在同一文档里重建两张图

沿用宿主的模块加载器，意味着必须给两份 clock 分配不同的执行身份。先不读任何框架代码，自己设计一个最小转换器。

**第一步，保存原始地址。** 入口来自 /reader/entry.js，依赖写的是 ../lib/clock.js。先按原始地址解析出 /lib/clock.js。稍后生成的 Blob 地址不能当成原目录继续拼 ../lib。

**第二步，为当前应用准备窗口视图。** 给 A 建立一个辅助模块，向需要它的模块导出 A 的全局视图和动态加载函数。这里的“视图”是普通 JS 可以引用的对象。浏览器并没有为 qiankun 新建一扇窗口。

**第三步，给依赖建立自己的绑定。** 实验器记录了新建的 JavaScript Blob。下面来自 q-dev 的 clock 模块，省略与本题无关的辅助导入，地址用短编号代替。

```js
// A 的 clock，本次记录为 blob:3。只为阅读展示，短编号不能直接请求。
import { __qk_view } from 'blob:2'
const { window } = __qk_view
let progress = 0
export const tick = () => ++progress
export const measure = () => [
  progress, window.progress55,
  typeof progress55 === 'undefined' ? null : progress55
]
```

先看最关键的一行 `const { window } = __qk_view`。这等价于从应用视图上取出一个对象引用，给模块创建一个同名局部变量。之后引擎执行 window.progress55，查找 window 时在当前模块就停下了。这个引用是求值时取出的，属性值仍在每次调用时从对象上读取。

**第四步，把入口的导入边接到正确的点。** A 的入口和 B 的入口使用不同的辅助模块，静态导入也指向不同的 clock。下图的短编号来自 Chrome 那次记录，生成顺序本身不是 API。

```text
原始地址      /lib/clock.js
                   │ 获取源码
        ┌──────────┴──────────┐
        │                     │
A 入口 blob:6            B 入口 blob:12
        │ 静态 import         │ 静态 import
A 时钟 blob:3            B 时钟 blob:9
        │ 引入视图            │ 引入视图
A 辅助 blob:2            B 辅助 blob:8
```

浏览器对两个不同的 Blob URL 建立两份模块记录，每份都有自己的 progress。相同实例里的再次导入仍应复用已经分配的同一记录。这解释了为什么网络只收到一次 clock 请求，A.tick 仍然可以不等于 B.tick。

**第五步，处理点击后才知道的依赖。** 如果把原始 import('./lyrics.js') 留给 Blob，解析基址可能已经不对。即使改成一个正确的服务器绝对 URL，直接导入未经转换的原始模块也可能重新共享状态。实验中的普通动态导入被改成类似下面的形式。

```js
const lyrics = await __qk_dynamic_import('/lib/lyrics.js', __qk_import_meta.url)
```

该辅助函数知道当前实例和导入者的原始 URL。它把新模块加入本实例的图，再让歌词的静态依赖复用已有 clock。import.meta.url 在这套转换里提供的是原始业务地址。两份模块都报告 /lib/clock.js，执行身份却不同。**资源定位地址和浏览器实际执行用的地址在这里分开了。**

**第六步，解决“先生成谁”的问题。** 无环图可以先生成 clock 的 Blob，再把它的 URL 写进入口。如果 X 导入 Y、Y 又导入 X，两边都想先拿到对方的最终地址。这时可以先给还没有真实 URL 的边一个稳定的合成名字，之后再用 import map 指向对应 Blob。当前版本对普通无环静态 JS 边直接连接 Blob，对需要的环内边和部分带类型静态导入才额外用映射。不能把所有场景都画成同一种 import map 流程。

执行到这里仍由浏览器链接模块、维护 import/export 实时绑定和求值次序。框架主要改变交给浏览器的模块文本、依赖指向和全局名字的来源。手写模型与循环依赖细节分别见 [qiankun 设计课](../qiankun-v3/01-architecture/01-micro-frontends.md)和[模块图专题](../qiankun-v3/04-techniques/04-esm-linker.md)。

这也解释了两种选择各自的代价。子文档天然给出另一套全局对象和模块映射表，代价是要跨窗口处理对象身份、DOM、事件与导航。留在同一窗口更容易共享构造器和页面，但要自己管理每条导入边、地址基准、模块复用和全局名字。采用 Blob 的方案还依赖页面允许加载这类脚本，跨源模块需要正确的 CORS 和 MIME 响应。若部署环境不允许，就要在方案选择时计入这项约束。见 [qiankun 同版本的部署边界](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/concepts/esm-sandbox.md#compatibility-and-diagnostics)。

## 5. 回到开篇，为什么第三个数是 90

现在请用刚才的 clock 代码找 `progress55` 这个名字的声明位置。

- `let progress = 0` 是另一个名字，不能回答。
- `const { window } = __qk_view` 只声明了 window，没有声明 progress55。
- 点号右侧的 progress55 是属性名，不会创建任何变量。
- 本轮没有把普通业务键 progress55 加入 qiankun 的 ESM 全局绑定配置。模块继续向真实全局环境查找，那里正好有宿主的 90。

所以 A 得到 [1,7,90]。为了排除“90 是启动时复制的快照”这个解释，我们在两边挂载以后，只让宿主把自己的 90 改为 91。

| 路径 | 改动前 A | 改动后 A | 证明了什么 |
| --- | --- | --- | --- |
| qiankun 3 的 ESM | [1,7,90] | **[1,7,91]** | 模块局部的 window 指向应用，普通裸名仍能看到宿主变化 |
| qiankun 3 的经典 IIFE | [1,7,7] | [1,7,7] | 经典路径的 with 能接手本例已经存在的键 |
| MicroApp iframe 的 ESM | [1,7,7] | [1,7,7] | 两个名字在本例都读子窗口 |
| 直接导入 | [1,42,42] | [1,91,91] | 主页面的两个入口共用宿主全局 |

这也解释了为什么不能把 qiankun 经典脚本对裸名字的结论复制到 ESM。经典 with 可以在每次解析名字时询问对象。模块方案需要在链接和执行前安排好局部绑定。它会筛选候选名字、排除导入冲突，还会对部分特性标志登记刷新。它没有一个“任意不存在的自由名字都交给 Proxy”的语言钩子。

最后想一个相反的错误。如果对每个模块无条件插入 `const { window } = view`，而第三方库本来就写了 `const window = fakeWindow`，同一模块会出现重复声明。字符串替换还可能破坏参数、属性或注释。读[全局绑定专题](../qiankun-v3/06-qiankun/05-esm.md)时，先把同名冲突当成必须解决的语言问题，再看实现如何排除名字。

## 6. Vite 在这里到底做了什么

**ESM 是模块系统。Vite 是生成和提供代码的工具。** 判断兼容性要在两个阶段分别问问题。

开发时，浏览器拿到 Vite 转换后的模块。样式也可能先变成 JS，再由开发客户端辅助函数把 style 插入文档。生产构建时，多个文件可以合并成一个 chunk，模块导出可以被裁掉，CSS 可以单独提取。选用库模式后，交付物还可以是没有静态 import 的经典脚本。

以下四句话看似都叫“支持 Vite”，实际需要四种证据。

| 用户说的支持 | 要验证什么 | 本次找到的反例 |
| --- | --- | --- |
| 能加载 | 浏览器能按交付物的语法执行入口 | 默认 with 编译保留静态 import 的产物时已失败 |
| 能挂载 | 宿主能找到业务生命周期 | qiankun 能执行默认 HTML 构建入口，但入口导出为空，找不到 mount |
| 能隔离 | 两个实例共享与独立的对象符合预期 | qiankun 模块里 window 与普通业务裸名可指向不同环境 |
| 能热更新 | 开发客户端实际接收更新并重新求值 | qiankun 内初始样式已经生效，本次却没有 HMR 连接 |

官方 Vite 插件与运行时模块引擎也负责不同工作。插件在构建时保留并重新导出业务生命周期，标记入口。模块引擎在运行时决定每个 import 如何连接、每个 window 从哪里来。把入口标记手工补到一个导出已经消失的文件上，无法让函数重新出现。

在 Freelog 真实 Vue 分享插件上，两条路径还给出了不同阶段的失败。它只用一个 JS 文件，但图片仍依赖 `import.meta.url`。MicroApp with 在这里遇到语法错误，iframe 显示了真实面板并响应关闭。qiankun 则到了查找生命周期这一步。该包把两个钩子写在窗口上，直接 import 却得到空的导出列表。此时再调整窗口代理，仍然改变不了模块的对外接口。

继续看[真实 Vite 的输入、产物、加载和热更新对照](12-vite-lab.md)。其中有两组只增删 entry 属性的实验，以及从实际 Blob 提取的改写片段。

## 7. 三种 JS 路径都成功了，为什么插件还会互相影响

### 7.1 引用可以跨过窗口边界

```js
const bus = { position: 90 }
const a = { bus }
const b = { bus }
a.bus.position = 7
b.bus.position = 42
```

a 和 b 不同，a.bus 和 b.bus 却是同一个对象。最后一行的写入发生在 bus 上。无论 window 来自参数、with 还是不同子窗口，宿主主动交付的引用都没有被这些机制自动复制。经典双插件实验中，通过 MicroApp data 或 qiankun props 传递同一个 bus，三条路径都让 A、B、H 读到 42。分别交付 `{ ...bus }` 后才得到 7、42、90。本例只有一个数字字段，嵌套的可变对象仍需单独检查。

### 7.2 为什么关闭阅读器，播放器的按钮也消失了

宿主有 main 和 aside，分别承载 A 和 B。两个应用都有一个 class 为 spot 的元素。两个脚本都执行下列代码。

```js
const spot = document.querySelector('.spot')
spot.appendChild(output)
```

先问 `document` 指向谁，再问代理给出的 querySelector 从哪一棵树开始搜索。代理可以把某些方法限定到容器，也可以只处理 head、body 等特殊情况，普通选择器仍在整份文档里查找。

| 现场查询 | A 进度标签 | B 进度标签 | 关闭 A 后 B 的标签 |
| --- | --- | --- | --- |
| MicroApp with | main | aside | 仍连接 |
| MicroApp iframe | main | aside | 仍连接 |
| qiankun 3 标准沙盒 | main | main | 随 A 移除 |
| 三者都从明确容器查找 | main | aside | 仍连接 |

qiankun 组里 B 的函数照样能读出 42。丢失的是插入 A 子树的 DOM 节点。将查询改成从明确容器开始就足以修复本例。这个预测也适用于选择 Vue Teleport、React Portal 的目标。CSS 前缀能改变哪些选择器命中元素，不能把已经放错的节点移回 B。动态创建、缓存方法和跨应用重入另见 [DOM 与 CSS 沙盒对照](06-dom-css.md)。

### 7.3 为什么保留着的旧函数有时还能读到值

宿主故意保存 A 的读函数，完整关闭 A，再次调用。先画出该函数保存的环境和会重新读取的对象。

| A 之前怎么写 | 运行中 [裸名, 属性] | 完整退出后 | 推导 |
| --- | --- | --- | --- |
| MicroApp 默认 with，成员写 | [7,7] | [90,90] | 代理登记过的本地键被清除，读回宿主 |
| 预置键的 with，裸写 | [7,7] | [7,7] | 写入直接命中 T，没有经过同一条代理登记链 |
| 预置键的 with，成员写 | [7,7] | [90,空] | T 上的键被删，裸名继续向外，显式代理仍限制该键回退 |
| iframe 经典入口，成员写 | [7,7] | [7,7] | 外部保留的闭包仍有到旧环境的引用 |
| qiankun 经典入口，成员写 | [7,7] | TypeError | 旧函数访问已撤销的视图 |

为什么“关闭窗口”还不足以消灭一切？只要宿主仍握有某个函数，函数可达的状态就可能继续存在。为什么 TypeError 也不能证明一切都被撤销？如果旧函数先前已经保存了另一个对象的方法，调用它时可能根本不再读窗口视图。

实验只比较这些特定引用和完整退出。普通卸载、KeepAlive、UMD 重挂与整代 unload 的边界不同。内存是否泄漏需要追踪长期可达路径，不能只凭一次回读得出结论。

## 8. 最后把两套框架放到一起

| 设计决策 | MicroApp with | MicroApp iframe | qiankun 3 标准沙盒 |
| --- | --- | --- | --- |
| 用哪一套内建对象 | 宿主 Realm | 子窗口 Realm | 宿主 Realm |
| 经典代码怎样找到 window | 内层函数参数 | 子窗口包装函数参数 | with 中的局部解构 |
| 经典代码怎样接住普通自由名字 | with 询问应用对象 T | 子窗口全局环境，另有少量参数 | with 询问全局视图 P |
| 当前外部原生 ESM | 本地默认路径不能执行所测静态 import | 浏览器按子文档加载 | 每个应用生成自己的可链接模块图 |
| 同一依赖何时共享 | 取决于经典打包和人为共享的外部依赖 | 同一子文档的模块映射内复用 | 同一实例模块图内复用，另核对沙盒复用与卸载代次 |
| 应当优先排查什么 | 裸写去向、预置键、函数包装和异步分块 | 真实窗口、跨窗口对象、展示树和默认行为 | 经典与模块路径、全局绑定、依赖地址、生命周期导出 |
| 共同边界 | 宿主直接交付的对象、外部引用、普通 DOM 和异步副作用仍需管理 | 同左，同源关系还允许窗口互访 | 同左，还需验证共享内建原型 |

**带回 Freelog。** 收到“某个主题是 Vite 写的，能不能加载”时，先取它实际发布的 HTML 和入口。找到 script 的类型、入口对外提供的生命周期、最早的静态依赖和首次交互触发的动态分块。用两个实例验证本例的三个读数，再销毁一个检查另一个。只拿一份开发地址跑到首屏还不足以回答这个问题。

### 现在才需要源码

以下每行都是上文已经推演过的一个判断。先写下你预期它会做什么，再打开对应位置核对。

| 要验证的判断 | MicroApp | qiankun 3.1.0 |
| --- | --- | --- |
| 经典脚本的函数与 with 谁在外层 | [包装位置](../../packages/micro-app2/src/source/scripts.ts#L670-L685) | [prepareClassicScript](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L319-L330) |
| 哪些名字被接住，写入是否登记 | [预置键](../../packages/micro-app2/src/sandbox/with/index.ts#L529-L537) · [读写](../../packages/micro-app2/src/sandbox/with/window.ts#L90-L130) | [写入目标](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L157-L204) · [has](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L261-L267) |
| 模块如何得到独立环境和身份 | [模块条件](../../packages/micro-app2/src/source/scripts.ts#L43-L46) · [脚本元素](../../packages/micro-app2/src/source/scripts.ts#L621-L650) | [分析依赖](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L97-L204) · [模块头部](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L319-L355) · [链接并执行](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1164-L1217) |
| 为什么同样的查询去了不同树 | [宿主补丁](../../packages/micro-app2/src/source/patch.ts#L702-L733) · [iframe 查询](../../packages/micro-app2/src/sandbox/iframe/document.ts#L117-L153) · [元素视图](../../packages/micro-app2/src/sandbox/iframe/element.ts#L165-L188) | [标准文档处理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L225-L245) |
| 关闭后旧代码再读会发生什么 | [销毁登记的键](../../packages/micro-app2/src/sandbox/with/index.ts#L207-L223) · [实例与重挂](../microapp/03-instance-and-cleanup.md) | [释放 Compartment](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L268-L295) · [实例与资源代次](../qiankun-v3/07-source/11-effects-and-review.md) |

本课以本地 MicroApp 分支与 qiankun v3.1.0、提交 `0a4121c` 为准。旧版资料中的 [qiankun 2.10.16 沙盒选择](https://github.com/umijs/qiankun/blob/v2.10.16/src/sandbox/index.ts#L42-L48)与 [脚本执行入口](https://github.com/umijs/qiankun/blob/v2.10.16/src/loader.ts#L246-L247)不能直接说明这版模块引擎的行为。

[下一篇 · 亲手把 Vite 开发入口换成生产产物](12-vite-lab.md) · [复核经典脚本、DOM 与销毁读数](13-sandbox-lab.md) · [回目录](README.md)
