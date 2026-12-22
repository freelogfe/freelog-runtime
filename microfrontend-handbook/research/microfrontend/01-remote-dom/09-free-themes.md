# 路线二 · 让自由主题尽量按普通网站开发

[专题入口](README.md) · [受控插件](08-controlled-plugins.md) · [原生镜像](06-native-dom.md) · [双框架实验](06-native-dom.validation.md)

**先选真实文档，再选线程。** 如果作者希望继续使用成熟的组件库、编辑器、原生表单、复杂布局和动态 CSS，让那部分代码与真实 DOM 运行在一起。耗时纯计算可单独移动。主题和插件都按此原则判断。

## 1. 三个问题决定容器

```mermaid
flowchart TD
  A["一份可以独立构建的应用"] --> B{"是否允许直接使用页面的 JS 权限"}
  B -->|"否"| C["独立来源与受限文档"]
  B -->|"是"| D{"能否控制挂载点、样式和浮层目标"}
  D -->|"能"| E["主线程真实 DOM + 每实例 Shadow Root"]
  D -->|"不能，需要自己的 document"| C
  C --> F{"页面是否有明显计算瓶颈"}
  E --> F
  F -->|"有"| G["把计算与索引放入 Worker"]
  F -->|"没有"| H["保留普通前端执行路径"]
```

如果页面允许限定 UI 范围和异步交互，也可以在上述选择之前评估[受控插件路线](08-controlled-plugins.md)。当业务核心依赖同步读取 DOM 时，先解决它与浏览器的关系。

| 对比项 | 页面内 Shadow Root | 独立来源 iframe | Worker 原生镜像 |
| --- | --- | --- | --- |
| 真实 DOM 在哪里 | 宿主文档的子树 | 帧自己的文档 | 宿主文档，框架在代理环境 |
| 能直接执行同步布局和默认动作 | 能，注意查询和事件边界 | 能，坐标和视口属于帧 | Worker 不能直接参与真实事件派发 |
| 样式 | 需要定向注入，处理继承与浮层 | 独立 HTML 文档和级联 | 需要传输样式和成员变化 |
| JS 权限 | 与宿主同一页面 | 由来源、sandbox、权限和服务策略共同决定 | 无页面 DOM，仍受其 Worker 来源授予的网络与存储能力影响 |
| 完整站点产物 | 通常要求挂载入口 | 可以用独立站点入口，受嵌入、资源和导航条件约束 | 需要控制构建和运行环境 |
| 主要工程成本 | 改运行入口和全局副作用 | 通信、尺寸、导航、授权与跨文档交互 | 实现和维护浏览器接口的兼容层 |

**本次证据**　两种真实 DOM 容器都跑过相同 Vue 与 React 页面。真实 input 初值、状态回显、SVG、动态颜色、复选框默认动作和卸载通过。Shadow 组额外跑了一个小型筛选 Worker。跨源帧额外验证拒读父文档、父页面写路由和后退恢复。以下设计还包含实验未覆盖的工程环节。

## 2. 受信应用 · 保留真实 DOM，收紧集成接口

### 2.1 挂载入口

可以同时保留独立站点入口和嵌入入口。两个入口共享路由表、页面、store 工厂和业务服务。嵌入时传入实例容器，避免模块顶层执行全局查询。

```ts
// 示意接口，宿主只负责容器和服务
type ThemeContext = {
  view: HTMLElement
  overlays: HTMLElement
  initialPath: string
  navigate: (path: string) => Promise<void>
  signal: AbortSignal
}
type Theme = {
  mount(ctx: ThemeContext): Promise<{
    restore(path: string): Promise<void>
    dispose(): void
  }>
}
```

1. 宿主创建一个新的外层元素与 Shadow Root。在根下放置独立的样式、view 和 overlays。view 交给应用，overlays 专门承接弹层。
2. Vue 入口执行 createApp(App).mount(ctx.view)，每次单独创建 Pinia 与 router。React 入口执行 createRoot(ctx.view)，将容器和导航服务通过 Context 注入。
3. Vue Teleport 和 React Portal 传入真实 overlays 元素。组件库如默认把弹层插入 document.body，先找容器参数。只支持 document 全局样式和查询的库，需要做适配或迁移到独立文档。
4. 关闭时先停止新业务请求，再卸载框架，释放页面订阅、动态样式、定时器、Observer 与计算 Worker。若异步挂载返回时 signal 已取消，立即释放这份迟到的实例。

这里可读真实布局，浏览器会处理原生事件。所有主题 JS 同时拥有宿主页面的全局对象。即使用 closed Shadow Root，已经运行在同一页面的任意主题代码也不会因此失去访问 window 的能力。[Shadow DOM 的封装边界](https://developer.mozilla.org/en-US/docs/Web/API/Web_components/Using_shadow_DOM)

### 2.2 CSS、资源和第三方组件

| 原有写法 | 在 Shadow Root 内的结果 | 改造位置 |
| --- | --- | --- |
| document.querySelector('#app') | 找不到内部挂载点 | 启动函数接收真实 Element |
| 页面 head 中插入主题 CSS | 普通选择器通常匹配不到根内元素 | 把样式插到对应根，支持按路由加载与去重 |
| html、body、:root 规则 | 根内没有自己的 html 和 body | 明确转换到 :host 或顶层容器，逐条审查全局规则 |
| CSS 变量、字体、颜色 | 部分可从外部继承 | 决定哪些变量允许继承，对其他样式设置明确初始值 |
| 在 document 监听事件、判断点击外部 | 目标可能被重定向到外层宿主 | 以本实例根和 composedPath 判断，注意不穿过边界的事件 |
| 全屏弹窗、选择器、日期面板 | 可能超出主题容器或落在错误的根 | 单独设置浮层容器，测试焦点恢复、裁切、叠层和无障碍 |
| 图片、字体、动态分块 | 相对路径可能被解释为宿主地址 | 构建时固定版本化资源基址，区别模块路径、样式 URL 与页面相对 URL |

[Vite 的 CSS 处理](https://vite.dev/guide/features.html#css)可将样式作为字符串交付，宿主在正确的根上使用 style 或构造样式表。仅改首屏不够，后续加载的 CSS、运行时生成样式和开发热更新也要定位到对应实例。控制构建意味着能定义这条路径。仅拿到产物时，应先检查每个懒加载页面实际如何注入样式。

### 2.3 计算 Worker 应承担什么

以书架搜索为例。主线程处理输入、组合状态、列表展示和滚动。Worker 启动后建立索引。输入只发送 query、requestId 和数据版本，返回匹配的 ID 与排序。页面只接受当前查询的结果。

```text
输入 a   → 请求 10 → 耗时较长
输入 ab  → 请求 11 → 先到，显示结果
请求 10  → 晚到，当前已是 11，丢弃
```

丢弃过期结果不会消除已经花出去的 CPU 时间。长时间同步计算会让同一 Worker 也难以接收取消消息。可以按块让出执行权、合并后续查询，或在任务互相独立时替换专用 Worker。大型数据只在初始化或版本变化时传输，适合转移所有权的二进制数据可用 [Transferable](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects)。

讲义为验证方向只把四个字符串交给 Worker，实际输出 abc 与 dabc。这能证明通道和结果，不能证明微小任务值得单独启动线程。

## 3. 高自由度或不受信应用 · 独立来源文档

### 3.1 为什么需要独立来源

iframe 让主题继续使用自己的 HTML、head、body、选择器、样式、路由和模块图。对跨源父页面，主题不能直接访问父页面 DOM。弹窗、视口和 fixed 定位仍局限在帧内。若一个购买弹层需要覆盖整个产品，主题向父页面发起受限请求。

**先审查凭据范围。** 不同子域能构成不同源，却可能共享同一父域 Cookie。如果平台设置了 Domain 范围覆盖主题域，拆子域并不会自动切断这种凭据关系。参见 [Cookie 的 Domain 规则](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Cookies)。对不受信任的作者，优先选择不接收平台登录凭据的独立站点，并审查不同作者间的来源与存储隔离。由服务端校验敏感操作。不要依靠第三方 Cookie 保证嵌入态登录。

本次实验用同一机器的两个随机端口建立不同源，帧访问 parent.document 时收到 SecurityError。**端口隔离无法验证生产 Cookie 隔离**。实验没有发送凭据。

### 3.2 构建、来源和权限

- 站点按版本部署入口 HTML、模块、懒加载分块、字体和图片。检查相对资源基址、刷新回退、CSP 的 frame-src 与 frame-ancestors、可否嵌入。页面禁止嵌入时应解决部署约定。
- 按需开放 [iframe sandbox](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe#sandbox) 和 Permissions Policy。默认不给顶层导航、弹窗或敏感设备权限。实验仅在独立来源下保留 allow-scripts 和 allow-same-origin 方便核对真实来源。同源不受信脚本不能照搬这个组合。
- 不保留 allow-same-origin 时，帧可能为不透明来源。不能仅凭字符串 null 鉴别身份。这个模式需要单独设计安全握手、消息端口与资源加载，本次只验证可精确匹配来源的路径。
- 若站点需要独立路由，可以让帧内维护历史，但要明确后退体验。在要求顶层地址可分享的产品里，推荐下一节的单一写入方。

### 3.3 路由和消息用一条链路解释

假设访问 `/read/2` 后点击上一页。用户看到的地址栏由父页面管理。

```mermaid
sequenceDiagram
  participant T as 主题文档
  participant H as 父页面
  participant B as 页面的历史
  T->>H: navigate /read/2
  H->>H: 校验来源、发送窗口与路径
  H->>B: pushState /read/2
  H->>T: commit /read/2
  T->>T: 更新当前视图或内存路由
  B->>H: 后退，popstate 到 /
  H->>T: restore /
  T->>T: 恢复视图，不再新建历史
```

[讲义的 frame 组](06-native-dom.validation.md)实际跨源发送消息，父页面写入一次 pushState，再调用 history.back()，帧按顺序收到 `/read/2` 与 `/`。帧自己的 URL 不变。测试发生在挂载示例页面之前，验证的是协议和浏览器历史，没有运行真实业务路由守卫。参考 [History API](https://developer.mozilla.org/en-US/docs/Web/API/History_API/Working_with_the_History_API) 和 [postMessage](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage)。

生产实现再补以下规则。

1. 父页面保存 frame.contentWindow、允许的 origin、当前会话代次。分别校验消息来源、发送窗口、数据结构和操作权限。发送时指定准确 targetOrigin。重新载入后废弃上一代通信通道。
2. 初始化只允许交换版本、可用能力和当前安全数据。握手通过后可以为每个实例转移一个单独的 MessagePort。只从当前会话的端口接受业务消息。
3. 用户操作产生导航意图。守卫通过后父页面再写入一次。恢复通知禁止反向 push。对重定向、拒绝和中途退出规定唯一处理方。独立深链还需要服务器在刷新时能返回宿主入口。
4. 跨文档状态通知适合携带最小必要的用户快照和版本。不能把登录令牌直接交给任意作者。重载后重新拉取状态，不要依赖上个文档里的回调还存在。

### 3.4 自由文档的工程代价

| 问题 | 推荐验证方法 |
| --- | --- |
| 高度与滚动 | 整页主题优先让帧拥有明确的视口。嵌入式卡片在帧内观察实际内容尺寸，父页做去重与上限限制，避免高度反馈循环 |
| 输入与焦点 | 核对 Tab 跨文档顺序、虚拟键盘、滚动恢复和弹窗关闭后的焦点位置 |
| 弹窗与登录 | 真机检查用户激活、受限浏览器、当前页回跳和跨页状态恢复。不能假设消息回到父窗口时仍能打开新页 |
| 资源占用 | 记录首屏网络、多个文档各自的框架与缓存、长期内存、退出后保留的消息通道 |
| 入口失败 | 主动上报 ready、加载失败和协议不匹配。仅凭 iframe 的 load 事件不能证明业务可用 |
| 搜索与分享 | 父页面需要管理自己的标题、分享信息和可访问地址。需要索引的正文单独评估服务端输出 |

独立文档提供了浏览器语义。浏览器如何分配线程和进程由其实现决定，不能承诺每个 iframe 都独占一个线程或一定比其他容器快。

## 4. 用一份完整阅读器做技术决策

| 场景 | 我的初始选择 | 可能改变判断的证据 |
| --- | --- | --- |
| 自研可信书架，能修改入口和 UI 库配置 | 页面内真实 DOM + 按需计算 Worker | 第三方依赖硬编码大量 document 操作，浮层和样式无法控制 |
| 外部开发者完整主题，自带编辑器与 CSS | 独立来源文档 + 最小服务桥 | 若页面无法嵌入或无法满足凭据隔离，先调整部署或缩小可接入范围 |
| 单独的批注列表、打分卡片 | 按权限选择原生镜像或平台组件 | 中文输入、选区和第三方控件侵入大多数业务页面时重新评估 |
| 纯搜索或数据转换插件 | 无 DOM 的计算 Worker | 如果只做很小一次计算，通信成本可能更高 |

下一份有判别力的样本应该包含一页长列表、一个弹层、一个中文编辑器和一条可刷新的深链。先用真实文档建立正确行为，再比较各容器的改动文件、适配成本、冷启动、输入延迟和卸载残留。只有在目标设备上同时满足交互和权限要求的组合，才进入性能选型。
