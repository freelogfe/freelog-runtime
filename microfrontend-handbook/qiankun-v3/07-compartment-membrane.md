# 07　怎样让一段普通脚本在两份窗口里运行

[课程目录](README.md)　/　第四篇 · 实现原理

先把任务缩到两行插件代码。左栏初始值是 7，右栏是 42，真实宿主页上还有同名属性 90。

```js
window.progress = initial
window.next = () => ++progress
```

让用户点击左栏。最重要的要求是两行里的 progress 必须落到同一份数据上。下面每次只增加一个能力。

## 第一次，换掉脚本拿到的窗口

把正文放到一个有 window 参数的普通函数里。第一次调用传入对象 A，第二次传入对象 B。赋值就变成分别给两个普通对象写属性。

```text
外层的 window → 宿主 90
第一次调用的参数 window → A 7
第二次调用的参数 window → B 42
```

不要急着加代理。仅凭不同调用的参数和闭包，写成 `++window.progress` 的按钮就已经能各翻各的页。

但原文写的是 `++progress`。回调查找的是一个变量，函数里只有叫 window 的参数，找不到叫 progress 的局部变量。即使把参数换成代理，引擎也没有访问该参数的理由。这就是第一个缺口。

## 第二次，在名字查找过程中插入一个对象

`with (object)` 会建立一个由对象提供名字的环境。查找到这一层时，引擎会问对象有没有正在查的属性。如果有且未被排除，这个名字就能对应到对象上的属性。

```js
// 语法示意，外层必须允许非严格脚本
with (book) {
  book.next = () => ++progress
}
```

如果 book 已经有 progress，用户点击时就会读写它。原因是函数**创建时**保留了这里的外层环境。换成在外面先定义 next，再在 with 里面调用 next，函数体中 progress 的含义不会跟着搬家。

不过假设应用第一次用裸名写入，book 自己还是空的，宿主已经有 progress。现在查到 book 却回答“没有”，写入就可能落到宿主。这是第二个缺口。

## 第三次，分开决定“在哪里找到”和“向哪里写入”

让 with 使用一个 Proxy。它背后有应用自己的存储，也能查宿主。看一次完整的 `++progress`，暂且假设 A 自己尚未写过，宿主有 90。

| 引擎正在做什么 | 代理怎样回答 | 结果 |
| --- | --- | --- |
| 查找名字 | has 看两边是否存在该键 | 宿主有，应用在这一层接住 |
| 读取旧值 | get 优先读自己的，缺少时读宿主 | 得到 90 |
| 写回新值 | set 只改自己的普通属性 | A 有了 91，宿主仍为 90 |

这三个动作是职责划分，不要求浏览器恰好各触发一次。名称查询还涉及 `Symbol.unscopables`，允许指定名字跳过对象环境。更靠近表达式的局部声明也会先被找到。

**为什么不让 has 永远返回 true？** 假设原来读了一个拼错的变量，原本应该继续向外查找，最终抛出 ReferenceError。强行认领它会把这次错误读成 undefined，还可能遮住本应找到的外层变量。反过来，两边都没有的全新名字若未被接住，非严格简单赋值又可能写到真实全局。这种技术有取舍。

## 第四次，堵住不同写法之间的缝隙

脚本还能写 this.progress、self.progress、window.window.progress。于是执行结构可以这样搭。

```text
取得本实例的代理 P
  用 P 作为普通函数的 this
    进入 with (this)
      让 window、self、globalThis 等局部名字取得 P
      执行原文，在这里创建以后的回调
```

call 决定普通包装函数收到什么 this。with 处理需要按名字查询的部分。把常用名字解构到块里，可以绕开许多重复查询。代理把几个窗口别名指回自己，沿着 window.self 取出去仍拿到 P。

还有反方向的需求。有些浏览器方法会检查接收者。读到的是原生函数，调用时却让代理当 this，可能报 Illegal invocation。运行时要有选择地把这类原生方法绑回真实对象，应用自己的函数则要保留它原有的调用方式。

## 第五次，把执行环境递给稍后才运行的脚本

真正的脚本可能要下载一段时间。若宿主只有一个“当前应用”变量，右栏先启动就会覆盖它。给每个实例一个独立的取值位置，包装代码到执行时再凭自己的编号取代理，就无需猜测此刻哪个应用活跃。销毁时撤掉位置，迟到的脚本取不到接收者就停止。

到这里可以给设计命名了。qiankun 把处理对象操作的部分称作隔离膜（Membrane），把组织脚本执行环境的部分称作隔间（Compartment）。两者合在一起能解释开头的例子，却依然管不到 `window.settings.fontSize++` 中对共享 settings 的最后一次写入。

延伸核对　[对象环境如何查询名字](https://tc39.es/ecma262/multipage/executable-code-and-execution-contexts.html#sec-object-environment-records-hasbinding-n) · [with 的语法和运行语义](https://tc39.es/ecma262/multipage/ecmascript-language-statements-and-declarations.html#sec-with-statement)

---

官方对照　[JavaScript 沙箱实现](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/internals/js-sandbox.md)

[上一课 · 环境、资源与复用](06-lifecycle.md)　|　[下一课 · ESM 全局绑定 →](08-module-bindings.md)
