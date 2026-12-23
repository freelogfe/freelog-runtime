# 09B　同一个 Vue 项目，为什么开发和打包后表现不同

[课程目录](README.md)　/　第四篇 · 实现原理　/　选读

Vite 开发时，浏览器经常直接请求不同源文件对应的模块。生产构建可以把多个源文件合成一个分块，也可以把某一部分单独拆出去。沙箱接到的是构建工具实际交付的文件。因此看见同一份业务源码，仍然需要问浏览器实际拿到了几个模块。

## 从一个互相引用的例子开始

```js
// a.js
import './b.js'
export function current() { return window.progress }

// b.js
import { current } from './a.js'
export const first = current()
```

从 a 进入。浏览器链接时已经准备好 current 这个函数声明。运行 b 的正文时，它可以调用 current。原本函数直接读取全局 window。

给 a 注入局部 window 后，函数看到的名字来源变了。a 的正文可能还没有机会完成对局部 window 的初始化。于是出现“函数已经存在，函数里用的值还不可读”的组合。

| 最终交付的结构 | 第一次读取时应核对什么 |
| --- | --- |
| a 和 b 分别交付 | b 是否在 a 的局部窗口初始化之前调用了 current |
| 合为一个分块 | 注入的声明是否已位于 first 的求值之前 |
| 构建后又拆成两块 | 原来的依赖环是否重新出现在交付物中 |

这是一条排查推演。构建器可以消除、内联合并或重新排列代码。仅凭文件数量不能断定错误一定发生。

## 为什么开发时还有样式和热更新问题

Vite 开发服务器可能把 CSS 包装成 JS，在模块顶层调用客户端接口更新样式。qiankun 为 Vite 客户端提供适配，将受管样式交给应用自己的文档入口，同时不启动原有的 HMR 连接。修改后要通过重新加载验证，不能把未热更新当成模块图连错。

假如第一次显示正常，关闭再开却没样式，先对照两个时刻。旧的 style 节点是否随虚拟 head 被清空？复用的模块顶层有没有重新执行，受管样式是否走了恢复路径？这三者的答案可以不同。

## 接入时抓住三个证据

1. 打开实际的入口 HTML，确认浏览器得到哪些脚本，哪一个承担应用导出。
2. 比较开发和构建产物中那条具体的依赖边。检查读取发生在模块顶层还是 mount 之后。
3. 暂时把依赖本次环境的读取移到挂载后。如果异常消失，继续验证初始化时序，不能只靠改变分块策略长期掩盖它。

第 24 课给出一份能实际构建的 Vue 阅读器，届时再看入口文件、异步分块和重新挂载的记录。

---

官方对照　[接入 Vite 应用](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/cookbook/prepare-a-vite-app.md) · [@qiankunjs/bundler-plugin](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/ecosystem/bundler-plugin.md)

[上一课 · 静态导入、动态导入与循环](09-module-graph.md)　|　[回到主线 · 文档视图和弹层 →](10-dom-ownership.md)
