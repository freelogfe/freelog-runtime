# D5 DOM 沙盒应在查询、创建还是插入时决定归属

[七篇目录](../README.md)　/　D 篇　隔离方案及其实现原理　/　4 节

A 创建一个空 style，交给 B 的菜单库插入，稍后由书架 H 的统一清理函数删除。若记录“谁创建了这个节点”，答案是 A。若问“谁的菜单在使用这张表”，答案是 B。若在移除时只看当前执行的代码，却会答 H。先规定哪一种事实用于哪一种判断。

<a id="d5-1"></a>

## D5.1 隔离范围

先修　[C8.4 树的边界](../03-browser/08-dom-tree.md#c8-4)　·　[D1.2 独立页面](01-realm-or-cooperation.md#d1-2)

先把需求拆成三句能执行的测试。B 查询阅读器根时不要选到 A。B 在 body 追加普通菜单时不要落到书架外层。B 在菜单库里加载一张样式表时，关闭 B 能撤销它。下面几种办法各自能解决多少？

| 方案 | 读路径 | 写路径和边界 |
| --- | --- | --- |
| 给每次挂载显式传容器 | 使用 `container.querySelector` 时起点明确 | 在该容器插入就正确。库自行用全局 document 时没有强制力 |
| 替换应用拿到的 document | 能单独处理 body、head、查询方法 | 已有的原生元素、缓存方法和间接取到的真实文档仍能绕过视图 |
| 每栏建 ShadowRoot | 文档普通查询不会遍历其内部。库需要明确查询哪个根 | 影子树内控件与外部目标仍要分开管理，库直接写宿主 body 不会回到根里 |
| 每栏一个 iframe | 文档、全局对象与查询空间天然分开 | 默认操作进入子文档。普通同源框仍可通过窗口关系访问父文档，跨源要另行设计通信，弹窗受子视口限制 |

若能控制阅读器，先用第一种减少隐式依赖。对必须读取 `document.body` 的现成菜单库，再加入文档视图。若需求包含阻止不可信程序取得宿主对象，普通容器、视图和影子树都不能单独承担这项责任。

<a id="d5-2"></a>

## D5.2 文档视图

先修　[D5.1 隔离范围](#d5-1)　·　[C3.3 Proxy 的全部 13 个 trap](../03-browser/03-object-operations.md#c3-3)

设计一个稳定对象，接口只覆盖这次需要的路径。传入函数 current 以处理换容器重挂。下面故意采用“普通查询也限制到当前栏”的策略，之后要用实际框架验证它选择了哪一种。

```js
function makeView(current) {
  const doc = document
  const create = doc.createElement.bind(doc)
  return {
    get body() { return current() },
    get head() { return current().querySelector('[data-ui-head]') },
    createElement: create,
    querySelector(s) {
      if (s === 'body') return current()
      if (s === 'head') return this.head
      return current().querySelector(s)
    },
    getElementsByTagName(tag) { return current().getElementsByTagName(tag) }
  }
}
```

假设每个容器内先放好了专用资源节点。`const view = makeView(() => right)` 后，用 `view.body.appendChild(menu)` 就能让原生插入的接收者变成 B。创建普通按钮仍委托真实文档。显式绑定一次可以保持接收者正确，也让两次读取 createElement 得到同一函数，避免库缓存方法后无法恢复。

试着换掉变量 right。旧 view 读取 body 会得到新容器，但之前存的 `const first = view.body` 不会随之跳转。旧的实时集合也只跟着最初的查询起点变化。若要保持集合 API 的实时性，不能简单用一次过滤得到的数组冒充它。还要明确是否允许应用覆盖方法、是否支持 getElementById、documentElement、按名字查询等入口。

这个简化对象不是完整 Document。即使换成 Proxy，`menu.ownerDocument` 仍然可能交还真实文档，`menu.parentNode.parentNode` 也可能走出 B。拿一个真实节点当作原生方法的 this 往往是为了兼容性，同一选择也会扩大可达范围。

<a id="d5-3"></a>

## D5.3 归属记录

先修　[D5.2 文档视图](#d5-2)

策略一，在 createElement 返回前登记创建者。优点是节点还没进树就有信息。缺点是模板产生的节点、宿主代建的节点、交给其他实例的节点都会挑战这个结论。

策略二，资源进入某个已知的插入点时再确定本次使用者。策略三，要求调用者在操作中显式携带所有者和代次，并验证目标仍属于该代。后者更适合宿主托管的跨栏操作，因为托盘本身属于 H，服务的请求却来自 B。下面先写第二种方案，只跟踪样式节点的物理归属。

```js
{
  const point = new WeakMap()
  const owner = new WeakMap()
  const logs = { A: new Set(), B: new Set() }
  function pane(name) {
    const el = document.createElement('section')
    point.set(el, name)
    return el
  }
  function put(parent, node) {
    const next = point.get(parent)
    if (!next) throw Error('未登记的插入位置')
    const old = owner.get(node)
    parent.appendChild(node)
    if (old) logs[old].delete(node)
    owner.set(node, next)
    logs[next].add(node)
  }
  function take(parent, node) {
    const current = owner.get(node)
    parent.removeChild(node)
    if (current) logs[current].delete(node)
    owner.delete(node)
  }
  const a = pane('A'), b = pane('B')
  const s = document.createElement('style')
  put(a, s)
  put(b, s)
  console.log(owner.get(s), logs.A.size, logs.B.size, owner.has(s.cloneNode()))
  try { take(a, s) } catch { console.log(owner.get(s)) }
  take(b, s)
  console.log(owner.has(s), logs.B.size)
}
```

移动后得到 `B,0,1,false`。原对象只在 B 中登记，副本没有继承弱映射。A 的过期清理试图从错误父节点移除，浏览器抛错，因此下一行仍然看到 B。真正从 B 删除后才得到 `false,0`。如果先删登记再调用 removeChild，失败时就丢失了后续清理依据。

WeakMap 适合由节点追溯归属，但无法遍历出“B 的全部资源”。另建的 Set 提供枚举能力，也会强引用节点，退出时必须清空。真实实现还要按实例对象而非应用名分表，处理插入时脚本或自定义元素同步回调造成的重入。这个最小模型只展示没有重入的普通移动。

<a id="d5-4"></a>

## D5.4 动态资源

先修　[D5.3 归属记录](#d5-3)　·　[C7.3 执行顺序](../03-browser/07-html-and-assets.md#c7-3)

归属记录写对了，仍不能等节点生效后才转换资源。把第三节的 put 扩展为资源管线时，先确定目标所属环境，再在原节点上准备转换、地址和监听，调用原生插入，最后确认位置并登记。失败时撤销临时资源。先前已处理过的批次要能识别，否则同一脚本会被包两层。

仅覆写 head.appendChild 会漏掉 insertBefore、append、replaceChildren、锚点上的 insertAdjacentElement，以及库提前缓存的原始方法。DocumentFragment 没有 script 标签名，要检查实际孩子。innerHTML 等字符串路径由浏览器解析，不能假设会经过 JavaScript 的 appendChild。若要记录普通容器深处的样式，还要考虑它进入页面后才第一次写入 CSSOM 的情况。

保留原 link 还是换成 style 也不是小事。原节点上可能已有等待 load 的监听，组件库还持有它准备稍后 removeChild。转换过程中改变身份，就必须明确由谁转发事件、映射删除和重挂。

### 本章验收

同一节点从甲创建、由乙插入、在丙移除。给出三种归属策略的结果并比较。

甲建、乙插、丙执行删除时，按创建者得到甲，按受管目标得到乙，按调用现场得到丙。若丙承接乙的显式释放凭证，就应按乙及原代次删除。让节点在清理前再移到另一代，旧凭证应失效。验收看实际父节点、当前归属和每份记录数，三者必须一致。

---

[← D4 怎样为每个实例建立一张可执行的模块图](04-esm-linker.md)　·　[七篇目录](../README.md)　·　[D6 弹窗跨出应用以后谁管理它 →](06-events-and-overlays.md)
