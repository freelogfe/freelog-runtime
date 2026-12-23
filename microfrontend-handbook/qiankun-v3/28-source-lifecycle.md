# 28　从 mount 追到右栏彻底退出

[课程目录](README.md)　/　第六篇 · 框架源码分析

程序跑完入口，调度器还需要一组确实能用的函数。沿第 24 课右栏三次打开的结果读完最后一段。

## 找到哪组导出被采用

在 [getLifecyclesFromExports](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L692-L735) 停下。它依次检查入口结果本身、default、隔离膜最近写入键对应的值、以应用名为键的值。每份候选都必须同时具有 bootstrap、mount 和 unmount 函数。第一个满足者胜出。update 可选。

这一步和选择哪个模块作为入口是两次不同的判断。若入口显式标记了 entry，先观察被选中的模块命名空间。若只是让依赖执行、没有把它的函数导出来，这里就可能找不到合格对象。Classic 入口则要回到 [onEntryLoaded](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/index.ts#L160-L172) 检查当时记录的最后一个全局键。

## 追到真正挂载 Vue 的地方

看 [mount 队列](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L519-L562)。框架重挂时可以先重新准备不含脚本的 HTML，随后激活沙箱、执行主应用挂载前钩子。应用收到的容器由这一行决定。

```ts
await mount({ ...props, container: mountContainer });
```

如果右栏挂进左栏，先对比两次 mountContainer 的身份。两次都正确，就看业务有没有从真实 document 查找第一个同名根。第 24 课用本次 container 查询内部节点，就是为了消除这条歧义。

接着点批注。第 24 课只更新栏内的 output。若换成弹窗库，则顺着 [文档代理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L307-L329) 查组件取得的 body，再看 [插入方法](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L372-L451) 是否接住了那次操作。若节点在正确位置却样式相同，查 [作用域根](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/container.ts#L18-L26) 与 [规则转换](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/style.ts#L134-L173)。同名容器会使用相同根选择器。动态插入的样式还要查 [CSSOM 补丁](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L610-L645)。

## 右栏第一次关闭，留下了什么

[unmount 队列](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L564-L594) 中应用先退出，随后调用 unmountSandbox，然后执行主应用的后置钩子。最后清空容器之前还要核对挂载占用权。否则旧应用的清理可能删掉新界面。

在 [沙箱的激活、重建和停用](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L449-L531) 可以看见两个阶段的重建记录。对照 [内置插件清单](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/index.ts#L12-L56)，将具体的资源归回它的注册阶段。

- [窗口监听](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts#L30-L109) 按原函数与捕获标志匹配，必要时实际注册包装后的函数。核对同一事件的多条记录时，要留意遍历时删除当前数组项对后续下标的影响。
- [历史监听](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/historyListener.ts#L16-L55) 处理的是特定的 g_history.listen。这里没有给右栏建立一份私有浏览器历史。
- 动态资源的清理和重建与窗口写入锁定是不同动作。看到代理已停用，不能直接推论旧回调都被清掉了。

重新打开时，检查第 25 课的 cached。若沿用旧加载结果，模块级计数继续增加，本次 mount 仍能拿到新的页码 5。这解释了第 24 课的第二次挂载。

## 右栏第二次关闭，为什么计数从头开始

本次在卸载后又调用了句柄的 unload。沿 [unloadGeneration](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/apis/loadMicroApp.ts#L281-L323) 跟到释放工作。[Compartment.dispose](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L275-L295) 终止隔间，[模块引擎销毁](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L575-L617) 释放框架持有的模块相关资源。已经进入浏览器内部的模块记录并没有因此获得一个逐项删除接口。

下次打开时需要重新创建这份加载结果。新环境里的模块计数从初值开始，第一次 mount 得到 1。左栏仍在使用自己的环境，继续停在第 8 页。

**最后一题**　用户报告“批注一直显示旧书”。先区分入口复用、模块状态、挂载参数和迟到的异步结果。它们都可能造成同一个画面，分别需要查加载代、模块记录、mount 入参和本次请求身份。能沿现象选择第一个断点，就掌握了这套框架最实用的维护方法。

---

官方对照　[生命周期解析原理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/internals/lifecycle-resolution.md) · [样式隔离实现](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/internals/style-isolation.md)

[上一课 · 模块引擎](27-source-esm.md)　|　[完成六篇 · 回到课程首页](README.md)
