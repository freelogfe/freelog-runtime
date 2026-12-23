# E1 搭出一个能启动和关闭应用的宿主

[七篇目录](../README.md)　/　E 篇　从零组装微前端内核　/　3 节

现在把前四篇的推导变成一份能改动、能故意弄坏的程序。第五篇共用本目录 [lab](lab/index.html) 中的教学代码。它只处理作者可控的输入，允许应用显式配合。不要让它执行远程第三方程序。

从仓库根目录启动，使用 Node.js 22、仓库内已有的依赖，以及支持多次导入映射与 CSS @scope 的浏览器。若只做离线的状态机练习，先运行第一条即可。

```powershell
node --test microfrontend-handbook/qiankun-v3/05-build/lab/kernel.test.mjs
node microfrontend-handbook/qiankun-v3/05-build/lab/serve.mjs
```

打开 [本机实验](http://127.0.0.1:4377/)，先选“源码模块”。浏览器需要 HTTP 提供 JS 和 HTML，直接双击 index.html 不能运行模块图。服务器只监听本机，Ctrl+C 结束。组件库的可选条件见 E7。

<a id="e1-1"></a>

## E1.1 定义四个接口

先修　[A3.4 失败与退出](../01-architecture/03-composition.md#a3-4)　·　[D1.1 合作式隔离](../04-techniques/01-realm-or-cooperation.md#d1-1)　·　[D1.4 选型边界](../04-techniques/01-realm-or-cooperation.md#d1-4)

从一个最简单的业务函数出发。它需要一个位置，把自己的第一页显示出来。应用不应该自己决定左栏归谁。把它写成一个取参数的工厂。以下例子可在实验页控制台分段连续执行。

```js
const { registry } = await import('/kernel.mjs')
function plain(ctx) {
  const button = document.createElement('button')
  let page = ctx.props.start
  function paint() { button.textContent = '练习 ' + page }
  return {
    bootstrap() { paint() },
    mount() {
      button.onclick = () => { page++; paint() }
      ctx.root.append(button)
    },
    unmount() { button.onclick = null; button.remove() }
  }
}
```

再把四个接触面写在纸上。

| 接触面 | 谁提供给谁 | 交付时刻 |
| --- | --- | --- |
| 描述应用 | 业务给注册表一份名字与 prepare | 注册时，不运行界面代码 |
| 创建实例 | prepare 得到工厂，宿主把 ctx 交给工厂 | 可以进入这个位置之后 |
| 取得这次挂载 | 宿主对位置调用 open，等待结果 | 返回 true 才说明这一次已被接受 |
| 结束这次挂载 | 宿主对位置调用 close，应用提供 unmount 和可选 dispose | 等待清理完成，位置可再次使用 |

为什么准备函数还要返回一个函数？下载模板和源码可以提前进行，拿到真实根、注册窗口监听却必须等位置交接。多出来的这层调用是把这两个时刻分开的手段。每调用一次工厂，闭包里的 button 和 page 都重新创建。

<a id="e1-2"></a>

## E1.2 注册与查找

先修　[E1.1 定义四个接口](#e1-1)

现在分配两个位置，注册一次名字。

```js
const shell = registry()
shell.register('plain', async signal => plain)
const roots = [document.createElement('div'), document.createElement('div')]
document.body.append(...roots)
const [left, right] = roots.map(node => shell.slot(node))
console.log(left === shell.slot(roots[0]), left === right) // true false
await Promise.all([
  left.open('plain', { start: 7 }),
  right.open('plain', { start: 42 })
])
roots[0].firstChild.click()
console.log(roots.map(node => node.textContent)) // 练习 8、练习 42
```

打开 [kernel.mjs](lab/kernel.mjs) 的 registry。entries 是名字到准备函数的映射，slots 是真实根到位置控制器的映射，shown 才是某个位置当前显示的实例。这里没有把名字当成唯一实例键。若错误地把实例缓存成 `entries.get('plain').instance`，第二次 mount 会把第一个按钮从左栏搬到右栏，重现 B3 的节点迁移。

同一根返回同一控制器也有原因。若每次 slot 都造一个新队列，两条队列分别以为自己拥有唯一写入权。WeakMap 避免索引本身强留已丢弃的根，但它无法替调用者执行清理。

<a id="e1-3"></a>

## E1.3 调用和退出

先修　[E1.2 注册与查找](#e1-2)　·　[D9.1 登记和反向操作](../04-techniques/09-effects.md#d9-1)

让变化按生命周期发生。假设第 8 页要更新为另一本书的首页，有两种合同可以选。实例支持 update 时，把新参数交给已有实例，核实仍属同一本书。若切换意味着清空全部旧状态，直接关掉再创建。实验选择第二种，避免隐含复用。

```js
await left.close()
roots[1].firstChild.click()
console.log(roots[0].childElementCount, roots[1].textContent) // 0 练习 43
await left.open('plain', { start: 1 })
console.log(roots[0].textContent) // 练习 1
await Promise.all([left.close(), right.close()])
roots.forEach(x => x.remove())
```

如果要增加同一实例内的更新，在工厂返回对象上增加 `update(n) { page = n; paint() }`。宿主页还要为它增加排队入口，在轮到它时复查原挂载编号，避免队列中的 update 错落到新书。若 update 内部还有 await，提交前仍要检查凭证。这就是本例没有随手把 shown.instance 暴露给业务的原因。

关闭用与打开相同的调度入口，目标为空。连续关闭两次，第一次取走 shown 并清理，第二次看见空位置。清理本身也返回同一个 Promise，所有等待者对完成或失败有一致认识。

### 本章验收

把实验结果按顺序复述。注册一次，创建两个位置，分别准备和实例化，执行各自的初始化与挂载。左栏退出，右栏仍能从 42 变 43。左栏重新创建从 1 开始。若期望重回 8，应在退出前保存业务进度，或者显式增加可复用实例协议。两种方案对资源保留时间的要求不同。

---

[← D10 应用激活与私有历史能否独立实现](../04-techniques/10-navigation.md)　·　[七篇目录](../README.md)　·　[E2 写出生命周期状态机和调度器 →](02-scheduler.md)
