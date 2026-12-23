# 10 把脚本留在 iframe，为什么按钮却能长在宿主页上

[MicroApp 目录](README.md) · [上一课 · 从零推导 with](09-with-bindings.md) · [下一课 · 回到完整源码](01-sandbox.md) · [三条实现路线对照](../framework-comparison/12-sandbox-principles.md)

宿主有一个进度值 90，阅读器 A 要读第 7 章，播放器 B 在第 42 秒。三个开发者都喜欢把进度放在 `window.progress55`。上一课用 with 和代理安排名字的查找。现在换一个起点。

**如果浏览器自己能给每个应用一份全局环境，我们还要自己拦截每个名字吗？**

先给 A、B 各装一个普通、看得见的 iframe。这一步能把三个进度分开。接着产品要求阅读器的菜单盖过下方播放器，与宿主共用页面滚动，不能被小窗口裁掉。试着把一个按钮拿出来。你会发现，JS 运行地点、节点显示地点、事件经过哪份文档，是三件能分别改变的事。

本课前五个实验只用原生浏览器。第 6 节开始检查本地 MicroApp 做出的选择。保留旧的数组、播客、监听和模块对照，和新实验分开读。

## 1. 两个应用各用一个 iframe，会得到几份进度

准备一个空 HTML 文件，把 **第 1 至 5 节的五段代码依次放进同一个模块脚本**，在普通同源开发页面打开。照顺序自动运行，不必手动点击。想看中间界面，可先只放前一两段。所有例子只使用固定的教学代码和数值，不接外部输入。

```html
<!doctype html>
<meta charset="utf-8">
<body>
  <script type="module">
    // 按顺序放入五段实验
  </script>
</body>
```

外面的模块方便使用顶层 await，内层新建的是普通经典脚本。子文档由本例固定的 srcdoc 生成，无 sandbox 属性。实验要求宿主能够访问子文档且允许这段内联代码。若子页面来自另一个站点，要先核对[同源访问规则](https://developer.mozilla.org/en-US/docs/Web/API/HTMLIFrameElement/contentWindow)，不能原样照搬。

```js
// 1. 为每个 iframe 装入同一份经典脚本，只换起始值
function openFrame(value) {
  return new Promise(resolve => {
    const frame = document.createElement('iframe')
    frame.width = '180'
    frame.height = '60'
    frame.onload = () => resolve(frame)
    frame.srcdoc = '<!doctype html><body></body>'
    document.body.append(frame)
  }).then(frame => {
    const d = frame.contentDocument
    const script = d.createElement('script')
    script.textContent = `
      window.progress55 = ${value}
      window.read55 = function () { return progress55 }
      const button = document.createElement('button')
      button.textContent = String(progress55)
      button.onclick = () => { button.textContent = String(++progress55) }
      document.body.append(button)
    `
    d.body.append(script)
    return frame
  })
}

window.progress55 = 90
const reader = await openFrame(7)
const player = await openFrame(42)
const R = reader.contentWindow
const M = player.contentWindow
console.log('初始', progress55, R.read55(), M.read55())
function readHost() { return progress55 }
console.log('改变 this', readHost.call(R), R.read55.call(window))
```

输出为 `初始 90 7 42` 和 `改变 this 90 7`。

### 怎么做到代码相同，读出的 progress55 却不同

读到 `window.progress55 = 7` 时，引擎先从当前环境取得 window，然后在那一侧存值。稍后执行 `read55`，函数没有名为 progress55 的参数或局部变量，向外查到创建它的窗口的全局环境。这里写的是普通新增窗口属性，浏览器可以通过全局环境的对象记录查到这个名字。

```text
宿主的模块      readHost ──→ 宿主全局环境     ──→ progress55 = 90
阅读器的脚本    read55   ──→ 阅读器全局环境   ──→ progress55 = 7
播放器的脚本    read55   ──→ 播放器全局环境   ──→ progress55 = 42
```

现在回看第二行日志。`readHost.call(R)` 换了函数执行时的 this，函数体根本没读 this，依然取得 90。`R.read55.call(window)` 在宿主页被调用，仍然读到 7。真正起作用的一步是把脚本交给了**子文档**去执行，业务函数在那里创建。

如果只是给插件创建一个空 iframe，把早就在宿主创建的 mount 赋给它，再调用 `R.mount()`，mount 里原来的裸名字会继续沿宿主环境查找。在阅读器里出现“已经开了 iframe，为什么 SDK 还在改宿主”时，第一步应查这段代码在哪里求值。

### 为什么不能停在这里

可见 iframe 有自己的文档和视口。把里面的菜单设成 `position: fixed` 或给它很大的 z-index，仍在那份子文档的布局和绘制范围里。它无法仅靠内部的层叠顺序越过 iframe 边框。若产品能接受独立窗口，保留这个结构最省事。若要求插件像页面普通组件一样参与宿主排版，继续往下做。

## 2. 多一套全局环境，会多出哪些对象

**Realm** 用来描述一套全局环境及其内建对象。平时只在一个页面写业务，容易把 Array 当成所有页面共享的唯一构造器。先预测两个窗口的数组互相做 instanceof 会怎样。

```js
// 2. 比较函数和对象的来源
const fromHost = []
const fromReader = new R.Array()
console.log('构造器', Array === R.Array, R.Array === M.Array)
console.log('原型', Object.getPrototypeOf(fromReader) === R.Array.prototype)
console.log('跨窗口', fromHost instanceof R.Array, fromReader instanceof Array)
console.log('数组检查', R.Array.isArray(fromHost), Array.isArray(fromReader))
const shared = { volume: 1 }
R.settings55 = M.settings55 = shared
R.settings55.volume = 3
console.log('共享引用', M.settings55.volume, shared.volume)
```

| 记录 | 原生结果 | 怎么推导 |
| --- | --- | --- |
| 构造器 | false、false | 三个窗口各自拥有 Array |
| 原型 | true | `fromReader` 从阅读器的 Array 创建，直接原型是 `R.Array.prototype` |
| 跨窗口 | false、false | 本例没有定制 `Symbol.hasInstance`，两个目标原型各自不在对方的原型链上 |
| 数组检查 | true、true | `Array.isArray` 检查数组这种对象自身的类别，不要求共享构造器 |
| 共享引用 | 3、3 | 两个全局属性名字相同，且恰好都指向宿主主动传入的同一个对象 |

可以把最后一次写展开为两步。第一步从 R 取出 settings55，第二步在取到的对象上写 volume。第一步发生在哪个窗口，无法改变第二步写的对象身份。把被共享的对象换成路由类的 prototype，影响就能扩散到所有由它创建的实例，见第 8 节的播客案例。

原生依据见 [Realm 记录](https://tc39.es/ecma262/#sec-code-realms)、[instanceof 的不同 Realm 示例](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/instanceof)与 [Array.isArray](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/isArray)。

## 3. 隐藏窗口，把一个已有按钮放进宿主

先记下自己的预测。假如按钮有一个监听，子文档和宿主文档又各有一个监听，把按钮移走之后，三者中谁会收到下一次点击？数字会从哪个页面的值开始加？

```js
// 3. 让阅读器执行窗口隐藏，把原来的按钮放到宿主
const rd = R.document
const button = rd.querySelector('button')
const slot = document.createElement('main')
document.body.append(slot)
const route = []
rd.addEventListener('click', () => route.push('阅读器文档'))
document.addEventListener('click', () => route.push('宿主文档'))
button.click()
reader.hidden = true
console.log('移动前', button.ownerDocument === rd, button.getClientRects().length)
slot.append(button)
button.click()
console.log('移动后', button.ownerDocument === document,
  button.getRootNode() === document, button.getClientRects().length > 0)
console.log('原来的监听', route.join(' → '), button.textContent)
console.log('数值', progress55, R.read55(), M.read55())
console.log('重新查询', rd.querySelector('button') === button,
  slot.querySelector('button') === button)
```

把两次点击的结果并排看。这里使用 `button.click()` 验证监听与冒泡，不测试真实指针命中。

| 问题 | 第一次点击 | 第二次点击 |
| --- | --- | --- |
| 按钮此时在哪里 | 阅读器 iframe 的 body | 宿主 main |
| 节点上的原监听还在吗 | 在，7 变为 8 | 在，8 变为 9 |
| click 冒泡时经过哪份 Document | 阅读器文档 | 宿主文档 |
| 这次进度写到哪里 | 阅读器 | 仍是阅读器 |
| 哪份文档能从树上找到按钮 | 阅读器 | 宿主 |

手算移动时的三步。

1. 把 reader 隐藏。此刻按钮仍在原文档，样本的布局矩形数变成 0。只把 iframe 设成隐藏，内部 UI 也会一起隐藏。
2. `slot.append(button)` 把**同一个 Node**加入宿主文档的树。浏览器的[插入](https://dom.spec.whatwg.org/#concept-node-pre-insert)与[采用节点](https://dom.spec.whatwg.org/#concept-node-adopt)流程会调整节点所在文档。普通按钮的 ownerDocument 和所在树的根都变为宿主 document。新位置可以参与布局。
3. 原按钮上的 onclick 仍在，函数的词法环境也没换。但新一次[事件派发](https://dom.spec.whatwg.org/#concept-event-dispatch)会从当下的节点位置构建传播路径。先前留在阅读器文档上的监听不在这条路径上。

```text
第二次点击
                 沿当前树向上冒泡
真实按钮 ───────────────────────────→ 宿主 main → 宿主 document
   │
   └── 该按钮已有的 onclick → 阅读器环境里的 progress55 从 8 变为 9
```

`重新查询 false true` 才是接下来最麻烦的问题。旧的按钮引用可用，重新执行 `rd.querySelector('button')` 却查不到它。应用还会继续创建节点、用 document 查菜单、在 document 上订阅按键。仅把页面搬一次，无法覆盖后续操作。

**再试一次**　另起一个空白页重复实验，但把 `slot.append(button)` 换成 `slot.append(button.cloneNode(true))`。原来的 button 引用仍指向隐藏的旧节点。请改为点击 `slot.querySelector('button')` 再判断。复制元素和移动同一对象的差别，在这个 onclick 属性持有的函数上就能看见。

## 4. 从一个小型文档接口，推导为什么要接管 DOM

阅读器原本只会写 `document.querySelector` 和 `document.body.append`。先设想能给这段代码传一个只够完成眼前工作的 document。创建留在阅读器一侧，查找和显示交给宿主预留的 slot。

```js
// 4. 把“查哪里、插哪里”作为依赖传给执行窗口
const view = {
  createElement: tag => rd.createElement(tag),
  querySelector: selector => slot.querySelector(selector),
  body: slot
}
R.view55 = view
const code = rd.createElement('script')
code.textContent = `
  ;(function (document) {
    const label = document.createElement('output')
    label.textContent = '章节 ' + document.querySelector('button').textContent
    document.body.append(label)
    window.sameView55 = document === window.document
  })(window.view55)
`
rd.body.append(code)
console.log('转接', slot.querySelector('output').textContent, R.sameView55)
console.log('执行与显示', code.ownerDocument === rd,
  slot.querySelector('output').ownerDocument === document)
```

结果为 `转接 章节 9 false` 和 `执行与显示 true true`。第二份脚本仍在阅读器文档里执行，新增的 output 已经显示在宿主。参数 document 是局部变量，函数里的 `window.document` 仍指向原来的阅读器文档。

这个模型有意保留几个缺口。逐个修复它们，才知道为什么真正的框架需要这么多补丁。

| 下一句业务代码 | 小模型从哪里断掉 | 需要增加的机制 |
| --- | --- | --- |
| `window.document.querySelector('button')` | 绕过了形参 | 让执行文档本身和它的原型方法知道当前应用 |
| `document.addEventListener('click', handler)` | 小接口没有监听方法，直接监听旧文档又收不到外侧点击 | 选择真实事件目标，保留解除登记需要的函数和选项 |
| `document.body.appendChild(script)` | 若把执行脚本与普通按钮都插到宿主，脚本求值环境可能改变 | 区分用来执行代码的节点与显示内容的节点 |
| `node.ownerDocument.createElement(...)` | 原生采用节点后读到宿主文档，后续创建可能失去应用归属 | 明确节点的公开文档视图与物理归属 |
| 两个插件都查询 `.menu` | 全局查询可能命中另一边 | 从各自容器查询，动态插入时仍能认出所属应用 |

这个普通对象只用于推导。本地 MicroApp 并没有把 `document` 塞进经典包装的参数列表，它选择了直接调整执行文档和相关原型。先别急着看补丁，还有一个需要解决的窗口寿命问题。

## 5. 同一个 contentWindow，还是上次执行的那套全局对象吗

播放器正在第 42 秒。现在给同一个 iframe 元素装入一份新的同源文档，然后把新进度设为 5。保留之前的读取函数做对照。

```js
// 5. 保留一个旧函数，再让播放器导航到另一份同源文档
const oldDoc = M.document
const oldArray = M.Array
const oldRead = M.read55
await new Promise(resolve => {
  player.onload = resolve
  player.srcdoc = '<!doctype html><body>新播放器</body>'
})
M.progress55 = 5
console.log('导航', M === player.contentWindow, M.document === oldDoc,
  M.Array === oldArray)
console.log('两份状态', M.progress55, oldRead())
player.remove()
console.log('移除后', player.contentWindow, oldRead())
```

本次输出如下。

```text
导航       true false false
两份状态   5 42
移除后     null 42
```

这里要分清三种持有关系。

- **iframe 元素**在父文档里。移除后，这个样本的 `player.contentWindow` 变成 null。
- **WindowProxy** 是浏览器对窗口提供的访问对象。第一次导航前保存的 M 在这次同源换文档后仍等于 `player.contentWindow`，但经它取得的 Document 和 Array 已经变了。规范见 [WindowProxy](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-windowproxy-exotic-object)。
- **旧函数引用**是早先从播放器里取出来的函数对象。它在原来环境中查询裸名字，实验中的 `oldRead()` 保留读到 42 的能力。这里刻意让宿主保留了引用，不能由此推断旧文档所有 API 仍可用，或生产页面实际有多少未回收内存。

这给实现提出两个条件。初始化时要等**目标文档**已经出现再装补丁，不能只凭窗口引用相等推断文档没换。销毁时还要处理所有已交出的订阅和调用权限，不能把删掉 iframe 当作对旧闭包的统一撤销。

---

## 6. 回到本地 MicroApp，按刚才的五个问题逐层核对

用三个字母标在纸上。H 是宿主窗口，F 是通过 iframe.contentWindow 拿到的执行窗口引用，P 是框架另行创建的 JS Proxy。F 已经具有浏览器提供的 WindowProxy 语义。P 又在上面加了一层应用规则。不要把这两个带 Proxy 的名字画成同一层。

```mermaid
flowchart LR
  subgraph H["宿主页面 H"]
    Slot["应用容器"] --> Body["micro-app-body"]
    Body --> Btn["阅读器按钮"]
    Raw["宿主 document"]
    Hidden["隐藏 iframe 元素"]
  end
  Hidden --> F["执行窗口 F<br/>浏览器 WindowProxy"]
  P["MicroApp 代理 P"] --> F
  F --> Doc["执行文档"]
  Doc --> Script["执行脚本"]
  Script -->|"创建并保留函数"| Click["onclick 闭包"]
  Btn -->|"点击调用"| Click
  Click -->|"更新原环境里的值"| F
  Btn -->|"事件路径经过"| Raw
  Doc -.->|"普通查询优先在应用容器找"| Slot
```

### 6.1 哪份文档可以安装补丁

1. [创建 iframe](../../packages/micro-app2/src/sandbox/iframe/index.ts#L128-L158) 时设置 `display: none`。src 默认来自宿主协议、主机和当前 pathname，也可以配置 iframeSrc。[构造器](../../packages/micro-app2/src/sandbox/iframe/index.ts#L89-L119) 另持有应用入口 url。**装执行窗口的文档地址和业务入口地址承担两种工作**。前者必须允许宿主操作执行文档，后者决定加载哪些业务内容。
2. [patchIframe](../../packages/micro-app2/src/sandbox/iframe/index.ts#L372-L401) 先记下旧 Document，在普通浏览器分支检查当前 Document 是否已经更换。这里恰好用到了实验 5 的差异。若错误配置了无法直接访问的文档，源码的异常分支会继续轮询。排查一直不就绪时，先确认宿主能否读到目标文档。
3. [createIframeTemplate](../../packages/micro-app2/src/sandbox/iframe/index.ts#L404-L414) 重建执行文档，在改写属性前保存真正的 microHead、microBody。随后安装路由、窗口、文档和元素补丁。后面应用读取 `document.body` 可能已经不再取得这个 microBody。
4. [start](../../packages/micro-app2/src/sandbox/iframe/index.ts#L161-L202) 还负责路由同步、历史监听、按条件补 base，以及在第一个活动沙盒启动时安装宿主侧补丁。能看见 F 里的代码跑起来还不足以说明宿主侧插入逻辑已经正常。

### 6.2 代码到底在哪儿创建函数

原生实验通过 script 元素让代码在子文档里求值。框架需要分别照顾函数编译和脚本元素两条路径。

- [getEffectWindow 与 code2Function](../../packages/micro-app2/src/source/scripts.ts#L70-L79) 在 iframe 模式选择执行窗口的 Function。使用哪边的 Function 构造器，关系到生成函数的全局环境。仅给宿主提前创建的普通函数换 this 做不到这一点。
- [isInlineMode](../../packages/micro-app2/src/source/scripts.ts#L53-L68) 包含多种走元素执行的情形，原生模块也在其中。初次执行没有替换节点时，[脚本插入点](../../packages/micro-app2/src/source/scripts.ts#L508-L531) 可以选用前面保存的 microBody。这里的 inline 模式不能直接理解为无 src 的内联标签。

把 [bindScope](../../packages/micro-app2/src/source/scripts.ts#L670-L686) 的 iframe 经典脚本分支写短一点，P 是执行窗口里当前沙盒的 proxyWindow。

```js
// 包装形状的示意，P 与 proxyLocation 来自框架。
// 这整份代码还要交给 F 的求值环境。
;(function (window, self, global, location) {
  window.progress55 = 7
  window.read55 = () => progress55
}).call(P, P, P, P, proxyLocation)
```

手算这两行。第一行 window 是参数 P。对本例普通新键，代理 set 把值写入 F。第二行中的箭头函数没有名为 progress55 的局部变量，调用时通过原来的全局环境读到 F 上的 7。直接用 `globalThis` 又会沿全局环境查找，因为包装没有这个参数。

| 实验语句 | iframe 外部经典脚本 | iframe 原生外部 ESM |
| --- | --- | --- |
| 代码交给谁 | [经典包装](../../packages/micro-app2/src/source/scripts.ts#L682)显式传 window、self、global、location，this 指定为 P | [外链模块分支](../../packages/micro-app2/src/source/scripts.ts#L621)设置真实 script.src，浏览器解析依赖 |
| `window` | 形参 P | 执行窗口的全局绑定 F |
| `globalThis` | 沿执行环境取到 F | F |
| `window === globalThis` | false | true |
| 顶层 this | 本次等于 P | undefined |
| 普通函数没有接收者时 | 是否严格还受包装方式影响 | 模块代码天然严格 |

[iframe/window.ts](../../packages/micro-app2/src/sandbox/iframe/window.ts#L154) 的 get 对 location、别名、自建属性及配置项分支处理。经典脚本写 `window.x` 时可触发 P 的 set，通常把值放进 F。原生模块里相同拼写可能直接落到 F。已经安装在 F 自身、原型或文档上的补丁仍然可以生效。

#### 为什么第二个脚本能读值，第一次调用的 this 却不同

重复[上一篇](09-with-bindings.md)的严格函数测试。`window.probe50()` 取 P 作接收者。`probe50()` 在 F 的全局环境找到了同一函数，普通全局标识符调用不会像 with 环境那样提供对象接收者。严格函数内部 this 为 undefined。`const f = window.probe50` 再调用 f，结果也为 undefined。

同样，把 `window.Date` 临时改为 Date 的本地子类，第一份脚本内的裸 Date 就已等于新值。iframe 经典包装没有把 Date 列为形参。上一课默认 with 模式的第一份脚本仍保留进入函数时的 Date。两者都能在第二份脚本看见新值。

### 6.3 让“创建”“插入”“重新查询”各走到正确位置

以下只推演一种常见路径。应用容器在宿主普通 DOM 中，应用执行 `document.createElement('button')` 后调用 `document.body.appendChild(button)`。不启用 Shadow DOM，不自定义根节点父级，也不改变默认归属逻辑。

1. **创建**。[执行文档 createElement](../../packages/micro-app2/src/sandbox/iframe/document.ts#L85-L100) 先创建节点，再调用 [updateElementInfo](../../packages/micro-app2/src/sandbox/adapter.ts#L133-L153)。条件满足时把应用名写到节点上。这个标记给后续插入流程使用，单独一个标记不会让节点自动显示。
2. **读取 body**。[执行文档的特殊元素属性](../../packages/micro-app2/src/sandbox/iframe/document.ts#L294-L305) 在读取时更新临时应用名，并返回宿主对应元素。因此本题接收 appendChild 调用的对象是宿主 body。
3. **决定插入点**。[宿主补丁](../../packages/micro-app2/src/source/patch.ts#L331-L357) 识别节点和应用，处理新节点，再交给 [getHijackParent](../../packages/micro-app2/src/source/patch.ts#L236-L260) 选物理位置。普通按钮进入应用的 micro-app-body。若转换后的节点是要在 iframe 内执行的 script，路径可以转到 microHead 或 microBody。两种 body 至此都有了用处。
4. **从别的节点插入**。若接收者本身来自执行文档，还可能先进入 [iframe 元素补丁](../../packages/micro-app2/src/sandbox/iframe/element.ts#L68-L95)。它识别需要保留的特殊节点和执行文档真实头、体，再把普通操作转入宿主原型路径。不能把这一步机械加到每次宿主 body 调用前。
5. **重新查找**。[执行文档 querySelector](../../packages/micro-app2/src/sandbox/iframe/document.ts#L117-L153) 对常规业务选择器先按应用名查当前容器，未命中才可能回查执行文档。`base` 和特殊元素等另有分支。这一步修补了原生实验 3 中移动按钮后旧文档查不到的问题。

### 6.4 为什么 ownerDocument 的读数和开发者工具里看到的位置不一致

[iframe 的节点属性补丁](../../packages/micro-app2/src/sandbox/iframe/element.ts#L159-L188) 对普通节点可返回执行文档作为 ownerDocument、getRootNode 的结果。[父节点描述符](../../packages/micro-app2/src/sandbox/adapter.ts#L210-L237) 还可以把 micro-app-body 的直接子节点展示成挂在宿主 body 下面。设计动机之一是让检查 `parentNode === document.body` 的组件仍按预期处理浮层。

这不改变浏览器绘制时所用的物理树。用三个不同的问题交叉验证。

- 应用重新调用 DOM API，得到的对象是谁？查应用看到的属性。
- 浏览器实际把节点插在哪里？用宿主侧原生 getter 和容器 contains 对照。
- 一次点击实际经过哪一份文档？看真实监听目标和传播路径。

### 6.5 在真实 renderApp 路径验证三个问题

本轮在 Chrome 159.0.8154.113 和 Edge 139.0.3405.102 跑了前五段原生实验，又各开一个独立页面加载本地 `packages/micro-app2/lib/index.esm.js`。两款均为 Chromium，观察项一致。使用同源空白 iframeSrc、普通容器、两个经典入口、UMD 钩子。没有运行完整阅读器或播放器项目。

宿主在启动框架前保存下列函数。代码中的 probe 由宿主在取得两个应用的按钮引用后调用。

```js
const ownerOf = Object.getOwnPropertyDescriptor(Node.prototype, 'ownerDocument').get
const parentOf = Object.getOwnPropertyDescriptor(Node.prototype, 'parentNode').get
const rootOf = Node.prototype.getRootNode

function probe(button, slot) {
  return [
    ownerOf.call(button) === document,
    rootOf.call(button) === document,
    parentOf.call(button).localName,
    slot.contains(button)
  ]
}
```

宿主先设 `window.progress55 = 90`，提前保存 main、aside 作为不同容器，顺序挂载 alpha、beta。两个应用分别写入 7、42。核心业务是创建一个带 onclick 的按钮，把它追加到 document.body，并把按钮、本次 document、窗口和 `() => progress55` 交给宿主探针。此处只保存用于测量的引用，运行时本身没有新增接口。

| 实测位置 | alpha、beta 各自的读数 |
| --- | --- |
| 应用读取 `window === globalThis` | false |
| 应用 document 等于宿主 document | false |
| 应用 document.body 等于宿主 body | true |
| 按钮 ownerDocument、getRootNode() 都等于执行文档 | true、true |
| 按钮 parentNode 等于宿主 body | true |
| 宿主 probe 的四项 | true、true、`micro-app-body`、true |

只点击一次 alpha，三个值从 `90 / 7 / 42` 变为 `90 / 8 / 42`，宿主文档的 click 监听收到一次。随后对 alpha 执行 `unmountApp('alpha', { destroy: true })`。本次检查时按钮已经断开，执行 iframe 已从宿主移除。刻意保存的 alpha 读取函数仍返回 8，beta 读取函数仍返回 42。不要将它和上文原生实验的 9 混淆，原生实验点击了两次。

这正是应用可见的文档、实际布局的文档、函数保留的环境可以不同的证据。其他节点类型、其他浏览器内核、Shadow DOM 和自定义父节点需要分别验证，详见[节点的公开父级和物理父级](11-dom-ownership.md)。

## 7. 加了框架，为什么跨窗口 instanceof 竟然通过了

原生实验 2 的两个方向都是 false。现在把同样的检查放进应用。结合[此前的浏览器记录](../framework-comparison/05-js-lab.md)和本轮 iframe 测试，结果如下。

| 检查 | 默认 with | iframe 经典 |
| --- | --- | --- |
| 子应用 Array 等于宿主 Array | true | false |
| 子应用判断宿主数组 `instanceof Array` | true | true |
| 宿主判断子应用数组 `instanceof Array` | true | false |
| 子应用调用 `Array.isArray(宿主数组)` | true | true |

第二行是框架刻意做的兼容。[iframe 窗口补丁](../../packages/micro-app2/src/sandbox/iframe/window.ts#L94) 对符合条件的执行窗口构造器定义 `Symbol.hasInstance`，先尝试宿主同名构造器，再通过[本地原型链检查](../../packages/micro-app2/src/libs/utils.ts#L736)。宿主的 Array 没有得到对称补丁，反向检查可以失败。语言规则见 [instanceof、Symbol.hasInstance 与不同 Realm](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/instanceof)。

数据接口如果只要求数组，直接检查 Array.isArray。若 SDK 依赖某个类的品牌、静态字段或私有状态，则需要确认是哪个构造器创建对象。仅让 instanceof 通过不会把对象转换成另一个 Realm 创建的实例。

## 8. 真实片段实验　为什么 A 调到了 B 的 store

[播客主题的路由代码](https://github.com/freelogfe/freelog-sample-themes/blob/fd4fe48a303d93e1d940f63add5f6936a78c4b3c/【6】podcast-theme/src/main.js#L23-L41)给 VueRouter.prototype 写入 push 和 myPush。myPush 是箭头函数，内部引用模块里的 router、store。创建两个窗口只能确保各自拥有一套内置对象，应用拿到哪个 VueRouter 仍由依赖交付方式决定。

```mermaid
flowchart LR
  A["A 的 router"] --> P["共用 VueRouter.prototype"]
  B["B 的 router"] --> P
  P --> M["后一次写入的 myPush"]
  M --> S["B 的 router 与 store"]
```

实验按固定提交提取这段原型修改代码，用最小 Router 和带 commit 记录的 store 代替完整框架。按 A 启动 → A 调一次 → B 启动 → A 再调 → B 退出 → A 第三次调用的顺序执行。三个地址都不同。

| 唯一改变的条件 | 第一次提交 | 第二次提交 | B 退出后第三次提交 |
| --- | --- | --- | --- |
| 两个实例各自创建 Router 类 | A | A | A |
| 宿主向两边交出同一个 Router 类 | A | B | B |

with 和 iframe 都得到上表。B 在共享原型上留下指向其词法环境的函数，A 再次从原型取方法时就会进入 B。B 的卸载样本没有恢复原型，A 仍持有访问这份原型的路径。**这是条件复现。** 没有证明线上播客打包时实际共享 VueRouter。诊断真实故障应先比较两个构造器与原型是否严格相等，再确认方法在第几次挂载被替换。

治理上可以把带实例状态的操作放在路由实例或独立适配对象内。共享依赖尽可能只共享无实例状态的部分。即使业务在退出时写回旧方法，也要处理 A、B 按不同次序退出，否则可能覆盖尚在使用者的版本。

## 9. 监听为何有时删不掉，有时又回来

原生实验 3 告诉我们，新位置的 click 经过宿主文档。若第三方库在阅读器的 document 上注册全局点击，框架需要把监听接到宿主文档才有机会收到它。[执行文档事件补丁](../../packages/micro-app2/src/sandbox/iframe/document.ts#L317-L348)区分文档专属类型和普通类型。对本例 click，真实登记发生在宿主文档，传入的普通函数还会绑定原接收者。函数内部的 this 与真实监听目标因此可以不同。节点本身已有的 onclick 不需要做这次转接。

把问题换到窗口级事件还要问一句，浏览器和框架保存的是不是同一份记录？以下复用[真实窗口派发实验](../framework-comparison/05-js-lab.md)。

以三个不同的普通自定义事件为例，只在入口第一次 mount 登记。每个事件用一个全新的函数。第一次派发后，再派发一次，然后普通卸载、复挂、从活动状态完整销毁。每个阶段均由宿主向真实窗口派发相同的三种事件。

| 普通注册 / capture 注册 / once 注册 | 首次派发 | 第二次 | 普通卸载后 | 复挂后 | 完整销毁后 |
| --- | --- | --- | --- | --- | --- |
| with，依赖框架清理 | 三者 | 普通、capture | capture | 三者 | capture |
| iframe，依赖框架清理 | 三者 | 普通、capture | capture | 三者 | 无 |
| 两条路径，业务用原函数和匹配选项显式移除 | 三者 | 普通、capture | 无 | 无 | 无 |

最后一行刻意不在复挂时重新登记，用来验证旧记录已经消失。正常业务仍可每次 mount 注册、每次 unmount 释放。

1. **目标选在哪里。** [with 的 getEventTarget](../../packages/micro-app2/src/sandbox/with/window.ts#L233) 与 [iframe 的 getEventTarget](../../packages/micro-app2/src/sandbox/iframe/window.ts#L224) 把本次普通事件交给宿主窗口。popstate、hashchange 等在[专属列表](../../packages/micro-app2/src/constants.ts#L104)中，with 有容器时可走应用根，iframe 走执行窗口。不能用普通自定义事件的数字断言播客的 popstate 一定泄漏。
2. **谁知道它已经触发。** [with 登记](../../packages/micro-app2/src/sandbox/with/window.ts#L249)和 [iframe 登记](../../packages/micro-app2/src/sandbox/iframe/window.ts#L233)用 type 对应的 Set 保存函数，选项保存在函数属性上。原生 once 触发后浏览器会移除监听，框架集合仍可能留着它。
3. **为什么 capture 留着。** [with release](../../packages/micro-app2/src/sandbox/with/window.ts#L347) 和 [iframe release](../../packages/micro-app2/src/sandbox/iframe/window.ts#L302) 的批量移除没有带上原 capture。按 [DOM 监听移除规则](https://dom.spec.whatwg.org/#dom-eventtarget-removeeventlistener)，事件类型、回调身份和 capture 必须匹配。只传前两项默认按 false 移除。
4. **为什么 once 又执行。** 两套 UMD 记录与恢复逻辑会把仍在快照中的函数重新注册，产生一次新的原生 once。iframe 完整销毁组观察不到 capture 再次响应，这一结果不能证明所有外部闭包已经释放。

可考虑的引擎改法是按目标、类型、回调和 capture 记录独立条目，跟踪 once 消费和 signal 取消，只恢复仍有效的登记。必须补测同一函数同时用于多个类型、相反 capture、重复挂卸以及回调内部主动注销。这里仅给出设计与验收条件。

## 10. 窗口、模块、闭包和订阅分别能活多久

[isTypeModule](../../packages/micro-app2/src/source/scripts.ts#L43) 结合标签类型、是否开沙盒和 iframe 选项决定后续路径。进入原生外部模块后，浏览器负责该执行文档里的模块记录与依赖求值。实验用两条静态依赖和动态 import 指向同一份 store，首次从 0 开始，UMD 复挂从 1 开始，完整销毁再建后回到 0。循环 import 只要把读取推迟到初始化后就能返回 ABA，提前读取未初始化绑定则抛 ReferenceError。

所以“使用 iframe”仍要继续问三件事。当前是否真走原生模块，执行窗口有没有被复用，依赖对象又是谁交出的。三者分别决定加载、状态延续和引用共享。


把它和 [stop](../../packages/micro-app2/src/sandbox/iframe/index.ts#L208-L246) 对起来。UMD 普通卸载可以保留窗口以便复挂。非 UMD 或明确 destroy 的活动沙盒执行删除流程，框架[把 iframe 元素移除推迟到后续微任务](../../packages/micro-app2/src/sandbox/iframe/index.ts#L146-L158)。这一点能给部分清理逻辑留出机会，无法保证任意时长的异步工作都已经结束。KeepAlive 隐藏另有路径，不等价于这两类卸载。

**最后做四道自测。**

1. 只有浏览器返回的窗口引用相等，可以证明当前执行文档仍是最初那一份吗？不能。实验 5 已经更换了文档和内建对象。
2. 一个按钮出现在正确的宿主位置，可以证明其事件回调也改在宿主求值吗？不能。实验 3 把这两件事拆开了。
3. `instanceof` 通过，两个应用就共用构造器吗？不能。先比较构造器身份，再检查是否改写了 `Symbol.hasInstance`。
4. 原生 ESM 有独立模块状态，两个应用就绝不会相互影响吗？仍要查宿主主动交出的共享对象、真实 DOM、事件和退出后的旧引用。

判断执行窗口解决了什么，有一个简单的办法。先画出**函数创建位置**，再标出**它拿到的对象来自哪里**，最后圈出**谁还持有能修改这些对象的引用**。前两步能解释为什么同一个按钮同时属于两份观察视角。最后一步才决定关闭插件时还要收回什么。

[继续 01 · 把两套沙盒装回完整加载流程](01-sandbox.md) · [MicroApp 与 qiankun 3 详细对比](../framework-comparison/12-sandbox-principles.md) · [真实主题片段](../framework-comparison/04-js-semantics.md) · [DOM 与弹窗](11-dom-ownership.md) · [资源所有权](16-resource-ownership.md)
