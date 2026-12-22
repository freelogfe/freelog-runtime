# 05 DOM、动态资源和 CSS 作用域

[目录](README.md) · [上一篇 · ESM](04-esm.md) · [下一篇 · 导航与退出](06-lifecycle.md)

页面有宿主工具栏和阅读器。阅读器里弹出一个下拉菜单，组件把菜单 append 到 body，又往 head 加了一条样式。三个动作要分开追踪。

1. 查询返回的是哪个根？
2. 资源插入点由谁接管？
3. 样式选择器最后能命中哪些元素？

## 1. document 的外观看起来像什么

[document 代理](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L172) 缓存部分方法的包装，调用真实方法时保留合法的 Document 接收者。以下以 `<main>` 为容器、入口声明完整 head 为例。

| 表达式 | 这一版的处理 | 对应用的影响 |
| --- | --- | --- |
| `document.body`、`document.querySelector('body')` | 返回当前容器 | 菜单追加到 main，仍受它的 overflow 和层叠上下文影响 |
| `document.head`、`document.querySelector('head')` | 查容器中的 qiankun-head | 接入 CSS-in-JS 时必须有相应插入点 |
| `document.querySelector('#outside')` | 交给真实 document 查询 | 本轮确实找到了宿主元素 |
| `document.querySelector('body .item')` | 没有命中精确的 body 特判 | 不能推断它等价于在容器内查 .item |
| `container.querySelector('.item')` | 以传入元素限制查找范围 | 两个阅读器有相同 class 时可分别选中 |

单独创建沙盒和主框架加载 HTML 的 head 准备路径不同。主框架[明确传入 provisionContainerHead 为 false](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L239)，等待流式入口生成。拿到真实错误 `container-head-missing` 时，先查 HTML 有没有对应标签、访问发生在哪个分片、容器有没有被重建。不要靠加一个固定延时掩盖时序。

## 2. 动态插入时，谁是资源所有者

```js
const style = document.createElement('style')
style.textContent = '.note { color: orange }'
document.head.appendChild(style)
```

第一行创建普通 DOM 对象。决定本次动态资源处理的关键是第三行运行时的插入点。[common.ts](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/common.ts#L239) 的规则可以简化为以下决策。

- 命中了框架已处理的原生直通标记，保持原生插入，避免流式管线再次改写。
- 真正的接收者没有登记为受管插入点，或节点不属于要处理的资源标签，交回原生操作。
- 插入的是有目标资源直接子节点的 DocumentFragment，按顺序拆开，逐个走相同逻辑。不能把这条分支扩大为对任意嵌套子树的递归扫描。
- 命中受管 script、link、style，取接收者的沙盒配置，在元素上记录归属。移动到另一个受管插入点时可重新归属，供 removeChild 和 CSSOM 继续识别。

这解释了为什么同一段 SDK 在初始化时拿到哪个 head 很关键。SDK 若把一个旧 head 缓存在模块变量，复挂时继续往旧节点写，当前容器即使已经准备好也未必收到样式。诊断时记录 `head.isConnected`、`container.contains(head)`、资源标签所在父节点和实际请求。

## 3. 样式要测两个方向

```js
loadMicroApp(spec, { sandbox: { styleIsolation: true } })
```

[默认值](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/index.ts#L253) 为关闭样式隔离。JS 沙盒开启与 CSS 是否重写是不同开关。打开后，[作用域根](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/container.ts#L23) 从 appName 生成。下面是一条常规样式的简化结果。

```css
@scope ([data-name="alpha"]) {
  .note { color: orange }
}
```

[style.ts](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/style.ts#L134) 处理相对资源、导入、动画命名和作用域。`@font-face`、`@namespace` 等有提取到作用域外的处理。[link.ts](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/assets-transpilers/link.ts#L268) 在受管外链样式路径中保留原标签身份，暂时去掉原 href，转换后填入 Blob URL，失败要派发错误。另有 [CSSOM 与样式文本补丁](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L701)，应分别测试 style 文本与 insertRule。

单向的作用域约束只限制被处理的子应用规则。真实宿主里已有的全局选择器、继承属性和 CSS 变量仍要单测。[实验](../framework-comparison/03-browser-lab.md)在宿主节点与子节点使用相同 class，用子应用静态 padding-top、动态 padding-right 测向外命中，用宿主 border-left 测向内命中。开启后宿主不再得到两项 padding，子节点仍然收到 7px 的边框。

## 4. 两个独立沙盒能否用同一份应用名

[实验 q-twins 与 q-siblings](../framework-comparison/03-browser-lab.md) 使用两个兄弟容器，ESM 入口完全相同，各自在自己的 head 追加 `.dyn49`。第一份写底边距 10px，第二份写 20px。

| 名字 | 第一份看到 | 第二份看到 | 卸载第二份后，第一份看到 |
| --- | --- | --- | --- |
| alpha 和 alpha | 20px | 20px | 10px |
| alpha 和 beta | 10px | 20px | 10px |

两组都生成两份 JS 求值结果，入口模块请求只有一次。第一组两个作用域选择器都匹配两个根，后插入的同权重规则生效。第二组只改了应用名。如果根本没测同名并行，只做宿主与子应用的单向污染测试，就发现不了这个差异。

由此可以提出两条明确的设计条件。允许同名并行的系统，需要每个实例独立的样式标识。允许父子嵌套的系统，还要定义父范围何处截止。兄弟隔离通过不能证明祖先规则不会命中后代。后者属于待测情形。

## 5. 把异常定位到一层

| 现象 | 优先查 |
| --- | --- |
| 弹层 DOM 创建了但显示不全 | 真实父节点、祖先裁切、层叠上下文、定位参照物 |
| 同时挂两个实例后样式串了 | data-name、注入顺序、作用域内容和两个容器是否嵌套 |
| 组件拿到了另一个实例的根 | 查询是否从业务 container 开始，选择器是否被特判 |
| 第二次打开缺动态样式 | [重接动态样式](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/dynamicAppend/forStandardSandbox.ts#L800)、旧 head 引用及移除记录 |

[下一篇 · 谁决定应用该不该继续运行](06-lifecycle.md)
