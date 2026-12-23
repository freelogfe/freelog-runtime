# 13 双插件实验室，怎样验证同一个名字落在了哪里

[上一章 · 三种执行路径](12-sandbox-principles.md) · [Vite 交付物与热更新](12-vite-lab.md) · [MicroApp 课程](../microapp/README.md) · [qiankun 3 课程](../qiankun-v3/README.md)

阅读器 A 先写 7，播放器 B 后写 42，宿主 H 原有 90。**最有用的一次测量发生在 B 写入之后，再让 A 读一次。** 如果只记录各自刚写完的瞬间，三条路径都可能交出正确答案。

本章说明如何复核前一章的读数。这里的 33 项都围绕这一对合成插件，和 [05 的 33 个场景](05-js-lab.md) 是两套独立实验。没有连生产节点、登录站、授权接口或用户数据。

## 1. 先做一次小实验

随课离线页的前两页运行浏览器原生模型，后两页读取框架实测记录。也可以只用下面的输入和表格手算。

1. 选默认 with 与裸赋值。猜 A 写完、B 写完、关 A 后三次宿主读数。
2. 把两份脚本都改成显式属性写。其他条件保持不变，先检查 H，再查 A。
3. 加入 `scopeProperties`。A、B 都能读回自己的数后，再比较关 A 的瞬间。**先写对值与后来能清掉值是两个问题。**
4. 换 qiankun。先看进度，再去看播放器节点的真实容器。只换查询起点，复测关闭 A。

| 场景 | A 写完的 H | B 写完的 H | B 写完，从 A 读 `[裸名, 属性]` | 关 A 后再读 A | 此时 B 的节点仍连接 |
| --- | --- | --- | --- | --- | --- |
| with-bare | 7 | 42 | [42,42] | [42,42] | 是 |
| with-member | 90 | 90 | [7,7] | [90,90] | 是 |
| scope-bare | 90 | 90 | [7,7] | [7,7] | 是 |
| scope-member | 90 | 90 | [7,7] | [90,null] | 是 |
| iframe-member | 90 | 90 | [7,7] | [7,7] | 是 |
| q-member | 90 | 90 | [7,7] | TypeError | 否 |
| q-container | 90 | 90 | [7,7] | TypeError | 是 |

`null` 是探针用 `?? null` 记录的空值。旧函数保留在宿主中，故意延长引用寿命。读数能说明旧函数还看得到什么，不能推算浏览器何时回收内存。qiankun 的 TypeError 也只对应这次访问所经过的路径。

为什么 scope 的两行在销毁后分叉？在本地 with 里，裸名先问 `with` 接收的对象 T，显式属性写才经过窗口代理 P。两次都能把值放进 T，只有经过登记逻辑的写入才由对应的清理分支删除。删除之后裸名在 T 上找不到，继续向外得到 90。P 对指定的局部键仍限制回退，所以属性结果为空。按 [with 第 09 章](../microapp/09-with-bindings.md) 画出这两条路径，可以只靠源码推导最后一格。

## 2. 把变量缩减到一行

每个场景都是全新页面。先缓存宿主原生 `Node.prototype.getRootNode`，取到 `main` 和 `aside` 两个独立容器，随后才装载框架。A 用 `/reader/`，B 用 `/player/`。两个入口都提供 `<div class="spot"></div>` 和各自的外部入口脚本。用以下骨架重建经典脚本的观测点。

```js
// 这是入口代码的测量片段。在两份独立脚本中把 7 分别换成 7、42。
const boot55 = [typeof progress55, window.progress55 ?? null]
progress55 = 7
const read55 = () => [progress55, window.progress55 ?? null]
// mount 把 boot55 和 read55 交给宿主，由宿主决定何时再读。
```

| 后缀 | 改动 | 用来排除的解释 |
| --- | --- | --- |
| bare | 无声明写，宿主已有该键 | 两个沙盒都能看到已有键，就都会改宿主吗 |
| member | 换成 `window.progress55 = 7` | 裸名查找是否真的等价于访问窗口代理 |
| declared | 换成 `var progress55 = 7` | 声明提升发生在哪层函数，写前 `typeof` 是什么 |
| missing | 恢复裸写，H 不预置键 | 首次写和第二次写开始时，外层键集合是否一致 |
| shared | 用 member，向两边直接传同一个 `bus`，各写其 position | 不同全局环境是否自动复制入参 |
| owned | 保持 shared 写法，每次传 `{...bus}` | 本例只有数值字段，浅复制能否隔开第一层 |

上述 6 项各跑 4 遍。`with` 使用本地默认沙盒，`scope` 是给 with 加 `plugins.global[0].scopeProperties = ['progress55']` 的策略对照，`iframe` 在每次 render 时启用 iframe，`q` 用 qiankun 3.1.0 默认 `loadMicroApp`。scope 仍属于 with。MicroApp 统一指定同源 `iframeSrc`，子应用通过 `microApp.getData()` 取参数并提供 UMD 钩子。qiankun 子应用导出生命周期并接收 props。

另外再跑三组，合计 `4 × 6 + 2 + 3 + 4 = 33`。

- `ifirst-member`、`wfirst-member` 对调两种 MicroApp 沙盒的先后次序，检查各自的构造器、根与插入位置。
- `with-container`、`iframe-container`、`q-container` 只改变选择器起点。MicroApp 用事先传下去的容器，qiankun 用 mount 收到的 container。
- `iframe-module`、`q-module`、`native-module`、`with-module` 共同检验静态导入、动态导入和模块内状态。native 是同一宿主文档直接 import 的基准。

## 3. 复核一条看似矛盾的记录

打开 `cases["q-missing"].trace`，先盖住最后两行。

```json
[
  ["reader", ["undefined", null], [7, 7], 7],
  ["player", ["number", 7], [42, 42], 7],
  ["both", [7, 7], [42, 42], 7],
  ["closed", "TypeError", [42, 42], 7]
]
```

前两行是 `[应用, 写前, 写后, H]`。A 写前 H 没有此键，裸名没有被接住，第一次赋值落在外面。B 启动时面对的世界已经变了。现在有这个名字，B 的写入能走自己的代理，H 仍为 7。若把 H 预先设为 90，会得到 [q-bare 那一行的结果](12-sandbox-principles.md)。这个顺序差异可以用 [qiankun 经典脚本的作用域推导](../qiankun-v3/04-techniques/02-global-sandbox.md) 重算。

后两行是 `[阶段, A.read(), B.read(), H]`。MicroApp 对仍挂载的 A 执行 `unmountApp('reader', {destroy:true})`，qiankun 等待 A 的 `unload()`。两个 unmount 钩子均为空，避免把业务主动清理误记成框架能力。最后再读 A 时只将抛出的异常记为名称。B 保持运行。

**检查对象与节点要另看 snap。**

| 字段 | 实际测量 | 为什么要单列 |
| --- | --- | --- |
| reader / player 下的 hostArray、hostWindow、hostDocument | 把应用看到的值交回宿主做全等比较 | window 和 document 有代理，单看它们不等于宿主对象，无法推出独立 Realm |
| nativeRoot / publicRoot | 宿主预存的原生方法与节点当前公开方法分别取根，再与宿主 document 比 | iframe 的两次读数为 true / false，需区分浏览器节点树与框架暴露的值 |
| mark / slot / actualSlot | 节点标记、预期容器是否包含它、两个容器中谁真的包含它 | 标记不能代替父子关系 |
| originalBus / bus | 是否与宿主原始对象相同，及 A、B、H 最终读数 | shared 得 [42,42,42]，owned 得 [7,42,90]。继续加嵌套对象就要重新检查共享引用 |
| connected | 关闭 A 后依次读两个 span 的 isConnected | 结合还在场的容器判断。另见 [UMD 保留文档反例](../microapp/03-instance-and-cleanup.md) |

例如 q-member 的 `player.actualSlot` 是 reader。两个同名节点同时存在时，普通选择器取到了宿主文档里的第一个匹配。q-container 把起点换到容器后，`player.actualSlot` 回到 player，`connected` 从 `[false,false]` 变为 `[false,true]`。源码可直接核对 [document 查询特判](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L225-L245)。这一步没有改 JS 沙盒。

## 4. 模块实验单独看哪四个量

两份入口都从 `../lib/clock.js` 获取 tick 和 measure。宿主只让 A 调用一次 tick，再分别让 A、B 动态加载 `../lib/lyrics.js`。歌词同样导入 clock。禁用 HTTP 缓存，记录服务端实际收到的路径。

| 场景 | A 和 B 的 measure | 两边歌词回读 | tick 全等 | clock / lyrics 请求数 |
| --- | --- | --- | --- | --- |
| native-module | [1,42] / [1,42] | 各自等于前一列 | 是 | 1 / 1 |
| iframe-module | [1,7] / [0,42] | 各自等于前一列 | 否 | 2 / 2 |
| q-module | [1,7] / [0,42] | 各自等于前一列 | 否 | 1 / 1 |
| with-module | A 入口语法失败，没启动 B | 未执行 | 未测 | 0 / 0 |

每对数字分别是模块计数和窗口属性。`network` 回答服务器收到了几次请求，函数身份与一次递增后的交叉回读才回答状态是否共享。要看实现差别，回到[模块图对照](12-sandbox-principles.md)和 [MicroApp 加载过程](../microapp/02-source-and-cache.md)。

**不要把超时当成根因。** with-module 最先在控制台出现 `SyntaxError: Cannot use import statement outside a module`，堆栈含 `new Function` 和 `code2Function`。请求只有 reader HTML 和 entry.js。3,200 ms 时实验器停止等待，记录 `fail: "timeout"`。缩短超时无法修正 [入口选择](../../packages/micro-app2/src/source/scripts.ts#L43-L46)。该结果只覆盖这份保留静态 import 的入口。

## 5. 复跑和质疑结论

随课材料 `microapp-principles.zip` 独立于运行时工程。解压到临时工作目录。只复核原始数据需要 Node.js 22，重新装载框架还需本地仓库、独立的 qiankun 检出、已安装的 esbuild、Chromium 浏览器及构建脚本列出的依赖。详情见包内 README。

```powershell
node check.mjs
$repo = 'D:/appinside/freelog-runtime'
node build.cjs $repo
node run.mjs $repo with-bare scope-member iframe-member q-container iframe-module q-module with-module
node check.mjs part-chrome-159.json
```

最后一行文件名按本机浏览器产品和主版本替换。完整复跑去掉场景参数，会写同名记录，请使用工作副本。实验脚本仅监听回环地址。复核时先读 `host.mjs`，再读 `entry.js` 或 `module.js`，最后看 `check.mjs` 的判断。另附 `with/`、`frame/`、`lifecycle/` 三套分章练习，单独计数。

| 基线 | 记录 |
| --- | --- |
| MicroApp | [本地构建基线](../microapp/07-版本基线.md)，实际加载 `packages/micro-app2/lib/index.esm.js`，SHA-256 为 `e2fbbef4c38ac26a4839f9fea0f0a03832dda81e7f6b73282e851282e72f1a36` |
| qiankun | [固定提交](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/index.ts)，esbuild 0.21.5 生产模式打包，SHA-256 为 `4afc60644f4b759349f877810dfefa4b0d672ca163103515bc5325b63ca51f72` |
| 浏览器 | Chrome 159.0.8154.113、Edge 139.0.3405.102，均为 Chromium。新页面，1440 × 1080，回环服务，资源 no-store |
| 验证 | 每个浏览器各 33 条场景、879 项读数断言，包含预期的静态导入失败。两份记录共 1,758 项。未验证 WebKit、Firefox、生产 CSP 或完整产品页面 |

最后留一个可证伪的练习。把 shared 用的对象改为 `{ state: { position: 90 } }`，插件改写 `bus.state.position`，owned 仍只复制外层。预测哪个格子先改变，再同步调整读取函数和断言。这个变体没有计入上述读数。

[回到三路原理对照](12-sandbox-principles.md) · [从零重做两套沙盒](../microapp/00-principles.md) · [对照目录](README.md)
