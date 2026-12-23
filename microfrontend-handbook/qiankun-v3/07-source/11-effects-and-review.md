# G11 怎样判断一次沙盒故障应该改在哪里

[七篇目录](../README.md)　/　G 篇　qiankun 3.1.0 源码验证与维护　/　4 节

<a id="g11-1"></a>

## G11.1 插件生命周期

先修　[G6.4 停用与销毁](06-classic-sandbox.md#g6-4)　·　[G8.4 动态扩图与回收](08-esm-publish.md#g8-4)　·　[G10.4 卸载和恢复](10-style-patches.md#g10-4)　·　[F8.4 回填第二篇](../06-qiankun/08-effects-and-limits.md#f8-4)

给阅读器加两个隔离插件 P 和 Q。P 提供订阅表，Q 依赖这张表。退出时如果 P 先清表，Q 就失去逐一退订的依据。由此推出一个次序要求，安装 P → Q，释放 Q → P，恢复时又必须 P → Q。下面从 `packages/sandbox/src` 检查框架怎样做到。

`patchers/types.ts:8-50` 将工作拆成三种函数。安装返回 Free，Free 解除本次效果并返回异步 Rebuild，最终 dispose 才放弃长期持有的状态。安装期需要容器时调用 getContainer，不能假设下一轮还是同一元素。`patchers/index.ts:13-60` 先排周期任务、窗口监听、特定历史监听，有容器隔离时再加 dynamicAppend。自定义插件接在默认项后。只有最后这个内置插件还提供入口前的 bootstrap。阅读器导出的 bootstrap 是另一条调用链。

给 P、Q 的每个钩子加记录。下表为本地 3.1.0 手动加载的实测，省略内置项。b、m 分别代表插件 bootstrap 和 mount，减号表示对应的 Free，加号表示 Rebuild。

```text
首次打开      P b  Q b    P m  Q m
退出          Q -m P -m   Q -b P -b
重开          P +b Q +b   P m  Q m   P +m Q +m
再次退出      Q -m P -m   Q -b P -b
永久销毁      Q dispose   P dispose
```

`core/sandbox/index.ts:109-166,220-229` 的 releaseSideEffects 逆序调用 Free，把返回的恢复函数插在数组开头。这样恢复数组又回到正序。每次成功恢复才移去当前项。447-531 行先恢复入口阶段，安装本轮挂载补丁，最后恢复上次挂载留下的工作。反复退出时若没有新活动，不能用空数组覆盖上次记录。

让 Q.mount 抛错。实际轨迹为 `P b → Q b → P m → Q m 抛错 → P -m → Q -b → P -b → 挂载拒绝`，随后显式销毁得到 `Q dispose → P dispose`。Q 没交回 Free，所以 Q 自己在抛错前已安装的资源必须自行回滚。dynamicAppend 正是在重挂样式失败时先调用自己手中的 free。366-386、403-443 行还处理更早的安装失败与销毁时仍有操作在途的情况。终止钩子要容忍准备不完整，清理某一项失败时仍要尝试其余项。

<a id="g11-2"></a>

## G11.2 定时器和事件

先修　[G11.1 插件生命周期](#g11-1)

先追一个周期任务。`patchers/interval.ts:6-29` 用安装前保存的原方法申请 ID，把 ID 放到本轮数组。清除时用 filter 生成新数组。退出时 forEach 仍在旧数组上遍历，下一项不会向前移。结束后恢复方法，返回的重建函数不重启任务。

为什么入口里保存的 `const f = window.setInterval` 在 mount 中被调用却没被登记？替换属性只会影响后来读取该属性的人。Classic 本例的裸名在调用时经作用域查找，ESM 入口的同名局部绑定却可能在求值时已经取得旧函数。挂载后再读 window.setInterval，两种产物的本次实测都能清除。把懒加载模块挪到挂载后才求值，结论需要重新验证。

`patchers/windowListener.ts:17-73,75-109` 为每种事件保存原始回调、实际回调和选项。查找时比较原始回调和 capture，once 的包装还要在触发后移出记录。主动 remove 需要拿回真正交给浏览器的函数。与定时器的区别在于这里的删除对当前数组执行 splice，后面将用两条登记暴露差异。

`patchers/historyListener.ts:16-64` 只在存在可调用的 window.g_history.listen 时包装它。登记时同时记录监听与原库返回的退订函数。主动退订从两张表移除对应项，退出时解除余下订阅，重开时经当时的 listen 重新登记，使下一轮还能跟踪。这段没有给两栏各创建一份 history。

<a id="g11-3"></a>

## G11.3 分层定位

先修　[G11.2 定时器和事件](#g11-2)　·　[G2.4 失败与诊断](02-single-spa.md#g2-4)　·　[G3.4 失败释放](03-orchestration.md#g3-4)　·　[G5.4 顺序和所有权](05-assets.md#g5-4)

本次用同一套 Classic 产物搭一个故障现场。宿主页先放 `<main class="page">90</main>`，然后依次放左、右两个空容器。两次手动加载都叫 reader，入口相同，打开 `sandbox.styleIsolation`。每份 HTML 有 head，外部脚本以 entry 标记。主应用传入 role 与记录函数 send。业务 mount 的核心如下，首次保留空的业务 unmount。

```js
async function mount({ role, send, container }) {
  const page = document.createElement('div')
  page.className = 'page'
  page.textContent = role === 'A' ? '7' : '42'
  container.appendChild(page)
  const sheet = document.createElement('style')
  sheet.textContent = '.page { color: ' + (role === 'A' ? 'red' : 'blue') + ' }'
  document.head.appendChild(sheet)
  if (role === 'A') {
    document.querySelector('.page').textContent = '8'
    window.addEventListener('reader:tick', () => send('x'))
    window.addEventListener('reader:tick', () => send('y'))
  }
}
```

等 A 挂载后再打开 B。先记录三处节点身份、文字、样式表内容与计算颜色。再由 H 派发一次 reader:tick，等待 A.unmount()，派发第二次，等待 A.mount()，派发第三次。每轮分开记。若调用本身已拒绝，先查触发的是正常退出还是安装失败补偿。若样式里根本没有作用域，先查选项与浏览器能力。只有确认走过包装且输入满足它的条件，才能进一步判断框架缺陷。

<a id="g11-4"></a>

## G11.4 毕业案例

先修　[G11.3 分层定位](#g11-3)

### 案例一　A 关闭后仍响应快捷事件

Chrome 159 实测三轮分别为 `x y`、`y`、`y x y`。在 windowListener 的 free 内，数组起初为 [x,y]。访问下标 0 删除 x，y 移到下标 0。forEach 下一次看下标 1，已经没有元素。表随后清空，浏览器却仍持有 y。重挂创建两条新闭包，旧 y 排在它们前面。

框架修复假设是在独立快照上遍历，仍经原移除逻辑取回 once 包装。业务可立即保存原函数并在退出时逐个移除。回归要测 0、1、2、3 个不同回调，同函数不同 capture，已经触发的 once，主动移除一项，再加 B 的同名事件。只测重复注册同一个函数会被去重，无法复现。

### 案例二　A 翻页改了 H 的正文

实测 H、A、B 文字为 `8 / 7 / 42`。`patchers/dynamicAppend/forStandardSandbox.ts:225-242,307-329` 的 buildQuerySelectorWrapper 特判 head、body。普通 .page 仍交给真实 Document 查询，按文档顺序先选中了 H。两栏的 window.page 即使完全独立，也不能改变这个节点的身份。

修复位置在阅读器。直接保留 page 引用，或使用 container.querySelector。把宿主移到两栏之后只会让问题暂时消失。回归交换容器顺序、先开 B、换元素重挂，并保留虚拟 head 与确实需要访问宿主的接口。强行改写所有选择器会改变其他使用者的查询语义。

### 案例三　A 与 B 都变成蓝色

两张 style 分别在各自的 head 内，计算颜色却都是 `rgb(0, 0, 255)`。`core/sandbox/container.ts:23-25` 的 createStyleIsolationOpts 只用应用名生成根。`packages/shared/src/assets-transpilers/style.ts:150-171` 将两条规则包进相同的 `@scope ([data-name="reader"])`。B 有额外实例编号，根选择器没有用它。两栏都匹配两条规则，在本例相同优先级、相同作用域距离下，靠后的蓝色胜出。

对照组给两栏不同名称即可分色，但会改变按名称复用与批量卸载的范围。若产品要求同名独立皮肤，框架设计还需让实例标记贯穿根、静态与动态样式、样式缓存、动画和重挂记录。回归同名、不同名、嵌套、反序挂载、移除 B 和同一程序换元素。不能只在容器上多加一个属性。

### 本章验收

同一测试页改用业务逐项退订、容器内查询、reader-A 与 reader-B 两个名称后，本地复测得到 `x y / 空 / x y`，文字 `90 / 8 / 42`，两栏红、蓝。三项分别对应本版本的清理缺陷、应用选错查询根、同名作用域粒度限制。已验证的是应用侧对照，框架改动仍为修复假设。

<details>
<summary>本章源码定位 · 展开文件范围</summary>

把沙盒容器、插件与具体补丁放在同一条时间线上。回到 G2 与 G3 核对退出原因。

- `packages/sandbox/src/core/sandbox/container.ts`
- `packages/sandbox/src/core/sandbox/index.ts`
- `packages/sandbox/src/core/sandbox/types.ts`
- `packages/sandbox/src/patchers/historyListener.ts`
- `packages/sandbox/src/patchers/index.ts`
- `packages/sandbox/src/patchers/interval.ts`
- `packages/sandbox/src/patchers/types.ts`
- `packages/sandbox/src/patchers/windowListener.ts`

</details>

---

[← G10 一条 CSS 规则从哪里来，到哪里失效](10-style-patches.md)　·　[七篇目录](../README.md)　·　[回到沙盒验收表](../02-isolation/05-resources-and-trust.md#b5-5)
