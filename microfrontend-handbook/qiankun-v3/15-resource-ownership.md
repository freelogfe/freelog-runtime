# 15　同一个容器重新打开后，旧请求还有权改它吗

[课程目录](README.md)　/　第四篇 · 实现原理

右栏加载第 42 页。用户随即关掉它，重新打开另一本书的第 5 页。旧请求最后返回。此时应用名还是 reader，入口相同，容器也是那个元素。照这三个条件判断，旧内容竟然可以覆盖新页面。

## 四种身份回答四个问题

| 身份 | 它回答什么 | 为什么不足以单独使用 |
| --- | --- | --- |
| 应用名和入口 | 运行的是哪种应用 | 两个活跃实例可以同名 |
| 一份已经准备好的加载结果 | 哪些模块和函数可以复用 | 重挂后仍可能是原来那份 |
| 本次挂载 | 这一次打开的书是否仍有效 | 同一次里还可能连翻几页 |
| 本次请求 | 用户最后选择的是哪一页 | 仍需确认它所服务的挂载没有结束 |

框架内部还需要知道具体是谁持有容器。新应用可以预先请求网络资源，真正开始写入时却要等上一个使用者交还位置。切换失败后，旧清理操作也只能释放自己仍然持有的位置。

## 给右栏做一个能判断迟到结果的模型

```js
function slot() {
  let current
  return function open() {
    const owner = {}
    current = owner
    let latest = 0
    return {
      async show(task, render) {
        const n = ++latest
        const page = await task
        if (owner === current && n === latest) render(page)
      },
      close() { if (owner === current) current = undefined }
    }
  }
}
```

用同一个 open 依次打开 A、B。先让 B 完成，再让 A 的旧任务完成。前一项身份检查挡住跨挂载的旧结果。只打开一次，连续调用两次 show，第二项序号检查挡住同一挂载里的旧页码。

最后一行也要比较身份。否则迟到的 A.close 会把 B 的有效身份一起抹掉。这条规则对于成功和失败路径都适用。

## 与框架如何分工

qiankun 在手动加载路径中要安排同一份加载结果上不同操作的次序，也要协调同一个容器的竞争。它并不知道业务请求中第 42 页和第 5 页谁应该生效。上面的令牌是应用侧可以采用的设计。它没有替业务取消网络、清理旧组件或处理异常。

读到这里已经可以进入示例实现。若关心书架地址与插件自己的前进后退，另有一组从应用激活延伸到浏览器导航的选读课。

---

选读　[16 至 20　路由隔离与浏览器导航](16-routing.md)

官方对照　[loadMicroApp](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/api/load-micro-app.md) · [处理微应用错误](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/cookbook/handle-errors.md)

[上一课 · 异步上下文](14-async-context.md)　|　[下一课 · 实现 Classic 沙箱 →](21-classic-lab.md)
