# 27　主题保留真实地址，插件各自前进后退

[上篇 · 资源网关](26-freelog-native-gateway.md) · [运行三个工程](../../experiments/qiankun-freelog/README.md) · [打开专辑详情](http://127.0.0.1:17420/albums/42)

本章记录路由器实验的第一阶段。普通链接、表单、插件局部刷新与 Navigation API 的后续实现见[第 28 章](28-qiankun-native-navigation.md)。当前展品页已给插件提供局部刷新能力。

用户打开 `/albums/42`。还没有点插件，宿主的 `history.state` 已经多了一个 `idx: 0`。点一次「单曲分享 → 版本信息」，地址变成 `/version`，旁边两张卡片也跟着换页。最早的错误究竟发生在哪一步？

这一章从这个实际复现的故障出发。实验使用 npm 发布的 qiankun 3.1.0、@qiankunjs/sandbox 1.1.0、Vue Router 5.7.7 和 React Router 7.18.8，版本锁定在[实验工作区](../../experiments/qiankun-freelog/package-lock.json)。实验只改独立项目，未修改 qiankun、线上主题或 Freelog 现有运行时。

## 1. 一个地址栏能容纳多少条历史

假设用户在主题中打开专辑，在分享插件中选了版本，又在歌词插件里定位到第二行。产品要求按浏览器后退能退出专辑，按歌词卡片的后退只回到歌词首页。

如果三次操作都执行真实 `pushState`，浏览器看到的是同一个序列。它不知道哪个条目属于哪个插件。调用 `back()` 只能指向上一条。先让插件写入再用 `replaceState` 改回地址，也无法删除新增的条目、恢复被截断的前进记录或收回已发出的通知。

因此先分配写入权，再谈路由匹配。A 按节点和依赖树选择应用，B 独占用户可分享的业务地址。每个插件实例有自己的当前位置、前进记录和事件接收者。

```text
A  主应用，管理实例和资源
└─ B  Vue 主题            浏览器  / → /albums/42 → /favorites
   ├─ C  React 单曲分享    实例 1  / → /parent → /version
   │  └─ D  Vue 同步歌词   实例 2  / → /lines/2?lang=zh#verse → /credits
   │     └─ E  React 翻译  实例 3  / → /version?tab=build#id
   │        └─ F 到 I      继续交替加载相同的 Vue、React 构建
   └─ C  再次挂载单曲分享  实例 4  / → /parent
```

图中的路径是各实例的状态示意。C 的第二个实例可以使用完全相同的 NID、版本和入口。拿任意一个字段当历史栈的键，两个实例就会串页。D 卸载时要递归卸载 E，D 后退时无需让 E 后退。**容器决定谁随谁销毁，历史栈决定谁随谁导航。**

这里还有一个容易误解的路由。独立的 [API 课](http://127.0.0.1:17420/api.html?lesson=routes)让 A 根据 `#theme` 和 `#plugin` 切换应用，所以两个嵌入内容都获得虚拟地址。展品页由 A 调用 `loadMicroApp` 挂载一次 B，B 内部切页不会重新执行整套展品授权和挂载。

## 2. 路由库需要浏览器提供什么

先把框架名称拿掉。一个程序想知道当前页面，需要读路径、查询参数和片段。它想写入一个新页面，需要记录 URL 和附带的数据。用户要求返回时，它还需要得到通知。只代理其中一个对象，三个动作就可能落在不同地方。

| 动作 | 必须保持的约定 | 只改一半的表现 |
| --- | --- | --- |
| 初始化 | 同一应用读到同一份 `location` 和 `history.state` | 卡片首次打开就显示主题的深链 |
| 程序跳转 | `pushState` 同步写条目，`replaceState` 只替换当前条目 | 地址变了，库读到的仍是旧 state |
| 返回 | 游标先移动，再通知这个实例的 `popstate` 监听器 | 组件读到旧页，或其他实例也开始切页 |
| 取消返回 | 路由库能按位置差执行一次相反方向的遍历 | 当下界面没变，下一次后退却多退一页 |
| 重新挂载 | 保留还是清空历史由实例生命周期决定 | 新账号看到前一个账号的页面状态 |

用两段缩写来理解这次装入浏览器的路由器。实际项目照常使用 [Vue Router 的 HTML5 模式](https://router.vuejs.org/guide/essentials/history-mode.html) 和 [React Router 的 BrowserRouter](https://reactrouter.com/api/declarative-routers/BrowserRouter)。

### 2.1 Vue Router 会先拿对象，再多次使用它们

```js
const { history, location } = window
if (!history.state) history.replaceState(initialState, '', currentPath)
window.addEventListener('popstate', readNewPosition)
```

在当前安装版中找 `useHistoryStateNavigation`、`useHistoryListeners`、`createWebHistory`。首次初始化会补齐位置。随后从 A 页跳到 B 页时，它先替换 A 页条目，写入指向 B 页的 `forward`，再压入 B 页条目。后退时它会比较新旧 `position`。其中 `go` 还会直接访问裸标识符 `history`。

这解释了两个设计决定。第一，不能把所有 `replaceState` 都当作一次页面跳转，否则一次点击会走两次。第二，持有的 `location` 必须随游标变化。若每次换页只给 `window.location` 赋一个新对象，最初解构出来的引用就过期了。

### 2.2 React Router 从另一个入口拿窗口

```js
const view = options.window ?? document.defaultView
const globalHistory = view.history
if (globalHistory.state?.idx == null) {
  globalHistory.replaceState({ ...globalHistory.state, idx: 0 }, '')
}
```

这是已安装版 `BrowserRouter → createBrowserHistory → getUrlBasedHistory` 默认分支的简写。初始化时就会写入索引。后续监听用的是同一个 `view.addEventListener`，写入的条目还有 `usr` 和 `key`。这些字段属于路由库，宿主不应给它们重新编号。

qiankun 已经提供了代理 document，但代理的默认读取仍可能拿到真实窗口。于是会出现以下两条不同路径。

```text
window.history                    → 插件的历史
document.defaultView.history      → 宿主的历史
```

[失败对照](../../experiments/qiankun-freelog/test/navigation-controls.js)只在临时浏览器页面替换宿主扩展，保留同样的 Vue、React 构建及虚拟栈。观察到了下表中的结果。

| 检查点 | 只覆盖 history、location | 同时处理文档入口和事件 |
| --- | --- | --- |
| 加载专辑页，未点任何插件 | 真实 state 多出 `idx: 0` | 保留主题的 `current` 和 `position`，没有插件的 `idx` |
| 初始插件路径 | 三张卡片都读到 `/albums/42` | 三张卡片分别从 `/` 开始 |
| 第一个插件点「版本信息」 | 真实地址改为 `/version`，历史长度增加 1 | 只有第一张卡片显示 `/version`，真实历史增量为 0 |

所以测试不能只截一张地址栏图片。即使 URL 完全相同，`replaceState` 也可能已修改了上一层的状态。

## 3. 从一个数组推导出路由器需要的浏览器行为

先设当前位置为 1，栈中已有三个条目。按返回，再打开一个新页面，原来的前进分支就要被截断。

```text
初始       [ / , /a , /b ]     游标 1，当前 /a
back()     [ / , /a , /b ]     调用返回时仍在 /a
遍历任务    [ / , /a , /b ]     游标 0，读取 /，收到 popstate
push /c    [ / , /c ]          游标 1，当前 /c
forward()  [ / , /c ]          已经到头，无通知
```

真实的 [History API 事件规则](https://developer.mozilla.org/en-US/docs/Web/API/Window/popstate_event) 决定了这几步的先后顺序。[会话实现](../../experiments/qiankun-freelog/host/src/navigation/session.ts)把它们分开处理。

1. **写入**。先按当前虚拟 URL 解析相对路径、检查同源并克隆状态。遇到函数等不可克隆的数据就抛出 `DataCloneError`。必须在校验成功后才截断前进分支，否则一次失败的写操作也会丢掉用户的前进历史。
2. **通知**。`pushState`、`replaceState` 不主动发 `popstate`。Vue 自己会推进当前路由，React 的 BrowserRouter 也有自己的写入通知。重复通知会把程序导航再解释成一次浏览器遍历。
3. **遍历**。`go(delta)` 排入异步任务，到执行时才计算 `index + delta`。同步调用两次 `back()`，第二个任务应从第一个任务已经到达的位置继续。命中记录后先恢复地址和 state，再派发局部事件。越界时不做任何事。
4. **片段**。在本次 Chromium 对照中，单独设置 `location.hash` 会在当前任务内更新地址并发出 `popstate`，随后才发 `hashchange`。用 `pushState` 写入同样的片段则不触发这两个事件。测试单独覆盖了这两种写法。
5. **回收**。暂停时取消尚未执行的遍历和片段通知，销毁时清空条目并拒绝后续写入。不能让上一轮账号的延迟任务影响新会话。

程序读到的是稳定的 Location 外观对象。它的 `pathname`、`search`、`hash` 等属性都从同一条当前记录计算。实现没有去修改真实页面的 `Location.prototype`，也没有在宿主全局维护一个“当前插件”变量。

## 4. 如何装入 qiankun 3.1 的沙盒

### 4.1 在什么时候安装

一个模块可以在文件顶层执行 `const nav = window.history`，也可以立即创建路由器。等应用的 `mount(props)` 收到 SDK 才替换，先前保存的引用仍指向真实对象。必须在子应用模块求值之前就装好视图。

宿主在 [run.ts](../../experiments/qiankun-freelog/host/src/run.ts) 中给每次挂载传入沙盒配置。下面省去开发计时器和资源校验，只保留路由选择。

```ts
loadMicroApp(
  { name, entry, container, props: { sdk } },
  {
    sandbox: {
      styleIsolation: true,
      plugins: node === root ? [] : [isolateNavigation()],
    },
  },
)
```

[隔离扩展](../../experiments/qiankun-freelog/host/src/navigation/isolation.ts) 的 `bootstrap` 是沙盒扩展钩子，执行早于应用脚本。应用导出的同名 `bootstrap` 需要等入口脚本执行过才能取得，这两个时机不同。可以按 [IsolationPlugin 的约定](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/types.ts) 和 [Compartment 的实现](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/compartment/index.ts) 核对。

### 4.2 为什么需要第二层 document 视图

qiankun 的 [StandardSandbox](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/core/sandbox/StandardSandbox.ts) 会过滤 `globals` 中的 `document` 等保留名称。内置 DOM 插件还需要自己的文档视图来处理动态脚本、样式和容器。直接返回原始文档会破坏这些能力。

实验利用当前安装版本提供的 `compartment.defineUnshadowableGlobals`，在已有视图外再包一层 Proxy。仅把 `defaultView` 指回本实例窗口，把 `location`、`URL`、`documentURI` 指向本实例位置。其余读写委托给原来的 qiankun 视图。这样 Vue 的 `window.history`、裸 `history` 和 React 的 `document.defaultView.history` 最终使用同一份会话。热挂载时内置插件可能重新安装 document，因此需要在用户扩展的 mount 阶段再次确认覆盖。

### 4.3 为什么还要处理事件

即使路径隔离成功，只有一份真实的窗口事件源仍会导致串页。用户在 B 后退时，若每个插件都订阅了原生窗口的 `popstate`，它们就会拿到 B 的 state。反过来，在真实窗口派发插件的返回事件也会惊动主题和兄弟插件。

每个实例因此拥有一个 `EventTarget`。只把 `popstate`、`hashchange`、两个同名事件属性和相应的 `dispatchEvent` 分流到本实例。普通窗口事件仍交给 qiankun。内置 [windowListener](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/sandbox/src/patchers/windowListener.ts) 在挂载时还会给 add/remove 重新赋值。为保留它的回收能力，扩展把这次赋值保存为新的转发目标，插件拿到的函数引用保持稳定。

ESM 模块图在这一步非常重要。实验中的子应用代码、Vue Router 和 React Router 一起经过 qiankun 的模块装载与全局绑定。若以后将路由器移到宿主预先执行的共享模块，函数里的裸变量可能早已解析到宿主环境。仅把这个函数作为依赖传入插件，不会重新绑定它的闭包。升级构建策略后要重新运行失败对照。

## 5. 看懂守卫取消后退的全过程

在 [D 的 Vue 插件](../../experiments/qiankun-freelog/theme/src/LyricPlugin.vue)中点「逐行」再点「署名」，勾选「导航守卫禁止离开」。此时 D 的历史是 `[原文, 逐行, 署名]`。

| 时刻 | D 的历史游标 | D 的路由视图 | 发生了什么 |
| --- | --- | --- | --- |
| ① 点击后退 | 2 | 署名 | 记录一个异步遍历任务 |
| ② 任务执行 | 1 | 署名 | D 收到带目标 state 的 popstate，Vue 算出 delta 为 −1 |
| ③ 守卫返回 false | 1 | 署名 | 路由器拒绝切换组件，并安排补偿遍历 |
| ④ 补偿完成 | 2 | 署名 | Vue 暂停处理这次补偿通知，避免再次触发同一个守卫 |
| ⑤ 取消勾选再按后退 | 1 | 逐行 | 页面回到 `/lines/2?lang=zh#verse`，查询参数和片段都保留 |

第二次后退才是关键断言。若第一次只保留组件、丢掉补偿，第二次会跳过逐行直接回到原文。运行时只实现历史语义，是否允许离开由 [Vue Router 导航守卫](https://router.vuejs.org/guide/advanced/navigation-guards.html)决定。React 这次使用声明式 BrowserRouter，未验证数据路由器的 `useBlocker`。

## 6. 为何配置对象也不能当实例 ID

第一次实现把历史放在创建隔离插件的闭包里。手动加载正常，切到 [API 路由实验](../../experiments/qiankun-freelog/host/src/api/routes.ts)，执行销毁再进入时却报「插件路由已停止」。原因是注册项仍在，重新加载沿用旧配置，而原先的会话已经销毁。

现在每个扩展以 `WeakMap<Compartment, Binding>` 管理会话。每次创建新的沙盒都会建立独立条目。普通卸载清除导航监听和待执行任务，保留该沙盒的历史。重新挂载时恢复会话，应用重新订阅。终止销毁清空历史并删除映射。主题切换账号时由宿主从最深的后代开始销毁，新的同名实例从 `/` 开始。

## 7. 怎样复现与判断可以承诺的范围

进入 `experiments/qiankun-freelog`，安装锁定依赖后执行以下命令。只想看页面时执行 `npm run dev`，打开[本地对照](http://127.0.0.1:17420/albums/42)。

| 命令 | 核对什么 |
| --- | --- |
| `npm test` | [状态机单测](../../experiments/qiankun-freelog/test/navigation.test.js)覆盖同步写、异步读、克隆失败、越界、分叉、片段和销毁 |
| `npm run test:vite` | 先在临时页面复现真实地址泄漏，再用源码和预览构建运行[嵌套断言](../../experiments/qiankun-freelog/test/nested.js) |
| `npm run e2e` | 独立网关构建版重复路由断言，再验证授权、缓存、Worker、媒体和账号切换 |
| `npm run test:api` | 原有 API 实验，包括热挂载、销毁、重新进入和带 hash 的直接访问 |

**本次通过的范围**　Chrome 159，本地依赖树 A 到 I 共九层，其中 C 到 I 是七层插件。两个框架在同一任务里分别发起后退和前进，游标互不影响。插件操作期间，真实 URL、历史长度、state 和原生窗口收到的导航事件保持不变。B 使用真正的浏览器前进后退，插件位置不变。实测 single-spa 还会在 B 主动换页后补发合成事件，所以测试单独统计真实浏览器遍历。

**没有承诺的范围**

- 递归逻辑没有固定层数。九层是本次样本。继续嵌套会消耗内存、布局空间和模块实例，循环依赖仍然拒绝。真实 dev 节点在这个实验中只开放已经核对的直接插件。
- 同源 `location.assign`、`replace` 和路径赋值按 SPA 语义处理。跨源写入拒绝，`reload()` 和 `go(0)` 明确报不支持。刷新整个宿主会保留主题深链并重建插件。不能把登录、支付等整页外跳默认为插件内部路由。
- 未被路由器接管的普通链接、表单默认提交、系统返回手势、Navigation API、真实 DOM 节点的 `ownerDocument.defaultView` 和在宿主预先捕获的引用仍可能接触浏览器。不要把这套方案作为运行恶意代码的安全边界，参见 [qiankun 的隔离说明](https://www.qiankunjs.com/zh-CN/concepts/js-sandbox)。
- 虚拟对象没有浏览器原生品牌，局部事件由脚本合成，`isTrusted`、事件目标、滚动恢复、页面缓存和完整的跨文档加载语义均有差别。测过的是两种路由器在当前构建和挂载流程中的表现，未覆盖其他浏览器或所有第三方插件。

**接入判断**　对由 qiankun 加载、使用标准浏览器路由的插件，优先把这套扩展放在宿主。保留应用自己的路由表、守卫、组件和导航调用。把原生跨文档导航与资源授权单独设计，继续使用网关的包路径解析资源，避免让业务路由决定文件归属。
