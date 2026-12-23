# 10　为什么弹层跑到了书架外面

[课程目录](README.md)　/　第四篇 · 实现原理

两栏都加载了相同的菜单库。它创建一个 div，最后调用 `document.body.appendChild(menu)`。希望这句原文在左栏把菜单放进左栏，在右栏就放进右栏。可以从哪个动作下手？

## 沿着表达式找到真正的插入点

先看最晚的一步。appendChild 收到的是接收者和节点。只要接收者已经是 A 的容器，浏览器就会把元素放进 A。没有必要把每个普通 div 都替换成自制对象。

于是可以在更早的读取动作上做两次选择。

```text
A 里的 document  → A 的文档视图 → 读取 body → A 当前的容器
                                → 读取 head → 容器内的资源节点
B 里的 document  → B 的文档视图 → 读取 body → B 当前的容器
```

这就解释了一个常见疑问。HTML 里没有第二个真实 body，应用却可以读到不同的 document.body。页面元素的标签和 JS 属性返回的对象由不同的机制决定。

## head 要在加载阶段先准备

应用经常在 head 里追加样式与分块。框架处理 HTML 时，先把入口的 head 换成容器内的 `qiankun-head`。文档视图随后把这个节点交给应用。

如果网络第一段只送到 `<he`，转换器要先保留这个可能组成标签的尾巴，等下一段再拼。当前转换按照字面量处理，不能指望它识别所有带属性的写法，也不会自动补出缺失的 head。官方所述 body 则没有对应的标签替换。

## 只换 document 还漏掉什么

假设 A 创建一个空 style，后来传给 B，B 把它加入自己的 head，接着某个异步回调才填上规则。谁应该处理这张样式表？

只记创建者会把规则归给 A。只看执行回调时谁在运行，又没有可靠依据。对受管样式，更有用的信息是它最终从哪个插入点进入界面。框架可以用弱映射把插入点和资源节点关联到应用配置，等规则真正写进来再查。

还要分清动作。对普通菜单，选对父元素通常就够了。对脚本，还得在它第一次执行前选择执行环境。对样式，还要转换规则。只替换元素的 appendChild 并不会让浏览器内部的所有插入算法都自动调用这个 JS 方法。

## 为什么同一段代码第一次正常，第二次失败

```js
const doc = document
const head = document.head
// 重新挂载后，再分别观察 doc.head 和 head
```

保存文档视图，稍后再次读取 head，有机会找到新容器。保存 head 元素本身，则始终是那一个节点。先查 `head.isConnected` 和 `head === doc.head`。如果旧节点已经离开页面，继续往上面加样式不会改变新页面。

同样，普通全局选择器可能返回另一个实例的第一个匹配结果。诊断时直接看菜单的 parentElement 和容器的 contains 结果，比看创建它的函数属于哪个组件更可靠。

---

官方对照　[HTML Entry 流式加载原理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/internals/streaming-html-entry.md) · [JavaScript 沙箱实现](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/internals/js-sandbox.md)

[上一课 · 静态导入、动态导入与循环](09-module-graph.md)　|　[下一课 · 样式隔离 →](11-css-lifecycle.md)
