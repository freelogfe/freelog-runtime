# G5 一次资源请求如何被复用、改写和释放

[七篇目录](../README.md)　/　G 篇　qiankun 3.1.0 源码验证与维护　/　4 节

<a id="g5-1"></a>

## G5.1 获取策略

先修　[G4.3 阻塞时向前看](04-html-stream.md#g4-3)　·　[F3.1 入口获取和转换](../06-qiankun/03-html-entry.md#f3-1)

A、B 在同一页读同一版阅读器。把服务端请求、两次 response.text()、两个应用入口顶层的次数分别记下来。若只看到一次下载，后两项仍可能都是二。先辨认下载由谁发起。

`packages/qiankun/src/apis/prefetch.ts:35-98,105-123` 的 prefetchApps 已标为弃用。显式调用时会检查离线、省流量和部分慢网络条件，在空闲回调中读取完整 HTML，再从外部 script 与样式表安排后续请求。默认用 window.fetch，不会在这里创建应用沙盒或求值模块。它能预热浏览器缓存，不会自动向下面的共享池登记一份结果。

实际加载从 `packages/qiankun/src/core/loadApp.ts:107-111` 看起。下面其余路径相对 `packages/shared/src`。三层包装从调用端往内读，命中缓存时无需进入后两层。

```text
普通资产池 ─┐
           ├→ 同一份重试包装 → 把异常响应转成拒绝 → 自定义或原生 fetch
模块源码池 ─┘
```

`fetch-utils/makeFetchThrowable.ts:9-35` 和 `fetch-utils/utils.ts:3-5` 接受 200 到 399。`fetch-utils/makeFetchRetryable.ts:8-34` 在创建包装时初始化 retryCount。用同一包装依次请求两个恒定返回 404 的文件并分别捕获错误，本地执行底层调用为 `a.js、a.js、b.js`。第一次失败已用掉默认的一次额外尝试。计数既没放在每次请求内，也没有分给两个池各一次。

`fetch-utils/makeFetchCacheable.ts:10-59` 用规范化地址和有效 credentials 拼键，同一运行时副本里，普通资源 50 项，模块源码 512 项。`fetch-utils/miniLruCache.ts:1-30` 读取时把键移到 Map 尾部，插入超限时删最早项。这里没有把任意业务请求头、账号、方法、请求体编码到键里。两栏只换自定义 fetch 或 Authorization 值，不能指望它们天然分池。

<a id="g5-2"></a>

## G5.2 多读者

先修　[G5.1 获取策略](#g5-1)

以下实验直接导入 makeFetchCacheable，放进 `fetch-utils` 同级测试环境或用打包器从源码导入。第一次请求只有响应头，正文由 finish 手动放行。第二次真实请求会立即给出 new。把永久关闭 A 对应的缓存动作简化为 `A.invalidate()`，不经过整个渲染过程。

```js
let n = 0, finish
const fetcher = async () => {
  if (++n > 1) return new Response('new')
  return new Response(new ReadableStream({
    start(ctrl) {
      finish = () => {
        ctrl.enqueue(new TextEncoder().encode('old'))
        ctrl.close()
      }
    }
  }))
}
const [A, B, C] = [1, 2, 3].map(() => makeFetchCacheable(fetcher))
const url = 'https://books.example/main.v1.js'
const [a, b] = await Promise.all([A(url), B(url)])
const left = a.text().catch(e => e.name)
const right = b.text()
A.invalidate()
const next = await (await C(url)).text()
finish()
console.log(n, await left, await right, next)
```

在本地源码上输出 `2 AbortError old new`。从 `fetch-utils/makeFetchCacheable.ts:61-119,122-189,192-249` 的 cachedFetch、hold、deliver 和 invalidate 可以倒推出四步。

1. A 未命中就把在途 Promise 连同一份 lease 放进池。B 命中同一项，两个包装各用独立 Symbol 登记到 owners。
2. Promise 给出响应头时，各取一份 clone。真正开始读正文才登记读操作，避免仅拿到响应却从不读的调用长期占用读计数。等待响应和读取正文分别监听取消。
3. A 失效先核对当前键指向的仍是原 lease，才从池中删除，随后中断自己这一批等待与读取。B 已有分支且仍持有这笔下载，所以它不必随 A 一起失败。此时 C 查同一个键会重新下载。
4. 旧资源已从池中移除，B 读完且没有其他在途使用，就可以放掉旧 lease。最后一名持有者释放才触发底层控制器的 abort。旧 lease 的清理不能删掉 C 的新记录。

换一个对照，只取消 A 本次调用的信号，保持包装存活，缓存项也没被淘汰。C 仍有机会读到旧响应。普通 unmount 同样不等于整份程序的缓存失效。若真实传输拒绝或返回无效状态，相应记录会被移出池。

<a id="g5-3"></a>

## G5.3 资源转换

先修　[G5.2 多读者](#g5-2)

下载地址首先是个语义问题。宿主页在 `/shelf/`，应用入口在 `/reader/index.html`，标签为 `<script src="./main.js">`。若先读 script.src，浏览器可能已经按宿主地址补全。`assets-transpilers/index.ts:17-46` 分发 SCRIPT、LINK、STYLE，`assets-transpilers/script.ts:98-183` 的 preTranspile 和 transpileScript 从原始属性开始。`utils.ts:52-63` 的 resolveUrl 才能按应用入口算出 `/reader/main.js`，完整 HTTP 地址及协议相对地址走保留分支。

普通外部脚本还可匹配依赖表。`module-resolver/index.ts:27-82` 先按 URL 在应用 dependencymap 找依赖，再检查宿主是否有同名且版本满足所需范围的条目，peerDeps 也得已在本容器匹配。若组件库依赖 Vue，先查组件库可能失败，先匹配 Vue 再查才有机会成功。这里做的是显式依赖协商，和两栏下载了相同字节是两件事。

未复用的沙盒普通脚本先移除 src，以 data-src 保留地址。`assets-transpilers/script.ts:177-260` 取源码、加包装、生成 Blob URL，交还同一元素。包装最前面派发 q:bse，监听器核对事件里的 currentScript 正是自己，才撤销临时地址、移除监听、恢复原地址并标记已消费。若取源码失败，根本没有可触发原生事件的 Blob 地址，主动派发 error 才能让阻塞遍历和入口判断继续收尾。

模块走另一分支。`assets-transpilers/module.ts:44-64,79-137` 对外部模块先在没有浏览上下文的文档接入，再 adoptNode 取回同一元素。利用脚本已开始处理的状态避免原标签在宿主页再执行一份，保留真实 src，另用 WeakSet 记录消费状态。是否已经求值，要去看模块引擎。

<a id="g5-4"></a>

## G5.4 顺序和所有权

先修　[G5.3 资源转换](#g5-3)　·　[G4.4 入口收尾](04-html-stream.md#g4-4)

如果后一个 defer 先下载完，`deferred-queue/index.ts:3-24` 的 prepareDeferredQueue 已为它保存前驱。普通非 async 脚本设置 Blob 地址前等前驱结束，前驱失败也会结束等待。设置地址后即可兑现“已转换”，真正执行与 load/error 尚在后面。浏览器端恢复 async=false 与加载器等待执行事件各有用途，不能删掉其中之一。

`assets-transpilers/link.ts:123-150,225-255` 把沙盒普通脚本的预加载调整为 fetch 并对齐凭据。遇 modulepreload 且有 preloadModule，会交给模块池并移去原 href，避免再让浏览器为另一张模块图下载。没有这个能力的自定义实现才退到 fetch 提示。

`assets-transpilers/script.ts:21-81,270-316` 对命中依赖复用的节点使用只含注释的占位 Blob，保留节点完成的机会。占位地址可供同一所有者的预加载与正式节点使用，随所有者终止统一撤销。普通包装脚本的地址通常在执行前通知时就撤销。若尚未执行就销毁，则由登记的清理函数处理。撤销 URL 不能让已经执行的代码倒退。

### 本章验收

把实验里的 A.invalidate() 移到 C 也取得旧分支并开始读之后，再放行正文。若三方之前都命中同一项，预期一次真实请求，A 报 AbortError，B 与 C 都读 old。若改成 B 使用 include、A 使用默认凭据，从一开始就是两个键。两种实验都不能依据传输次数断言模块顶层执行几次，模块实例还取决于各自运行环境。

<details>
<summary>本章源码定位 · 展开文件范围</summary>

请求复用、脚本分发和依赖解析。模块改写联读 G7、G8，样式联读 G10。

- `packages/qiankun/src/apis/prefetch.ts`
- `packages/shared/src/assets-transpilers/index.ts`
- `packages/shared/src/assets-transpilers/module.ts`
- `packages/shared/src/assets-transpilers/script.ts`
- `packages/shared/src/assets-transpilers/types.ts`
- `packages/shared/src/assets-transpilers/utils.ts`
- `packages/shared/src/deferred-queue/index.ts`
- `packages/shared/src/fetch-utils/makeFetchCacheable.ts`
- `packages/shared/src/fetch-utils/makeFetchRetryable.ts`
- `packages/shared/src/fetch-utils/makeFetchThrowable.ts`
- `packages/shared/src/fetch-utils/miniLruCache.ts`
- `packages/shared/src/fetch-utils/utils.ts`
- `packages/shared/src/module-resolver/index.ts`
- `packages/shared/src/module-resolver/satisfies.ts`
- `packages/shared/src/module-resolver/types.ts`

</details>

---

[← G4 流式解析如何保持节点顺序](04-html-stream.md)　·　[七篇目录](../README.md)　·　[G6 一次 window 写入经过了哪些真实对象 →](06-classic-sandbox.md)
