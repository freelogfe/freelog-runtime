# 21　写一个能运行两份普通脚本的沙箱

[课程目录](README.md)　/　第五篇 · 示例实现

这一篇先写教学模型，再用真正的 qiankun 跑一个 Vue 项目。两者用同一组页码，便于比较结果。**从本课到第 23 课只运行自己写的演示脚本。** 这些模型并不防范不可信代码。

## 准备一张实验页

第 21 课可以单独粘到本地空白页的控制台。若要连续完成三课，在本地浏览器项目准备一个普通 ES 模块，将标为“实验代码”的代码块按顺序放进去。第 22 课需要 `es-module-lexer` 2.3.1 的 JS 入口，可以在模块顶部先写 `import { parse } from 'es-module-lexer/js'`。示例需要允许动态编译和 Blob 模块，建议在 localhost 下的独立练习页运行。不要为这个实验调整生产策略。

## 第一步　给应用一份自己的存储

下面这个函数只返回三个东西。view 是提供给业务脚本的窗口，execute 是运行脚本的办法，revoke 终止后续代理访问。阅读时先用手遮住 execute，单看上半段能处理哪些操作。

**实验代码 A**

```js
function makeApp(host) {
  const data = Object.create(null)
  const aliases = new Set(['window', 'self', 'globalThis'])
  const { proxy: view, revoke } = Proxy.revocable(data, {
    has(target, key) {
      return aliases.has(key) || key in target || key in host
    },
    get(target, key) {
      if (key === Symbol.unscopables) return undefined
      if (aliases.has(key)) return view
      return key in target ? target[key] : host[key]
    },
    set(target, key, value) {
      return Reflect.set(target, key, value)
    }
  })
  function execute(source) {
    const start = Function(
      'with (this) { const {window,self,globalThis} = this;\n' +
      source + '\n}'
    )
    start.call(view)
  }
  return { view, execute, revoke }
}
```

两个应用必须分别调用 makeApp。若把 data 挪到函数外面，两份代理即使长得不同，写入的仍是同一个目标。has 答复“这个名字可以从这里找”，set 则决定这次写回的位置。读宿主和写私有对象可以同时成立。

## 第二步　把两个执行时刻分开

execute 先用一段固定的非严格函数外壳接住插件原文，再以 view 作为 this 运行。外面的实验文件可以是模块，动态构造的函数体有自己的语法环境。不要把 with 原样粘在模块顶层。

第一次执行只写初始值，第二次执行才创建按钮回调。离开两次包装函数后，还能不能找到正确的数据？

**实验代码 B**

```js
const host = { progress: 90 }
const left = makeApp(host)
const right = makeApp(host)
const plugin = 'window.next = () => ++progress'
left.execute('window.progress = 7')
right.execute('window.progress = 42')
left.execute(plugin)
right.execute(plugin)
left.view.next()
console.log(left.view.progress, right.view.progress, host.progress) // 8 42 90
```

读一次结果。按钮没有显式写 window，名字 progress 在 with 对象环境中被 A 接住。先读 7，再把 8 写回 A。B 仍是 42，模拟宿主仍是 90。进入下一课时保留这两份应用，左栏将从 8 继续。

## 改坏两处，验证自己真的懂了

- 只把操作目标换成共享 data。左栏第一次翻页会从右栏最后写入的 42 开始，得到 43。说明差异需要独立存储。
- 保留私有存储，去掉 with，只保留解构和 call。写 `window.progress` 仍能成功，裸名 progress 却会查真实的外层环境。这里的 host 是模拟对象，引擎不会自动去那里找。干净页面上没有这个全局名字时，读取会失败。

真实框架还要处理描述符、原生方法接收者、锁定与恢复和脚本执行时机。这里用 Function 是为了看清函数正文如何形成。qiankun 的经典外链脚本实际用包装后的 Blob 交给浏览器执行。

---

官方对照　[JavaScript 沙箱实现](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/internals/js-sandbox.md) · [内容安全策略（CSP）](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/guide/csp-requirements.md)

[上一课 · 实例所有权](15-resource-ownership.md)　|　[下一课 · 实现 ESM 加载器 →](22-esm-lab.md)
