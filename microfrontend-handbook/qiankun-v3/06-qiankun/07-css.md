# F7 qiankun 的样式隔离能约束哪些规则

[七篇目录](../README.md)　/　F 篇　qiankun 3 的设计与实现原理　/　4 节

A 给页码插入一条蓝色规则。B 没有插入规则，却也变蓝。关闭 A 后，B 又恢复黑色。检查发现 A 的 style 从头到尾都挂在自己的 qiankun-head 里。要解释这个现象，必须同时知道三件事，谁持有样式节点、规则选择了哪些元素、退出后谁还保留恢复规则的能力。

<a id="f7-1"></a>

## F7.1 开关与根

先修　[F6.2 动态插入](06-dom.md#f6-2)　·　[E5.4 动态与重挂](../05-build/05-dom-and-css.md#e5-4)

继续使用 F6 的三个空 section。A 和 B 都有 `.page`，书架 H 也放一个同名 span。只允许 A 第一次 mount 写一条颜色规则，写法是插入空 style 后调用 `insertRule`。这样 A 重挂时颜色若回来，就不能简单归因于组件又执行了一遍初始化。

先在空页面检查浏览器会不会解析作用域。运行 `const probe = new CSSStyleSheet()`，再执行 `probe.replaceSync('@scope (.x) { .page {color: blue} }')`。读 `probe.cssRules[0]?.cssText` 应能看见对应分组。再通过下面的计算结果检查实际匹配。若分组没被解析，局部规则消失可能只是浏览器丢弃了它。

<details>
<summary>展开三组对照和一次增量实验的完整宿主模块</summary>

```js
import { loadMicroApp } from 'qiankun'
const html = '<head><style>.page{--first:from-entry}</style></head>' +
  '<span class="page">阅读</span><script src="./ui.js" entry></script>'
const js = `
  let runs = 0
  window.reader = {
    async bootstrap() {},
    async mount({ container, write }) {
      if (!write || ++runs !== 1) return
      const s = document.createElement('style')
      document.head.appendChild(s)
      s.sheet.insertRule('.page{color:rgb(22, 44, 88)}')
      window.save(s, document.head)
    },
    async unmount() {}
  }
`
async function test(isolation, otherName, extra = false) {
  const [a, b, h] = ['left','right','third'].map(id => document.getElementById(id))
  h.innerHTML = '<span class="page">书架</span>'
  const out = []
  let style, head
  const launch = (container, name) => loadMicroApp({
    name, container, props: { write: container === a },
    entry: new URL('/skin/', location.href).href
  }, {
    sandbox: {
      ...(isolation ? { styleIsolation: true } : {}),
      globals: { save: (s, node) => { style = s; head = node } }
    },
    fetch: async url => {
      const path = new URL(url).pathname
      if (path.endsWith('site.css')) return new Response('@import "./sub/day.css";')
      if (path.endsWith('day.css')) return new Response('.page {color: tomato;--bg:url(../rice.png)}')
      if (path.endsWith('missing.css')) return new Response('',{status:404})
      return new Response(path.endsWith('.js') ? js : html)
    }
  })
  const colors = () => out.push([a, b, h].map(pane => {
    const el = pane.querySelector('.page')
    return el ? getComputedStyle(el).color : '空'
  }))
  const left = launch(a,'reader')
  await left.mountPromise
  const right = launch(b,otherName)
  await right.mountPromise
  if (extra) {
    out.push([a, b, h].map(pane =>
      getComputedStyle(pane.querySelector('.page')).getPropertyValue('--first')))
    out.push(style.sheet.cssRules[0].cssText)
    out.push(a.querySelector('style').textContent)
    style.textContent = '.page { color: red }'
    colors()
    style.innerHTML = '.page { color: green }'
    colors()
    out.push(style.sheet.cssRules[0].cssText)
    const shared = new CSSStyleSheet()
    shared.replaceSync('.page { color: purple !important }')
    document.adoptedStyleSheets.push(shared)
    colors()
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== shared)
    const preload = document.createElement('link')
    preload.rel = 'preload'
    preload.as = 'style'
    preload.href = './theme/site.css'
    head.appendChild(preload)
    out.push([preload.as, preload.crossOrigin])
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = './theme/site.css'
    const done = new Promise(resolve => {link.onload = link.onerror = e => resolve(e.type) })
    head.appendChild(link)
    out.push(link.hasAttribute('href'),link.dataset.href)
    colors()
    out.push(await done,link.href.startsWith('blob:'), await (await fetch(link.href)).text())
    colors()
    const bad = document.createElement('link')
    bad.rel = 'stylesheet'
    bad.href = './missing.css'
    const failed = new Promise(resolve => { bad.onload = bad.onerror = e => resolve(e.type) })
    head.appendChild(bad)
    out.push(await failed,bad.hasAttribute('href'))
    colors()
  }
  colors()
  await left.unmount()
  colors()
  await left.mount()
  colors()
  await left.unmount()
  await left.unload()
  await right.unmount()
  await right.unload()
  h.replaceChildren()
  return out
}
console.log(await test(false, 'reader'))
console.log(await test(true, 'reader'))
console.log(await test(true, 'beta'))
console.log(await test(true, 'beta', true))
```

</details>

前两次只切换配置，第三次只换 B 的名字。每格按 A、B、H 的顺序排列。蓝代表 `rgb(22, 44, 88)`，黑代表此空白页的默认颜色。

| 配置与应用名 | 两栏挂好 | 只卸载 A | A 重挂 |
| --- | --- | --- | --- |
| 默认，reader / reader | 蓝 蓝 蓝 | 空 黑 黑 | 蓝 蓝 蓝 |
| 开启，reader / reader | 蓝 蓝 黑 | 空 黑 黑 | 蓝 蓝 黑 |
| 开启，reader / beta | 蓝 黑 黑 | 空 黑 黑 | 蓝 黑 黑 |

第二行已经隔开了 H。A 的规则实际变成了 `@scope ([data-name="reader"]) { .page { color: rgb(22, 44, 88); } }`。浏览器对匹配该起点的每一栏都能应用内部规则。两栏有不同的 document 视图，也有不同的容器，却共享了这个匹配条件。第三行只改 name 就把 B 排除在外。

<a id="f7-2"></a>

## F7.2 入口样式

先修　[F7.1 开关与根](#f7-1)

第四次先看入口内联 style。A、B 各加载了自己的入口，变量 --first 分别为 from-entry、from-entry，H 为空。检查 A 的 style 文本能看到带 reader 的 @scope。这个试验不能说明 A 的变量越过了边界，因为 B 也加载过同样的声明。

再从外部主题文件出发。把入口开头的 `<head>` 换成 `<head><link rel="stylesheet" href="./theme/site.css">`，重新运行第三组，等两栏样式都加载再取样。在本地 Chrome 159 对 A 实际 link 读取到的内容如下，省略了本机源。

```text
data-href   /skin/theme/site.css
href        blob:…
site.css    @import "./sub/day.css";
day.css     .page {color: tomato;--bg:url(../rice.png)}
结果         @scope ([data-name="reader"]) {
               .page {color: tomato;--bg:url("…/skin/theme/rice.png")}
             }
```

A 仍为蓝色，B 为番茄色，H 为黑色。A 同一范围内的 CSSOM 颜色在较后的位置，B 则只有自己的入口颜色。将入口恢复原样再做以下实验，避免这份额外的表改变比较条件。

<a id="f7-3"></a>

## F7.3 运行中写入

先修　[F7.2 入口样式](#f7-2)

第四组的 extra 分支对同一个已经接入的 style 做整体替换。接着绕开这个元素创建构造样式表，最后另加一份动态 link。

| 动作 | 读到的事实 |
| --- | --- |
| style.textContent 改红 | 红 黑 黑 |
| 同一 style.innerHTML 改绿 | 绿 黑 黑，cssRules 中仍有 reader 作用域 |
| 宿主采用构造表，紫色 important | 紫 紫 紫 |
| 移除构造表，加入 preload | as 为 fetch，crossOrigin 为 anonymous |
| 加入动态 stylesheet，紧接着读 | 没有 href，data-href 已记住原地址，仍为绿 黑 黑 |
| link 收到 load | href 指向 Blob，番茄 黑 黑 |
| 再加一个返回 404 的 link | 收到 error，失败节点没有 href，前一份仍然有效 |

构造表没有标注所属栏的 ownerNode。这里特意让宿主采用它，证明由宿主加入的全局规则仍能进入两栏。不能从这组结果推出每一种沙箱内的构造表调用都能成功。动态 link 在接入时就撤掉了原地址，成功后才暴露转换结果。两个时刻的采样支持这个具体路径，没有覆盖所有网络时序和每一个绘制帧。

**只改一处写法，就能让同一张表里的颜色跑到其他栏。** 在第四组写完红色并取样之后、写入绿色之前补两行。

```js
style.firstChild.data = '.page { color: tomato }'
colors()
```

三栏都变成番茄色。没有增加任何样式节点，也没有更换目标。前一次写入的是 style 元素的属性，第二次写的是其文本孩子。浏览器会据此更新真实的规则表，负责处理整个元素赋值的拦截器却没有参与。下一句把 style.innerHTML 设成绿色时，又恢复为绿 黑 黑。可见“支持动态 CSS”还需具体到使用哪个对象的哪个接口。

<a id="f7-4"></a>

## F7.4 退出与再挂

先修　[F7.3 运行中写入](#f7-3)　·　[F6.4 浮层实测](06-dom.md#f6-4)

前三组中 A 卸载后 B 没有继续受到旧蓝色影响，A 重挂后效果回来了。第四组重挂时仍是番茄色。页面上是否生效、原始 CSS 是否复用、Blob 是否可以撤销、恢复记录是否保留，是四个独立问题。单凭颜色无法测出网络请求次数或内存占用。

父级传入的值也可以单独取证。在宿主中把 `document.body.style.setProperty('--theme', 'ocean')` 放到两栏都挂好之后，再用读取 --first 的方式读取 --theme。本机三处都得到 ocean。随后移除这个变量。这个变化不需要任何选择器越过应用根，它沿真实的继承链传递。

把 A 的弹层移到 third 还会让它失去原范围。字体、动画名称和其他全局声明也要分别检查，不能靠页码颜色通过来证明。若业务需要同名双开且换肤互不干扰，应先让选择器根能区分实例，再验证动态写入和外部托盘是否使用同一套根。

### 本章验收

给相同 DOM 分别关闭和开启样式隔离，区分节点位置、作用域根、实际命中与继承。

第二组里节点只在 A，颜色却同时命中 A 和 B。卸载 A 后 B 恢复黑色，说明改变 B 的是 A 所持有规则的匹配范围。第三组更换 B 的名字让它从范围中消失。定位这类问题时依次保留节点父级、cssRules、实际根属性、计算值和重挂后颜色，单看其中一项很容易判断错。

---

[← F6 qiankun 的文档视图到底改变了什么](06-dom.md)　·　[七篇目录](../README.md)　·　[F8 关闭之后还剩哪些资源和权限 →](08-effects-and-limits.md)
