# 25 文件请求经过了谁　8 组浏览器对照

[回到三方选型](24-freelog-selection.md) · [浏览器脚本](../examples/freelog-requests.mjs) · [真实展品与缓存实验](../../experiments/qiankun-freelog/README.md)

在宿主注册的 `fetch` 里打一个断点，刷新页面，入口 HTML 停住了。随后点击插件，开发者工具里多出一个 JS 请求，断点却没有命中。可能是应用绕开了宿主，也可能是浏览器本来就负责装这个模块。怎样区分？

**同时看框架回调和最终 HTTP 请求。** 本章只测本地 MicroApp 和官方 qiankun 3.1.0 的加载器。Shopify Remote DOM 没有对应的应用下载回调，因此单独沿[远端启动与宿主组件](../research/microfrontend/01-remote-dom/02-remote-dom-protocol.md)分析，不能把空白列记成零请求。

## 1. 运行方法

从仓库根目录执行。实验借用独立 Vite 项目的锁文件，不改根工作区依赖。装好后可离线复跑。

```powershell
Set-Location experiments/qiankun-freelog
npm ci
Set-Location ../..
node microfrontend-handbook/examples/freelog-requests.mjs
```

脚本优先使用 Playwright Chromium，缺少对应浏览器时尝试本机 Chrome，也可以指定 `PLAYWRIGHT_EXECUTABLE_PATH`。本轮实测为 Node 22.18.0 和 Chrome 159.0.8154.113。

1. Vite 在内存中打包正式发布的 qiankun。MicroApp 使用仓库的 `packages/micro-app2/lib/index.umd.js`。不修改任何框架源码。
2. 每组新建浏览器页面和一个随机端口的回环 HTTP 服务。测试入口和内容都来自本地，不读取 Cookie，不联系 Freelog 节点。示例把回环来源设置为 `window.fileHost`，触发当前分支的文件域处理。
3. `hook` 记录加载器自定义下载函数收到的路径。MicroApp 返回文本，qiankun 返回标准 Response。两个回调都只记账，不替框架补 URL。
4. `other` 表示服务端实际收到、且没有在回调中出现过的路径。宿主页面、框架本身和 favicon 不计。每种请求使用不同文件名，这里按路径归类，不能据此区分同一路径的多次请求。
5. 测试服务故意也响应错误目录下的同名文件，以便看到后代模块的解析结果。断言看的是请求地址和回调，单看 HTTP 200 会漏报。

## 2. 先预测，再看结果

统一把 `/exhibits/E/articles/N/packages` 简写为 P。MicroApp 入口用当前运行时传入的 P，qiankun 常规组用 P/index.html。所有常规组都通过相对路径引入主脚本和外部样式。

- HTML 引入 `./app.css` 与 `./main.js`。ESM 组额外静态导入 `./static.js`，运行时动态导入 `./lazy.js`。
- 脚本经 `document.head.appendChild` 追加带完整包地址的经典脚本和样式表。图片、Worker 也使用完整包地址。这样可以分清“谁选地址”和“谁下载”。
- 应用另外调用 `fetch('./business.json')` 和 XHR 请求 `./data.json`。样式表中的 `url("./bg.svg")` 作用于真实可见元素。

**冷启动结果**　“钩子”表示请求命中了框架加载配置的 fetch。“直发”表示服务端收到了请求，但该路径没有命中此回调。各列不涉及修改全局 window.fetch 或 Service Worker。

| 请求 | MicroApp with | MicroApp iframe | qiankun Classic | qiankun ESM | qiankun ESM 关 CSS 隔离 |
| --- | --- | --- | --- | --- | --- |
| HTML | 钩子 | 钩子 | 钩子 | 钩子 | 钩子 |
| main.js | 钩子 | 直发 | 钩子 | 钩子 | 钩子 |
| static.js | 未使用 | 直发 | 未使用 | 钩子 | 钩子 |
| lazy.js | 未使用 | 直发 | 未使用 | 钩子 | 钩子 |
| late.js 动态经典脚本 | 钩子 | 钩子 | 钩子 | 钩子 | 钩子 |
| app.css 和 late.css | 钩子 | 钩子 | 钩子 | 钩子 | 直发 |
| CSS 背景图 | 直发 | 直发 | 直发 | 直发 | 直发 |
| img 和 Worker 入口 | 直发 | 直发 | 直发 | 直发 | 直发 |
| 业务 fetch 和 XHR | 直发 | 直发 | 直发 | 直发 | 直发 |

### 同一份 JS 为什么有时能拦住，有时拦不住

**MicroApp 的两条路。** [模块判断](../../packages/micro-app2/src/source/scripts.ts#L43)把沙盒中的 iframe 模块作为原生模块处理。[延迟脚本下载](../../packages/micro-app2/src/source/scripts.ts#L410)跳过这一类，[外部模块](../../packages/micro-app2/src/source/scripts.ts#L621)交给带 src 的脚本节点。浏览器读入口后自行发现模块依赖。经典脚本则常由 [fetchSource](../../packages/micro-app2/src/source/fetch.ts#L10) 获取文本再执行。这解释了为什么 iframe 的入口模块没触发回调，后来插入的经典 `late.js` 又触发了。

**qiankun 的模块图。** [loadApp](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L107) 为普通资源与模块源分配两套缓存，共用底层传输。沙盒需要读取受管模块源码来发现和解析依赖，所以静态与动态子模块都可以进入这条下载链。最终浏览器执行的是处理后的模块。不能把本例推广到外部 Worker 或任意手工创建的独立执行环境。

**应用业务请求。** [MicroApp 的 microFetch 与 XHR](../../packages/micro-app2/src/sandbox/request.ts#L20)可以先处理相对地址，再交给原生网络 API。这里与 `microApp.start({fetch})` 是两条函数链。with 组的业务请求实际落到 `/exhibits/E/articles/N/business.json`，iframe 和 qiankun 组落到 `/business.json`。两种结果都没有自动指向 P/business.json。业务 API 应使用明确的服务基址或由 SDK 解析。

### 打开 CSS 隔离，为什么只多了样式表请求

运行时要给选择器加作用范围，必须先取得 CSS 字符串。[qiankun 的 link 处理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/link.ts)在本例开启 `styleIsolation` 后通过加载器读取并转译样式。关闭时观察到浏览器直接读取两个 link。

背景图加载发生得更晚。只有浏览器匹配到元素并使用对应规则，才需要取对应地址。框架能改样式文字，浏览器仍可以自行发出图片请求。**样式表出现于下载回调，不代表它引用的资源也在同一回调。**

本地 MicroApp 两组还观察到 P//bg.svg。顺着 [CSS 文件目录](../../packages/micro-app2/src/sandbox/scoped_css.ts#L159)到 [CompletionPath](../../packages/micro-app2/src/libs/utils.ts#L340)，带尾斜线的目录和移除点号后以斜线开头的路径直接拼接，会形成两个斜线。实验保留这个结果，不假设文件服务会把两个路径当成同一对象。

<a id="paths"></a>

## 3. 剩下三组，专门找资源包根目录丢失的位置

假设站点为 `https://files.example`。普通 URL 按最后一个斜线定位当前目录。`P` 没有尾斜线，最后的 `packages` 会被当作最后一个文件段。`/main.js` 以斜线开头，无论入口目录多深，都从站点根开始。

```js
const p = 'https://files.example/exhibits/E/articles/N/packages'
new URL('./main.js', p).pathname                 // /exhibits/E/articles/N/main.js
new URL('./main.js', p + '/index.html').pathname // /exhibits/E/articles/N/packages/main.js
new URL('/main.js', p + '/index.html').pathname  // /main.js
```

| 脚本模式 | 唯一关键变化 | 入口脚本 | 静态与动态子模块 | 背景图 |
| --- | --- | --- | --- | --- |
| `qk` 基线 | P/index.html，使用相对地址 | P/main.js | P/static.js、P/lazy.js | P/bg.svg |
| `qk-bare` | 入口改成 P | N 目录下 main.js | N 目录下 static.js、lazy.js | N 目录下 bg.svg |
| `qk-root` | 入口恢复，脚本路径、模块标识和背景图都从站点根开始 | /main.js | /static.js、/lazy.js | /bg.svg |
| `qk-fixed` | 只开启下面两个公开扩展 | P/main.js | P/static.js、P/lazy.js | **仍是 /bg.svg** |

“N 目录”即 `/exhibits/E/articles/N/`。脚本实际提供的入口 URL 始终是绝对 URL。最后一组包含两次不同阶段的转换。

```js
// 演示限定为三个已知文件。entry 是完整的包内 index.html URL。
const config = {
  streamTransformer() {
    let html = ''
    return new TransformStream({
      transform(text) { html += text },
      flush(controller) {
        controller.enqueue(html.replace('src="/main.js"', 'src="./main.js"'))
      },
    })
  },
  sandbox: {
    styleIsolation: true,
    resolveHook(spec, ref) {
      if (['/static.js', '/lazy.js'].includes(spec)) {
        return new URL('.' + spec, entry).href
      }
      return new URL(spec, ref).href
    },
  },
}
```

- [streamTransformer](https://www.qiankunjs.com/zh-CN/api/configuration) 看到解码后的 HTML，早于框架处理标签。此时主脚本还没进入缓存查询。样例先拼完整串，只针对一个已知标签，代价是舍弃这一步的流式增量处理。
- [resolveHook](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L699) 面对的是模块标识和引用它的模块地址。先把两个已知标识定位到 P，再进入源码获取。样例不覆盖裸包名、导入映射或私有协议，生产环境应保留所需的解析规则。
- 背景图在外链 CSS 中，上述两处都没有处理它。新应用优先在构建期使用包内相对地址。既有产物需要在确知资源归属时按 CSS 文件位置解析，保留合法外站、内联和片段引用。不能把整个网站的 `/api`、`/login` 都重定向到插件包。

**可迁移的结论**　用公开接口就能修复这三份脚本的寻址。若先传错 URL，最后才在自定义 fetch 内修复，框架可能已经复用了另一份响应。用[缓存反例](../../experiments/qiankun-freelog/test/contracts.test.js)复核，即使响应有 `Cache-Control: no-store`，两次相同 URL 和 credentials 模式仍可能只执行第一份自定义 fetch。

<a id="diff"></a>

## 4. 复核本地 MicroApp 补丁

对照对象为 `@micro-zoe/micro-app@1.0.0-rc.8`，npm 发布元数据中的 gitHead 为 `1d3802735266cd14958601609a51ef2d23b1e915`。本次比较发布包附带的 ESM 源映射，范围限定于其中 39 个打包源码单元。

1. 取[官方 rc.8 压缩包](https://registry.npmjs.org/@micro-zoe/micro-app/-/micro-app-1.0.0-rc.8.tgz)内的 `package/lib/index.esm.js.map`。将 `sources[i]` 和 `sourcesContent[i]` 配对，按源码相对路径建立索引。
2. 对本地 `packages/micro-app2/lib/index.esm.js.map` 做相同处理，并与工作区 src 逐项核对。统一 CRLF 与 LF 后，本地映射和源码的 39 项一致。
3. 与官方比较得到 7 项文本差异。`sandbox/scoped_css.ts`、`source/patch.ts` 和 `sandbox/router/location.ts` 的差异只涉及注释或空行。其余 4 处见下表。

| 行为 | 本地文件 | 如何确认 |
| --- | --- | --- |
| 特殊文件域的包内路径 | [libs/utils.ts](../../packages/micro-app2/src/libs/utils.ts#L340) | 查看 `baseUrl.pathname + path` 和点号移除规则 |
| 经典沙盒起始路由 | [sandbox/with/index.ts](../../packages/micro-app2/src/sandbox/with/index.ts#L111) | 查看传入 patchRouter 的 URL |
| iframe 沙盒起始路由 | [sandbox/iframe/index.ts](../../packages/micro-app2/src/sandbox/iframe/index.ts#L104) | 查看按文件域和 HOST_END 处理的 URL |
| 卸载复位地址 | [sandbox/router/index.ts](../../packages/micro-app2/src/sandbox/router/index.ts#L125) | 查看 clearRouteStateFromURL 的 pathname、search、hash 来源 |

还有一个容易误判的地方。上游已有 [getEffectivePath](../../packages/micro-app2/src/libs/utils.ts#L318)，会把无后缀的 P 当目录补斜线。所以 `./assets/a.js` 在上游这一分支本来就能工作。本地代码主要改变了站点根路径的含义。以下是按函数推导的结果，假设 P 不带尾斜线并命中特殊文件域。

| 输入 | 上游 rc.8 | 本地特殊分支 |
| --- | --- | --- |
| `./assets/a.js` | P/assets/a.js | P/assets/a.js |
| `/static/a.js` | /static/a.js | P/static/a.js |
| `assets/a.js` | P/assets/a.js | P 与 assets 直接相连，得到 `…/packagesassets/a.js` |

这里的上游补斜线是 MicroApp 自己的规则。不能用普通 `new URL` 的结果代替上游 MicroApp 的结果，也不能假设换成 qiankun 后这条规则仍然存在。

## 5. 哪些结论不能从这组实验推出

- 这是桌面 Chrome、同源回环地址、简单 HTML 和已知文件。没有检验跨域 Cookie、重定向、CSP、浏览器预加载、CDN 回源、移动端兼容性，也没有证明任何未受信任代码能够安全执行。
- 它证明下载函数覆盖了哪些路径。是否得到正确内容，要继续用[真实展品的依赖清单和授权实验](../../experiments/qiankun-freelog/README.md)验证。该实验读取远端真实文件，执行本地新写的 Vue 和 React 构建。
- 它不提供 Remote DOM 的同场性能数据。Remote DOM 要分别测试远端代码从哪里启动、哪个接收器把图片映射成真实元素、宿主允许哪些 URL、消息和资源如何在断开后回收。参见[受控插件](../research/microfrontend/01-remote-dom/08-controlled-plugins.md)和[原生镜像](../research/microfrontend/01-remote-dom/06-native-dom.md)。

[下一章 · 从仍然指向站点根目录的背景图出发，给两个 Vite 项目接入同源资源网关](26-freelog-native-gateway.md)
