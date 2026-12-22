# 04 原生 ESM、模块图与构建接入

[目录](README.md) · [上一篇 · 经典脚本](03-sandbox.md) · [下一篇 · DOM 与样式](05-dom-css.md)

**源码深读**　[记录浏览器实际收到的模块头部](08-module-bindings.md)，再[推导菱形图、循环图和失败任务的复用](09-module-graph.md)。

把阅读器改成三个文件。入口静态导入排版逻辑，用户点击时才下载标注面板。它有两条必须保持的关系。不同模块对同一依赖的引用要落到正确实例，而且 `./notes.js` 必须相对原来的入口地址解析。

```js
import { paginate } from './pages.js'
export async function bootstrap() {}
export async function mount({ container }) {
  const el = container.querySelector('#point')
  el.textContent = paginate()
  el.onclick = async () => (await import('./notes.js')).open(el)
}
export async function unmount({ container }) {
  container.querySelector('#point').onclick = null
}
```

这里只演示模块关系，真实业务还要处理点击后卸载、导入晚到的情况。ES 模块有独立的词法环境，静态 import 和 export 必须留在模块层。把整段代码塞进经典脚本的 with 包装会在解析时失败。这里的解法是**改写模块之间的链接和部分全局绑定，把最后的链接求值交回浏览器**。

## 1. 从一个 script 走到浏览器 import

| 阶段 | 源码定位 | 保留或改变了什么 |
| --- | --- | --- |
| 接管标签 | [transpileModuleScript](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/module.ts#L79) | 外链借助不活动文档和 adoptNode 处理，保留标签身份及原始 src，避免浏览器重复执行。内联取出正文后清空 |
| 区分来源 | [registerDocumentModule / evaluateModuleScript](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L428) | 文档内模块先登记，流结束后按文档顺序驱动。动态模块脚本走独立求值路径 |
| 获取依赖 | [ensureModule / createModule](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L820) | 以来源和凭据上下文组织模块，调用解析、加载钩子或资源请求器 |
| 分析正文 | [compileModuleBody](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L97) | 依据词法分析得到的范围记录静态引用、再导出、动态 import 和 import.meta，收集候选全局名 |
| 组装模块 | [assembleModuleRewrite](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L309) | 注入实例运行时引用、全局变量与链接目标。对潜在重名另有[探测和排除](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1047) |
| 发布与执行 | [publishGraph / executeModule](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1164) | 分析依赖图，生成 Blob URL，必要时补映射，最后让浏览器求值并返回命名空间 |

这里的“原生”指浏览器仍负责 ES 模块的链接、依赖求值和模块命名空间。代码字节、标识符绑定、调试 URL 和模块身份经过框架处理。

## 2. 为什么普通图可以没有 import map

给每个模块生成 Blob URL 需要先确定其正文。正文里又需要写入依赖的最终 URL。按这个约束手推两次。

```mermaid
flowchart LR
  A["entry.js"] --> B["pages.js"]
  A -. "点击后动态加载" .-> C["notes.js"]
  D["reader.js"] --> E["store.js"]
  E --> D
```

**左边无环。** 先生成 pages 的 URL，把它填进入口正文，再生成入口 URL。运行时模块也可以直连。点击事件触发后，普通动态 import 通过框架辅助函数按原模块 URL 解析新图。`import.meta` 被替换为包含原 URL、解析器等字段的对象。直接把相对路径留在 blob 内，基准地址就丢了。

**右边成环。** 两个模块互相需要对方的最终 URL。[图发布逻辑](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1120) 对尚未发布的子图求强连通分量。可直接连的边仍直连，无法预先拿到 URL 的回边先写实例专属标识，等 URL 成齐再注入映射。静态带类型导入等也可能产生待发布映射。只有需要这些映射的图才触发相应能力检查。

区分三种容易混为一谈的东西。

1. 应用自己携带的 import map 交给[应用级解析表](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L402)。应独立核对精确键、前缀和未支持的语法。
2. 框架为链接图生成的映射，取决于环和带类型依赖。仓库有[无环和循环用例](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/e2e/tests/esm-sandbox.spec.ts#L191)。本轮运行了无环两文件，快照中 importmap 元素为 0。循环分支仅核过源码与上游测试。
3. `isRuntimeCompatible()` [只检查少量基础能力](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/utils.ts#L69)。返回 true 不能证明某个具体循环图、目标浏览器的 CSS 或部署环境的脚本策略可用。上线前必须以真实入口和分块在目标策略下验收。

## 3. 同一个 mount 为什么留下两种计时器

```js
export async function mount() {
  window.setInterval(tickA, 20)
  setInterval(tickB, 20)
}
```

[全局候选集](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/globals.ts) 包含 setInterval 和 addEventListener。[重写器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L327) 给普通候选生成 const 解构，对部分双下划线标志生成可更新绑定并订阅变化。下列等价示意省略冲突探测。

```js
// T0，模块求值时
const { window, setInterval } = view
// T1，框架挂载插件把 view.setInterval 换为可登记的包装函数
// T2，业务 mount 运行
window.setInterval(tickA, 20) // T2 才从代理上取属性
setInterval(tickB, 20)        // T0 已经保存了函数引用
```

两行在业务上都写在 mount 内，**函数的取得时刻不同**。经典脚本中裸名字在这个样本里经过运行时查找，模块里却可能已提前绑定。晚装的补丁无法改掉用户代码已经持有的函数引用。模块导入的 live binding 和框架另外注入的 const 也有不同语义。

[实测 q-esm 与 q-clean](../framework-comparison/03-browser-lab.md) 观察到 A 停止，B 在 unmount 乃至 unload 后仍增加。单独给一个事件注册裸 addEventListener 也会残留。业务保存 ID 和函数引用，在 unmount 对称释放后，两种计时器和监听都停止。这个实验控制了函数写法和清理方式，没有证明所有打包产物都会命中同一改写。

若从框架层改进，可研究更早安装稳定的转发函数，并让它按当前实例阶段登记资源。需要额外验证函数身份、this、重挂、旧闭包、显式 clear 及多个实例，尤其要防止旧回调被登记到新一代。此处是候选设计，未经实现验证。

## 4. 从构建产物反查白屏

- **Vite。** [插件](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/bundler-plugin/src/vite/index.ts#L55) 针对应用 HTML 构建处理入口签名。HTML 转成副作用 import 后，业务文件有导出也可能没有从最终入口再导出。插件扫描模块来源，寻找完整生命周期并处理再导出和 entry 标记。检查 dist 中实际被 HTML 加载的 chunk，再看懒加载 chunk 的最终请求。
- **Webpack。** [插件](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/bundler-plugin/src/webpack/index.ts#L83) 可配置输出为 window 全局库并标记入口。判断依据是最终导出落点和函数集合。仅凭文件名含 UMD 无法确定运行行为。
- **Vue 与 React。** [Vue 示例](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/examples/vue/src/main.ts#L21) 在 mount 里创建应用，更新响应式输入，退出调用 unmount。[React 示例](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/examples/react/src/main.tsx#L33) 管理 root，挂载、更新、退出分别有落点。复挂需重新从本次 container 查根，避免使用上一次模块缓存中的 DOM 引用。
- **开发和生产分开验。** [模块源码获取](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1003) 对 Vite 客户端存在替身，改写后的 import.meta 包含兼容字段。开发入口能显示页面，无法证明完整 HMR、生产多分块或服务端资源地址改写都通过。

最后检查[模块引擎 dispose](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L575)。释放实例表、模块记录、Blob URL 和映射的持有关系，不代表浏览器已登记的解析规则可以任意撤回，也无法收回已交给外部的函数引用。看内存时，把源码响应、当前实例模块图、宿主持有的闭包分开计数。

[下一篇 · 挂到 body 的菜单到底落在哪里](05-dom-css.md)
