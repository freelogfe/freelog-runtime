# 12 实验　同一份 Vite 项目，为什么开发能挂载，发布就找不到 mount

[回到两套沙盒的原理对照](12-sandbox-principles.md) · [MicroApp 推导](../microapp/00-principles.md) · [qiankun 推导](../qiankun-v3/01-architecture/01-micro-frontends.md) · [构建工具基础](../foundations/deep/vite.md)

继续深入 qiankun 的 ESM，可跟着[手写模块加载器](../qiankun-v3/05-build/04-script-runners.md)再走一遍依赖图，在[Vue 组件接入实验](../qiankun-v3/05-build/07-integration.md)观察循环导入怎样影响局部 window 的初始化。

你在维护一个能独立打开的应用。它还有三个导出的函数，方便宿主接管启动和卸载。接入 qiankun 时碰到四件事。

1. 从开发服务器加载，两个插件都出现了。
2. 发布到静态服务器，入口里写的全局标志已经变了，宿主却说没有生命周期。
3. 手工往 script 加上 `entry`，同样失败。改用配套的构建插件后，把它加上的 `entry` 删掉，反而还能跑。
4. 开发时样式正常，改动一个明确接受热更新的 JS 模块，却没有重新执行。

这四个现象在下面这组实验里可以同时复现。先画清楚一段源码变成一次挂载，要经过哪些交接。

```text
开发   源码 ── Vite 按请求转换 ─────────────┐
生产   源码 ── HTML 入口构建、合并、裁剪 ───┤
                                          ↓
       宿主拿到 HTML → 找到入口 → 按语法执行 → 取得生命周期 → 调用 mount
                                      ↓
                         静态依赖和将来才加载的依赖归谁
```

Vite 决定交付的内容。ESM 规定导入、导出、链接和求值的语义。微前端框架还需要决定谁来执行、从哪里拿到初始化函数。开发期另有一条更新通道。把这几件事压成一句“支持 Vite”，刚好会把四个故障混在一起。

## 1. 先做出一份能判错的插件

给阅读器和播放器各放一份 HTML。每页只有一个业务模块。两份入口使用同一份计时器。

```html
<div class="spot"></div>
<script type="module" src="./entry.js"></script>
```

```js
// lib/clock.js
let progress = 0
export const tick = () => ++progress
export const measure = () => [
  progress,
  window.progress55,
  typeof progress55 === 'undefined' ? null : progress55
]
export const where = () => import.meta.url
```

阅读器的核心如下。播放器把 7 换成 42，标志换成 ran42。实验还在容器插入一个有颜色的标签，暴露 Array、入口 URL 和热更新计数供宿主比对。下面省去这些观测代码。

```js
import { tick, measure, where } from '../lib/clock.js'
import '../lib/pulse.js'
import '../lib/panel.css'

window.ran7 = true
export async function bootstrap() {}
export async function mount(options) {
  const p = window.__MICRO_APP_ENVIRONMENT__ ? window.microApp.getData() : options
  window.progress55 = 7
  p.expose({
    tick, read: measure, where,
    lyrics: async () => (await import('../lib/lyrics.js')).line()
  })
}
export async function unmount() {}
if (window.__MICRO_APP_ENVIRONMENT__) {
  window.mount = mount
  window.unmount = unmount
}
```

```js
// lib/lyrics.js
import { measure } from './clock.js'
export const line = () => measure()
```

想象构建器只知道“用户会打开这个 HTML”。它有充分理由保留顶层的 ran7 赋值，也必须保留条件分支里可能会用到的函数。**它有什么理由相信另一个程序会拿着这个 HTML 生成的 JS 文件，去读它的命名导出？** 这就是生产故障的关键。

这里特意实现两种挂载约定。qiankun 读取模块生命周期，MicroApp 可从窗口取到约定的钩子。普通 Vue 或 React 项目如果只在顶层自行启动，实验没有证明它能自动获得这些钩子。

## 2. 第一次拆开构建结果，区分执行、导出和选入口

### 2.1 只有副作用的导入，为什么会丢掉接口

拿两个极小文件做思维实验。业务模块保持原样，给它加一层入口。

```js
// page.js
import './entry.js'
```

```js
// host.js，假设只拿到了 page.js 的 URL
const page = await import('./page.js')
console.log(Object.keys(page))
```

即使完全关掉压缩和摇树优化，结果依然是 `[]`。副作用导入让依赖执行，既没有把依赖的名字引入当前模块，也没有把它们转交给上游。用 `export * from './entry.js'` 才能继续交付命名导出。默认导出还要单独处理。现在已经可以在没有框架的情况下解释大半个问题。

开发服务器可以直接提供原始业务入口经过转换的模块。生产构建以 HTML 为入口时，Vite 会给其中的模块脚本生成类似 page.js 的导入。最终 JS 只要能启动页面就符合普通网站的需求。即使在文件里搜得到 `function mount`，也不能证明 `(await import(url)).mount` 有值。

### 2.2 两个构建选项各干什么

本次使用 Vite 5.4.3，把 reader/index.html 和 player/index.html 同时作为两个 HTML 输入，关闭压缩，保留原生动态分块。两组使用各自的部署前缀。生产对照组增加的核心配置如下。

```js
import { qiankun } from '@qiankunjs/bundler-plugin/vite'

export default { plugins: [qiankun()] }
```

构建插件必须连过三关。

| 交接 | 做法 | 少了它会怎样 |
| --- | --- | --- |
| 业务模块 → HTML 生成的入口模块 | 找出已解析、参与打包的业务脚本，跳过 CSS、Vite 辅助项和外部资源。单业务脚本补命名转导出并单独取 default | 顶层代码执行，入口的命名空间却没有业务接口 |
| 入口模块 → 最终 chunk | 对符合条件的 HTML 应用构建，将原本为 false 的 preserveEntrySignatures 改为 exports-only，保住入口的对外接口 | 即使中间模块声明了导出，构建器也可能不保留它 |
| 最终 chunk → HTML | 在构建后的模块脚本上标出 entry，优先匹配入口文件 | 多脚本时入口选择容易产生歧义。标记本身无法更改 JS 导出 |

如果一页含多个业务模块，把所有 `export *` 拼起来会遇到同名冲突。这个版本按顺序检查模块命名空间及其 default，选出第一组完整的 bootstrap、mount、unmount 作为默认导出。这是阅读实现得到的分支，下面的单业务脚本实验没有覆盖多候选竞争。插件还配置开发和预览服务器的跨域响应。本次同源实验没有验证跨域、鉴权或生产 CDN 配置。

### 2.3 只动一个 HTML 属性，再做两轮

下表是实际入口 chunk 的导出名。构建中附带的 default 名称本身并不保证它的值是完整生命周期对象。这里用的是三个命名函数。

| 同一份业务输入 | script 有 entry | 最终对外的名字 | qiankun 实际结果 |
| --- | --- | --- | --- |
| 开发服务器，未加构建插件 | 无 | 业务模块直接提供三个命名函数 | 两个都挂载 |
| 默认 HTML 构建 | 无 | `[]` | 已执行 ran7，缺少生命周期 |
| 同一默认产物，只给 HTML 补属性 | 有 | `[]` | 同样失败 |
| 配套插件构建 | 有 | `bootstrap, default, mount, unmount` | 两个都挂载 |
| 同一插件产物，只从 HTML 去掉属性 | 无 | 与上一行相同 | 两个都挂载 |

第三行和第二行共用 JS 字节，第五行和第四行也共用 JS 字节。还有一个不用微前端的负对照。宿主自己从默认 HTML 找到模块地址并原生 import，同样拿不到 mount。由此可以把这个故障定位在**对外交付的入口接口**。这不意味着多脚本项目可以随意删 entry。

为什么 MicroApp iframe 加载默认 HTML 却成功了？把第 1 节末尾的 if 分支再读一次。只要该分支执行，钩子已经交给自己的窗口。即使入口没有任何命名导出，这条通道也成立。

## 3. 让它们都挂载，再检查是不是各过各的

给宿主的 progress55 写 90，依次挂载阅读器、播放器，只给阅读器调用一次 tick，最后由两边分别动态加载歌词。三个数从左到右是**模块里的 let、窗口属性、普通裸名**。最后只把宿主属性改成 91。

| 执行办法 | 交付物 | 阅读器 | 播放器 | 改宿主后，阅读器 | 共用 tick / 与宿主共用 Array |
| --- | --- | --- | --- | --- | --- |
| 同一宿主直接 import | 开发、保留导出的生产模块 | 1 / 42 / 42 | 1 / 42 / 42 | 1 / 91 / 91 | 是 / 是 |
| qiankun 标准沙盒 | 开发、保留导出的生产模块 | 1 / 7 / 90 | 0 / 42 / 90 | 1 / 7 / 91 | 否 / 是 |
| MicroApp iframe | 开发、两份生产模块 | 1 / 7 / 7 | 0 / 42 / 42 | 1 / 7 / 7 | 否 / 否 |
| MicroApp with | 上述三组仍有静态 import 的入口 | 未挂载 | 未执行到 | — | — |
| qiankun 经典、MicroApp with | 分别打包的 IIFE | 1 / 7 / 7 | 0 / 42 / 42 | 1 / 7 / 7 | 否 / 是 |
| MicroApp iframe | 分别打包的 IIFE | 1 / 7 / 7 | 0 / 42 / 42 | 1 / 7 / 7 | 否 / 否 |

**先看共享模块。** 两个开发入口都报告 `/lib/clock.js`。同一文档直接 import 时，浏览器可以从模块映射表取出同一份已求值模块，两个 import 的 tick 是同一个函数。iframe 这组有两个文档、两套模块映射表。qiankun 这组仍和宿主共用 Array，怎么也能造出两份 tick？

### 3.1 看一眼真正交给浏览器的代码

在测试页记录交给 URL.createObjectURL 的 Blob 文本。下面从阅读器入口和时钟各摘几行。只把本地站点前缀缩成 /，将随机 URL 编号，省略不相关的行。编号只在当次记录中有意义。

```js
// 阅读器入口的静态边
import {tick,measure,where} from "blob:3"
```

```js
// blob:3 中的部分行
import { __qk_view, __qk_resolve, __qk_dynamic_import, __qk_track } from "blob:2"
const { window } = __qk_view
export const measure = () => [progress, window.progress55, typeof progress55 === 'undefined' ? null : progress55]
```

本次记录中，播放器的边指向 blob:9，里面从 blob:8 取另一份视图。沿这一条边，三个读数就能逐个算出。

1. 两个模块 URL 不同，浏览器分别创建模块环境。只有第一份执行了 tick，所以得到 1 和 0。
2. 两份模块都声明了自己的局部 window。点号右边的 progress55 只是属性键，通过各自的视图读到 7 和 42。
3. 模块头里没有声明 progress55。函数也没有同名参数。向外找到了宿主的全局绑定，读到 90，宿主改值后跟到 91。这里只验证这一个普通业务名。已被框架选中、已经局部声明、或者根本不存在的名字需要分别推演。

**再看晚来的依赖。** 入口里本来的 `import('../lib/lyrics.js')` 变成了 `__qk_dynamic_import("/lib/lyrics.js", __qk_import_meta.url)`。框架知道发起方属于哪个应用，也知道原文件的地址。歌词回引 clock 时要回到本应用已经执行过的那份记录。若每遇到一次 import 都生成一个全新的 URL，连阅读器自己的歌词也只能读到初始值 0。实测各自的歌词与各自的三项读数完全一致。

| 服务端记录 | 宿主直接加载 | qiankun ESM | MicroApp iframe |
| --- | --- | --- | --- |
| 开发时 clock.js / lyrics.js 请求次数 | 1 / 1 | 1 / 1 | 2 / 2 |
| 插件生产构建共享 JS / 歌词分块请求次数 | 1 / 1 | 1 / 1 | 2 / 2 |
| 双插件时钟函数身份 | 相同 | 不同 | 不同 |

实验服务设置 no-store。请求次数会受框架缓存、浏览器缓存、预加载和部署策略影响。判断隔离要同时看函数身份和状态变化。`import.meta.url` 可能展示框架恢复的原始地址，不能用它单独推断浏览器内部的模块身份。

### 3.2 把格式改成 IIFE，为什么 with 又能跑了

MicroApp with 这三组失败首先报 `Cannot use import statement outside a module`。实验等到 2.9 秒超时才结束，第一条语法错误更有诊断价值。普通函数体无法解析模块顶层的静态 import。调整部署路径或补 entry 都无法改变解析规则。

再用 Vite 库构建将每个入口各自打成 IIFE，提供普通 script 和单独的 CSS 链接，并把导出对象显式赋给 window.reader 或 window.player。此时经典脚本的执行入口能解析它，框架约定的钩子也在。要注意两点。

- 两个包各自带了一份时钟，打包时就已经复制了模块级变量。此时 tick 不相等，不能用来证明框架实现了独立的原生模块图。
- 这组构建的动态分块列表为空。歌词函数仍能返回 Promise，浏览器没有再请求歌词 JS。用这一组无法证明跨分块加载兼容。

## 4. 样式正常，为什么开发热更新没有动

Vite 在开发时可以把 CSS 变成一段调用 updateStyle 的 JS。插入一次 style 只需要函数能找到文档。热更新还需要开发客户端连上服务器、收到通知、定位应该失效的模块，再让接收更新的边界生效。用一个最简单的自接收模块把后半段单独测出来。

```js
// lib/pulse.js
window.pulses61 = (window.pulses61 || 0) + 1
if (import.meta.hot) import.meta.hot.accept()
```

两个插件都启动后，查 Vite 服务端的连接数，调用实际开发服务器的 `reloadModule(pulse)`，再等 620 ms 读取同一个计数。三组都确认发出了更新请求。

| 开发组 | 两个标签的初始颜色 | Vite 客户端连接 | 两边看到的计数 |
| --- | --- | --- | --- |
| 宿主直接 import | 都是预期的蓝色 | 1 | 1、1 → 2、2，共用一次更新 |
| qiankun | 都是预期的蓝色 | 0 | 1、1 → 1、1 |
| MicroApp iframe | 都是预期的蓝色 | 2 | 1、1 → 2、2，各自更新 |

再按架构推一遍。qiankun 已经让浏览器用新的 URL 区分两个应用。若原始开发客户端收到通知后直接导入开发服务器的原 URL，就可能绕开这两张图。整页刷新还会把宿主一起刷新。本版对 pathname 精确等于 `/@vite/client` 的请求返回替代模块，保留样式增删，把热更新的大部分方法做成空操作。本次也没有观察到真实客户端的网络请求。入口里的 hot 对象存在，无法证明更新链可用。

如果要把它扩展成真正能热更新的沙盒，需要让更新消息找到每一份活动模块、各自的接受边界和卸载函数，重写新的依赖地址，并决定不能局部更新时只重启哪个实例。仅恢复 WebSocket 还缺少这些步骤。这里没有声称测过 Vue SFC 热替换、React Fast Refresh、代理前缀下的开发客户端或跨域开发环境。

## 5. 回到 Freelog，拿到一个真实项目先看什么

[PC 主题装载](../../packages/pc-ui/src/App.tsx#L263-L269)和[移动端主题装载](../../packages/mobile-ui/src/App.tsx#L302-L309)都用展品的 `bundleTool === "vite"` 选择 iframe。这个分支解释了当前主题会走哪条路。它无法证明每个 Vite 项目都含有原生模块，也不能据此推断所有插件的装载方式。

如果接到“阅读器开发正常，发布后只剩空容器”的反馈，可以按下面的顺序缩小范围。

1. **取实际交付的 HTML 和首个 JS。** 是 module 还是普通 script？还有静态 import 吗？第一个错误发生在解析、请求还是挂载？先把浏览器打不开依赖与宿主拿不到钩子分开。
2. **用公开的挂载约定检查入口。** 对可控的本地样例，查看构建器给出的 chunk.exports 和最终命名空间。若走窗口钩子，检查钩子写入的到底是哪一个窗口。不要在已挂载的生产页另行 import 一个入口，重复求值可能再次启动应用。
3. **在同一页挂两份。** 用本章的三个读数验证模块状态和全局属性，再触发一次真实懒加载。只测一个实例，最容易把共享误判成隔离。
4. **给开发和生产分开签收。** 开发看客户端连接和实际重执行。生产看分块 URL、独立样式、入口导出和卸载后重挂。若旧闭包仍能被调用，继续读[实例销毁对照](13-sandbox-lab.md)。

### 真实项目复盘　只有一个 JS 文件的 Vue 分享组件

把刚才的推理应用到 Freelog 的 main-share-widget。本机 dist 的 HTML 只有一个外部模块脚本 `index-FYN2X-zc.js`，另有一份样式。真正决定结果的是下面三件事。先根据它们预测，哪个方案会先报语法错误，哪个会执行完再报错。

1. 打包后的图片地址仍由 `new URL(文件名, import.meta.url)` 构造。即使没看见第二个 JS 请求，表达式也要求模块语法。
2. [Vue 启动文件](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/main-share-widget/src/main.ts#L7-L27)在窗口写入 mount 和 unmount，若没有 MicroApp 标志就自行调用 mount。这里没有导出标准的三件套。
3. [分享面板](https://github.com/freelogfe/freelog-sample-widget/blob/abde96ac68ea69f0137cd404c89a8a797bcc7ae0/main-share-widget/src/components/ShareDialog.vue#L675-L704)在 MicroApp 环境里订阅数据，关闭时回调 onClose。一次 Vue 挂载并不能保证面板会收到节点信息。

直接使用同一份本地 dist，保留业务 JS、CSS 和资源字节。框架组请求原始 HTML，原生对照组手工放置根节点，直接 import 同一个 JS。实验给两个框架提供相同的测试节点和关闭回调，不额外模拟另一套框架的全局接口。

| 实际运行路径 | 看到的第一个关键证据 | 能解释到哪一步 |
| --- | --- | --- |
| 宿主原生导入 | 模块命名空间的键为 `[]`。窗口上 bootstrap 未定义，mount 与 unmount 都是函数 | Vue 已在根元素挂载，窗口通道与模块导出彼此独立。未进入 MicroApp 数据初始化，面板未显示 |
| MicroApp with | `Cannot use 'import.meta' outside a module` | 普通函数解析阶段停下，尚未执行到 Vue。和受控项目的静态 import 报错属于同一类 |
| MicroApp iframe | 出现 Album 61，分享值为 `/v0.5/home`。触发组件自己的关闭按钮后面板隐藏，onClose 恰好 1 次 | 子文档原生模块、窗口钩子、数据通道和这个交互都已工作 |
| qiankun 标准沙盒 | 已请求入口与图片，mountPromise 报 `lifecycle-missing` | 结合原生导出对照，现有应用没有按该契约交付生命周期。即使重新导出原模块已有的名字，也造不出不存在的 bootstrap |

这和第 2 节的生产失败还有一点区别。受控插件的函数**已经导出**，只是在打包时没有转交。真实分享插件本来就**只写窗口钩子**。若要让另一种宿主管理它，至少需要约定谁负责首次启动、谁提供数据、谁调用卸载。单独补 entry 或让打包器保留现有导出，都没有回答这三个问题。

这部分是额外 4 组 × 两个浏览器。`share.mjs` 和 `check-share.mjs` 分别负责装载和检查，业务 JS 的 SHA-256 为 `539aab48e84635e159a69a21bebe57a8ac133ed203b39a36989acbd119bc293c`。该校验锁定本机 dist，源码链接用于读懂约定。没有重新打包来证明提交与本机 dist 逐字节等价。测试数据为本地构造，点击通过按钮的 click() 触发，没有连接线上账号或分享服务。

## 6. 如何复核

实验包中的 `fixtures.mjs` 生成文件并调用实际 Vite API，`host.mjs` 负责两次挂载和三个读数，`run.mjs` 轮流打开独立页面，`check.mjs` 校验实际输出。无附件时，也可以用第 1 节的文件、两个容器和下列顺序复做关键反例。

| 组名 | 操作 | 每个浏览器的组数 |
| --- | --- | --- |
| native / q / iframe / with × dev / html / plugin | 同页原生 import、qiankun loadMicroApp、MicroApp renderApp 开关 iframe，分别载入开发入口和两组生产 HTML | 12 |
| q-mark / q-unmark | 在 HTTP 返回阶段对两套生产 HTML 仅加或删 entry | 2 |
| q-classic / iframe-classic / with-classic | 分别载入两个独立 IIFE | 3 |

Chrome 159.0.8154.113、Edge 139.0.3405.102 各 17 组。每个浏览器 11 组完成双挂载，3 组无法取得 mount，3 组在 with 路径遇到模块语法错误。每份完整记录检查 174 项，包含构建产物和预期失败。两个浏览器同属 Chromium，不能推断 Safari 或 Firefox。原生组只抽取业务模块并手动调用命名 mount，没有重放生产 HTML 的 CSS link，不能用它比较生产样式。

主实验为本地同源的可控插件，另用原始 Vue 分享包复核，使用仓库的 micro-app2 构建产物、qiankun 3.1.0 固定源码和同一检出的 bundler-plugin 1.0.1，未改动框架。它隔离的是执行机制，不能代替完整主题、第三方库、跨域资源和生产安全策略验收。

### 带着预测去找证据

- 要核对 HTML 入口怎样补回导出、何时改入口签名、哪一个 script 被标记，读 [Vite 插件三个阶段](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/bundler-plugin/src/vite/index.ts#L42-L155)。了解[开发与生产差别](https://vite.dev/guide/why.html)和[库模式](https://vite.dev/guide/build.html#library-mode)后再换格式。
- 要核对哪些名字会被引入、依赖地址怎样变化，读[全局绑定选择](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/esm-globals.ts#L11-L48)、[模块改写](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L97-L204)和[模块头部](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L319-L355)。模块身份的底层依据见 [HTML 的 module map](https://html.spec.whatwg.org/multipage/webappapis.html#module-map)。
- 要核对为什么 CSS 能动而连接数为 0，读[客户端拦截点](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1003-L1010)、[替代模块](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/vite-client-stub.ts#L15-L69)和 [Vite 热更新接口](https://vite.dev/guide/api-hmr.html)。

[返回对比课](12-sandbox-principles.md) · [下一篇 · 经典脚本、DOM 与销毁场景](13-sandbox-lab.md)
