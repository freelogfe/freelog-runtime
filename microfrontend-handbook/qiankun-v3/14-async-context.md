# 14　await 之后，为什么函数还知道页码，服务却认错了人

[课程目录](README.md)　/　第四篇 · 实现原理

左栏和右栏共用一个保存批注的服务。左栏先请求，右栏后请求，返回的顺序刚好相反。想在宿主设置一个变量 current 表示当前应用，看看它会怎样失效。

```js
let current
async function save(name, pending) {
  current = name
  await pending
  return [name, current]
}
```

让 A 等待一个暂不完成的 Promise。B 随即调用 save，先完成自己的请求。最后才放行 A。

| 时刻 | 当前函数里的 name | 共享变量 current |
| --- | --- | --- |
| A 运行到等待处 | A | A |
| B 写入并继续执行 | B | B |
| A 恢复 | A | B |

await 没有抹掉 A 自己的环境。真正变化的是外面那份可被两边覆盖的存储。即使 JavaScript 在同一个线程中一次只执行一段，这几段也会交错。

## 两个容易混为一谈的问题

**回调还能找到谁的 window？** 如果回调在 A 的经典包装里创建，闭包可以保留它的名字查找路径。如果它定义在 A 的模块里，仍可以访问这份模块的局部绑定。

**宿主服务能知道调用者是 A 吗？** 两边拿到的如果是同一个宿主函数，该函数的局部变量属于它自己的定义环境。调用它不会自动把 A 的身份传给它。

可以在创建服务接口时绑定身份。下面是应用层设计示例。

```js
function notesFor(session, service) {
  return async text => {
    const result = await service.save(session.bookId, text)
    if (session.closed) return
    session.render(result)
  }
}
```

只要每次挂载有自己的 session，函数就能认出一份后来已经关闭的界面。请求在服务端是否已经生效是另一回事，丢弃界面更新不能撤销已提交的业务。

## 为什么只包装 Promise.then 不够

显式调用 then 时有机会捕获并恢复调用者信息。原生 async 函数暂停和恢复由语言内部的 Promise 机制安排，不能假设它会逐次调用你改写的那个公共方法。事件回调、第三方队列、先前保存的函数又各有入口。

因此需要分开处理词法环境和业务归属。让实例身份跟随服务方法或资源句柄，可以保留浏览器原有调度顺序，也不用猜测上一段刚执行的代码属于谁。

---

官方对照　[应用间共享状态与通信](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/cookbook/communicate-between-apps.md)

[上一课 · 副作用清理](13-async-effects.md)　|　[下一课 · 实例所有权 →](15-resource-ownership.md)
