# D6 弹窗跨出应用以后谁管理它

[七篇目录](../README.md)　/　D 篇　隔离方案及其实现原理　/　4 节

A 在滚动阅读区里点开批注框，框内又弹出一个删除确认。B 也同时打开了自己的菜单。用户把 A 整栏关掉，B 的菜单却一并消失，书架还意外恢复了滚动。这个问题至少有两部分。弹层实际放在哪里，谁有权让它退出。

<a id="d6-1"></a>

## D6.1 选择弹层根

先修　[D5.3 归属记录](05-document-views.md#d5-3)　·　[C13.3 弹层](../03-browser/13-vue-react.md#c13-3)

把页面画成一棵真实树。对每个备选位置，先明确谁负责插入、哪一层负责裁剪和销毁。

```text
body
 ├─ A 栏 frame
 │   ├─ root   阅读组件树和滚动内容
 │   └─ dock   A 专属弹层目标
 ├─ B 栏 frame
 └─ 宿主公共托盘
```

放在 root 内，祖先委托和主题变量容易保留，可能被滚动区裁掉。放在 dock 内，仍在 A 的主题范围里，又可避开 root 的滚动裁剪。若 frame 自身有裁剪或新的层叠上下文，dock 依然受其约束。宿主公共托盘能覆盖更多位置，但需要单独传递主题变量、层级和退出责任。普通 body 上随手追加一个元素并没有完成这种交接。

跨文档时先选架构。子应用在自己的文档里画，能沿用原生交互，视口有限。宿主根据经过校验的消息创建弹层，则要自己处理文档焦点、坐标转换、滚动同步和关闭通知。跨源接口传递数据与操作标识，不直接传 DOM 对象或任意回调。

下面用 C13 的 `render.js` 在空页面比较原根、本栏专属位置和真实 body。根本身和托盘在同一栏内，按钮点击前主动聚焦，退出后检查连接状态。

```js
import { render } from './render.js'
function trial(kind, mode) {
  const frame = document.createElement('section')
  frame.style.setProperty('--ink', 'teal')
  const root = document.createElement('div')
  const dock = document.createElement('aside')
  frame.append(root, dock)
  document.body.append(frame)
  const log = []
  const close = new AbortController()
  const target = { inside: root, dock, outside: document.body }[mode]
  for (const [node, id] of [[root, '根'], [frame, '栏'], [document.body, '页']]) {
    node.addEventListener('click', () => log.push(id), { signal: close.signal })
  }
  const dispose = render(kind, root, target, 7, log)
  const button = [...target.querySelectorAll('button')].find(b => b.textContent === '批注 7')
  button.focus()
  button.click()
  const focused = document.activeElement === button
  const ink = getComputedStyle(button).getPropertyValue('--ink')
  dispose()
  console.log(kind, mode, log.join('/'), focused, ink, button.isConnected)
  close.abort()
  frame.remove()
}
for (const kind of ['Vue', 'React']) {
  for (const mode of ['inside', 'dock', 'outside']) trial(kind, mode)
}
```

本机 Chrome 159、Vue 3.5.40、React DOM 19.2.7 的实际记录如下。body 之外没有设置 --ink。

| 目标 | Vue 点击记录 | React 点击记录 | 按钮继承的 --ink |
| --- | --- | --- | --- |
| inside | 按钮/根/栏/页 | 根/按钮/组件/栏/页 | teal |
| dock | 按钮/栏/页 | 按钮/组件/栏/页 | teal |
| outside | 按钮/页 | 页/按钮/组件 | 空 |

六组都能主动聚焦按钮，调用组件根的正常卸载后，按钮都不再连接。这个检查没有证明真实模态弹窗的 Tab 限制和退场焦点恢复已经完成。

<a id="d6-2"></a>

## D6.2 事件兼容

先修　[D6.1 选择弹层根](#d6-1)　·　[C9.2 登记与释放](../03-browser/09-events-and-focus.md#c9-2)

inside 的 React 日志先有“根”，是因为实验先在 root 装了原生冒泡监听，随后 React 才在这里接收委托事件。outside 用 body 作入口，先装的“页”就提前。Vue 原生按钮监听仍然先于宿主冒泡。dock 里两种框架都失去了“根”，因为按钮根本不在 root 下面。

宿主若还要将点击转成业务通知，不应同时自动向 A 派发一个伪造的原生 click。原生按钮处理和框架分发可能已经执行了一次。更清楚的协议是只报告“关闭编号 17 的批注弹层”，接收方按编号确认仍有效。

当 A、B 希望订阅同一输入却互不影响，可以为每个实例提供不同的转发函数。下面只处理函数回调，返回的释放函数持有真实包装器和 capture。

```js
function subscribe(target, type, listener, capture = false) {
  function wrapped(event) { listener.call(this, event) }
  target.addEventListener(type, wrapped, capture)
  return () => target.removeEventListener(type, wrapped, capture)
}
```

两次调用会得到两份独立登记。若需求是同一应用重复订阅只处理一次，就要在实例内按 target、type、原回调和 capture 缓存包装器。若需求是 Escape 每次只关闭全页最上层，最好由宿主统一监听一次，查当前栈顶。

<a id="d6-3"></a>

## D6.3 交互栈

先修　[D6.2 事件兼容](#d6-2)

为每个弹层保存 `{ owner, generation, id, root, trigger, modal, close }`。id 唯一，generation 区分同一应用名的前后两次挂载。再把下面这组动作按顺序走一遍。

| 动作 | 栈从底到顶 | 宿主的处理 |
| --- | --- | --- |
| A 打开批注 Dialog | A1 | 记下触发者，取得第一份滚动锁，聚焦 Dialog 内的标题或输入 |
| A1 再开确认框 | A1、A2 | 锁有两份。只允许顶部接管确认和 Escape |
| 按一次 Escape | A1 | 若内部控件没有先消费，关 A2，焦点还给 A1 内的删除按钮，保留锁 |
| 非模态 B 菜单也加入统一管理 | A1、B1 | 仅当产品允许该菜单位于当前模态范围内才应激活。否则排队或拒绝 |
| A 整栏退出 | B1 或空 | 按所有者从顶向下撤销 A 的记录。若 B1 依附 A 的模态内容，也要按依赖关系关闭 |

滚动锁保存的是被锁定文档原本的设置。第一次申请时保存，最后一份释放才恢复。不要用每个弹窗各自保存的“上一次 overflow”互相覆盖。焦点恢复也有条件，触发者必须仍连接、可聚焦且在允许的模态范围中。若顶部是另一份有效弹层，旧弹层不应把焦点抢回去。

做外部点击判断时，将触发元素、托盘中属于此弹层的根、嵌套子弹层分别与事件路径核对。单看 `frame.contains(target)` 会把 outside 的自家按钮错判为外部，也可能把同栏另一块内容误判为内部。

<a id="d6-4"></a>

## D6.4 失效与重建

先修　[D6.3 交互栈](#d6-3)　·　[C13.4 组件生命周期](../03-browser/13-vue-react.md#c13-4)

开始退场时记录当时的唯一项。动画完成时检查 `records.get(id) === item`，以及旧代仍然拥有对应 DOM。通过检查才移除这一个节点并释放自己的锁。若结束通知和强制关闭都执行，第二次应直接返回。动画被取消也要有释放路径。

缓存停用时可以选择关闭弹窗，或保存业务状态、解除全局交互后等待激活。恢复时重新定位新容器、锚点和焦点，不能把旧的 node 引用当成新一轮所有权。尤其不要让旧回调对公共托盘执行 replaceChildren。

### 本章验收

用 Vue 与 React 在原容器、独立浮层容器、真实 body 三处打开弹窗，验证点击、焦点与销毁。

六次结果中，inside 有根委托，dock 保留栏级委托和变量，outside 只保留文档路径与相应框架关系。所有目标都能通过正常的组件卸载退出。再让 A1 退场未结束就挂载新的 A3，旧完成通知不得删 A3、解它的锁或抢它的焦点。

---

[← D5 DOM 沙盒应在查询、创建还是插入时决定归属](05-document-views.md)　·　[七篇目录](../README.md)　·　[D7 怎样限制 CSS 的影响范围 →](07-css-boundaries.md)
