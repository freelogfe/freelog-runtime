# 05 代理了 window，为什么两个插件还会抢同一个菜单

[专题目录](README.md) · [上一节 · ESM](04-esm.md) · [下一节 · 导航与退出](06-lifecycle.md) · [继续跟源码 · 动态节点](10-dom-ownership.md)与[样式回收](11-css-lifecycle.md)

小说主题 A 和分享插件 B 都用了同一个菜单组件。把它们各自放进一个 JS 沙盒，两个组件的 `window.menuOpen` 互不影响。可是 B 打开菜单时选中了 A 的节点，B 的样式改变了 A 的菜单，A 退出后屏幕上还有一层东西。

先别找 qiankun 的补丁。想象你只有浏览器提供的 API，要让下面四行第三方代码在同一页里跑两次。

```js
const panel = document.createElement('div')
panel.className = 'menu'
document.body.appendChild(panel)
document.querySelector('.menu').textContent = '分享'
```

**你要接管哪一行？** 第三行决定菜单放在哪里，第四行决定改哪个菜单。即使两行都接管，浏览器在匹配 CSS 时也不会调用你写的 `document.querySelector`。样式还需要单独的办法。

这节课先用原生浏览器搭一个能复现问题的模型。每次只改一个条件，再回到 qiankun 3.1.0，检查它把边界画在哪里。

> **怎样跟做**　在新的 `about:blank` 页面打开开发者工具。只按顺序执行标了“实验”的代码块，使用同一页，重来时刷新。用支持 CSS `@scope` 的浏览器，页面视口至少 400 × 300，保持页面不滚动。本文在 Chrome 159、Edge 139 各用一个空白 HTML 文档依次执行过七组练习。练习没有加载任何微前端框架。文中标有“框架实测”的结果来自另行运行的 qiankun 样本。

## 1. 把全局变量分开，文档会自动分开吗

### 实验 1　两个对象各有自己的属性，却拿到同一份文档

```js
// 实验 1
const D = document
const wa = Object.create({ document: D })
const wb = Object.create({ document: D })
wa.menuOpen = true
wb.menuOpen = false
console.log(wa.menuOpen, wb.menuOpen, wa.document === wb.document)

D.body.insertAdjacentHTML('beforeend', `
  <section id="rootA"><div class="head"></div></section>
  <section id="rootB"><div class="head"></div></section>
  <div class="menu" id="hostMenu">宿主</div>
`)
const rootA = D.querySelector('#rootA')
const rootB = D.querySelector('#rootB')
const hostMenu = D.querySelector('#hostMenu')
```

输出 `true false true`。这两个普通对象省去了标识符解析、内建方法绑定等细节，只保留[JS 代理课](07-compartment-membrane.md)最关键的一个性质。两个对象上的属性可以彼此独立，属性值却可以指向同一个可变对象。

把 `wa.document.body.appendChild(panel)` 拆成三次取值和一次调用。

1. 从 wa 取得 document，得到 D。
2. 从 D 取得 body，得到宿主页面上那一个真实元素。
3. 从这个元素取得 appendChild。
4. 浏览器用该元素作接收者，把 panel 作为它的孩子插进去。

处理 wa 的代理只能看到第一步。即使把 `wa` 换成完美的全局变量代理，只要它在第一步交出了 D，接下来的调用就可以全部发生在原生对象上。浏览器的[插入算法](https://dom.spec.whatwg.org/#concept-node-insert)接收节点、父级和位置，参数里没有“这是插件 A”。

**第一条设计决定**　想让第三方代码继续写 `document.body`，至少得让 A、B 读到各自的文档视图。新建两个容器还不够，脚本必须能够通过原有表达式找到正确的容器。

## 2. 给两个插件各发一份文档视图

### 实验 2　让同一段菜单代码落到不同的地方

```js
// 实验 2
function view(root) {
  return {
    get body() { return root },
    get head() { return root.querySelector('.head') },
    createElement(tag) { return D.createElement(tag) },
    querySelector(selector) {
      if (selector === 'body') return this.body
      if (selector === 'head') return this.head
      return D.querySelector(selector)
    }
  }
}
const DA = view(rootA)
const DB = view(rootB)

function openMenu(document, label) {
  const panel = document.createElement('div')
  panel.className = 'menu'
  panel.textContent = label
  document.body.appendChild(panel)
  return panel
}

const menuA = openMenu(DA, 'A')
const menuB = openMenu(DB, 'B')
console.log(menuA.ownerDocument === menuB.ownerDocument)
console.log(menuA.parentNode === rootA, menuB.parentNode === rootB)
console.log(DB.querySelector('.menu').textContent)
console.log(DB.body.querySelector('.menu').textContent)
```

依次得到 `true`、`true true`、`A`、`B`。第三个结果最值得停下来。B 明明成功把节点放进了自己的容器，为什么读回来却是 A？

```text
真实 Document D
└─ body
   ├─ section#rootA      ← DA.body
   │  ├─ div.head        ← DA.head
   │  └─ div.menu "A"    ← 从 D 查 .menu 时第一个匹配
   ├─ section#rootB      ← DB.body
   │  ├─ div.head        ← DB.head
   │  └─ div.menu "B"    ← 从 rootB 查 .menu 时第一个匹配
   └─ div.menu "宿主"
```

从 D 查询和从 rootB 查询，返回候选节点的范围不同。模型只把精确的 `'body'`、`'head'` 特判为局部入口。`DB.querySelector('.menu')` 走到了最后一行，调用真实文档的查询方法。按[DOM 查询算法](https://dom.spec.whatwg.org/#dom-parentnode-queryselector)，D 中第一个匹配者就是 A。换成 `DB.querySelector('body .menu')` 也一样，参数已经不等于 `'body'`。

现在预测 `DB.body.removeChild(DB.querySelector('.menu'))` 会发生什么。左边是 B 的容器，参数却是 A 的菜单。原生 [removeChild](https://dom.spec.whatwg.org/#concept-node-pre-remove) 会检查直接父子关系，抛出 `NotFoundError`。如果为了消除报错改用 `DB.querySelector('.menu').remove()`，它真会把 A 删掉。

**框架实测**　[小说主题和分享插件的 Toast](10-dom-ownership.md)正是在清旧节点时触发了这一类错误。可行的修正是让查找、插入和删除使用同一业务根，或为每次挂载直接保留节点引用。

### qiankun 怎样把文档视图接进真实代码

练习里的 `openMenu(document, label)` 用参数明确传入 DA 和 DB。实际组件不会主动收这个参数。前面讲过的[经典脚本求值环境](03-sandbox.md)和 [ESM 的名字绑定](04-esm.md)解决的是脚本里的 `document` 能否解析到框架提供的值。**只有拿到这个值，下面的 DOM 策略才有机会生效。**

在本地版本中，[createDocumentView](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L172-L336) 用可撤销代理呈现视图。普通 `main` 容器搭配完整入口 head 时，`document.body` 指向容器，`document.head` 指向容器内的 `qiankun-head`。`querySelector` 的两个精确分支与实验一致。普通选择器、`getElementById` 和 `querySelectorAll` 没有统一改成容器内搜索。`createElement` 等需要真实 Document 接收者的方法，调用时会把接收者校正回来。

为什么不把一切查询都强制改成 `root.querySelector`？这会改变调用契约。例如容器本身可能正是 SDK 想找的挂载点，普通的元素查询只把其后代作为返回候选。还有组件需要查宿主明确提供的目标。设计运行时时需要定义哪些查询属于应用，哪些宿主节点要作为明确能力交给应用。把所有查询机械地改写，会在别的场景制造白屏。

### 三个不同的“归属”

- **浏览器文档**　`menuA.ownerDocument` 与 `menuB.ownerDocument` 都是 D。它表达[节点所属文档](https://developer.mozilla.org/en-US/docs/Web/API/Node/ownerDocument)，不记录插件名。
- **物理父级**　`menuA.parentNode` 是 rootA。移动节点时这个值会变，原先保存的 JS 引用仍然指向同一个对象。
- **运行时责任**　这份资源应由谁转换、记录、清理或恢复，需要框架另外决定。普通 div 与动态样式可以采用不同策略。

## 3. 样式放在私有的 head，能否只命中私有的菜单

### 实验 3　把两个 style 放进两个容器

```js
// 实验 3
const styleA = DA.createElement('style')
const styleB = DA.createElement('style')
const cssA = '.menu { padding-top: 12px; padding-left: 17px }'
const cssB = '.menu { padding-top: 24px; padding-right: 21px }'
styleA.textContent = cssA
styleB.textContent = cssB
DA.head.appendChild(styleA)
DB.head.appendChild(styleB)

function measure() {
  return [hostMenu, menuA, menuB].map(node => {
    const s = getComputedStyle(node)
    return [s.paddingTop, s.paddingLeft, s.paddingRight].join('/')
  })
}
console.log(measure())
```

按宿主、A、B 顺序读取，每项依次为上、左、右内边距。三个元素都得到 **`24px/17px/21px`**。

先解释一个容易忽略的设计。A 和 B 都写上边距，用来观察冲突时谁获胜。只有 A 写左边距，只有 B 写右边距，用来证明另一条规则有没有参与。如果只看上边距，会以为 A 的规则根本没生效。

在同一普通文档树里，样式表位于哪个 div，并不会自动把这个 div 变成选择器的边界。浏览器解析两份样式表后，为每个匹配 `.menu` 的元素收集声明，再按层叠规则逐属性选出结果。这里两条规则来源、重要性、层和选择器权重相同，样式表 B 在树中靠后，所以上边距取 24px。把 A 的整个容器移动到 B 后面，还可能改变胜者。

**第二条设计决定**　节点放在哪儿由 DOM 插入决定，规则能命中谁由 CSS 匹配决定。要改变后一件事，可以换到独立文档、使用 Shadow DOM 的样式树边界，或留在同一棵普通树里改造规则。qiankun 3.1.0 的可选样式隔离走第三条路。

## 4. 先让 CSS 认出应用，再问它能否认出实例

### 实验 4　只改变作用域根，观察三种布局

```js
// 实验 4
function applyScope(root, style, name, css) {
  root.dataset.name = name
  style.textContent = `@scope ([data-name="${name}"]) { ${css} }`
}
applyScope(rootA, styleA, 'reader', cssA)
applyScope(rootB, styleB, 'reader', cssB)
console.log(measure())

applyScope(rootB, styleB, 'share', cssB)
console.log(measure())

rootA.appendChild(rootB)
console.log(measure())
rootA.after(rootB)
```

下面省略单位。每格仍按上、左、右读取。若浏览器不支持 `@scope`，请先检查 `styleA.sheet.cssRules` 是否包含对应规则，避免把整条规则被忽略误认为隔离成功。

| 仅改变的条件 | 宿主 | A 菜单 | B 菜单 |
| --- | --- | --- | --- |
| 两个兄弟都叫 reader | 0/0/0 | 24/17/21 | 24/17/21 |
| B 改名 share | 0/0/0 | 12/17/0 | 24/0/21 |
| B 移到 A 内部 | 0/0/0 | 12/17/0 | **24/17/21** |

第一行，浏览器分别拿两条 `[data-name="reader"]` 去找作用域根。两个元素都满足条件。作用域是由一个选择器描述的集合，同名时它包含两个根。这正解释了为什么 JS 全局对象有两份，样式仍会串。

第二行，两个根使用不同的名字且彼此并列。A 的规则找不到包含 B 菜单的 reader，反向同理。

第三行，B 的菜单同时位于 reader 和 share 下面。A 没有指定遇到子应用就停止，A 的 17px 又进来了。若想观察规则距离，把 cssA 和 cssB 中的上边距交换数值，再把两张表按反顺序放在同一个真实 head 内，保持两个作用域根嵌套。其余层叠条件相同时，离 B 菜单更近的 share 根会赢得上边距。详见 [@scope 的作用域下界、继承和接近度](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@scope)。

两种问题需要两种不同的改造。要隔开同名兄弟，可以给每个挂载分配实例标识。要隔开父子，需要再定义作用域下界，例如给两个容器分别设置 `data-instance="a1"`、`data-instance="b1"`，在自有生成器中尝试下面的 CSS。它只是设计练习，**本地 qiankun 没有自动生成这段下界**。

```css
@scope ([data-instance="a1"]) to ([data-instance="b1"]) {
  .menu { padding-left: 17px }
}
```

即便限制了选择器，继承的颜色和 CSS 变量仍可能穿过边界。反方向也要测。若宿主直接有 `.menu { border-left: 7px solid }`，没有任何代码给宿主的规则加范围，菜单当然还会得到 7px 边框。

### 回到框架，哪一步真正生成这些规则

在现有 qiankun 项目里，下行是应用配置示意，不属于上面的原生练习。

```js
loadMicroApp(spec, { sandbox: { styleIsolation: true } })
```

[这个选项默认关闭](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L249-L269)。开启 JS 沙盒不会同时给 CSS 加范围。打开样式隔离后，[容器准备与作用域生成](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/container.ts#L23-L25)用应用名生成 `[data-name="…"]`。[样式转换器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/style.ts#L134-L210)处理相对 URL、导入、动画名和 `@scope`。`@font-face`、`@namespace` 等有提到作用域外的分支。

**框架实测**　[同名与异名 ESM 双实例](../framework-comparison/03-browser-lab.md)中，两份动态规则各写 10px、20px 底边距。同名时两边都得到 20px，卸载第二份后第一份回到 10px。异名时各自保持 10px、20px。两组都有两份 JS 求值结果，入口模块请求只发生一次。[嵌套与选择器实验](../framework-comparison/07-dom-css-lab.md)中，子应用同时得到父应用 17px 左内边距和自己的 21px 右内边距。宿主 7px 边框也能进入应用。

## 5. 谁在正确的时间改写 CSS

刚才我们亲自写了 `applyScope`，但组件库只交给框架一段 `document.head.appendChild(style)`。要替组件自动加范围，应该拦截创建还是插入？

假设一个共享 SDK 在宿主执行 `D.createElement('style')`，还没有决定给哪个插件用。几毫秒后 B 请求菜单，SDK 把这个 style 交给 B 的 head。若只在创建时判断，看到的永远是宿主。若只在某个全局变量里记“最近运行过 A”，异步恢复时又可能误判。**插入时出现了一个可验证的事实，接收这份资源的元素就是 B 的 head。**

### 实验 5　自己实现最小的受管插入点

```js
// 实验 5
const owners = new WeakMap()
function install(head, name) {
  const insert = head.appendChild
  head.appendChild = function (node) {
    if (node.tagName === 'STYLE') {
      node.textContent = `@scope ([data-name="${name}"]) { ${node.textContent} }`
      owners.set(node, name)
    }
    return insert.call(this, node)
  }
  return () => { delete head.appendChild }
}
const release = install(DB.head, 'share')
const madeByHost = D.createElement('style')
madeByHost.textContent = '.menu { padding-bottom: 13px }'
DB.head.appendChild(madeByHost)
const bottom = () => [hostMenu, menuA, menuB].map(n => getComputedStyle(n).paddingBottom)
console.log(owners.get(madeByHost), bottom())

const another = D.createElement('style')
another.textContent = '.menu { padding-bottom: 31px }'
DB.head.append(another)
console.log(owners.has(another), bottom())
another.remove()
release()
```

第一次得到 `share` 和 `0px、0px、13px`，第二次得到 `false` 和 **`31px、31px、13px`**。这里有两条证据。

首先，第二次没有登记。为什么会跳过？`append` 和 `appendChild` 是两个独立的 Web API，浏览器内部可以复用同一套[原生插入步骤](https://dom.spec.whatwg.org/#dom-parentnode-append)，无需从 JavaScript 对象上重新读取 `appendChild`。安装一个方法补丁只能接管经过这个方法的调用。

其次，宿主和 A 都得到了 31px，B 却保留 13px。外面两项证明新的规则已经全局生效。B 身上两条规则同时匹配，来源、重要性、层与选择器权重都相同，带 `@scope` 的第一条在作用域接近度上胜出。看到 B 正确就停止验证，会漏掉另两个菜单已经被污染的事实。

练习只支持这个原本没有自有方法的 head、预先写好的 style 和一次插入。它没有恢复应用自己的方法包装，没有处理移动、插入失败、重复改写和晚到的 CSS。`release()` 仅解除补丁，第一次落下的样式仍然生效。用同一个节点给 A、B 轮流试验还会把前一次的 CSS 带过去，不能当成两次独立测试。

### qiankun 要解决的额外问题

1. **入口与动态创建走两条路。** 入口 HTML 由[流式装载器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/loader/src/index.ts#L196-L216)把 head 虚拟化为 `qiankun-head`。主框架[设置 provisionContainerHead 为 false](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L239-L272)，让入口提供它。若访问过早或入口缺失，可能遇到 `container-head-missing`。应查 head 何时到达和当前容器是否仍有效。
2. **调用前就得安装好。** [受管方法安装](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L372-L451)给容器和虚拟 head 安装 `appendChild`、`insertBefore`、`removeChild`。观察器稍后才会通知，紧接 head 的同步脚本可能已经动手。所以[读取 head 时](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L177-L195)还会检查并及时补装。仅在插入后观察 DOM 也无法收回已经执行过的脚本。
3. **由接收者选择处理策略。** [动态插入分支](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L236-L284)按调用时的真实接收者找配置。普通节点或已标记直通的节点走原生路径。script、link、style 等进入相应处理。DocumentFragment 有目标资源直接子级时会拆开逐项处理，没有通用的任意深度子树扫描。
4. **写入样式还有其他时机。** 外链[link 转换](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/link.ts#L268)会先保留元素、取下 href，在受管路径上使用转换后的 Blob URL。已插入的 style 后写入文本、`sheet.insertRule` 写规则还需[单独的文本和 CSSOM 补丁](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L680-L737)。入口成功不代表按需加载的组件样式也正确。
5. **资源能移动。** 节点从 A 的受管 head 移到 B，框架需要[更换恢复记录](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L343-L370)。已经处理过的文本可能保留旧的作用域。[q-move 实测](../framework-comparison/07-dom-css-lab.md)中，A 的范围外又包一层 B，两个兄弟容器都无法满足嵌套条件。账已经归 B，画面却不一定符合 B 的预期。

对照本地 MicroApp 的 [commonElementHandler](../../packages/micro-app2/src/source/patch.ts#L324-L358)，它先查节点的 `__MICRO_APP_NAME__`，再考虑当前应用名。qiankun 在本节的受管动态插入路径上优先看插入接收者。两边都可能用到 Proxy，但同一张表“谁做的”和“交给谁”有不同答案，具体归属策略才决定会发生什么。

## 6. 菜单的节点和样式都对，为什么还是点不到

想把菜单放到容器内，就得接受容器祖先对布局和绘制的影响。把它挪出容器，又可能失去刚刚得到的样式和清理边界。

### 实验 6　一个菜单，两个父级

```js
// 实验 6
rootA.style.cssText = 'height:44px; overflow:hidden; transform:translateZ(0)'
menuA.style.cssText = [
  'position:fixed', 'left:4px', 'top:28px', 'width:140px', 'height:44px',
  'box-sizing:border-box', 'background:gold', 'z-index:2147483647'
].join(';')

function probe() {
  const r = menuA.getBoundingClientRect()
  const hit = D.elementFromPoint(r.left + 8, r.bottom - 4)
  return [r.top, hit === menuA, getComputedStyle(menuA).paddingLeft]
}
console.log(probe())
D.body.appendChild(menuA)
console.log(probe())
```

第一次菜单顶部相对 rootA 偏移 28px，靠近菜单底边的点落在 rootA 的 44px 高度之外。典型空白页有 8px 默认 body 外边距，观察值为 `36、false、17px`。第二次顶部按视口计算，得到 `28、true、0px`。具体顶部数值受默认页面样式影响，重点看偏移量、坐标命中和作用域三者如何一起变化。

- `transform` 可以让祖先成为[固定定位的包含块](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/position#fixed_positioning)。菜单的 `top` 先相对谁算，和绘制在谁上面是两个问题。
- 这组条件下，祖先的 [overflow 裁切](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/overflow)让越界部分无法命中。调高 z-index 改变不了裁切区域。`getBoundingClientRect()` 给出的几何范围也不保证每个点都能被用户操作，要另看 [elementFromPoint](https://developer.mozilla.org/en-US/docs/Web/API/Document/elementFromPoint)。
- 移到真实 body 后，节点本身没换，原来的 reader 祖先却消失了，作用域规则不再命中。React Portal 和 Vue Teleport 可以选择插入目标，依然要遵循目标所在位置的真实布局和 CSS。

**怎样选方案**　普通下拉优先留在可显示完整菜单的应用容器中。需要跨越裁切时，可实验原生 popover 或模态 dialog 的浏览器顶层，保留逻辑上的 DOM 祖先，分别验收焦点和关闭行为。若选择宿主浮层根，还需要明确样式如何到达、谁负责定位、焦点恢复和卸载。[React Portal、Vue Teleport 与浏览器顶层实验](10-dom-ownership.md)给出了坐标命中与脚本触发的差异。

## 7. 现在关闭 A，什么还活着

### 实验 7　只清空容器

```js
// 实验 7
const oldHead = DA.head
rootA.replaceChildren()
console.log(oldHead.isConnected, menuA.isConnected, rootA.style.overflow)
console.log(rootB.contains(menuB), getComputedStyle(menuB).paddingBottom)
menuA.remove()
```

第一行读数为 `false true hidden`。旧 head 随子树离线，移到宿主的菜单仍连接，rootA 自己的内联样式还在。第二行得到 `true 13px`。B 的菜单和由宿主创建、经 B 插入的样式仍然有效。

此时从结果反推清理策略，会得到三种不同的工作。

1. **随树移除**。容器内节点可以通过[清空容器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L660-L665)统一带走。离线表示节点不再连接当前文档，持有旧引用的 JS 仍可访问它。
2. **按句柄恢复或释放**。外部浮层、容器自身的内联修改、宿主滚动锁都需要另存责任。若 A、B 同时持有滚动锁，A 关闭不能直接恢复宿主滚动。该资源应由共同的持有者统一协调。
3. **区分复挂与永久终止**。入口代码只求值一次时，首次执行时注入的动态样式可能不会重新生成。普通卸载要为[恢复动态样式及顺序](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L786-L854)留材料。完整终止时则要[撤销文档视图、清空恢复记录](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L765-L785)。缓存过的旧 head 与复挂时重新读取到的 head 可能是两个对象。往一个已离线的 head 追加 style 不一定报错，页面却不会产生效果。

## 8. 合上源码，独立推演一次

B 在等待网络时缓存了 `const head = document.head`。等待期间容器被清空又重新挂载，B 恢复后创建 style，调用 `head.appendChild(style)`。菜单存在，但样式不出现。先写出三个你准备观察的值。

- 先看 `head === document.head` 和 `head.isConnected`。旧插入点失效时，先解决引用寿命。
- 若仍连接，再看 `style.parentNode`、插入方法是否经过受管路径，以及实际的 `style.sheet.cssRules`。规则是否生成和生成后能否匹配是两步。
- 最后看菜单的真实祖先、作用域选择器和计算样式。若样式已经正确，再看几何位置与命中测试。

能够沿着**脚本拿到的引用 → 真实树上的位置 → 规则匹配 → 屏幕命中 → 退出时的持有者**解释一个菜单，才知道该去哪个函数设断点。这里的 DOM 沙盒帮助多个应用在一份文档中协作，它保留了通往真实对象的路径，不能当作浏览器提供的跨站安全边界。

[继续读原理 · 导航与退出](06-lifecycle.md) · [查 DOM 源码与真实 Toast](10-dom-ownership.md) · [查 CSS 转换与重建](11-css-lifecycle.md)
