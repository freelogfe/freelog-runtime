# 26　沿着一次 progress 写入追踪经典沙箱

[课程目录](README.md)　/　第六篇 · 框架源码分析

用第 21 课的两行插件原文当作观察对象。准备一个外部普通脚本，在应用的窗口写 progress，再创建读裸名的回调。下文讨论默认开启的标准沙箱。纯 ESM 入口不一定会经过这条经典包装路径。

## 第一个对象，谁持有窗口

[createSandbox](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L233-L330) 创建管理装卸的控制器，内部建立 StandardSandbox。再看 [StandardSandbox 创建保留属性](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/StandardSandbox.ts#L26-L85)。window、self 和 globalThis 的 getter 都能把引用送回本隔间的全局视图。top 和 parent 在宿主自己被嵌套时有例外。

构造过程会进入 [Compartment](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L90-L120)。下面这次登记解决了一个第 21 课模型绕开的实际问题。

```ts
nativeGlobal[this.id] = this.membrane.globalThisView;
```

教学代码可以同步执行 start.call(view)。外部 Blob 脚本以后才由浏览器运行，它拿不到转换函数里的局部变量。实例槽位给未来的脚本留了一条找到原代理的路径。这里要看 `this.id` 是否随隔间不同，而非只对比应用名字。

## 第二个对象，浏览器最终执行哪一段代码

沿 [Classic 资源转换](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/script.ts#L214-L241) 追踪 codeFactory 和创建对象 URL 的位置。转换后的正文来自 [prepareClassicScript](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L319-L331)。在调试器里把返回的长字符串分成四段看。

| 观察位置 | 将它移除可能发生什么 |
| --- | --- |
| 从真实窗口读取实例槽位，缺失时返回 | 迟到的脚本可能在实例销毁后仍继续运行，非严格函数还可能退回真实全局 |
| 普通函数的 call 接收者 | 入口的 this 不再指向应用视图 |
| with(this) | 普通裸名失去询问代理的机会 |
| globalObjectOptimizer 生成的局部解构 | 高频名字要走不同的查找路径，也失去原本的局部绑定安排 |

可见外层函数负责安全地取得本次接收者，内层环境负责真正运行插件文本。即使页面同时下载几份脚本，每份包装也知道自己应该到哪个槽位取值。

## 第三处，谁拥有最后的 8

打开 [Membrane 的代理处理器](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/membrane/index.ts#L152-L269)。关注四个名字，`membraneTarget` 是应用目标，`incubatorContext` 提供宿主能力，`modifications` 记录经过的写入，`latestSetProp` 记录最近的键。

1. 执行 `window.progress = 7` 时，在 set 停下。普通可写键进入本地目标。锁定状态、共享白名单、宿主属性描述符都可能改变处理方式。
2. 调用按钮的 `++progress` 时，看 has 对应用和宿主做的查询。再查 get 从哪一边取值，最后看 set 改了哪个对象。不要把命中 has 当成某次值已经写入。
3. 再试 `window.settings.fontSize++`。若 settings 是宿主提供的普通对象，最后改的是它的 fontSize。窗口代理处能看到取 settings，却不会因为内部写入就收到同名的 set。

源码还会对部分原生方法重新绑定，对运行时内部键做特殊处理。普通应用属性的读写规则并不能推及所有窗口属性。

## 一个值得单独验证的 var 例子

假设宿主有可写属性 level。经典包装内部写 `var level = 7`。var 的声明属于包装函数，但初始化的赋值还要按执行位置解析名字。with 比函数变量环境更靠近这次赋值，代理有机会因为宿主已有 level 而认领它。换成块内 let，局部词法绑定又会先接住名字。

因此观察“var 落在哪里”时，要同时看声明建立在哪里、初值写进谁、下一份脚本能否读到同一个值。只看第一份脚本最后打印的数字很容易误判。

最后查 [dispose](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts#L275-L295)。对照构造时的槽位登记、代理和模块引擎，说明哪条路径阻止了新执行，哪条路径阻止了继续通过旧代理访问。

---

官方对照　[JavaScript 沙箱实现](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/docs/zh-CN/internals/js-sandbox.md)

[上一课 · 入口和流式加载](25-source-entry.md)　|　[下一课 · 模块引擎 →](27-source-esm.md)
