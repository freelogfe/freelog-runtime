# 23　用两个互相导入的文件验证循环与初始化顺序

[课程目录](README.md)　/　第五篇 · 示例实现

第 22 课留下一个明确的失败分支。build 在访问路径上再次遇到自己就拒绝继续。这一课把环简化成两个节点，亲手给其中一条边留个名字。

我们还要做一次只改变调用时刻的对照。前后两次使用相同的连接关系，区别在于第二个模块是立即读取，还是先导出函数供稍后读取。

## 实验代码 E　把返回第一份模块的边接起来

单独使用现代浏览器的空白页面也能运行这一段。需要浏览器支持动态新增的 import map。两个文件的字符串都只来自本课给定的文本。

```js
async function tryCycle(early) {
  const key = 'back-' + crypto.randomUUID()
  const make = code => URL.createObjectURL(
    new Blob([code], { type: 'text/javascript' })
  )
  const second = make(
    'import { read } from "' + key + '";' +
    (early ? 'export const result = read()' : 'export const result = () => read()')
  )
  const first = make(
    'import { result } from "' + second + '";' +
    'const window = {progress: 7};' +
    'export function read() { return window.progress }' +
    'export { result }'
  )
  const map = document.createElement('script')
  map.type = 'importmap'
  map.textContent = JSON.stringify({ imports: { [key]: first } })
  document.head.appendChild(map)
  try {
    const ns = await import(first)
    return early ? ns.result : ns.result()
  } finally {
    map.remove()
    URL.revokeObjectURL(first)
    URL.revokeObjectURL(second)
  }
}
console.log(await tryCycle(false))
try {
  await tryCycle(true)
} catch (error) {
  console.log(error.name)
}
```

运行时创建第二个文件在先，第一个文件在后。second 里面写的是一个临时名字，first 里面已经可以填入 second 的真实地址。两者准备完成才把名字登记到文档里。此后由浏览器沿环链接。

## 为什么一次读到 7，一次却是 ReferenceError

| 时刻 | 延后调用 | 立即调用 |
| --- | --- | --- |
| 链接 | 两边都能引用 read 函数 | 一样 |
| 先执行 second | 创建一个稍后才读值的函数 | 立刻调用 read |
| 此时 first 内的局部 window | 尚未初始化，但没有读取 | 在初始化前被读取，求值失败 |
| first 正常求值后 | result() 返回 7 | 已经没有正常结果 |

这就是为什么解决了循环依赖的地址问题，仍可能遇到由局部窗口声明引起的时序问题。若第一个实验就失败，先检查浏览器能力和模块映射是否成功，不要把所有异常归为暂时性死区。

## 如何把办法扩展到第 22 课

遇到 active 中的目标时，记录临时名与目标原始 URL 的对应关系，向当前引用者返回临时名。等最外层 build 得到可执行地址，所有已经发布的目标都可以从 published 查回地址。先把尚未登记的映射加进文档，再做原生 import。

这段实验只实现两节点的连接过程。真正的并发加载器还要解决多入口、同一依赖同时被发现、多个环共享节点、声明冲突以及销毁过程中仍有下载完成的问题。第 27 课会回到真实引擎。

---

官方对照　[浏览器支持](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/guide/browser-support.md)

[上一课 · 实现 ESM 加载器](22-esm-lab.md)　|　[下一课 · Vue 双栏实测 →](24-vite-reader.md)
