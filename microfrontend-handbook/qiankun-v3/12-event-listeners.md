# 12　点一次批注，为什么有时没反应，有时响两次

[课程目录](README.md)　/　第四篇 · 实现原理

一次点击可以同时触发浏览器原生监听、框架组件回调和宿主页安装的快捷操作。它们甚至可以共用一个函数。清理之前要先知道到底有几份登记。

## 先画事件的真实路径

```text
按钮 → 菜单 → 左栏容器 → 宿主 body → document → window
```

这是一个普通冒泡点击的简化路径。捕获监听从上往下观察，冒泡监听则从目标向外。把菜单移到真实 body 的另一个分支，原来路径上的左栏容器就消失了。无论创建组件时用的是哪一份 window，这条 DOM 关系都不会自动修复。

Vue 常见的元素事件会在节点上保留稳定的调用入口，更新时替换内部要调用的处理函数。React 现代事件系统中的许多事件借助根容器或 Portal 容器上的委托处理。React Portal 的组件层传播还可以沿 React 树继续。不能仅凭原生父节点推断所有组件回调，也不能把这些注册都算到 window 上。

## 再看浏览器怎样认出一份登记

同一目标上，事件类型、回调对象和 capture 决定一次移除能否匹配。内容一样的两个箭头函数依然是两个不同对象。业务的回调如果经过包装，浏览器实际保存的还可能是另一个函数。

```js
const target = new EventTarget()
let calls = 0
const f = () => calls++
target.addEventListener('note', f)
target.addEventListener('note', f)
target.dispatchEvent(new Event('note')) // calls 为 1
target.removeEventListener('note', f)
target.dispatchEvent(new Event('note')) // 仍为 1
```

想象 A 和 B 都把同一个宿主函数 f 注册在同一个真实窗口上。各自的记录表里各有一条，浏览器却可能只有一条。B 退出时删除它，A 的记录还在，浏览器已经不再回调。

如果业务要求每个实例独立消费，可以让每个实例持有自己的转发函数，移除时按实例找到准确引用。如果业务要求整个页面只消费一次，则由共享服务登记一次、维护订阅者。两种设计会改变回调次数，不能混用。

## 排查顺序

看点击的 composedPath，看是节点监听、根委托还是窗口监听，再检查相同的挂载是否重复注册。qiankun 窗口补丁只能处理经过它的登记。组件根卸载、document 上的监听以及宿主共享服务的取消仍有各自的责任人。

---

官方对照　[JavaScript 隔离](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/concepts/js-sandbox.md)

[上一课 · 样式隔离](11-css-lifecycle.md)　|　[下一课 · 副作用清理 →](13-async-effects.md)
