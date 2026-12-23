# 02 流式 HTML、资源请求与生命周期

[目录](README.md) · [上一篇 · 调度](01-orchestration.md) · [下一篇 · JS 沙盒](03-sandbox.md)

假设入口响应分两次到达。第一段含阅读器根节点和外部经典脚本，第二段稍后才给出工具栏。若在 mount 里查工具栏，有时返回 null。先画出两个不同的完成时刻，再判断在哪里等。

```html
<!doctype html>
<html><head><link rel="stylesheet" href="/theme.css"></head>
<body><div id="point"></div><script entry src="/entry.js"></script>
<!-- 服务端暂缓发出余下内容 -->
<span id="tail">工具栏</span></body></html>
```

## 为什么沙盒首先要接管脚本的执行时机

在[经典脚本实验](03-sandbox.md)里，函数创建在哪里就保留哪里的词法环境。设想既要保留业务项目原来打包的 HTML，又要让它的入口在指定的全局视图里创建函数。先排除三种直接做法。

| 做法 | 你得到了什么 | 缺了哪一步 |
| --- | --- | --- |
| 把入口地址当作普通链接跳转 | 浏览器完整加载新页面 | 宿主页面和原来的插件树不再保持原状 |
| 将 HTML 文本直接赋给容器的 [innerHTML](https://developer.mozilla.org/en-US/docs/Web/API/Element/innerHTML) | 一批解析出来的节点 | 其中的脚本不会按照普通文档解析时的脚本流程执行，也没提供作用域包装 |
| 从 HTML 提取 src，在宿主创建 script 原样执行 | 宿主里的脚本运行了 | 代码按宿主环境创建函数，事后再代理生命周期无法重建它们的环境 |

于是加载器的关键工作是**在节点真正生效前提供干预点**。拿到入口相对地址的基准，识别经典脚本和模块，交给相应转换器，再决定何时让浏览器执行。图片、样式、链接又各有生效时机。详见 [HTML 的 script 处理模型](https://html.spec.whatwg.org/multipage/scripting.html#script-processing-model)。

可以先做一个低效但好懂的模型。等待全文，解析到脱离页面的结构，逐项处理脚本和资源，再写入容器。它能说明为什么要接手元素，但要等最后一个字节才开始后面的步骤。流式处理把等待全文换成“有足够的结构就先推进”，因此产生两个时钟。

```text
网络与树    根节点 ── 入口标签 ───────────────── 工具栏 ── HTML 写完
脚本与应用              └─ 取脚本 → 转换 → 求值 → 可取得生命周期
```

图中两行只有部分先后关系。若脚本响应慢，工具栏可以先出现。若第二段 HTML 慢，入口可能先交出生命周期。需要工具栏的动作应等待能证明节点已就绪的条件。随手在 mount 前多等一个微任务，无法保证下一段网络字节已经到达。

## 1. 一份响应经过哪几个对象

| 顺序 | 文件与断点 | 应观察什么 |
| --- | --- | --- |
| 1 | [loadApp](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L78) | 冻结 bootstrap 身份，建立取消控制器、资源请求和模块源码请求。缺省开启沙盒，加载时限为 0 |
| 2 | [容器初始化](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L185) | 被别人占用时可先预热入口请求。拿到凭证才初始化容器并开始计时 |
| 3 | [组装沙盒](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L239) | 容器由函数返回，以便复挂时换元素。入口负责提供 head，模块宿主接到独立请求器 |
| 4 | [loadEntry](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/index.ts#L172) | 响应正文经 TextDecoderStream 解码，接可选流转换，再做 head 标签转换 |
| 5 | [增量解析器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/writable-dom/index.ts#L76) | 用辅助文档的 template 接收分片，遍历新增节点，克隆并在插入前转换，最后追加到真实容器 |
| 6 | [入口导出解析](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L692) | 把求值结果解析成可交给 single-spa 的生命周期函数 |

这里有三层容易混淆的控制。

- [TagTransformStream](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/TagTransformStream.ts) 保留可能只是半个标签的末尾，跨分片合并。loader 配置了 `<head>` 与闭标签替换，目标为 `qiankun-head`。不要假设任意带属性的标签都被同样替换。
- [WritableDOMStream](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/writable-dom/index.ts#L125) 遍历遇到阻塞资源会暂停相应写入，也能先向后看资源。它在节点转换前就可能登记 load 和 error。自定义转换器若直接替换掉该对象，已有的完成通知可能永远收不到。
- [transpileAssets](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/index.ts) 处理具体的 script、link、style 等节点。动态创建的节点也需要走转换，但已经转换过的静态节点要避免再处理一遍。

## 2. 两个完成信号，三种先后关系

[入口识别](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/index.ts#L49)要求脚本为外部脚本，并且具有 `entry` 属性。转换后原地址可能暂存在 `data-src`。内联脚本上加 entry 不能变成这一类入口。遇到第二个符合条件的脚本会触发 `entry-duplicate` 分支。若第一个已经提前完成，不应假定之前的业务动作会回滚。

| HTML 形态 | 入口何时可用 | 还要等什么 |
| --- | --- | --- |
| 显式经典入口 | 入口元素触发 load，可早于流尾 | 尾部节点可能还在写。入口失败看 `entry-script-failed` |
| 显式 ESM 入口且启用模块引擎 | 文档流结束后驱动模块，取得指定入口命名空间 | 指定入口之后的其他模块仍可能继续执行 |
| 没有显式入口 | 流写完后等模块结果，缺失时尝试全局导出 | 不要依赖任意 async 脚本恰好最后写全局 |

[流结束处理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/index.ts#L323) 调用 `importDocumentModules()`，并跟踪经典 defer 的 load 或 error。`onDOMStreamSettled` 给容器占用逻辑一个收尾信号，失败也需要收尾。它不保证页面上每个 async、图片、请求、业务 Promise 或入口之后的模块都已完成。

正常情况下，[loadApp](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L332) 先启动 `loadEntry`，随后等待 beforeLoad，再取入口结果。**beforeLoad 的异步部分可与入口加载和求值重叠。** 它能延缓框架向后交付生命周期，却无法保证子脚本尚未执行。

```mermaid
sequenceDiagram
  participant H as 宿主
  participant L as loader
  participant J as 经典入口
  H->>L: 启动 loadEntry
  H->>H: beforeLoad 等待
  L->>J: 首段可执行
  J-->>H: 入口已经求值
  H->>H: beforeLoad 完成
  H->>J: bootstrap 后 mount
  L-->>H: 尾部节点写完
```

这是[实验 q-stream](../framework-comparison/03-browser-lab.md)的实测顺序。对照组 `q-timeout` 唯一的加载配置变化是 `loadTimeout: 4500`。把尾部暂扣 100 毫秒后再放行，入口仍先求值，mount 改为等待尾部。源码在正值配置下额外等待 `domStreamFinished.promise`。实验没有触发真正超时。预算从获得容器起算，不能抢占正在运行的同步 JS。

**对接口的影响**　挂载必需的节点应排在入口之前，或在自己的 mount 内创建。授权决定是否能开始执行时，应在交付可执行字节前完成核验。用未完成的 beforeLoad 充当准入检查，会把先后顺序寄托在网络速度上。

## 3. 入口到底要交出什么

[isLifecycleObject 与 getLifecyclesFromExports](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L687) 依次检查以下候选，要求同一候选包含 bootstrap、mount、unmount 三个函数。update 可选。

1. 入口直接交出的对象，例如 ESM 命名空间。
2. 其 `default` 属性，例如 `export default { bootstrap, mount, unmount }`。
3. 沙盒最后写入属性对应的全局值。
4. 按应用名读取的全局值。

经典构建可以把整个对象赋给 `window.alpha`。若脚本随后又写了别的全局字段，就不能把 latestSetProp 等同于应用名。先在入口执行结束时拍下这四个候选，再查哪个函数缺失。挂载时获取不到 Vue 或 React 根节点，则已是另一个阶段的问题。

冷启动时 bootstrap 收到冻结的 `{ name, entry }`。挂载链在 [loadApp](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L510) 检查挂载次数和初始化令牌。复挂或令牌改变时，先重新取 HTML，去掉 script，重建容器并等这次写入完成，再装挂载补丁、调用 beforeMount、业务 mount、afterMount。**DOM 可以是新对象，模块闭包仍然是旧对象。** 把第一次查到的节点永久存在模块顶层就容易写到脱离页面的旧树。

## 4. 为什么服务器切换版本，页面仍拿到旧内容

[makeFetchCacheable](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/fetch-utils/makeFetchCacheable.ts#L10) 有两组当前运行时副本共享的 LRU。普通资产池容量 50，模块源码池 512。键由规范化请求 URL 和有效 credentials 模式组成。`include` 表示凭据策略，无法指明哪位用户。方法、任意请求头、Cookie 内容和账号版本都没进这个键。

1. 首次请求缓存进行中的 Promise。别人读相同键可以共享网络工作，各自读取响应。无效状态或失败按条目身份移除。
2. 使用者持有各自的租约。调用方取消不应直接终止其他调用方仍在使用的下载。最后一个持有者释放后才中止相应底层控制器。
3. [失效逻辑](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/fetch-utils/makeFetchCacheable.ts#L190) 可以先摘掉缓存索引，使新请求重新下载。其他持有者的旧读操作仍可能完成。索引失效和传输停止是两件事。
4. [dispose](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L150) 终止这一代的加载、沙盒和两个请求包装器。普通 unmount 仍可能命中旧代。原生 link 等不经此包装的加载另看浏览器网络记录。

[重试包装器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/fetch-utils/makeFetchRetryable.ts#L8) 把 retryCount 放在创建包装器的闭包里。这里两组缓存共享一个资源请求器，默认的一次重试额度由该包装器共享。另一个 [1 秒冷却](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L98) 属于手动加载失败后再次创建实例的路径。两者要分开记录。

[预取 API](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/prefetch.ts) 另走入口解析和资源请求，已有弃用说明。不要从抢先出现的 Network 记录推断已建立可复用沙盒。复核时同时数 HTML、JS、CSS 请求，入口求值次数及业务 mount 次数。[对照数据](../framework-comparison/03-browser-lab.md)展示了为何三者不相等。

[下一篇 · 一次 window 写入通过了哪些对象](03-sandbox.md)
