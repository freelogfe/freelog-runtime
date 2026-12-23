# 13　为什么撤销了窗口代理，计时器还会响

[课程目录](README.md)　/　第四篇 · 实现原理

执行 `window.setInterval(next, 1000)` 时，窗口只在取得方法的那一步出现。调用完成后，浏览器的计时器系统保存了 next。以后每秒调用一次，并不需要重新找应用的 window。

```text
容器 ─────────→ 页面节点
计时器登记 ───→ next ───→ 页码对象
宿主订阅列表 ─→ 处理函数 → 页面节点
```

删除容器只去掉其中一条引用。即使代理被撤销，next 也可能只修改自己早已保存的普通对象。

## 登记时就保存反向操作

当计时器刚创建时，手里有任务 ID。当监听函数刚装上时，手里有目标、类型和回调。这个时刻最容易留下清理需要的信息。

```js
function createScope() {
  const undo = new Set()
  return {
    every(fn, ms) {
      const id = setInterval(fn, ms)
      const stop = () => { clearInterval(id); undo.delete(stop) }
      undo.add(stop)
      return stop
    },
    close() { for (const stop of [...undo]) stop() }
  }
}
```

这里先取得清理开始时的任务集合，再逐个调用 stop。即便清理期间登记了新项，它也不会意外混入本轮。这个示例显式要求使用 every。若希望原有应用仍调用 setInterval，就得把包装安在它真正取得方法的地方，而且要赶在它保存方法之前。

## 清理方式取决于资源

| 资源 | 应留下什么 | 谁负责核对 |
| --- | --- | --- |
| 受管周期任务 | 任务 ID | 内置挂载补丁处理经过它的登记 |
| 受管窗口监听 | 目标、原始及实际回调、捕获选项 | 窗口补丁与业务解除操作 |
| 观察器 | 实例及 disconnect | 应用 |
| 网络请求 | 创建时传入的 signal 和对应控制器 | 应用仍需检查返回结果是否有效 |
| 动画循环、Worker、WebSocket | 帧 ID、实例、连接句柄 | 应用按资源语义取消、终止或断开 |
| 已排队的 Promise 回调 | 当前挂载身份 | 提交结果前判断是否仍属于这一次 |

## 为什么卸载时还要留下重建函数

有些动作随着界面结束就应该消失，例如自动翻页。另一些动作在入口只做过一次，重新挂载时可能还需要恢复，例如某些动态样式。清理时最清楚哪些状态仍然有价值，因此可以让清理函数返回下一次要执行的重建动作。

在 qiankun 中，普通卸载会停用沙箱，受管效果按类型清理和恢复。不能假设定时器都会自动重启，更不能据此推断浏览器里所有异步资源已经消失。

---

官方对照　[微应用生命周期与 props](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/concepts/lifecycle-and-props.md) · [用插件扩展沙箱](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/cookbook/sandbox-plugins.md)

[上一课 · 事件委托](12-event-listeners.md)　|　[下一课 · 异步上下文 →](14-async-context.md)
