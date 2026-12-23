# 24　把同一份 Vue 阅读器装入左右两栏

[课程目录](README.md)　/　第五篇 · 示例实现

前三课自己搭了模型。本课使用真正的 qiankun 3.1.0、官方 Vite 插件与 Vue。目的有三个。两栏共享同一份发布物时页码能否独立？批注能否按需加载？不同退出方式会不会改变下一次执行？

## 一　准备阅读器

在已有 Vue 3、Vite 和 `@qiankunjs/bundler-plugin` 的阅读器项目中使用下面的入口。为减少与本课无关的配置，这里用 Vue 的 h 创建节点，无需编译单文件组件。Vite 以 `/reader/` 为部署基准。运行 `vite build` 后，把产物目录挂到宿主站点的 `/reader/` 下。宿主项目需要能解析 `qiankun` 的 v3 入口。

```js
// vite.config.js
import { defineConfig } from 'vite'
import { qiankun } from '@qiankunjs/bundler-plugin/vite'
export default defineConfig({
  base: '/reader/',
  plugins: [qiankun()],
  build: { target: 'es2022', modulePreload: false }
})
```

关闭预加载只是为了更容易观察批注的第一次请求。插件负责保留构建后的入口导出，并在符合条件的 HTML 入口上加 entry 标记。

```html
<!doctype html>
<html><head><meta charset="utf-8"></head>
<body>
  <div data-reader></div>
  <script type="module" src="/main.js"></script>
</body></html>
```

```js
// store.js
import { ref } from 'vue'
export const page = ref(0)
export function turn() {
  window.progress = ++page.value
}

// notes.js，独立文件
import { page } from './store.js'
export const currentPage = () => page.value
```

下面把计数器放在模块顶层，页码却在 mount 开头重新赋值。正是这个刻意的差异，让我们能判断重开时哪些状态被保留。

```js
// main.js
import { createApp, h, ref } from 'vue'
import { page, turn } from './store.js'

let root
let generationMounts = 0
export async function bootstrap() {}
export async function mount({ container, initial }) {
  const target = container.querySelector('[data-reader]')
  page.value = window.progress = initial
  const note = ref('未打开')
  const count = ++generationMounts
  async function open() {
    const notes = await import('./notes.js')
    note.value = '批注 ' + notes.currentPage()
  }
  root = createApp({
    render: () => h('article', [
      h('span', '挂载 ' + count),
      h('strong', '页码 ' + page.value),
      h('button', { onClick: turn }, '下一页'),
      h('button', { onClick: open }, '批注'),
      h('output', note.value)
    ])
  })
  root.mount(target)
}
export async function unmount() {
  root?.unmount()
  root = undefined
}
```

## 二　书架端创建两个实例

主应用页面提供 `<section id="left"></section>` 和 `<section id="right"></section>`。宿主模块通过项目中的 qiankun 包加载阅读器。

```js
import { loadMicroApp } from 'qiankun'

const show = (id, initial) => loadMicroApp({
  name: 'reader',
  entry: new URL('/reader/', location.href).href,
  container: document.getElementById(id),
  props: { initial }
})
window.progress = 90
const left = show('left', 7)
let right = show('right', 42)
await Promise.all([left.mountPromise, right.mountPromise])

async function reopen(release) {
  await right.unmount()
  if (release) await right.unload()
  right = show('right', 5)
  await right.mountPromise
}
```

实验页用 host 模块直接调用 reopen。若要从控制台调用，可在该模块最后临时加 `window.reopen = reopen`。先等上一个操作结束再做下一个。

## 三　观察四个时刻

下面是这次重新构建后在 Chrome 159 中取得的读数。框架从本地标签 v3.1.0 的入口构建，官方 Vite 插件来自同一份检出。使用 Vite 5.4.3、Vue 3.5.30 的浏览器运行时。测试用同源本地 HTTP 服务，Vue 解析到已有的浏览器发行文件，宿主入口改指向本地构建的 qiankun 模块。没有连 Freelog 线上服务。

| 顺序 | 操作 | 左栏 | 右栏 | 宿主 progress |
| --- | --- | --- | --- | --- |
| 1 | 两栏挂载完成 | 第 1 次，7 页 | 第 1 次，42 页 | 90 |
| 2 | 点左栏下一页，再点批注 | 8 页，批注 8 | 42 页 | 90 |
| 3 | 等待 reopen(false) | 8 页，批注 8 | 第 2 次，5 页 | 90 |
| 4 | 等待 reopen(true) | 8 页，批注 8 | 第 1 次，5 页 | 90 |

服务端记录里，首次挂载没有请求 notes 分块，点击批注后才出现。普通重开命中复用。主动结束右侧加载结果以后，再开时重新请求了入口和相应脚本。最后两边卸载并销毁，两个容器均不再包含阅读器，宿主值仍为 90。

这里的“批注 8”是点击时读取的快照。它没有注册持续更新。第 22 课先打开批注后再翻页，验证的是导入绑定本身。这两种观测不要混为一谈。

## 四　根据失败现象决定先读哪一处

- 一次也挂不上，先核对最终入口有没有导出三个函数，见第 25、28 课。
- 窗口进度互相覆盖，先追全局视图，见第 26 课。
- 窗口值独立，批注却读错，检查两个入口最终指向的模块记录，见第 27 课。
- 重挂后显示旧书，先看挂载参数与初始化位置，见第 28 课。

本次读数覆盖这个生产构建与本地页面。它不代表开发热更新、所有浏览器、跨域部署或真实支付授权都已验证。

---

官方对照　[接入 Vite 应用](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/cookbook/prepare-a-vite-app.md) · [运行多个微应用实例](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/cookbook/run-multiple-instances.md)

[上一课 · 循环与初始化](23-cycle-lab.md)　|　[下一课 · 入口和流式加载 →](25-source-entry.md)
