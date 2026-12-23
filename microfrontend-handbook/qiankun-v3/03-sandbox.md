# 03　读懂经典脚本，先区分名字、属性和 this

[课程目录](README.md)　/　第二篇 · 技术背景

阅读器作者写下了三种读取页码的表达式。直接在一个普通脚本顶层运行它们，可能都返回 7。

```js
window.progress
progress
this.progress
```

如果只看结果，很容易以为浏览器把后两种写法都偷偷改成了第一种。换个执行位置就能看出区别。

## 一次让三个值不同的实验

在普通页面的控制台执行下面这段代码。所有值都是函数内部的，不会改动页面本身。

```js
(() => {
  const progress = 11
  function read(window) {
    return [window.progress, progress, this.progress]
  }
  return read.call({ progress: 33 }, { progress: 22 })
})()
```

结果是 `[22, 11, 33]`。按表达式从左往右看。

- **window.progress**。先在函数参数中找到 window，拿到值为 22 的那个对象，再取它的属性。window 这个名字可以被局部声明覆盖。
- **progress**。在当前函数中找不到这个变量，沿函数定义时的外层环境找到 11。引擎没有理由枚举所有参数对象里的属性。
- **this.progress**。read 是普通函数，这次调用通过 call 指定了接收者，因而读到 33。把它改写成箭头函数，this 的来源又会变化。

现在可以回答一个很实用的问题。假如你只能控制调用方传入的 this，能保证第三方库用另两种写法时也看见指定对象吗？上面的三个数字已经给出了反例。

## 同一个回调，为什么换个地方调用也不改作用域

阅读器初始化时创建翻页回调，过了十秒才由浏览器触发。引擎保存的是回调定义处可以访问的绑定。它没有等到点击时才根据“当前是左栏还是右栏”重建外层作用域。

```js
function reader(window) {
  return () => ++window.progress
}
const a = reader({ progress: 7 })
const b = reader({ progress: 42 })
// 依次调用 a()、b()、a() 得到 8、43、9
```

两次调用 reader 建立了不同的局部环境。哪怕交替执行，两个回调也一直能找到自己的对象。把一个已经定义好的业务函数传进 reader 再调用，则不会重新建立那个业务函数的外层环境。

## 为什么以前常见一份全局构建

经典脚本可以按标签顺序加载。后一个脚本要使用前一个脚本提供的库，常见做法是约定一个全局属性。UMD 构建在浏览器采用全局导出分支时，就会把一组能力交给某个全局名字。

这也带来了共存问题。左右两栏都加载同一个阅读器，若都向真实窗口写 `Reader`，后写入的一方会覆盖前一方。架构需要做到“每栏依然看得见自己的 Reader，宿主还保留自己的属性”。

最后记住一个限制。经典脚本可以选择严格模式。`with` 只有在非严格语法环境中才允许使用。经典脚本并不天然等同于 with。下一课会看到模块连这个选择都没有。

---

官方对照　[JavaScript 隔离](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/concepts/js-sandbox.md) · [接入 Webpack 应用](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/cookbook/prepare-a-webpack-app.md)

[上一课 · HTML 与脚本执行时机](02-loader.md)　|　[下一课 · ES 模块的作用域和身份 →](04-esm.md)
