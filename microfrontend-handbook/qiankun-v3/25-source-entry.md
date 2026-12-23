# 25　从右栏的加载句柄追到第一个脚本节点

[课程目录](README.md)　/　第六篇 · 框架源码分析

现在打开 qiankun 的本地检出。源码链接固定到 `v3.1.0` 的提交 `0a4121cd`。本篇沿一条可以复查的路径阅读。链接给出断点位置，示例运行结果来自第 24 课，下面的分支解释来自源码。

先把编辑器的工作范围缩到四个包。`packages/qiankun` 安排应用生命周期，`packages/loader` 消费入口 HTML，`packages/sandbox` 管理实例环境，`packages/shared` 提供资源转换与模块处理。single-spa 负责调度。在这次阅读中不必从仓库根目录逐个包翻过去。

## 断点一　框架决定新建还是复用

从 [loadMicroApp 与 loadMicroAppCycle](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L357-L458) 进入。先停在下面这一句。

```ts
let generation = findGeneration(name, entry, container);
```

首次打开右栏时，先看 [findGeneration](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L174-L195)。即使左栏同名且使用相同入口，它也可能正占用另一份活动状态。先顺着未命中的分支读。这里新建了控制加载、等待初始化和管理操作队列的对象。`startLoad` 把加载信号传给 loadApp，把随后可用的销毁操作存回这一代。

再跳到 [mountRootParcel 的配置回调](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L489-L527)。有一行很容易在快速阅读时漏掉最后一对括号。

```ts
instance.config = (await untilStopped(generation.config!, signal))(container, app);
```

先等到一个工厂函数，再用本次容器和应用参数取得一份配置。长期保存的是产生配置的能力，本次操作拿到的是具体配置。这正是第 01 课里“加载结果可以复用，挂载可以变化”的落点。

第二次调用时若 `cached` 为真，注意初始化分支如何等待已有的 bootstrap 结果以及后续操作如何等待前序实例。若不再进入 loadApp，先核对这个分支。

路由方式从 [registerMicroApps](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/registerMicroApps.ts#L15-L49) 读。它把 activeRule 交给调度器，等待启动后调用 loadApp。这里不需要经过手动句柄的候选筛选。

## 断点二　为什么入口脚本知道自己属于右栏

进入 [loadApp 的容器初始化与沙箱创建](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L185-L273)，先看容器，再看传给 createSandbox 的参数。

- `container: () => microAppDOMContainer` 传的是取得当前元素的方法。若框架保留一份文档视图，下次访问时仍可能找到新元素。
- `provisionContainerHead: false` 配合由 HTML 入口提供的应用 head。缺少预期的虚拟 head 时，要往入口标签转换查。
- `compartmentOptions.moduleHost` 把入口 URL 和模块请求器交给隔间。模块源码使用独立的响应缓存。浏览器自己发出的普通图片请求不应都在这个请求器上找。

再看 [入口启动与钩子](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L328-L369)。先发起 loadEntry，保留 Promise，再等待 beforeLoad，随后才取生命周期结果。钩子和已经启动的加载管线可以重叠。若要影响第一行脚本，先确认自己在资源提交之前就取得了控制权。

## 断点三　HTML 如何在不提前执行脚本的前提下逐步进入页面

在 [loadEntry 的流处理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/index.ts#L172-L252) 看响应体先经 TextDecoderStream、可选转换、head 改写，再进入 DOM 写入端。[增量解析与节点提交](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/writable-dom/index.ts#L76-L157) 在临时文档里处理到达的内容，克隆和转换节点，然后才向真实容器提交。同步脚本和样式可以阻塞相应的提交顺序，后续资源仍有机会预加载。

回到 loader 第 236 行附近。

```ts
const transformedNode = nodeTransformer ? nodeTransformer(clone, transformerOpts) : clone;
```

记录 `clone.tagName`、`type`、`src`、`entry` 属性以及转换后节点的状态。第 24 课生产 HTML 是一个模块入口。要走经典分支，可以换成第 02 课的双脚本示例。分流位置在 [transpileScript](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/script.ts#L140-L185)。

**到此先停。** 此时你已经能回答加载者如何拿到执行环境，以及未经处理的脚本为什么没有直接接管宿主页面。下面先单独跟一份 Classic 脚本，再回到真正的 Vite 模块。

---

官方对照　[运行时编排原理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/internals/runtime-orchestration.md) · [HTML Entry 流式加载原理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/internals/streaming-html-entry.md)

[上一课 · Vue 双栏实测](24-vite-reader.md)　|　[下一课 · 经典脚本执行 →](26-source-sandbox.md)
