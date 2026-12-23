# F4 qiankun 如何实现经典脚本沙盒

[七篇目录](../README.md)　/　F 篇　qiankun 3 的设计与实现原理　/　4 节

把同一份阅读器脚本挂到两个容器。它在执行入口时写 `window.page`，用户点击时却读写裸名 `page`。宿主也有同名值 90。难点在于第二次访问可能发生在几分钟之后，那时入口的调用栈早就清空了。我们要解释为什么点击左栏还能得到 8，以及哪种看似相同的操作会改掉宿主。

<a id="f4-1"></a>

## F4.1 全局视图、执行环境和代理各做什么

先修　[F3.3 导出与钩子](03-html-entry.md#f3-3)　·　[E4.1 普通脚本](../05-build/04-script-runners.md#e4-1)

把“浏览器现在要运行哪段代码”和“这行代码看得见什么”分开处理。qiankun 3.1.0 在同一页面里给每一栏安排一条访问路径。

```text
A 的脚本 → 在 A 的 Compartment 准备的环境内执行
            其中 window 是 A 的代理
              ├─ Membrane 先看 A 的本地目标，必要时读 H
              └─ StandardSandbox 规定 window、self、document 等名字的含义
B 有自己的执行环境、代理和本地目标，同样能读到 H
```

这里并没有创建两个浏览器窗口。StandardSandbox 是 Compartment 的一种具体实现，它给通用执行环境补上浏览器约定。Compartment 安排脚本从哪儿取得本实例的全局视图。Membrane 决定一次对象操作如何处理。DOM 插件可替换视图中的 document，让脚本通过这个入口找到当前应用的文档视图。

先手算第一句 `window.page = window.initial`。解析左侧得到代理和键 page，暂时不用读旧页码。右侧向代理要 initial，A 的注入值是 7。执行写入时，虽然 H 上已有可写的 page，代理仍在 A 的目标上建立值为 7 的自有属性。B 重复一次，自己的目标得到 42。两个实例读同一份源文件，最终写入的是两块存储。

<a id="f4-2"></a>

## F4.2 生成脚本

先修　[F4.1 全局视图、执行环境和代理各做什么](#f4-1)

在已安装 qiankun 3.1.0 的宿主中准备两个空的 section，id 分别为 A 和 B。以下代码在独立测试页的模块里运行。用自定义 fetch 提供 HTML 和外链脚本文本，避免依赖网络。entry 标记指出哪份脚本提供生命周期，最后一笔普通全局写入交出 reader 对象。

```js
import { loadMicroApp } from 'qiankun'

window.page = 90
window.prefs = { size: 16 }
const html = '<head></head><script src="./main.js" entry></script>'
const source = `
  window.page = window.initial
  window.next = () => ++page
  window.reader = {
    async bootstrap() {}, async mount() {}, async unmount() {}
  }
`
async function open(id, initial) {
  let view
  const entry = new URL('/books/', location.href).href
  const handle = loadMicroApp(
    { name: 'reader', entry, container: document.getElementById(id) },
    {
      sandbox: { globals: { initial } },
      fetch: async url => new Response(String(url) === entry ? html : source)
    },
    { beforeMount: async (app, global) => { view = global } }
  )
  await handle.mountPromise
  return { view, handle }
}
const { view: a, handle: left } = await open('A', 7)
const { view: b, handle: right } = await open('B', 42)
console.log(a !== b, a === a.self, a === a.globalThis)
const saved = a.next
console.log(saved(), b.page, window.page)
```

输出 `true true true` 和 `8 42 90`。注意宿主取出 saved 后独立调用，调用点上没有 A 的信息。为什么仍是 A？

1. 加载器拿到外链脚本文本，给它加一层普通函数包装。浏览器通过 Blob 地址得到处理后的脚本。调试用的原始地址与实际执行地址分开。
2. 外层代码从宿主上找回该实例视图，内层函数通过 call 把 this 设为代理。随后进入 `with (this)`，并在块里解构 window 等常用名字。window 直接命中块绑定，page 并不在这组局部声明里。
3. 执行 `() => ++page` 只创建函数。函数记录了创建时的外层环境，包括这次 with 的对象环境。入口返回后，saved 仍指向那个函数。
4. saved 执行时，page 在块中找不到，向 with 的对象询问。A 已经有 page，也未将其排除，于是取出 7，计算 8，再写回 A。把回调换成宿主事先创建的函数，只在这里赋给 window.next，就不会获得这条环境链。

为什么选择普通脚本？它允许框架在非严格函数体里插入 with。原始脚本开头的 `"use strict"` 一旦进入普通块，可能失去指令序言的作用。嵌套函数自身的严格指令仍有效。用同样办法包 ES 模块连语法解析都通不过。

<a id="f4-3"></a>

## F4.3 对象策略

先修　[F4.2 生成脚本](#f4-2)　·　[C3.4 代理不变量与对象身份](../03-browser/03-object-operations.md#c3-4)

继续在同一页执行。三个例子分别走嵌套引用、读取属性描述符和定义属性。

```js
const kept = a.prefs
kept.size++
console.log(b.prefs.size, window.prefs.size)

window.readerEdition = 'base'
Object.getOwnPropertyDescriptor(a, 'readerEdition')
Object.defineProperty(a, 'readerEdition', { value: 'changed' })
console.log(window.readerEdition, b.readerEdition)
```

输出 `17 17` 和 `changed changed`。第一处只通过代理读取了 prefs，后续修改直接发生在共享对象上。第二处更容易误判。读取描述符时，框架记下它来自宿主。随后的 defineProperty 按记录把定义送回原处。在新实例里删掉读取描述符那句重新做，后两项会变成 `base base`，因为此时定义落在本地。一次看似只读的检查改变了后面的路径。

用这两处结果检查 Proxy 的全部 13 种操作。表中的“本地”指代理背后的目标。

| 操作 | 这一版所做的事 |
| --- | --- |
| has、get | 查询两侧，屏蔽部分内部键。window、self、globalThis 通常返回同一代理。普通读取本地优先，也有宿主 getter 等例外 |
| set | 一般写本地。System、__cjsWrapper 等兼容名单上的写入可抵达宿主 |
| getOwnPropertyDescriptor、defineProperty | 记住描述符来自哪里，必要时在本地建立不可配置属性，再决定向哪边定义 |
| ownKeys、deleteProperty | 合并去重后的键可被枚举。删除本地遮盖后，宿主同名值可能重新出现 |
| getPrototypeOf | 报告宿主原型，便于兼容原型判断。原型对象仍可共享 |
| setPrototypeOf、isExtensible、preventExtensions | 未提供专门拦截，默认作用于目标。限制目标扩展后，虚构宿主额外键可能违反代理不变量 |
| apply、construct | 未提供专门拦截，普通窗口目标本身也不能当函数或构造器调用 |

为什么要特判函数？像 fetch 这样的浏览器方法会检查调用者是否为合适的原生对象。框架对选中的函数提供包装，调用时用真实接收者，并缓存包装结果。若一概绑定，构造器、已经绑定的函数和普通业务函数的行为都可能被改坏。

<a id="f4-4"></a>

## F4.4 停用和撤销

先修　[F4.3 对象策略](#f4-3)

最后让左栏离开，保持右栏运行。前面取得的 a、saved、kept 故意不释放。

```js
await left.unmount()
a.page = 100
console.log(saved(), a.page)
Object.defineProperty(a, 'mark', { value: 12, configurable: true })
console.log(a.mark, delete a.mark, a.mark)
await left.unload()
try { saved() } catch (e) { console.log(e.name) }
kept.size++
console.log(b.prefs.size, b.next(), window.page)
await right.unmount()
await right.unload()
```

这组输入在 Chrome 159 中得到 `9 8`、`12 true undefined`、`TypeError`、`18 43 90`。

- 停用后普通赋值被忽略。saved 仍可算出 9 并把它作为表达式结果返回，实际页码仍为 8。定义和删除属性走另外两个处理器，仍可改变目标。
- 完整释放后代理被撤销。saved 一旦通过 with 询问 page 就失败。已经拿到的 kept 可以不再经过代理，所以右栏也看见 18。

### 本章验收

把这份结果写进隔离清单。普通赋值和延迟执行的裸名自增能区分两栏。共享对象内部的写入、来自宿主描述符的重新定义、停用期间的反射操作都需另行审查。若产品要求应用离开后不能再产生任何影响，还必须追踪具体资源和已交出的引用。仅看 `a.page` 有没有变化，无法做出这个判断。

---

[← F3 HTML Entry 如何交出应用](03-html-entry.md)　·　[七篇目录](../README.md)　·　[F5 qiankun 如何保留原生模块又分开应用状态 →](05-esm.md)
