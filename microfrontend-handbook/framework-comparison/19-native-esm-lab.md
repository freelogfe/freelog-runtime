# 19 怎样验证模块、组件和浏览器确实在使用同一份插件历史

[原生模块原理](../foundations/deep/native-esm.md) · [MicroApp](../microapp/19-native-esm.md) · [qiankun 3](../qiankun-v3/06-qiankun/05-esm.md) · [设计与对照](18-native-esm.md)

这是一份可独立复核的实验记录。先打开随本轮交付的 `native-esm.html`，或者解压 `native-esm.zip` 查看脚本和原始 JSON。五个策略名称与文件里一致，便于按标识查找。

## 1. 先看三分钟的反例

1. 选 **raw-widget**，从第一项走到第二项。主题地址和浏览器总长度没有变，前进路径上的作品 77 已经消失。按公共前进验证。
2. 选 **only-widget**。插件进入 /p2 后，Vue 画面、局部栈、模块顶层保存的 location 三者中有一个不同。按插件后退，它回到 /，没有回到 /p1。
3. 选 **mirror-widget**。主动进入、返回、前进和拒绝都对了。再看 **mirror-link**，点击真实锚点之后作品又丢了。
4. 选 **bind-link**。模块里的地址没有动，浏览器直接到了 /v0.5/home#inner。这个 DOM 节点属于宿主。
5. 选 **gate-link**。局部地址立即变成 /#inner，局部返回后是 /，主题仍可以前进到作品。检查 `checks.events` 和 `checks.a.signals`，区分浏览器原始导航与后续本地通知。

这几步分别检验「能否保住前进项」「有没有读到正确的位置」「谁拥有默认动作」「谁收到事件」。只比较地址栏截图无法回答其中任何一组完整问题。

## 2. 分清三层证据

| 层次 | 跑了什么 | 如何判读 |
| --- | --- | --- |
| 主矩阵 | 原生浏览器加载模块，比较独立文档、只换对象、镜像和按模块做语法树转换 | 直接检验底层方案。**没有在两套框架内各跑 60 组** |
| MicroApp 分章 | 当前仓库的实际 lib/index.esm.js，with、iframe 经典入口与原生模块 | 检查现有加载链、入口时机、引用、动态依赖、双实例、重载和真实片段写入 |
| qiankun 分章 | 本地固定提交构建的 qiankun.js | 检查实际转换结果、import.meta、空 options、命名空间、保活和销毁 |

每台浏览器的主实验有 **60 组、377 个快照、10,267 条断言**。Chrome 159.0.8154.113 与 Edge 139.0.3405.102 合计 20,534 条主断言。另有 MicroApp 每浏览器 28 组、734 条，qiankun 每浏览器 15 组、125 条。断言通过包括有意证明错误行为确实会出现。两款浏览器都基于 Chromium。

### 真正交付过的 JS

| 记录 | 原始输入 | 页面操作与验收 |
| --- | --- | --- |
| `mirror-sharebuild`、`only-sharebuild`、`raw-sharebuild` | [主分享组件源码](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/main-share-widget/src/main.ts)对应项目的本机 dist，Vite 模块入口 index-FYN2X-zc.js | 子文档执行原模块，显示 Album 58。实验器向该窗口写 /share?album=58，点击组件自己的关闭按钮，确认 onClose 一次、面板隐藏、分享输入框仍是 /v0.5/home |
| `gate-reactdist` | 小说主题历史 build 的原始 React 经典脚本 | 作为面板打开，点击原有书架按钮，调用子窗口 back、forward，查询首页和书架 DOM。五次读数依次为首页、书架、首页、书架、书架 |
| `gate-dist` | Markdown 历史 dist 的原始入口、vendor、按需分块 | 挂载后取原 Vue 路由，实验器注册拒绝守卫。依次打开 /?n=1 和 /?n=2，后退、前进、拒绝后退。实际显示 hello-58 |

主分享组件是实际模块包，但没有拿它冒充多页路由产品。`show` 是实验器在其窗口注入的一步导航。该包证明原生入口、组件挂载、数据通道与窗口地址可以共同工作。小说和 Markdown 证明同一子窗口机制还能服务原有经典脚本。

实验宿主在 HTML 中加入启动器，移除部分 link 资源，使用固定账户、空列表、固定文本和合成分享信息。未改动磁盘上的原始应用 JS。分享入口 SHA-256 为 `539aab48e84635e159a69a21bebe57a8ac133ed203b39a36989acbd119bc293c`。小说与 Markdown 指纹见[上一轮实验](17-virtual-history-lab.md)。旧包不一定与当前工作树提交完全一致。

### 把五个样例的路由放进真正的模块图

| 名称 | 本机来源 | 处理 |
| --- | --- | --- |
| novel | [小说路由和 JSX](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【1】novel-theme/src/router/index.tsx)，React 17.0.2、Router DOM 5.3.4、history 4.10.1 | 原匹配表和视图结构，保留 createBrowserHistory。公开主题也基于这份路由，basename 为 /v0.5 |
| podcast | [播客路由](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/router/index.js)，Vue 2.6.14、Vue Router 3.5.3 | 使用 history 模式和原路由表，测试守卫用 next |
| music | [音乐历史提交](https://github.com/freelogfe/freelog-sample-themes/blob/09515c222f0a7c3de2052d48319db751669ca7bd/【7】music-theme/src/router/index.ts)，Vue 3.3.4、Vue Router 4.6.3 | 提取路由和扩展逻辑，本地测试 store，保留浏览器模式 |
| widget | [Markdown 路由](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【2】markdown-widget/src/router/index.ts)，Vue 3.3.4、Vue Router 4.2.4 | 通配路径用于 /p1 和 /p2，业务视图替换为显示路由的组件 |
| share | [旧分享插件路由](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/【1】share-widget/src/router/index.ts) | 复用 Markdown 的库安装，与上面的 main-share-widget 是不同项目 |

`build-apps.cjs` 和 `build-music.cjs` 将库与样例路由做成 ESM 应用模块，保留 import/export 外部边界。Vue 懒加载视图统一接入独立的 view.mjs，React 匹配组件仅显示路径。另建一张包含重入、URL、循环和共享依赖的测试图。这里没有逐文件重放五个原项目全部构建输出，不能由此推算原工程分块数量或性能。

## 3. 模块图里的每条边在测什么

```text
子窗口启动器或宿主
  └─ import(entry.mjs)
       ├─ 静态 #shared ──→ shared.mjs ←── view.mjs 的静态依赖
       ├─ 静态 app.mjs ───────────────→ Vue 按需 import(view.mjs)
       ├─ cycle.mjs ──→ entry.mjs 的延迟读取
       ├─ gate.mjs 等待顶层 await
       ├─ import(拼接字符串)、import(URL)、import(相对路径, {})
       ├─ lazy.mjs 捕获 globalThis.history
       ├─ /outside/shared.mjs 用同一份源码验证目录外引用
       ├─ first.mjs ↔ second.mjs 过早读取，验证 ReferenceError
       └─ bad.mjs 求值抛错，导入两次比较错误身份
```

`gate.mjs` 是刻意加入顶层 await 的小依赖。控制子文档导航的是 `boot.mjs`。两者名字相近、职责不同。

| checks 中的键 | 证明什么 | 不能证明什么 |
| --- | --- | --- |
| staticDynamic、byMap、relativeURL、options | 四种说明符归一后 namespace 相同 | 命名空间一定属于目标插件 |
| distinctPromise、once、query | Promise 分开，绑定实时更新，带新查询的模块独立 | 每次都会下载、或所有依赖一并重建 |
| cycle、tdz、awaited、error | 合法循环可读，过早读取拒绝，顶层等待完成，求值错误被复用 | 任意循环、失败重试、并发顺序均与原图一致 |
| sameDep、lazy、external | 入口、静态、按需和图外代码对 history 的引用是否相等 | 相等就代表局部。raw 组都可能相等，却都使用原生浏览器历史 |
| usesLocal、proto | 引用是否直接等于虚拟对象、是否保留真实对象走原型接管 | gate 中 usesLocal 为 false 是有意的，应联合检查 proto、局部栈和浏览器条目 |
| pair、reborn、late | 双实例或新代的身份是否分开，旧引用写入是否被拒绝 | 已经做了堆快照或证明无泄漏 |

`module-map` 单独比较模块缓存。预期结果是同一入口复用，查询变化后的入口不同而子模块相同，分目录映射后子模块不同但全局相同，规范化的路径相同，改变片段后的模块不同。

## 4. 六十组怎样分布

| 组别 | 数量 | 覆盖 |
| --- | ---: | --- |
| 五个项目 × raw、only、mirror、bind、gate | 25 | 两次局部写、后退、前进、拒绝、公共前进 |
| 双实例及同名角色重建 | 13 | mirror 与 bind 各五个项目，gate 另跑小说、Markdown、音乐 |
| 提前撤销的音乐对照 | 1 | 预期退出时触发 InvalidStateError，明确记录控制台结果 |
| 三种片段入口与补充控制 | 12 | mirror、bind、gate 各三项，另有 raw、only、entry 的 hash |
| 异步拒绝 | 3 | mirror、bind、gate 的 Markdown 路由 |
| 已交付包 | 5 | 分享组件三组，小说和 Markdown 各一组 |
| 模块身份 | 1 | module-map |
| 合计 | 60 | 每个浏览器独立重跑 |

`gate-music-early` 和 `gate-music-pair` 要展开 `checks.exit` 看。前者能看到 retire、pagehide、visibility 与报错，后者没有错误，能看到退出阶段的 replace。当前观测中事件顺序是先 pagehide 再 visibilitychange。Vue Router 4.6.3 在文档隐藏时写回滚动位置，不能据此断言其他版本具有完全相同的退出行为。

## 5. 复查时别只看最后一行绿色输出

实验包解压后，只核对已有记录需要 Node.js 22。

```powershell
node check.mjs
foreach ($part in @('micro','qiankun')) {
  Push-Location -LiteralPath $part
  node check.cjs
  Pop-Location
}
node report.cjs
```

要重新采集，先阅读包内 README，使用本地相邻仓库、既有依赖和构建产物。在副本里操作，完整重跑会覆盖同名结果。

```powershell
$repo = 'D:/appinside/freelog-runtime'
node build-apps.cjs $repo
node build-music.cjs $repo
node run.mjs $repo module-map raw-widget only-widget bind-link gate-link gate-music-pair gate-reactdist gate-dist mirror-sharebuild
node check.mjs part-chrome-159.json
```

末行按实际产品和主版本更换文件名。各组使用回环站、新标签、相同的 1440 × 1080 视口和临时配置。宿主已经真实执行一次 back，停在 H，D 仍可前进。按动作观察以下字段。

1. `network` 给出服务器见到的路径，replaced 是转换器修改的自由引用数。一次网络请求不等于一次模块实例化。
2. `steps[].entries` 和 `index` 由调试协议读取，`path`、`state`、`publicPops` 来自宿主页面。公共地址以 H 为起点，空白页不计入业务位置。
3. `a.seen` 是模块主动读取的引用，`a.v` 是实验器内部记录，`a.route` 和 `a.visible` 是路由库与页面。原生组和 module-map 中的 v 是未接入的参照对象。
4. `checks` 汇总整组，信号与模块身份不能误读成第一个时点就发生的动作。每次操作后有 125 ms 采样等待，部分场景还等指定组件或主题出现。测试不能用于比较性能，也未记录每个中间帧。

两种浏览器都使用 Chromium。没有覆盖 Safari、Firefox、微信侧滑、真实登录与跨域授权服务。没有将下载凭据、真实作品或第三方构建产物放入实验包。需要将独立文档方案接回实际渲染树再验证焦点、滚动、跨窗口浮层，以及 DOM 节点最终属于哪个文档。

[回看技术判断](18-native-esm.md) · [返回对照目录](README.md)

[下一轮 · Navigation API 与浏览器原生导航控制](20-native-navigation.md)
