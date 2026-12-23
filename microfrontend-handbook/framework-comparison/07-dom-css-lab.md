# 07 DOM 与 CSS 沙盒的 75 个实验

[对照目录](README.md) · [先看业务案例和底层解释](06-dom-css.md) · [上轮 JavaScript 记录](05-js-lab.md)

**75 个场景 × 2 个浏览器，共 150 份记录，1,538 项断言。** 两次全量采集的场景数据一致，包括预期发生的错误、规则丢失和残留。核对结果说明这些行为可复现。断言数不代表独立功能数，也不代表所有行为正确。

## 1. 读懂编号和输入

| 前缀 | 使用的实现 | CSS 开关 |
| --- | --- | --- |
| with- | MicroApp，经典入口、UMD 钩子、iframe 关闭 | 常规默认前缀 |
| iframe- | 同一 MicroApp，独立执行窗口，iframeSrc 指向本站空文档 | 常规默认前缀 |
| q- | qiankun 3.1.0，手动 loadMicroApp、经典入口 | 显式开启 `sandbox.styleIsolation: true` |
| plain- | 同一 qiankun 与同一应用 | 使用框架默认配置，CSS 隔离关闭 |

`shadow` 组单独启用 MicroApp 的 `shadowDOM: true`，此时不使用上述前缀。下表前 21 个后缀各跑 with、iframe、q 三条路径，共 63 个场景。再加 3 个 plain、2 个 shadow 和 7 个 React 监听对照。

| 后缀 | 只看哪个动作 | 记录字段 |
| --- | --- | --- |
| owner | 使用 body、节点的 ownerDocument.body、查询集合中的 body、微任务后的 body | nodes、left、patched、rest |
| factory | 宿主先造节点，调用应用保存的函数追加 | nodes、effect、left |
| move | B 把 A 的 style 原样追加进自己的 head | beforeRules、rules、moved、drop、back |
| selector | 静态入口 6 条规则和一个动画 | first、extra、rules |
| insert | 9 种插入样式的方法 | first、rules、last |
| rewrite | 空表赋值、data-styled、CSSOM、二次赋值 | first、next、back |
| nested | 把 B 挂到 A 内的 slot | box、hits、after |
| replay | 删除两种表，并保留纯文本、纯 CSSOM 与混合表 | next、away、back、warm |
| link | 两个动态外链分别用两种删除方式 | trace 中的 identity、next、back |
| toast | 小说和分享插件的原始提示函数 | trace 中的 toast、both |
| local | 统一改到宿主传入的外层槽位 | both、single、gone |
| inside | 再改到入口中的内部业务根 | both、single、gone |
| vue | 两个 Vue Teleport 都使用字符串 #modal | both、single、tele 回调 |
| target | 同一渲染，改传实例内的 Element | 同上 |
| portal | React Portal 使用 body，有裁切 | view、scoped、input、afterClick |
| free | 取消容器变换与裁切 | 同上 |
| explicit | 保持裁切，Portal 传内部 #modal 元素 | 同上 |
| dialog | 原生模态框，有裁切 | 同上，另查 focusBack |
| popover | 原生非模态浮层，有裁切 | 同上 |
| effects | 退出后放行 Promise，触发外部节点监听 | live、gone、listeners |
| clean | 配对释放并禁止旧回调提交 | 同上 |

`plain-selector`、`plain-insert`、`plain-nested` 用来排除“样式没生效”。`with-shadow`、`iframe-shadow` 改变根的种类。第 6 节列出其余 7 组。

## 2. 复跑所需基线

- [MicroApp 本地基线](../microapp/07-版本基线.md)使用 `packages/micro-app2/lib/index.esm.js`，SHA-256 为 `e2fbbef4c38ac26a4839f9fea0f0a03832dda81e7f6b73282e851282e72f1a36`。
- [qiankun 3.1.0](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/package.json)使用 `0a4121cda4af4608729dadc83c2c4a879cd4513e`，从仓库 TypeScript 入口构建，SHA-256 为 `4afc60644f4b759349f877810dfefa4b0d672ca163103515bc5325b63ca51f72`。工具链和依赖摘要校验同[第 49 轮](03-browser-lab.md)。不同路径的打包注释可能改变产物摘要。
- React、ReactDOM 使用工作区的 18.3.1 生产构建。Vue 使用 docs 包的 3.5.17 runtime.global.prod。每个测试入口在应用环境里执行自己的代码。没有把宿主已经执行过的 ReactDOM 直接传给子应用。
- [小说主题](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/components/toast/toast.tsx#L3-L20)与[分享插件](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【1】share-widget/src/utils/common.ts#L1-L17)由固定提交抽取函数、去掉导出并转译 TypeScript。保留原有 2 秒定时器，消息只传普通字符串。两次挂载、关 B、关 A 均在计时结束前观察。未验证定时器自然到期的删除路径。
- [漫画阅读器](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【2】comic-theme/src/components/reader-header.vue#L33-L43)只复用 Teleport 目标约定。React 按钮、dialog、popover、CSS 和副作用样本为受控页面。没有运行完整业务、真实登录、付费资源或线上插件。
- Node 22.18、esbuild 0.21.5、Chrome 159.0.8154.113、Edge 139.0.3405.102。两个浏览器均使用 Chromium，headless、1440 × 1080、DPR 1、独立临时配置、同源回环服务器、no-store。每个场景新文档，同一场景的普通复挂保留文档。

**实验包的使用方式。** 交付的独立压缩包内含脚本、两份 JSON 和 README，仓库中只收教程。仅核对记录时，解压后执行 `node check.mjs`。重新采集时在解压目录执行下列命令，传入带有相同工作区依赖和本地 qiankun 检出的运行时根，两个样例仓库与运行时并列。构建只向实验目录写入，缺少的三个构建包按锁文件校验。

```powershell
$repo = 'D:\appinside\freelog-runtime'
node build.cjs $repo
node run.mjs $repo with-portal iframe-portal q-portal
node check.mjs part-chrome-159.json
```

以上文件名对应本次 Chrome 主版本。完整采集省略场景参数，用 `HANDBOOK_BROWSER` 环境变量选择浏览器。`run.mjs` 负责生成入口、启动浏览器和坐标输入，`host.mjs` 决定每次观测时机，`child.js` 包含应用端干预。没有实验包也可按下面的输入重建关键差异。

## 3. 先确认归属，再测删除

宿主按文档顺序准备 `main`、`aside`、`#outside.probe51`。A 装在 main，B 装在 aside。每份入口都包含 head、`.probe51`、`#modal`、`#view`、`#slot`。nested 组单独把 B 放到 A 的 slot。入口脚本第一次 mount 注入测试资源，第二次 mount 只记次数。普通卸载用 MicroApp 的 `destroy: false` 或 qiankun 句柄 `unmount()`。完整退出用 `destroy: true` 或 `unload()`。

```js
// 在应用里按顺序执行，用不同 data-layer 区分这四个节点
const body = document.body
const first = document.createElement('div')
body.appendChild(first)
first.ownerDocument.body.appendChild(document.createElement('div'))
document.querySelectorAll('body')[0].appendChild(document.createElement('div'))
await Promise.resolve()
body.appendChild(document.createElement('div'))
```

| 条件 | with / iframe | q |
| --- | --- | --- |
| 四个节点实际位置 | 全在 A 内 | A、宿主、宿主、A |
| 完整退出后仍连接 | 0 | ownerDocument 和查询集合两项 |
| 宿主创建 style 与 i 后由应用追加 | 两者都在外，销毁后仍连接 | 两者都在 A，销毁后均断开 |
| 把已转过的 A style 交给 B | 在 A，A 仍有效 | 在 B，外 beta 内 alpha，A、B 都不命中 |
| 最后退出后七个原型方法与初始引用不同的下标 | 2、3、4、5 | 无 |

七项按 0 开始依次是 Node.appendChild、Document.createElement、Document.createComment、Element.insertAdjacentElement、DocumentFragment.append、DocumentFragment.prepend、CSSStyleSheet.insertRule，均指原型方法。只用它们核对[补丁恢复清单](../../packages/micro-app2/src/source/patch.ts#L795-L827)。方法引用不同无法证明内存持续增长，方法全恢复也无法证明外部监听已经删除。

**Shadow DOM 的对照。** body 追加应用按钮时两条路径都捕获 `TypeError: Illegal invocation`，栈首落在 [CreateApp.querySelector](../../packages/micro-app2/src/create_app.ts#L803-L809)。同一影子树里通过 shadowRoot 取得内部普通元素后追加成功。宿主的 7px 边框没有进入影子树，继承变量的值仍为 host。前者是节点查询的接收者问题，后两项是现有静态样式的计算结果。

## 4. 读 CSSOM，再读计算样式

先在外部和应用内各放一个同类探针。每种写法只声明一个专属的 `--标记: yes`。用 `getComputedStyle(node).getPropertyValue(name).trim()` 对照，读出是否真的有值。原始记录中 `outside` 为宿主，`a` 和 `b` 为两个内部探针，`null` 表示探针已不存在，空数组表示探针存在但没有这些值。

| 实验 | with / iframe 的宿主读数 | q 的宿主读数 | 反向核对 |
| --- | --- | --- | --- |
| selector | root51、html51 | 空 | plain 对外 6 项全有。q 应用内有 base51、is51、media51，动画改名为 __qk_alpha_pulse51 |
| insert | deep、inner | append、deep、inner、replace | 所有组应用内均为 9 项。plain 对外也为 9 项 |
| rewrite 第一次 | styled、rule | 空 | 两边内部有 empty、styled、rule、twicefirst |
| rewrite 再写 | styled、rule、twicelast | 空 | 下一轮文本替换发生在首次挂载后约 35ms，和首次赋值分开 |
| nested | 外部两项内边距均为 0 | 相同 | A 为 17 / 0，B 为 17 / 21。plain 三处都为 17 / 21，单位 px |

insert 组的 child 为 appendChild，append 为 append，frag 是 Fragment 直子，deep 是 Fragment 中 div 用 innerHTML 生成的后代，adjacent 是已连接 meta 锚点的 afterend，inner 是已连接面板的 innerHTML，nestedtext 是面板内先插空表再赋文本，before 为 insertBefore，replace 为 replaceChild。不要用单一写法给所有动态样式下结论。

| 恢复组 | 普通卸载前做什么 | with / iframe 复挂后 | q 复挂后 |
| --- | --- | --- | --- |
| replay | 保留 keep。removed 用 remove，explicit 用父级 removeChild。cssom 是空表插规则。mixtext 表再加 mixrule | keep、mixtext | keep、removed、cssom、mixtext |
| link | 等两个 link 的 load，direct 调自身 remove，mapped 调 head.removeChild | direct | direct |
| rewrite | 继续沿用第二次文本 | empty、styled、twicelast | empty、styled、rule、twicelast |

读取 `link` 的首次 identity，MicroApp 两项都是 false，qiankun 两项都是 true。看 next，MicroApp 的 direct 仍生效，qiankun 两项都已消失。只查看 back 会把替代标签和错误重放混为一谈。

## 5. 双实例和指针的复核方法

- `toast → local → inside` 依次使用原函数、宿主外槽、内部业务根。原函数 B 只在 q 组出现 `NotFoundError`。改外槽后，MicroApp 两条路径立即销毁仍各留两个提示。改内部根后，三条路径双开都有 A、B，关 B 只有 A，全部关闭后清空。
- `vue → target` 改变的是 Teleport 的 to 参数。q-vue 记录为 `[alpha,A] [beta,A]`，第二个按钮仍回调 beta。其余五组都是 `[alpha,A] [beta,B]`。
- 对浮层组把 main 设成 160 × 120，应用 `transform:translateZ(0)` 与 `overflow:hidden`。目标固定在 x = 190、y = 10。从矩形左上偏移 10px 读取 `elementFromPoint`，再让浏览器注入移动、按下、松开，最后调用节点 `click()`。`input` 是坐标输入阶段的 isTrusted 列表，`afterClick` 含后续脚本点击。两者均为自动化实验。

| 组别 | with | iframe | q |
| --- | --- | --- | --- |
| portal | 样式有、点不到 | 样式无、点得到 | 样式有、点不到 |
| free | 有、能点 | 无、能点 | 有、能点 |
| explicit | 有、点不到 | 有、点不到 | 有、点不到 |
| dialog、popover | 有、能点 | 有、能点 | 有、能点 |

坐标成功时 `input = [true]`，失败时为空。脚本点击总会再追加 false。dialog 三组在打开时都获得焦点，close 后都回到触发按钮。没有覆盖屏幕阅读器、移动端触摸、多层焦点陷阱或真实组件库全部控件。

## 6. 退出后再派发，查两种不同的监听

**第一种是应用在宿主兄弟元素登记的捕获监听。** 应用同时把 body 的 overflowY 写成 hidden，持有一个待决 Promise。完整退出后宿主放行 Promise，再派发事件。用浏览器调试协议 DOMDebugger.getEventListeners 独立读取该节点的注册。

| 路径 | hidden 留在哪里 | 迟到插入数 | 业务回调累计数 | 仍登记的捕获监听 |
| --- | --- | ---: | --- | ---: |
| with-effects | 宿主 body | 1 | 1 → 2 | 1 |
| iframe-effects | 宿主 body | 1 | 1 → 1 | 1 |
| q-effects | 外层 main | 1 | 1 → 2 | 1 |
| 三组 clean | 已恢复原值 | 0 | 1 → 1 | 0 |

**第二种是 ReactDOM 注册的 selectionchange。** 所有样本都有独立文档。notify 和 sleep 用显式内部目标。除了 vanilla 组不装 React，其余都先调用 React 根的 unmount。框架退出完成后再次派发，表中只统计宿主 document 的该类监听。

| 场景 | 改动 | 退出后登记数 | 退出后派发 |
| --- | --- | ---: | --- |
| with-notify | 完整销毁 | 1 | 没报错 |
| iframe-notify | 完整销毁 | 0 | 没报错 |
| q-notify | 完整 unload | 1 | 访问已撤销代理，TypeError |
| q-sleep | 只做普通 unmount | 1 | 没报错 |
| q-vanilla | 完整 unload，去掉 React | 0 | 没报错 |
| q-rootonly | 完整 unload，保留 React 普通按钮，去掉 Portal | 1 | 同样的 TypeError |
| q-release | 在 rootonly 上精确移除那一个监听 | 0 | 没报错 |

q-release 仅作为定位实验。在单应用页临时记录挂载期该事件的注册参数，挂载完成即恢复原入口。框架退出后用记录到的同一回调和选项移除，再发事件。避免把这个实验用的全局包装复制到共享宿主。q-notify 与 q-rootonly 每个浏览器各有一次预期异常，均已纳入断言。其余场景无未预期的控制台错误。shadow 与 toast 的演示异常在业务实验内捕获并记录。

[下一篇 · 事件与副作用](08-events-effects.md) · [返回业务解释与排查顺序](06-dom-css.md) · [读 MicroApp](../microapp/11-dom-ownership.md) · [读 qiankun](../qiankun-v3/06-qiankun/06-dom.md)
