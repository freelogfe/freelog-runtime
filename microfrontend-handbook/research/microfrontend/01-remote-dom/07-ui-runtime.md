# 哪些故障能留在运行时解决

[双项目结果](07-ui-runtime.validation.md) · [原生镜像原理](06-native-dom.md) · [插件权限设计](08-controlled-plugins.md) · [专题入口](README.md)

本页追踪实验附件的 `serve.mjs`、`bridge/worker.js`、`bridge/host.js` 与 `test.mjs`。两个项目从未引入这几个文件。调试时先找到**最早不一致的一步**，例如 URL 已经改变之后，下一步可能仍在等待 CSS。

## 1. 启动时镜像一份文档的两个区域

```text
真实页面                                  Worker 代理文档
#shell
└─ Shadow Root
   ├─ 初始样式区                           由 index.html 提取
   ├─ 动态样式区        ← 根 ID h ─────── document.head
   └─ 页面区            ← 根 ID b ─────── document.body
      ├─ #app                               ├─ #app
      └─ 弹层与临时节点                      └─ Teleport 或 Portal
```

平台先安装 Shopify 的 [DOM 环境与节点钩子](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/polyfill/hooks.ts)，用 [connectRemoteNode 和 setRemoteId](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/elements.ts)分别登记 head、body。在连接完成后创建 #app，安装其余接口，最后动态导入 Vite 生成的入口。这样框架在模块初始化阶段拿到的就是这份文档。

脚本自己维护节点 ID 与实例。主线程没有第二棵 Vue 或 React 组件树。动态样式区和页面区各自有独立的孩子顺序，不能在中间插入运行时自己的装饰节点。否则按下标删除容易删错对象。

## 2. 路由和动态 CSS 有多深的关联

```mermaid
sequenceDiagram
  participant A as 应用路由
  participant W as Worker 环境
  participant H as 主线程
  participant C as 浏览器资源加载
  H->>W: 转发内部链接点击
  W->>A: 在代理目标上重新派发
  A->>W: 动态导入 Editor
  W->>H: Vite 创建 link 并插入 head
  H->>C: 获取同一份 Editor CSS
  C-->>H: 返回样式文本
  H->>H: 写入当前实例样式区
  H-->>W: 按节点 ID 返回 load
  W->>A: 继续执行页面模块
  A->>W: 创建表单和组件库样式
  W->>H: 批量提交 DOM
```

图中省略了 history 写入时刻，因为两套应用切换路由的时机不同。

1. **地址初始化**　Worker 原生 location 指向脚本，也没有当前站点的 history。宿主提供实际 URL、state 和 length。代理 pushState、replaceState 先更新本地视图，再交给真实页面写入。宿主后退和前进时用 popstate 反向更新。参考 [Vue Router 历史模式](https://router.vuejs.org/guide/essentials/history-mode.html)和 [BrowserRouter](https://reactrouter.com/6.30.2/router-components/browser-router)。
2. **资源等待**　[Vite 5.4.21 的动态导入辅助逻辑](https://github.com/vitejs/vite/blob/v5.4.21/packages/vite/src/node/plugins/importAnalysisBuild.ts)会为关联 CSS 插入 link 并等待加载。代理 link 需要反射 rel 和 href。主线程识别本实验的 CSS 文件，读入并插到对应位置，再通知原来的代理 link。只放一个相同外观的样式节点仍可能让导入一直挂起。
3. **回退路径**　关闭 CSS 加载回执，Vue 保留首页地址，React 已进入 `/editor?book=42`，两者都没有编辑表单。这说明不能只观察 location 来报告“路由已经成功”。

本原型限定同源本地资源。真实平台还需要校验请求、失败时派发 error、处理取消和版本化资源基址。代理 history 也未完整模拟浏览器对无效 URL、状态克隆、历史长度和滚动位置的行为。多主题或多插件时只能由宿主决定顶层地址的写入者。

## 3. 两种样式链路分别验证

### Element Plus

全量 [Element Plus 样式](https://element-plus.org/en-US/guide/quickstart.html#full-import)中含有文档根变量。在 Shadow Root 内，普通 :root 规则无法按原站方式作用到内部文档。原型把这些规则映射到 :host，将本次业务的 body 选择器映射到镜像页面区。

撤掉转换，按钮仍能完成保存，主按钮背景从 `rgb(64, 158, 255)` 变成透明。对照程序必须读取真实 computed style。这也解释了为何“组件挂载成功”对样式测试不够。

目前只用有限的字符串替换处理这两份输入。生产环境需要正确解析选择器，保留媒体规则和层叠顺序，按原始 CSS 地址重写相对 url()、字体和 @import，审查来自外部作者的规则。把外部 CSS 变成内联样式还会碰到 CSP。

### Ant Design

ConfigProvider 改变 colorPrimary 后，[CSS-in-JS 的动态样式工具](https://github.com/react-component/util/blob/v5.43.0/src/Dom/dynamicCSS.ts)会创建、查找、排序和更新 style。实验为 style 单独实现文本写入，保留哈希属性和兄弟顺序。真实按钮的背景从 `rgb(19, 109, 101)` 切为 `rgb(174, 80, 43)`。

仅禁用运行期生成的 style，编辑页的独立 CSS 仍然能把上边框切成棕色，主按钮却回到浏览器默认色。因此必须有两个独立断言，才能区分 Vite 分块样式和组件库运行时样式是否分别成功。

## 4. 表单提交发生在两条时间线上

真实浏览器先激活 submit 按钮，再分发 submit 事件。平台在真实表单上同步取消本次原生提交，将输入快照与提交事件按顺序发给 Worker。代理表单照常运行 ElForm.validate 或 [rc-field-form 的提交处理](https://github.com/react-component/field-form/blob/v2.4.0/src/Form.tsx)。提前取消保存按钮的 click 可能导致浏览器根本不触发 submit。

撤掉同步取消后，两份程序在空提交时发生真实页面导航，地址中的 book 查询参数消失。此时 Worker 内的 preventDefault 已经来不及。类似问题还涉及链接下载、打开新页、快捷键、拖动和滚轮。原型假定本地链接全部交给路由、表单全部交给 JS。平台如果无法确认这些规则适用，应允许应用声明意图，或改用真实文档承载。

**输入值的方向同样重要。** 用户编辑时，Worker 先更新代理控件底层值和选区，再派发 input。组件代码主动写入 value 时，走属性通道更新真实控件。避免让用户编辑也被 [React 值追踪器](https://github.com/facebook/react/blob/v18.3.1/packages/react-dom/src/client/inputValueTracking.js)提前登记为已处理的值。组合开始和结束也要分别回传。暂未验证联想词、撤销、自动填充、密码和文件输入。

## 5. 弹窗真正难的部分是身份和时序

### 5.1 Element Plus 聚焦命令找不到真实目标

[ElDialog](https://github.com/element-plus/element-plus/blob/2.14.0/packages/components/dialog/src/dialog.vue) 可以把内容送到 body。[焦点管理](https://github.com/element-plus/element-plus/blob/2.14.0/packages/components/focus-trap/src/utils.ts)会持有元素引用并调用 focus。早期镜像的代理元素在运行时表现得像普通 JS 对象，进入 Vue 的 ref 后可能再被代理。调用方法时，用 this 查到的 ID 与原始节点登记的 ID 不同。

现场有三份证据。

1. 弹层真实可见，确认按钮可以点击，但活动元素仍是保存按钮。
2. 关闭运行时元素类型标识的对照里，宿主 missedMethods 记录一条找不到节点的 focus 请求。
3. 在导入 Vue 前让代理元素提供浏览器式的 Symbol.toStringTag 后，应用代码和 Element Plus 保持原样，焦点进入 dialog，取消后回到保存按钮。参考 [Vue 的目标类型分类](https://github.com/vuejs/core/blob/v3.5.34/packages/reactivity/src/reactive.ts)。

这比要求每位作者手动把 ref 改为 shallowRef 更符合本实验目标。原型只区分 HTML 与 SVG 大类，更细的浏览器构造器、跨上下文类型判断和第三方库检测仍需验证。

### 5.2 React 弹窗里多按了一次 Tab

[rc-dialog 的 Panel](https://github.com/react-component/dialog/blob/v9.5.2/src/Dialog/Content/Panel.tsx) 在内容前后布置两个不可见的焦点节点。正常页面中，keydown 处理函数可先移动焦点，再由浏览器执行 Tab 的默认移动。通过消息回到 Worker 时，这两步的顺序可能颠倒。

| 按键后采样 | 第 1 次 | 第 2 次 | 第 3 次 | 第 4 次 | 第 5 次 | 第 6 次 |
| --- | --- | --- | --- | --- | --- | --- |
| 普通页面 | 关闭 | 取消 | 确认 | 隐藏节点 | 关闭 | 取消 |
| 仅异步转发 | 关闭 | 取消 | 确认 | 隐藏节点 | 隐藏节点 | 关闭 |
| 增加主线程规则 | 关闭 | 取消 | 确认 | 隐藏节点 | 关闭 | 取消 |

只检查焦点是否在 dialog 内会漏掉这个差异。原型在主线程检查模态角色、当前活动节点和两个隐藏的零尺寸可聚焦边界。真实 Tab 到达边界时先把焦点放到另一端，浏览器再执行默认移动。本次没有改 Ant Design 代码。

这条规则依赖可识别的 DOM 结构。它没有通用地复刻任意键盘事件。反向 Tab、嵌套弹层、焦点被其他逻辑取消和读屏操作仍需检查。生产接入应按已验证的结构及版本启用，保留关闭规则的能力。

## 6. 同步测量仍然有缺口

```text
Worker 调用 getBoundingClientRect()
  立刻返回最近快照，首次可能为零 → 请求真实页面采样
页面按帧读取真实矩形和部分样式 → 回传并更新缓存
浏览器 ResizeObserver 确认内容盒发生变化 → 通知订阅它的代理观察器
```

测量回包只更新缓存。若每次读取都通知尺寸观察器，就可能形成“读尺寸 → 收回复 → 触发组件刷新 → 再读尺寸”的循环。改为由真实 [ResizeObserver](https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver) 驱动通知后，重复请求大幅减少。

缓存依旧有过期窗口。原型缺少完整的布局版本、同步重排与 CSSOM，对部分过渡时间使用零时长，对视口和媒体查询只做启动时采样。弹窗最终宽度正确，不能据此推断动画的每一帧、吸附位置、滚动锁和所有浮动面板都与原站一致。

## 7. 逐项撤除对照

Chromium 153，两份相同 dist，各用下列 13 种设置运行。raw 与 route 是累计能力基线，其余开关分别从完整实现中撤去一项支持。出现超时的用例同时核对 URL、资源请求、错误栈和真实节点。

| 模式 | Vue 观察 | React 观察 |
| --- | --- | --- |
| raw，仅基础代理文档和变更转发 | 读 history.state 失败 | 同样失败 |
| route，只补地址和历史 | 能到首页，编辑页未完成 | 地址变化，编辑页未完成 |
| noevent，不转发真实交互 | 链接点击无响应 | 同样无响应 |
| nohead，不加载动态 link 与回传 load | 编辑页等待 | 编辑页等待 |
| nobody，不接收 #app 外的 body 插入 | 弹层不可见 | 弹层不可见 |
| nosubmit，放行原生提交 | 丢失查询参数，校验流程中断 | 同样中断 |
| noinput，撤掉输入控件适配 | 获取 HTMLInputElement 失败 | 输入事件走到不支持的 attachEvent |
| nosize，撤掉测量接口 | 校验提示过渡读取样式失败 | 进入编辑页时读取样式失败 |
| nocss，保留原始选择器 | 主按钮透明 | 当前样本通过 |
| nostyles，禁用运行时 style | 当前样本通过 | 切换令牌后的按钮颜色错误 |
| noidentity，去掉元素类型标识 | 弹层 focus 命令丢失 | 当前样本通过 |
| nofocus，停用真实焦点指令 | 焦点进入与恢复失败 | 焦点进入与恢复失败 |
| noloop，停用主线程焦点边界策略 | 当前样本通过 | Tab 顺序差一步 |

## 8. 进入下一阶段之前

1. **可优先归入运行时**　稳定的入口与分块加载、根节点身份、属性反射、事件快照、真实页面回执、CSS 顺序和单一地址栏写入者。
2. **需要明确适用范围**　原生表单取消、链接行为、焦点循环、CSS 根转换、同步尺寸缓存。这些能力最好能按项目或已验证的特征启用，同时记录命中情况。
3. **进一步验证**　第四轮已补上 [Select、日期选择器、表格与滚动联动等 14 条路径](../02-layout-measurement/01-layout-bridge.validation.md)。读[同步测量的实现](../02-layout-measurement/01-layout-bridge.md)可以核对缓存和同步读取各自的边界。输入联想、富文本和拖拽仍需要新样本。
4. **生产安全与资源回收尚未完成**　实验只执行自建应用。通用接收器没有完整标签、属性、样式和服务授权策略。组件节点表、弱引用索引、订阅、快照及异常后清理尚未经过长时间反复挂载测试。多实例的 ID、地址与会话必须分开管理。未满足这些条件前，不能用原型运行不受信任的第三方内容。
