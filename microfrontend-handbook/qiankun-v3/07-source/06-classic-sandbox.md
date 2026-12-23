# G6 一次 window 写入经过了哪些真实对象

[七篇目录](../README.md)　/　G 篇　qiankun 3.1.0 源码验证与维护　/　4 节

以 F4 的 A 为例，在浏览器里给四个对象取短名。H 是默认宿主，T 是 A 自己存属性的对象，V 是代理，C 是管理这次执行的实例。读代码时只做一件事，每遇到一个 window，就写出它此刻究竟指向谁。路径相对本地 qiankun 3.1.0。

<a id="g6-1"></a>

## G6.1 对象创建

先修　[G5.3 资源转换](05-assets.md#g5-3)　·　[F4.4 停用和撤销](../06-qiankun/04-classic.md#f4-4)

先把创建顺序画出来。StandardSandbox 继承 Compartment，先执行父类构造，再安装浏览器专用属性。

```text
loadApp → createSandbox → createSandboxController
                            └ new StandardSandbox
                                  ├ super(...) → new Membrane → T、V、revoke
                                  │            → 在原生全局对象登记 V
                                  └ defineUnshadowableGlobals → 把标准属性装到 T
```

1. `packages/qiankun/src/core/loadApp.ts` 第 239–268 行把容器获取函数、globals、incubatorContext、资源转换与模块环境交给控制器。最终交给应用钩子的 global 取自 sandboxInstance.globalThis，也就是 V。
2. `packages/sandbox/src/core/sandbox/index.ts` 第 232–255、322–339 行创建控制器，把当前 sandbox 的 transformClassicScript 和模块门面装进节点转换参数。这样同一加载器可以处理 A 的节点，也可以处理 B 的节点，调用者显式携带了实例。
3. `packages/sandbox/src/core/sandbox/StandardSandbox.ts` 第 6–41 行的 omitReservedGlobals 先过滤 window、self、globalThis、hasOwnProperty、eval、top、parent、document。传 `globals: { initial: 7, window: {} }` 时只有 initial 按普通注入值进入父类。
4. `packages/sandbox/src/core/compartment/index.ts` 第 30–40、82–105 行创建排除表和膜，找一个空闲的序号，将 V 写入 `nativeGlobal[this.id]`。这与 incubatorContext 的概念不同，前者供浏览器执行的包装脚本寻址，后者供属性回退。默认都用宿主窗口。
5. `packages/sandbox/src/core/membrane/index.ts` 第 140–157、404–414 行把 globals 中的值或描述符安装到普通对象 T 上，创建可撤销代理。directGlobalKeys 初始包含 initial。回到 StandardSandbox，第 57–109 行安装别名等描述符，膜第 367–376 行将它们也加入直接读取集合。

在顶层宿主，window、self、globalThis 都由 getter 返回当前 V。top 和 parent 有条件，宿主自己在 iframe 中时会返回实际对应的外层引用。document 初始放入原始文档，留给 DOM 插件替换。eval 也在这里作为兼容属性提供，包装脚本的执行路径并不调用它。

<a id="g6-2"></a>

## G6.2 名字进入代理

先修　[G6.1 对象创建](#g6-1)

假定槽位编号为 12。把以下三句当原始外链文件。为了看清作用域，省略生命周期导出、其它预解构名和调试注释，按 `packages/sandbox/src/core/compartment/index.ts` 第 296–304、319–331 行生成的结构把它展开。

```js
;(function (compartmentGlobalThis) {
  if (!compartmentGlobalThis) return
  ;(function () {
    with (this) {
      const { window, self, globalThis, document } = this
      // 以下三句为业务输入
      window.page = window.initial
      window.next = () => ++page
      window.check = () => [this === window, page]
    }
  }).call(compartmentGlobalThis)
})(window.__compartment_globalThis__12__)
```

最下方的 window 处在生成的外层代码，读到 H。进入内层函数后 this 是 V。块内 window 的初始化来自 `this.window`，即 T 上返回 V 的 getter。若把右侧误写成 window，当前 const 自己就会触发暂时性死区。

with 的对象记录查找某个名字时先问 has，命中还要检查 `Symbol.unscopables`。Compartment 第 40、96、149–163 行有两种处理。默认 ES2015 名和两个动画帧函数先加入排除表，也进入预解构名单。显式安装的标准名字会从排除表删除，加入预解构名单前部。**块内有同名 const 时优先命中块环境**，排除表只在查找走到 with 时生效。page 不在预解构名单，自增才会经过对象环境。

再做一次可复现的变体。新开 F4 测试页，在宿主加载前加 `window.existingPage = 90`，将下列代码插入 source 内的 `window.reader = …` 之前。挂载后在宿主执行 `console.log(...a.inspect(), window.existingPage)`。

```js
var privatePage = 3
var existingPage = 7
window.inspect = () =>
  [privatePage, existingPage, window.privatePage, window.existingPage]
```

| 版本 | 两个裸名 | V 的两个属性 | H 的 existingPage |
| --- | --- | --- | --- |
| 如上 | 3、7 | undefined、7 | 90 |
| 去掉宿主预置 | 3、7 | undefined、undefined | undefined |
| 保留预置，两个 var 都换 let | 3、7 | undefined、90 | 90 |

var 先在内层函数建立绑定。执行带初始化器的语句时还要按当前位置解析赋值目标。查 privatePage 时，with 的两侧都没有它，所以写进函数绑定。查 existingPage 时，H 上存在该名，has 命中，最终写进 T。改用 let 就在更近的块环境中完成初始化。只看声明提升，算不出这张表。

外链路径还有一层时序。`packages/shared/src/assets-transpilers/script.ts` 第 187–247 行取回源码，前置 q:bse 事件，创建 Blob 并交给浏览器。监听器核对 currentScript 身份后恢复原 src 并释放对象 URL。`packages/loader/src/index.ts` 第 156–170、287–315 行在调用原有 load 回调前先获取入口结果，防止回调执行其他脚本改掉最后写入的键。

<a id="g6-3"></a>

## G6.3 膜的真实行为

先修　[G6.2 名字进入代理](#g6-2)

以下行号均指 `packages/sandbox/src/core/membrane/index.ts`。在 A 运行第一句和第一次翻页时画出轨迹。

| 操作与行号 | 决定分支的条件 | 此例的结果 |
| --- | --- | --- |
| get，215–259 | 先看排除表、受屏蔽内部键、直接读取名单、共享名单，再选实际对象 | initial 属于直接名单，读取 T.initial 得到 7 |
| set，158–213 | 活动中且非白名单。T 没有 page，H 已有可写、可配置数据属性 | 在 T 定义同名属性，保留可枚举和可配置特征。记录 modifications、latestSetProp，通知订阅者 |
| has，261–267 | 内部屏蔽之外，任一侧存在即命中 | 自增时 T 有 page |
| get、set 重入 | 普通读取命中 T，第二次写已是自有属性 | 取得 7，计算 8，写入 T，最新键变为 page |

latestSetProp 记录的是最近经过活动 set 分支的键。它没有比较前后值，定义属性和删除也没有把自己的键写到这里。不能把它当成完整的变更日志。第 28–59 行的共享名单包括 System 和 __cjsWrapper，开发模式还为 React 刷新等保留例外。

继续沿 F4 的 readerEdition 例子查剩余四个处理器。

- 第 269–299 行 getOwnPropertyDescriptor 发现 T 无该键而 H 有可配置属性，登记 `descriptorTargetMap[readerEdition] = globalContext`。第 310–333 行 defineProperty 按这条记录调用 `Reflect.defineProperty(H, …)`。没读过描述符且宿主该键可配置时，默认走 T。
- 若 H 是不可配置属性，代理不能凭空报告 T 上有同等约束。第 416–433 行先把属性按描述符建立在 T 上。遇到访问器还会在 propertiesWithGetter 记录，普通 get 会选 H 作为读取对象，避免让浏览器 getter 接收到不合适的 this。
- 第 302–308 行 ownKeys 合并两侧并去重。第 335–356 行 deleteProperty 针对 T，删除可配置的 page 后，再读可重新看见 H 的 90。第 358–361 行 getPrototypeOf 取宿主原型。setPrototypeOf、isExtensible、preventExtensions、apply、construct 没有对应的处理器。

最后跟进一次 `a.fetch`。符合原生属性判断且未冻结的函数才进入重绑定路径，fetch 特选 nativeGlobal。`packages/sandbox/src/core/utils.ts` 第 16–69 行用目标、接收者、原函数三层弱映射缓存包装。调用时把接收者设为真实目标，直接参数里恰好等于代理接收者的也替换为真实目标。普通对象中的嵌套引用不会递归转换。

<a id="g6-4"></a>

## G6.4 停用与销毁

先修　[G6.3 膜的真实行为](#g6-3)

`packages/sandbox/src/core/sandbox/index.ts` 第 447–478、498–529 行说明恢复时先 active，再重建副作用。暂时卸载则先保存重建函数，再 inactive。StandardSandbox 第 43–55 行最终落到膜第 379–386 行的 unlock 和 lock。

锁定时 set 在第 212 行返回 true，普通可写的 page 不变。对照 defineProperty 第 323–332 行，实际定义发生在判断 locking 之前。deleteProperty 第 343–352 行同理。锁在这两处只影响通知。F4 里停用后还能定义并删除 mark，正好复现这两条路径。

完整释放走控制器第 435–443 行和 Compartment 第 275–293 行。先删除宿主槽位，取消待执行任务，再释放模块引擎，在 finally 中撤销膜。包装开头为何检查参数？若已排队的脚本迟到，槽位会是 undefined。非严格函数直接 `call(undefined)` 会把 this 替换成真实全局对象，提前返回堵住了这个分支。

### 本章验收

对照 F4，先调用 saved 得 8，停用后再调用返回 9 而存储仍是 8，定义 mark 成功，撤销后 saved 抛 TypeError，旧 prefs 仍可修改。分别能在“活动 set”“锁定 set”“独立 defineProperty”“已撤销代理”“没有经过代理的直接引用”这五条路径中找到原因。

<details>
<summary>本章源码定位 · 展开文件范围</summary>

核实普通脚本的全局身份、执行包装和对象代理，文档读取联读 G9。

- `packages/sandbox/src/consts.ts`
- `packages/sandbox/src/core/compartment/globalProps.ts`
- `packages/sandbox/src/core/compartment/index.ts`
- `packages/sandbox/src/core/compartment/types.ts`
- `packages/sandbox/src/core/globals.ts`
- `packages/sandbox/src/core/membrane/index.ts`
- `packages/sandbox/src/core/sandbox/StandardSandbox.ts`
- `packages/sandbox/src/core/utils.ts`
- `packages/sandbox/src/index.ts`
- `packages/sandbox/src/utils.ts`

</details>

---

[← G5 一次资源请求如何被复用、改写和释放](05-assets.md)　·　[七篇目录](../README.md)　·　[G7 一个 Vite 文件如何变成可执行的沙盒模块 →](07-esm-rewrite.md)
