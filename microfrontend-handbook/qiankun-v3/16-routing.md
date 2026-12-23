# 16　地址变化时，谁决定阅读器该不该出现

[课程目录](README.md)　/　第四篇 · 实现原理　/　选读

这一组选读课把同页运行的结论应用到路由。前半讨论 qiankun 的应用激活，后半是书架可以额外实现的路由设计。先给两个问题各自找一个主人。

- 浏览器从 `/library` 进入 `/books/17`，左栏是否应该出现阅读器？
- 已经在阅读器里了，用户从第 7 页跳到第 8 页，是否应该增加一条浏览器历史？

## 从地址到应用集合

给左栏一个规则，路径以 `/books/` 开头就需要阅读器。地址变化时，调度器重新计算规则。把之前和现在需要的应用相比较，可以知道谁该离开、谁该进入、谁继续保留。

| 上一个地址 | 下一个地址 | 阅读器发生什么 |
| --- | --- | --- |
| `/library` | `/books/17` | 从不匹配到匹配，需要激活 |
| `/books/17` | `/books/18` | 两次都匹配，不能靠激活规则保证重建 |
| `/books/18` | `/library` | 离开匹配范围，安排卸载 |

第二行尤其容易漏。应用仍然活跃，但内容需要换书。阅读器自身的路由器或宿主提供的数据通道必须理解这次变化。

浏览器调用 pushState 时会写入历史，却不会立即为本次写入派发普通 popstate。要让地址写入也参与调度，路由系统需要对程序发起的写入补充感知。浏览器自己的前进后退又有事件通知路径。两种来源最后都要回到激活判断。

## 右栏为什么不必注册路由

“对照阅读”由按钮打开，业务不要求它改变地址。用手动加载句柄可以独立管理这部分界面。但如果阅读器内部继续使用真实 history，右边的翻页照样可能新增浏览器条目。

所以要区别“谁要求它出现”和“它出现后把自己的导航写到哪里”。内置的历史监听清理也不等于给每个应用分配一条历史栈。下一课从后一个问题开始设计。

浏览器依据　[pushState](https://developer.mozilla.org/en-US/docs/Web/API/History/pushState) · [popstate](https://developer.mozilla.org/en-US/docs/Web/API/Window/popstate_event)

---

官方对照　[registerMicroApps](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/api/register-micro-apps.md) · [start](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/api/start.md)

[上一课 · 实例所有权](15-resource-ownership.md)　|　[下一课 · 插件历史 →](17-virtual-history.md)
