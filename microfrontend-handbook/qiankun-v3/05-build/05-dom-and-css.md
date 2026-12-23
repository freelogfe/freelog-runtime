# E5 让真实页面能同时承载两份应用

[七篇目录](../README.md)　/　E 篇　从零组装微前端内核　/　4 节

两栏的 JS 已经各有页码。若两份应用仍执行真实 document.querySelector，可能一直更新同一个按钮。这一章在执行程序之前再做一件事，分配本次挂载能使用的界面位置。

对照 [surface.mjs](lab/surface.mjs) 读。先不打开组件库，从最容易推倒的“全局查询”开始。

<a id="e5-1"></a>

## E5.1 容器视图

先修　[E4.1 普通脚本](04-script-runners.md#e4-1)　·　[D5.4 动态资源](../04-techniques/05-document-views.md#d5-4)

查看实验页元素面板。两栏内都使用 `[data-action=page]`，容器外还有一个宿主的 .reader-value。用控制台分别执行下面两种查询。

```js
const rootB = document.querySelector('#B .content section')
const globalRead = () => document.querySelector('[data-action=page]')
const localRead = () => rootB.querySelector('[data-action=page]')
console.log(globalRead().textContent, localRead().textContent) // 第 7 页、第 42 页
```

两种查询使用同一条选择器。差异是从哪棵子树开始找。给每次挂载分配一个 section，在里面克隆模板，再把限定过的查询方法放进该实例的文档视图。

```js
// 示意图中的 box 是这一栏的 section
const view = {
  head: box.firstElementChild,
  body: box.querySelector('main'),
  querySelector: selector => box.querySelector(selector),
  createElement: tag => document.createElement(tag)
}
```

真实 head 仍在页面中。这里叫 head 的节点只是本次样式存放位置，代码主动把 style 放进去。querySelector 查不到宿主节点不代表应用没有别的路径。试着从 localRead() 取 ownerDocument，再调用全局查询，马上能回到 A。这个视图没有实现集合、事件及所有 Document 方法，它只覆盖样例的需求。

再做一个迁移实验。把某个自己创建的测试标签从 A 移到 B，退出 A。移出的标签不会随旧 section 删除。若允许这种操作，就要像 D5 那样保存归属，并约定移交。实验采取更窄的合同，只允许格内写入，以及显式传入的浮层根。

<a id="e5-2"></a>

## E5.2 事件和弹层

先修　[E5.1 容器视图](#e5-1)　·　[D6.3 交互栈](../04-techniques/06-events-and-overlays.md#d6-3)

弹窗需要脱离有 overflow 的阅读区。我们在 body 下为每次挂载增加一个独立的 overlay。它的创建、登记和删除由宿主完成，框架组件得到的只是目标位置。

```text
body
├─ 页面布局 ── section#rA ── main ── .widgets（组件根）
│           └ section#rB ── main ── .widgets
├─ div#rA-layer  ← A 的对话框、抽屉和选项
└─ div#rB-layer  ← B 的对话框、抽屉和选项
```

这里用 rA、rB 缩写真实标识。对照 [widgets.mjs](lab/widgets.mjs)，Element Plus 通过 appendTo，Ant Design 的选择框通过 getPopupContainer，弹窗通过 getContainer。它们把组件库本来的交互保留下来。应用开发者采用这些挂载点属于明确配合，不能由此推出所有库都会自动选择正确根。

自己的按钮监听如何恢复？在 [app.mjs](lab/app.mjs) 中，同一个闭包同时捕获 node、事件名、原函数，登记时马上保存对应 remove。若增加 capture 或包装器，清理时也要用同一个包装器与 capture。先让组件卸载，等它解除原生监听、焦点和滚动锁，再删浮层根。先删根可能使组件的退出流程面对已经断开的节点。

在控制台用 overlay.contains(document.activeElement) 检查焦点。点击“关闭”并观察回到哪里。动画开始、焦点转入、动画结束分属不同时刻，命中菜单的节点刚出现不等于键盘已经可用。

<a id="e5-3"></a>

## E5.3 静态样式

先修　[E5.2 事件和弹层](#e5-2)　·　[D7.4 名称和布局](../04-techniques/07-css-boundaries.md#d7-4)

如果 style 放进 section 就能限制规则，B4 的实验不会变色。现在为一次挂载生成唯一的 key，把内容和浮层两个根都写进同一个范围。

```css
@scope (#rA, #rA-layer) {
  .reader-value { color: rgb(0, 100, 92) }
}
```

用组件名 reader 替换两个唯一标识会怎样？同名双开时，范围的根可能同时匹配两栏。要让实验有区分度，可以先只给 A 填入这条规则，再为 B 写另一种颜色，交换插入顺序。两个应用颜色相同的正常截图不能证明这一点。

实验把静态外链 reader.css 和内联规则都交给 style(css)，每次创建新的 style 文本。对简单、无嵌套导入和 URL 的可信规则可用。此处没有试图把任意 CSS 字符串变成安全输入。宿主规则仍可能向内命中，继承、关键帧与组件库额外写入的全局样式也不受这一段代码统一管理。浏览器缺少所需能力时实验会明确失败。

<a id="e5-4"></a>

## E5.4 动态与重挂

先修　[E5.3 静态样式](#e5-3)　·　[D8.4 卸载和重放](../04-techniques/08-style-pipeline.md#d8-4)

批注首次打开后才增加左边线。让 A 打开两次，B 不打开，观察每栏样式数量。首次挂载各有两份静态 style。A 新增一份，重复打开时 annotated 防止重复写入。关闭 A 会整体移除包含样式的 section。重新打开从两份静态输入开始，没有重放旧批注。这里选择按业务状态重新生成，适合每次都创建新实例的合同。

再往前一步，允许应用真正缓存并恢复。若只记住 style.textContent，会遗漏 insertRule 添加的规则。可在接管 CSSOM 写入时把对应规则与位置保存下来，重挂时先恢复根，再按原序创建样式。只有仍被其他实例使用的共享表才保留。如果旧异步任务在新根出现后才调用 style，函数入口的 ctx.valid() 先拒绝旧调用。

### 本章验收

加入一个不修改业务数据的动态脚本测试。在控制台创建 script，写入 `console.log(document === window.document)`，插到左栏的样式存放点。浏览器会按页面真实的脚本规则执行它，元素的位置没有把脚本送回 E4 的执行器。在允许内联脚本的测试页内会看到 true。再读取 document.body 的身份确认它属于宿主页。由此把“动态脚本接管”标为教学模型未覆盖，去 F6 和 G9 查看 qiankun 实际使用的插入点。

---

[← E4 给同一内核接入两种 JS 执行器](04-script-runners.md)　·　[七篇目录](../README.md)　·　[E6 把路由、通信和资源释放接起来 →](06-ownership-and-navigation.md)
