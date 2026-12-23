# 00 两个插件共用一页，怎样各自记住进度

[MicroApp 学习地图](README.md) · [下一课 · 从零造一个 with 沙盒](09-with-bindings.md)

假设你负责 Freelog 的运行时。左边是小说阅读器 A，翻到第 7 章。右边是音乐播放器 B，刚好唱到第 42 秒。宿主自己还记着书架的滚动位置 90。三份代码是独立交付的，作者碰巧都用了同一个属性名 `progress55`。

**请先试着不用框架解决这道题。** 在同一页同时运行 A 和 B，先打开阅读器，再打开播放器。三边分别读取时应得到 7、42、90。关掉 A，B 的播放器仍在，点一下还能走到 43。

为了能动手，这一篇的实验每段都能在普通空白 HTML 的经典 script 中独立运行。大部分实验用普通对象代表窗口，最后才让浏览器创建真正的窗口。不需要安装 MicroApp。

## 1. 把脚本放进不同的 div，为什么没用

下面先用真的窗口。给两个应用各自一个容器，再给每个容器插入一份固定的经典脚本。请在允许内联脚本的独立空白页试验。

```js
{
  window.progress55 = 90
  const reader = document.createElement('main')
  const player = document.createElement('aside')
  document.body.append(reader, player)

  const a = document.createElement('script')
  a.textContent = 'window.progress55 = 7; window.readA55 = () => window.progress55'
  reader.append(a)

  const b = document.createElement('script')
  b.textContent = 'window.progress55 = 42; window.readB55 = () => window.progress55'
  player.append(b)

  console.log(window.readA55(), window.readB55(), window.progress55)
  reader.remove()
  console.log(window.readA55())
  player.remove()
  delete window.readA55
  delete window.readB55
  delete window.progress55
}
```

第一行输出 **42、42、42**。第二行仍然是 **42**。原因可以画成两张互相独立的图。

```text
文档中的位置                         执行过的代码留下的引用

document                            window
├─ main                              ├─ readA55 ──┐
│  └─ script A                       ├─ readB55 ──┴─ 调用时读同一个 window.progress55
└─ aside                             └─ progress55 = 42
   └─ script B
```

脚本在这个文档里执行。浏览器查找变量时不会沿 script 的父元素向上寻找 main 或 aside。A 创建函数那一刻没有把数字 7 存进函数体。它保留了**以后到哪里读取**。移除 main 改动左边的树，右边的全局属性仍然引用那个函数。

所以要分别验证三件事。函数在什么环境中创建？它操作什么对象？谁还持有函数和它产生的资源？

## 2. 先恢复旧值，能支持同时运行吗

一个自然的做法是进入应用前保存旧值，离开时还原。先把数字放在普通对象里。

```js
{
  const host = { progress55: 90 }
  function start(value) {
    const saved = host.progress55
    host.progress55 = value
    return {
      read: () => host.progress55,
      close: () => { host.progress55 = saved }
    }
  }
  const a = start(7)
  const b = start(42)
  console.log(a.read(), b.read()) // 42 42
  a.close()
  console.log(b.read())           // 90
  b.close()
  console.log(host.progress55)   // 7
}
```

把每次写入的数字连起来。A 记住 90，B 记住 7。A 先关恢复 90，覆盖还在工作的 B。B 再关又恢复 7。若总按后进先出的顺序退出，最后一项有机会恢复，仍无法让运行中的两位同时看到两个值。

推出第一条设计条件，**必须在每次读写发生时就能区分当前代码使用哪份状态**。仅在关闭时回滚不够。

## 3. 给每个应用一个对象，先拿到正确结果

```js
{
  const host = { progress55: 90 }
  function start(window, value) {
    window.progress55 = value
    return {
      read: () => window.progress55,
      next: () => ++window.progress55
    }
  }
  const a = start({}, 7)
  const b = start({}, 42)
  console.log(a.read(), b.read(), host.progress55) // 7 42 90
  console.log(b.next(), a.read())                  // 43 7
}
```

这里最重要的设计是函数形参恰好叫 `window`。业务代码解析这个名字，先找到本次调用的参数。即使 start 已经返回，两个闭包仍保留各自的环境。于是两个相同的属性名能够共存。

暂时去掉协作条件。现实中作者提供的是一份现成的脚本文本，里面可能出现以下任一写法。

| 业务语句 | 还缺哪一块 |
| --- | --- |
| `window.progress55 = 7` | 给应用的 window 可以写这一项，但浏览器能力从哪里来 |
| `progress55 = 7` | 没出现 window，参数无法直接接住这次名字查找 |
| `this.progress55 = 7` | 顶层 this 和函数调用时的 this 要单独决定 |
| `var progress55 = 7` | 声明属于脚本、函数还是模块，后续脚本能否再读 |
| `window.settings.progress55 = 7` | 即使窗口不同，取回的 settings 仍可能相同 |
| `import { progress } from './clock.js'` | 状态属于模块记录，窗口对象上可能根本没有这个键 |

把一份脚本放进一个函数，已经改变了顶层声明的含义。覆盖第三方脚本时，要明确它原来依赖了哪种行为。

## 4. 为什么想到了 Proxy，又为什么还不够

先给本地对象补上“没定义就向宿主借”的能力。只考虑普通数据属性，暂时略过浏览器对象的描述符与原生方法。

```js
{
  const host = { progress55: 90, language: '中文', settings: { volume: 8 } }
  const progress55 = 90
  const local = { progress55: 7 }
  const view = new Proxy(local, {
    get(target, key) {
      console.log('读', String(key))
      return key in target ? target[key] : host[key]
    },
    set(target, key, value) {
      console.log('写', String(key))
      target[key] = value
      return true
    }
  })

  function read(window) {
    return [window.progress55, progress55, this.progress55]
  }
  console.log(read.call(view, view))  // [7, 90, 7]
  console.log(view.language)         // 中文
  view.settings.volume = 3
  console.log(host.settings.volume)  // 3
}
```

找出两处没有出现的日志。读中间的裸名字时没有第三次 `get('progress55')`。修改音量时，只有 `get('settings')`，没有 `set('volume')`。

第一处需要改变**名字解析的起点**。第二处需要改变**交出去的引用或能力**。同一个代理不能靠增加一次 set 拦截来补齐这两个缺口。

## 5. 现在从浏览器里找两种办法

### 办法 A　保留宿主窗口，为业务代码加一层名字查找

```js
{
  let progress55 = 90
  const local = { progress55: 7 }
  let read
  with (local) {
    read = () => progress55
  }
  local.progress55++
  console.log(read(), progress55) // 8 90
}
```

先用普通对象就能验证。函数创建在 with 的对象环境之内，将来查 progress55 时先碰到 local 上这个键。试着删掉该键再调用 read，会读到外层的 90。于是有了新的问题，**谁决定哪些名字预先存在？** 这就是下一篇要推导的 `scopeProperties`。

MicroApp 还要让显式 `window` 指向代理。它给不同任务分配了两个对象。一个负责参与 with 查找，一个负责提供窗口属性的读写策略。能讲清这两个对象为什么不同，就能理解很多表面偶发的串值。

### 办法 B　直接向浏览器申请另一个执行环境

```js
{
  const frame = document.createElement('iframe')
  document.body.append(frame)
  const child = frame.contentWindow
  const inParent = () => Array

  const script = child.document.createElement('script')
  script.textContent = 'window.inChild55 = () => Array'
  child.document.body.append(script)

  console.log(child.Array === Array)                   // false
  console.log(inParent.call(child) === Array)          // true
  console.log(child.inChild55() === child.Array)       // true
  frame.remove()
}
```

浏览器为同源子文档建立自己的全局环境及一套内建对象，通常把这样一套执行环境称为 Realm。上面的两个函数分别在父页面和子页面创建。把父函数的 this 换成 child，没有把它的裸名字迁到子页面。子页面自己解析脚本，才创建出使用子环境的函数。

但产品还希望阅读器能跟随宿主文档布局，菜单能在主页面显示。把整个业务放进一个可见框架会遇到视口、滚动和边界问题。本地 MicroApp 的选择是让隐藏的子窗口负责 JS，在宿主容器里显示界面。下一道难题变成了**怎样让运行在子窗口的代码找到宿主里的那棵树**。

## 6. 放在一起看，为什么还需要第三层

```mermaid
flowchart TB
  X["两个独立交付的插件"] --> J{"代码最初在哪里求值"}
  J --> W["保留宿主 Realm<br/>给经典脚本增加 with 与函数包装"]
  J --> I["建立同源 iframe Realm<br/>让子窗口执行脚本"]
  W --> P["应用对象与代理窗口分工"]
  I --> F["执行窗口与宿主渲染位置分工"]
  P --> R["可见节点最终在宿主容器"]
  F --> R
  R --> D["谁负责查询、插入和样式范围"]
  R --> L["谁记录监听、定时器、订阅和待完成操作"]
```

选择了 JS 环境，只回答了代码从哪里起步。插件还可以访问浏览器和平台交给它的其他对象。例如两边拿到同一个音量控制器，iframe 内建对象不同也无法让那个控制器自动复制。平台应当先决定它代表独立播放器还是全站共享播放器。

这一组技术用于协作式应用的兼容和资源管理，不能仅据此给不可信插件授予宿主权限。浏览器同源规则、服务端授权与平台能力边界见[信任模型研究](../research/runtime/README.md)。

## 7. 读后面几课时保留这张验收单

只改一个条件，记录阅读器、播放器和宿主三份读数。不要等卸载之后才第一次看宿主。

| 实验 | 先猜一个结果 | 去哪里检验 |
| --- | --- | --- |
| 宿主已有 90，两应用裸写 7 和 42 | 宿主那一份会改变吗 | [with 的目标对象](09-with-bindings.md) |
| 两份代码都改成显式窗口赋值 | 为什么只改一个前缀，清理结果也不同 | [同一篇，追到 injectedKeys](09-with-bindings.md) |
| 两个 iframe 都收到宿主的同一份对象 | 内建 Array 不同，能保证对象状态独立吗 | [执行窗口与对象身份](10-iframe-realm.md) |
| A 和 B 都查询 `.spot` | JS 状态各自正确，节点还会串吗 | [从执行器到文档补丁](01-sandbox.md) |
| 两份模块共用同一个依赖地址 | 请求一次能否推断只有一份进度 | [加载、缓存和求值](02-source-and-cache.md) |
| 关闭 A 后再点播放 | 为什么 B 还在运行，按钮却可能消失 | [回收边界](03-instance-and-cleanup.md)与[三条路径对照](../framework-comparison/12-sandbox-principles.md) |

建议做到这里再查规范。[with 语句](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/with)、[对象环境记录](https://tc39.es/ecma262/#sec-object-environment-records)和 [WindowProxy](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-windowproxy-exotic-object)分别解释查找、环境与窗口。MicroApp 的实现依照本地 [版本基线](07-版本基线.md)。

[下一课 · 怎样让业务代码真正用上这个视图 →](09-with-bindings.md)
