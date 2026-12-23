# C7 HTML 字节怎样变成可以执行的页面

[七篇目录](../README.md)　/　C 篇　浏览器和前端基础　/　4 节

打开书架时，Network 里 main.js 已经下载完成，控制台却报“找不到阅读器”。先把应用框架拿掉，沿着一次普通网页导航，找出下载和执行之间发生了什么。

<a id="c7-1"></a>

## C7.1 获取和解码

先修　[C1.1 导航创建了什么](01-browsing-context.md#c1-1)　·　[C4.1 脚本编译入口](04-execution-and-tasks.md#c4-1)

先独立打开 `https://books.example/v2/index.html`。同一个 `./main.js` 在这份 HTML 中对应 `/v2/main.js`，放进 `https://shelf.example/home/` 的文档则可能变成书架上的 `/home/main.js`。以下假设没有改变基址的 base 元素。浏览器根据引用所在的环境解析相对路径，响应字符串自己不会记住它出生在哪个目录。

```js
const raw = './main.js'
console.log(new URL(raw, 'https://books.example/v2/index.html').href)
console.log(new URL(raw, 'https://shelf.example/home/').href)
```

`await fetch(url)` 返回 Response 时已经能检查状态和响应头，正文可能刚开始传。收到 404 也可能拿到 Response，需检查 `response.ok`。调用 `response.text()` 会等到正文读完并解码。改用 `response.body` 可以边到边读。流一旦被读取就不能回到开头，两个消费者要在读取前分支，或复用已经读出的字符串。慢速分支还会使未消费的数据积压。

用“书”字拆开网络边界和字符边界。

```js
const bytes = new TextEncoder().encode('书') // e4 b9 a6
const d = new TextDecoder()
console.log(JSON.stringify(d.decode(bytes.slice(0, 1), { stream: true })))
console.log(d.decode(bytes.slice(1)))
```

第一次输出空字符串，第二次才输出“书”。如果每块都重新创建解码器并要求结束，它会把不完整的前缀当成坏输入。对于确定为 UTF-8 的流，也可以用 `body.pipeThrough(new TextDecoderStream())`。浏览器顶层导航还可能按文档声明选择编码，实验明确固定 UTF-8。

<a id="c7-2"></a>

## C7.2 词法分析与树构造

先修　[C7.1 获取和解码](#c7-1)

字符接到一起之后，仍可能只收到 `<scr`。解析器要记住自己正在读标签名、带引号的属性、普通文字、script 数据还是 style 原始文本。词法分析负责得出标签等输入，树构造器负责决定父节点、补齐结构和处理省略的结束标签。

```js
const parse = text =>
  new DOMParser().parseFromString(text, 'text/html').body.innerHTML

console.log(parse('<p>第') + parse('一章</p>'))
console.log(parse('<p>第一章</p>'))
console.log(parse('<p>正文<div>批注</div>'))
```

第一行得到 `<p>第</p>一章<p></p>`。第一份文档结束，p 已经闭合。第二份文档里多余的结束标签还会让浏览器补出空 p。第二行只有一个段落。第三行中 div 成了 p 的兄弟，因为它的开始标签就足以结束前面的段落。把每块分别解析再拼接结果会改变树。

要保留状态，可以在一份专用临时文档里连续写入。

```js
const scratch = document.implementation.createHTMLDocument('')
scratch.write('<!doctype html><body><template><p>第')
const root = scratch.body.firstChild.content
const p = root.firstChild
scratch.write('一章</p><scr')
console.log(root.querySelector('script')) // null
scratch.write('ipt>window.example = 1</script>')
console.log(p === root.firstChild, p.textContent, root.lastChild.textContent)
```

p 仍是原来那个对象，文本增至“第一章”。template 把解析结果存进独立片段，里面的代码不会就此在当前页运行。不要在已加载的宿主页上试 `document.write`，它可能清空页面。

整段交给 DOMParser 或为容器赋 `innerHTML` 都能得到一棵树，但后者插入的脚本也不会按导航的顺序自动启动。这个性质不能当作 HTML 安全过滤，事件属性等还有自己的触发途径。

<a id="c7-3"></a>

## C7.3 执行顺序

先修　[C7.2 词法分析与树构造](#c7-2)　·　[C5.1 脚本和模块两种语法目标](05-module-records.md#c5-1)

假设一份普通页面有以下内容，资源都存在，加载期间没有其他脚本修改这些节点。

```html
<head>
  <script src="./settings.js"></script>
  <script defer src="./a.js"></script>
  <script defer src="./b.js"></script>
  <script async src="./stats.js"></script>
  <script type="module" src="./main.js"></script>
</head>
<body><main id="reader"></main></body>
```

让各文件顶层都打印自己的名字和 `!!document.querySelector('#reader')`。可以预测的有三条。

1. settings 是解析器遇到的普通外部脚本，主解析过程要等它准备好并执行，故它读不到后面的 reader。浏览器仍可能向前扫描并提前取回 b.js。下载早不代表执行早。
2. 两个外部 defer 都可以先下载，正文解析完才按顺序执行。即使 B 更小，也不能越过 A。普通文档模块默认也在解析之后开始执行，会准备静态依赖。若有顶层 await，模块开始求值与异步工作结束还要分开看。
3. stats 带 async，资源就绪就有机会运行，能否读到根取决于时机。不要用它给下一个脚本提供必须先就绪的配置。

再把两个 defer 换成脚本里 `createElement('script')` 后追加的外部 Classic。它们不再由 HTML 解析器按原位置调度。要使这批动态脚本按准备入队顺序执行，先把每个元素的 `async` 属性值设成布尔 false，再按顺序给出可执行地址并插入。`setAttribute('async', 'false')` 反而使布尔属性存在。即便明确有序，也没有自动得到“等本页解析完”的条件。

<a id="c7-4"></a>

## C7.4 页面时序

先修　[C7.3 执行顺序](#c7-3)　·　[C4.3 任务和微任务](04-execution-and-tasks.md#c4-3)

把一个匹配当前媒体的慢样式表插在 settings 前面。解析器到达普通脚本时，即使脚本源码已在本机，也可能要等前面的阻塞样式表。否则同步读取计算样式会得到不同结果。脚本等待又可能间接推迟后续节点和 DOMContentLoaded。

反过来，先把根写进正文，再动态追加慢样式表。让服务端等你放行才返回 CSS，在追加后的同一段同步代码读取 `root.isConnected` 和 `link.sheet`。可以看到根已连接而样式表尚未就绪。样式的 load 或 error 需在追加前绑定。若 CSS 返回 404，错误回调能结束等待，却不会凭空得到样式。

DOMContentLoaded 关心文档解析和应当先执行的延迟脚本。它不等待所有图片、独立 async 脚本或任意业务异步结果。窗口的 load 等待更多影响加载的资源，失败的资源也能结束这一轮等待。两种事件都不是组件挂载证明。反过来，挂载函数完成时，浏览器可能还没绘制下一帧。

### 本章验收

给解析器依次留下四个不完整的尾部。`E4` 暂时不能解成“书”。`<scr` 还没有构成 script 元素。完整的开始标签后跟半句内联代码，此时节点可以已经存在，正常解析中的脚本仍要等结束标签。`<style>.page{color:` 同样能产生元素和部分文本，不能据此判定最终规则。补上 `red}</style>` 后才有完整声明，还要检查选择器和层叠才能预测颜色。在 template 中重复这组输入，则仍需要另外的激活步骤。

---

[← C6 模块形成环时，谁先运行](06-module-graphs.md)　·　[七篇目录](../README.md)　·　[C8 创建节点、拥有节点、把节点插入页面有什么区别 →](08-dom-tree.md)
