# 18 不改插件源码，能把原生模块的导航留在插件里吗

[从三个文件推导](../foundations/deep/native-esm.md) · [MicroApp 源码](../microapp/19-native-esm.md) · [qiankun 3 源码](../qiankun-v3/07-source/08-esm-publish.md) · [实验记录与复做](19-native-esm-lab.md)

**建议 Freelog 优先试验每个插件一个独立文档，在模块开始求值前装好路由能力，业务模块图仍由浏览器加载。** 对当前五套 Vue 和 React 路由代码，已经能保留原有浏览器路由、守卫和实例内的前进后退。实验还找到了补上原生片段导航的办法。它要求浏览器在导航提交前给出可取消的事件，不能给所有浏览器和任意第三方脚本作无条件承诺。

先把三种承诺拆开。已有插件能否原样交付，浏览器是否仍按 ESM 的规则求值，业务代码能否观察到与普通网页完全相同的所有行为，分别需要不同证据。

| 要求 | 本轮给出的证据 | 保留的差异 |
| --- | --- | --- |
| 插件开发者不用改源码 | 原始分享组件的 Vite JS、小说与 Markdown 的已构建脚本由实验宿主加载 | HTML、SDK 数据和启动时机由宿主适配。后两份本来就是经典脚本 |
| 不改 ESM 的链接与求值方式 | 独立文档中让浏览器执行静态依赖、动态导入、循环、顶层 await 和失败模块，未把模块转成普通函数 | 先装运行时再加载业务图，应用相对宿主的启动时刻会变化 |
| 保留业务路由行为 | 真实路由库发起 PUSH、POP、拒绝补偿，五组路径和两份历史包通过对应场景 | 合成事件 isTrusted 为 false，局部栈与浏览器的 Navigation API 条目不同 |
| 任何可观察行为都与无沙盒网页一致 | 无法同时承诺 | 无沙盒写入可能改变公共游标，隔离刚好要求它不变。插件还可检测方法身份和真实文档归属 |

## 1. 比较之前，先看最容易误判的三次成功

### 插件能打开第二页，为什么后退就坏了

保留 `createWebHistory()`，先后打开 /p1 和 /p2，再发起一次局部后退。主题在首页 H，前进方向预先留下作品 D。

| 做法 | 打开第二页时路由视图 | 此时模块中的 location | 点击插件后退 | 最后按浏览器前进 |
| --- | --- | --- | --- | --- |
| 原生 iframe，raw-widget | /p2 | /p2 | /p1 | 停在 H，D 已被截断 |
| 只换 history 和通知，only-widget | /p2 | / | **回到 /** | D |
| 增加子文档当前项镜像，mirror-widget | /p2 | /p2 | /p1 | D |
| 同窗口按模块改写绑定，bind-widget | /p2 | /p2 | /p1 | D |
| 保留原生 History 对象并隔开遍历，gate-widget | /p2 | /p2 | /p1 | D |

原因在读写的不对称。主动 push 时，路由器知道自己打算去哪，能把组件更新到目标。接到 POP 时，它要从环境读出用户刚刚回到的位置。局部数组已经退到 /p1，若 location 仍指着 /，框架只能处理它读到的地址。**只测 push 会漏掉这个错误。**

### 动态导入拿到了相同模块，为什么仍在读主题地址

`entry-hash` 只改入口模块的全局名字。入口读到 /#inner，静态依赖仍读到 /v0.5/home。计算路径与静态路径得到同一个命名空间，这个判断仍然成立，因为两次都指向同一份拿错地址的模块。

把改写范围扩大至实例目录后，`bind-hash` 的入口、静态和延迟依赖一致。但 `import(new URL('/outside/shared.mjs', import.meta.url))` 会加载目录外同一来源的工具。它取得宿主 history。独立文档组加载同一 URL 时，拿到的仍是子窗口的 history。**模块由哪个文档求值，比文件放在哪个目录更直接地决定全局引用。**

### 地址栏从来没动过，丢了什么

`raw-widget` 的第一次子窗口 push 使调试协议里的公共条目从 `H [当前] → D` 变成 `H → H [当前]`。地址和总长度看起来完全相同。iframe 的导航也可能参与可遍历的页面历史。详见 [HTML 会话历史与导航](https://html.spec.whatwg.org/multipage/browsing-the-web.html#session-history)。验收要预留前进项、核对索引和完整 URL 序列，并真正执行一次公共 forward。

## 2. 两个框架怎样把名字送到模块里

下表前四列讲现有实现和分章实测。最后一列是独立原型，未合入任一框架。

| 维度 | MicroApp with | MicroApp iframe 经典入口再 import | MicroApp iframe 外部原生 ESM | qiankun 3.1.0 的模块图 | 独立文档原型 gate |
| --- | --- | --- | --- | --- | --- |
| 首个执行环境 | 宿主 Realm 中的经典代码包装 | 子窗口，经典入口还有代理 | 子窗口的原生模块环境 | 生成模块与 Compartment 全局视图 | 新子文档的原生模块环境 |
| 静态 import | 本地 with-static 在 Function 解析时报错 | 导入成功后由浏览器链接依赖 | 浏览器加载依赖，入口 loader 可能只见空文本 | 扫描、解析、发布图并交给浏览器求值 | 浏览器直接处理原图 |
| 计算出的 import() | 本实验导入模块读宿主 | 导入模块读真实子窗口，与入口的代理有差别 | 由子窗口模块的 URL 解析 | 普通表达式进入实例引擎，当前版本空 options 另有路径 | 原生表达式和空 options 都保留 |
| 依赖顶层保存 history | 可能长期持有宿主对象 | 可能与入口同一个对象，但 window、location 不同 | 可提前在子 Realm 介入 | 改写头可提前捕获绑定，之后换对象存在分歧 | 改子 Realm 方法，始终交出真实子 History 对象 |
| 同 URL 两份插件 | 本实验共享宿主模块 | 独立子文档可分开 | 独立子文档可分开 | 两套独立实例能共用文本、分开 namespace | 同 URL 仍得到两份模块实例 |
| 卸载重开 | 宿主文档的模块仍可复用 | 取决于是否销毁子文档 | 实测销毁再建产生新实例 | 同名同容器的 unmount 可复用旧图，unload 后另测 | 新文档重新求值，旧能力另行撤销 |
| 原生链接默认导航 | 真实节点可能属于宿主 | 要追节点的 ownerDocument | 脚本所在窗口不能保证节点也在那里 | 真实节点可能回到宿主 | 真实节点留在子文档，接收可取消的片段导航 |

对照时别把框架提供的隔离和本轮增加的局部栈混在一起。MicroApp 的 pure、qiankun 的 globals 都不会自动替插件建好完整独立的前进与后退。

### 相同语法，为什么结果会反过来

- MicroApp 的 [isTypeModule](../../packages/micro-app2/src/source/scripts.ts#L42-L67)决定是不是走模块路径。[脚本包装](../../packages/micro-app2/src/source/scripts.ts#L670-L686)能影响手里的代码文本，浏览器后来加载的依赖不一定再次调用它。只给 loader 加几行变量声明无法覆盖整图。
- qiankun 的[模块引擎](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/engine.ts#L1217-L1243)为每张图准备绑定与地址。在[动态调用改写分支](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/shared/src/esm-sandbox/rewrite.ts#L156-L181)中，`import(url)` 和 `import(url, {})` 在本地版本走了不同路径。后者的绝对地址实测指向宿主，原本相对业务文件的路径还可能相对 Blob 解析失败。原生对照两次指向同一模块。
- 主实验另用语法树给受控文件改自由变量，保留 import/export 语法。它不会自动成为 qiankun 的补丁。它回答的是「即使把普通导入做对了，还剩哪些路径」。`bind-link` 和 `/outside/shared.mjs` 分别暴露真实 DOM 和图外代码的缺口。

## 3. 运行时原型怎样工作

### 第一步，分开资源地址、主题地址和插件页面地址

```text
主题公开文档       /v0.5/home           前进项是 /v0.5/detail?id=77#spot
插件文档当前项     /p2                  返回目标由该插件的私有栈给出
模块资源           /g/shared/entry.mjs   静态依赖和动态 import 继续按模块基准解析
```

浏览器原生模块的相对说明符使用模块自身的位置。普通相对链接、表单、图片与 fetch 还要看文档基准及各自的解析规则。当前 [MicroApp 子文档的 base](../../packages/micro-app2/src/sandbox/iframe/index.ts#L190-L196) 可能指向另一资源源站。分章中裸传 /notes/8 给原生 replaceState 就触发了 SecurityError。原型从插件当前虚拟页面计算出同源绝对 URL，再交给真实接口。不能为了修正一个锚点，把所有资源的 base 换成主题路径。

### 第二步，在任何业务静态依赖求值前安装

```mermaid
sequenceDiagram
  participant H as 宿主
  participant W as 插件文档
  participant M as 模块图
  participant R as 路由库
  H->>W: 创建独立窗口，设置起始页
  W->>W: 保存原生 replaceState 与接收者
  W->>W: 安装局部栈、事件与片段导航监听
  W->>M: 从子窗口发起 import
  M->>R: 静态依赖和首个懒加载取得子窗口引用
  R->>W: pushState 写入局部第二项
  W->>W: 原生 replaceState 只同步当前子文档地址
  R->>W: go(-1)
  W->>R: 局部游标先动，再投递 POP
  R->>W: 若拒绝，依照路由库原有逻辑补偿
```

把启动器做成一个没有业务静态依赖的小模块，等能力安装完成，再从子窗口发起 import。跟踪导入 Promise、业务 mount 和路由准备三个不同信号。MicroApp 的顶层 await 案例证明，单看 renderApp 完成可能早于插件注册 mount。若插件入口为不受控的 async 标签，必须把前置步骤放在交付 HTML 或首个脚本阶段，不能等它执行完才补。

### 第三步，保留真实对象，改变它在这个子窗口里的行为

实验中试了两种方式。mirror 用局部对象替代 window.history。gate 保留子文档自己的 History 对象，修改该子 Realm 的 History.prototype 上的读写方法和属性描述符。下面是第二种方法的核心形状，仅用于一份新建、独占的同源测试文档。

```js
function installPush(child, session) {
  const target = child.history
  const proto = child.History.prototype
  const original = Object.getOwnPropertyDescriptor(proto, 'pushState')
  const replaceCurrent = target.replaceState.bind(target)
  Object.defineProperty(proto, 'pushState', {
    ...original,
    value: function (state, title, url) {
      if (this !== target) throw new TypeError('unexpected receiver')
      return session.push(state, title, url, replaceCurrent)
    }
  })
}
```

随附的 `boot.mjs` 在安装任何方法之前只捕获一次原生 replaceState。`kernel.mjs` 先解析、检查目标 URL、复制 state，然后向子文档镜像，成功后才提交局部项。遍历先算目标，越界停住。合法遍历在后续任务中镜像、移动游标、投递 popstate，片段变化才额外投递 hashchange。业务自己的 push 和 replace 不额外广播 POP。

为什么不能照抄这段到宿主？宿主里的 History.prototype 还服务公开主题，且本地 MicroApp 已在 [iframe 路由补丁](../../packages/micro-app2/src/sandbox/iframe/router.ts#L19-L47) 与 [更新位置逻辑](../../packages/micro-app2/src/sandbox/router/location.ts#L355-L359)之间建立了自己的引用关系。直接把路由对象替换成普通对象，旧方法再调用浏览器接口就可能丢失合法接收者。集成时需要在同一初始化点选择唯一的路由后端。

### 第四步，拦住不经过 history 方法的片段导航

点 `<a href="#inner">` 时，浏览器无须调用你改过的 history.pushState。等到 hashchange 才修补，原来的公共前进项可能早已消失。实验在子文档监听 [navigate 事件](https://developer.mozilla.org/en-US/docs/Web/API/Navigation/navigate_event)。只有本轮明确支持的情况才改道。

```js
function watchFragments(child, local, writingMirror) {
  if (!child.navigation) return false
  child.navigation.addEventListener('navigate', event => {
    if (writingMirror() || !event.hashChange || !event.cancelable) return
    if (!['push', 'replace'].includes(event.navigationType)) return
    event.preventDefault()
    const url = event.destination.url
    if (event.navigationType === 'replace') local.replace(url)
    else local.assign(url)
  })
  return true
}
```

这里用 preventDefault 取消原导航，再交给局部栈。不能把 canIntercept 当成这次取消的判据，也不能假定调用 intercept 就不会创建历史项。由运行时自己发起的 replaceState 要防止重新进入处理器。[规范对 hashChange 的定义](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-navigate-event)还区分了片段导航与用 pushState 写入带 # 的 URL。

| 路径 | 镜像当前项 | 受控模块改写 | 独立文档加可取消导航 |
| --- | --- | --- | --- |
| location.hash | 子文档前进，D 丢失 | 本地 | 本地 |
| document.location.hash | 子文档前进，D 丢失 | 文档视图内生效 | 本地 |
| 真实锚点默认动作 | 子文档前进，D 丢失 | **主题变成 /v0.5/home#inner** | 本地 |

第三列的 bind-link 反例说明，模块里的 document 代理可以返回正确的 location，真实节点的默认动作仍取决于它所在的文档。最后一列实测都是可取消的 push。代码中有 replace 分支，尚未以等量场景验证。没有覆盖跨文档链接、下载、表单离站、原生焦点与滚动恢复。能力缺失时应标注仅支持路由库的受控入口，不能在事后以 history.go(1) 猜测恢复已经被截断的分支。

### 第五步，让最后一次写入有地方去

音乐样例使用 Vue Router 4.6.3。它会在文档隐藏时把滚动位置写回当前历史状态。本轮在同名重建时发现以下时序。

```text
错误顺序   先 close → 移除 iframe → pagehide / visibilitychange → 旧路由写回 → InvalidStateError
实验顺序   停止外部同步 → 移除 iframe → 允许收尾写入私有记录 → close → 拒绝旧引用
```

`gate-music-early` 和 `gate-music-pair` 的差别在是否提前撤销。后者保留一条局部 replace，不再调用原生镜像接口。重新创建实例后再调用旧 history，仍会收到 InvalidStateError。对同窗口绑定方案，单独跟踪并释放经窗口及文档注册的 pagehide、visibilitychange，不能依赖子文档退出。

底层收尾还涉及被移除窗口里的构造函数。原型曾等到移除后再 new EventTarget，实测子 Realm 里的构造器已经不可用。现在提前准备退出所需对象。正式实现还应在退出瞬间冻结业务任务、取消待发遍历、避免回调重入。实验只控制了同步退出阶段，不承诺任意延迟回调都已回收。

## 4. 语义预算，究竟保住了什么

| 可观察行为 | 独立文档 gate | 同窗口 bind |
| --- | --- | --- |
| import 共享、循环、TDZ、live binding、顶层 await | 浏览器执行原生模块，测试图均符合预期 | 浏览器执行改写图，所测关系成立，多出 port 依赖 |
| 模块顶层 this、局部同名参数 | 正确 | 探针通过，变换器仅覆盖已列出的自由引用 |
| 同 URL 多实例 | 不同文档各有自己的 module map | 依赖不同实例目录。绝对外部地址可重新汇合 |
| document.location、ownerDocument、动态生成函数 | 同一个真实子 Location | 文档代理可对齐，真实节点、eval 和 Function 探针仍读真实窗口 |
| History 与 Location 品牌检查 | 两者在本 Realm 内均通过 | 本轮两个普通视图均未通过 |
| popstate 的事件目标 | 真实子 window | 局部 EventTarget |
| 事件真实性 | 人工 POP 的 isTrusted 为 false | 同样为 false |
| 发布和调试成本 | 需要独立文档、资源基准与跨窗口 UI 策略 | 要处理语法、图中每条边、调试映射、外部模块与长期缓存 |
| 无差别透明 | 仍能观察原型替换、函数身份、导航记录、跨 Realm 类型差异 | 还能观察改写后的源码、全局对象与对象身份差异 |

原型不追求模拟 JS 引擎。对 gate 来说，模块执行仍遵守浏览器规则，但修改 History.prototype 会影响插件自身的反射结果、额外事件、原生方法引用及跨窗口调用。测试 `instanceof` 成功也不能证明所有品牌检查和属性描述符都相同。`Navigation.currentEntry`、浏览器原生滚动与虚拟历史之间也没有完整同构关系。

## 5. Freelog 的落地顺序

1. **只给插件分配局部栈。** 公开主题继续独占地址栏、版本路径和真实前进历史。从 [widget.ts 的实例创建](../../packages/freelog-runtime-core/src/structure/widget.ts#L109-L129)区分角色，在启动前选择同一套能力。确认 [freelogApp.router](../../packages/freelog-runtime-core/src/structure/freelogApp.ts#L77-L86) 不会把插件的 back 重新送到宿主。
2. **把运行时代次与执行文档绑定。** 同一实例的静态与懒加载资源保持相同基准。按版本、授权范围复用资源字节。新实例绝不直接复用已经持有旧 history 的模块对象。qiankun 的同名恢复需明确选择续用旧会话或等待 unload 后重新求值。
3. **按入口开放能力。** 先覆盖现有 Vue、React 浏览器模式，保持守卫由库处理。对需要真实锚点的插件，单独检查可取消的 navigate 事件和 DOM 归属。若 MicroApp 把渲染节点放回宿主文档，子窗口的监听器不会替宿主接到点击产生的导航。这是独立文档方案与仅用 iframe 做 JS 沙盒的关键差异。
4. **统一登录与资源链维持公共边界。** [登录回跳](../../packages/freelog-runtime-core/src/structure/loginWindow.ts#L33-L39)和分享目标使用公开主题地址，插件私有页只用于当前会话。真实切号、授权变化、资源 CDN、跨域字体和登录站点仍需业务联调。本轮没有接入这些服务。
5. **选择信任模型。** 本轮是协作插件的功能隔离。能直接访问同源 parent、宿主 DOM、被传入的原生函数，就不能据此声明安全隔离。把插件放入跨源隔离环境还需要单独的通信与授权设计。

**最终判断。** 对希望不改 Vue、React 项目，优先保留原生模块语义的 Freelog，最有价值的验证结果是独立文档、提前安装、地址镜像和有限的导航取消可以协同工作。对于必须把 DOM 合入宿主的项目，qiankun 的图级处理值得参考，但仍需独立处理真实节点的默认动作与旧图复用。两种路线都不应承诺任意脚本无差别透明。

[逐组复核 60 个实验](19-native-esm-lab.md) · [回到框架比较](README.md)
