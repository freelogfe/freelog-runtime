# 04　ES 模块已经隔离了变量，为什么还会串页

[课程目录](README.md)　/　第二篇 · 技术背景

把阅读器改成三个原生模块。目录从 store 拿页码，用户点开批注时再载入 notes。两个地方都需要同一个实时页码。

```js
// store.js
export let page = window.progress
export function turn() { page++ }

// main.js
import { page, turn } from './store.js'
export const next = () => { turn(); return page }
export const openNotes = () => import('./notes.js')

// notes.js
import { page } from './store.js'
export const read = () => page
```

先想两个问题。main 执行过 next 后，为什么 notes 能读到新值？同一个阅读器开两次时，为什么这种本来有用的共享会变成故障？

## 浏览器先建立关系，再运行正文

第一步是找到模块。浏览器以引用者的地址解释相对路径，递归发现静态依赖。普通动态 import 要等程序执行到那一步才参与。

第二步是链接。main 里的导入名字 page 和 store 里的导出绑定建立联系。可以把它想成“去 store 那里观察这一格”。导入方不能直接给导入绑定重新赋值，store 自己却能更新这个变量。

第三步是求值。store 读取一次 window.progress 初始化 page。以后 turn 修改的是模块内部的 page。已经链接的多个读者都能观察到变化。过去创建的数字副本则不会跟着变。

## 同一个文件，能不能有两份执行结果

在同一份文档中，对于同一种普通 JS 模块，解析后的 URL 是浏览器复用模块的重要依据。两次新建组件、两次调用 mount，都不自动改变模块地址。

```text
/reader/main.js?side=left   ── ./store.js ──┐
                                            ├── /reader/store.js
/reader/main.js?side=right  ── ./store.js ──┘
```

从这两个入口计算相对地址，结果相同。入口上的查询参数不会自动传给另一个相对文件。因而即使入口各执行一次，仍可能只有一个 page。

这里要分清**下载缓存**和**模块记录**。前者可以让两个请求共用响应内容。后者包含已经建立的绑定和执行状态。清掉 HTTP 缓存并不能让一个仍在运行的文档忘掉已经执行过的模块。

## 两种脚本放在一起看

| 浏览器规则 | 经典脚本 | ES 模块 |
| --- | --- | --- |
| 顶层环境 | 同一页面的普通脚本共享全局环境，全局 var 与 let 的属性表现不同 | 各模块有自己的环境，顶层变量不会因此变成窗口属性 |
| 顶层 this | 浏览器主文档的顶层通常为 window | undefined |
| 语法 | 可以是非严格或严格代码 | 总是严格，静态 import 和 export 只能在模块顶层 |
| 取得依赖 | 常见的是全局约定、打包器内部加载，也可以调用动态 import | 浏览器链接模块图，导入观察导出绑定 |
| 重复加载 | 两个普通外部脚本标签可以让同一段程序执行两次 | 同一模块记录通常只求值一次 |
| 入口交出能力 | 常见为窗口上的对象 | 模块命名空间里的具名导出或默认导出 |

回头看第一行 `export let page = window.progress`。右边的 window 在模块内部没有声明时，仍可找到宿主窗口。左边的 page 属于模块，所有引用同一记录的应用又会读到同一格。要实现两栏独立，**外部窗口引用和内部模块状态都要处理**。

---

官方对照　[原生 ESM 支持](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/concepts/esm-sandbox.md) · [接入 Vite 应用](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/cookbook/prepare-a-vite-app.md)

[上一课 · 名字、属性和 this](03-sandbox.md)　|　[下一课 · 组件树、DOM 与 CSS →](05-dom-css.md)
