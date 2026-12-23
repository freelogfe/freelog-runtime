# 27　追一遍真正的 Vite 模块图

[课程目录](README.md)　/　第六篇 · 框架源码分析

第 24 课的开发入口是 main.js。生产构建却可能先交付一个只有转导出的入口，再由它引用真正的业务分块。先看构建结果，避免在源码文件名上打一个永远无法命中的断点。

## 从生成的 HTML 开始

在 [Vite 插件的构建处理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/bundler-plugin/src/vite/index.ts#L49-L105) 找到针对 HTML 应用构建的入口签名设置，以及从 HTML 转换结果收集模块来源的逻辑。构建器通常只需要让页面启动。微应用还要把生命周期函数交给宿主使用，所以入口导出本身也属于需要保留的产物。

加载时进入 [transpileModuleScript](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/module.ts#L52-L181)。外部模块脚本要保留真实地址和节点引用，却还要避免浏览器额外执行原始模块。这里用没有浏览上下文的辅助文档和节点迁移处理脚本的启动状态。内联模块则取走原文。仅给节点加一个 data 属性不具有阻止浏览器执行的能力。

沿 [隔间的模块接口](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L242-L269) 找到 [registerDocumentModule](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L428-L441)。它立即发起准备任务，将任务与入口标志、回调一起按文档顺序记下来。[输入流收尾](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/index.ts#L323-L380) 随后调用 importDocumentModules。先登记任务、稍后按序执行，允许依赖准备与 HTML 接收重叠。

## 找到同一份 store 第一次被复用的位置

在 [ensureModule](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L820-L845) 看这一对操作。

```ts
pending = this.createModule(fullSpecifier, redirectTrail, loadContext);
this.modulePromises.set(cacheKey, pending);
```

第 22 课的文件表同步返回文本，所以可以等地址生成后再记录。这里先缓存创建任务。另一条边在任务完成前到达，也能等同一个结果。检查时要同时比较引擎实例和 cacheKey。两个实例享用了同一份响应，仍可各自建立模块记录。

还要分清两个“环”。模块正常互相导入是依赖图的环。重定向规则把地址又指回原地址则可能触发 module-redirect-cycle。前者要保留，后者需要终止。

## 回到三段核心处理

打开 [prepareModule](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1227-L1243)。依次追踪下面三个动作。源码还在异步阶段之间复查实例是否存活。

| 动作 | 要看的中间结果 | 对应前面的实验 |
| --- | --- | --- |
| collectGraph | 哪些静态依赖进入当前图，哪些动态调用还留在原位置 | 批注分块何时才会出现 |
| probeModules | 哪些文件存在局部名字冲突，最终排除了什么 | 业务自己声明了 window 时不能再声明一次 |
| publishGraph | 哪些模块可以直接使用已有 URL，哪些边还要创建映射 | 为什么无环例子只需 Blob，环还需要临时名字 |

在 [publishGraph](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1164-L1216) 看未发布节点如何被划分为强连通分量。一组内任意两点沿依赖都能互相到达，就要整体考虑谁还缺最终地址。判断是否需要动态映射发生在这里。不要因为官方总览画了 import map，就假设每个普通 JS 文件必然写入映射。

## 窗口到底是在哪一行出现的

[compileModuleBody](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L97-L191) 收集需要修改的位置，[assembleModuleRewrite](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L309-L375) 再拼出实际模块。找到 `destructured` 和 `liveBindings` 两组名字。

前一组从 `__qk_view` 取出稳定引用。后一组需要可变绑定和修改通知。把生成正文和原文对照，确认读取页码的代码是否仍是 window.progress，进度属性本身是否被提早保存成了一个数字。再看动态导入如何携带原始文件 URL，避免相对地址以 Blob 为基准。

最终 [executeModule](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1237-L1243) 将已发布的地址交给模块导入器。此时才真正进入浏览器的原生执行阶段。若复用的是现有命名空间，入口顶层的断点可能不再触发。

**用第 24 课校验。** 对比两栏最终导入的执行地址，再点左栏的批注。新分块中的状态依赖应连到左栏已有记录。构建工具可能已把 store 合并进较大的文件，所以要按实际导入边查，不要坚持寻找名为 store.js 的请求。

---

官方对照　[ESM 沙箱实现](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/internals/esm-sandbox.md)

[上一课 · 经典脚本执行](26-source-sandbox.md)　|　[下一课 · 生命周期与回收 →](28-source-lifecycle.md)
