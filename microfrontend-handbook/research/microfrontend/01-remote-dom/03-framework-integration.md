# 完整 Vue 和 React 项目如何接入宿主组件

[专题首页](README.md) · [源码路径](02-remote-dom-protocol.md) · [性能与兼容性](04-performance.md) · [复现实验](05-component-lab.md)

本页讲 Shopify 示例采用的组件映射路径。想继续写普通 button、input 和 SVG，先看[原生节点镜像](06-native-dom.md)。只拿到完整站点产物时，先评估[独立来源文档](09-free-themes.md)。

目标是把一份能独立开发、分路由、懒加载、可卸载的应用接进宿主。已有工程需要访问源码并重新构建。只拿到一份依赖真实浏览器的 dist，无法靠替换入口自动获得这套能力。

下文是工程设计。给出的片段分别解释各层的合同，省略类型、异常分支和导入上下文。真正运行过的代码范围和失败输入见[实验记录](04-performance.md)。

## 1. 先给现有项目做一次依赖盘点

从入口依次翻到路由、布局和业务组件。把第三方依赖一并纳入，尤其注意模块顶层执行的浏览器检测。

| 现有代码 | 接入时怎么改 | 最小验收 |
| --- | --- | --- |
| Vue SFC、React 函数组件、Pinia、Redux、业务计算 | 保留状态与业务逻辑。替换依赖真实 DOM 的叶子组件和中间件 | 左右栏同一模块独立计数，退出 A 不影响 B |
| 原生 button、input、第三方 UI 库 | 映射到宿主实现的组件，定义属性、事件和方法 | 按钮真实点击能回到插件，输入法组合期间无回写跳字 |
| vue-router、React Router | Worker 内存路由，宿主协调真实 URL | 直接打开深链、后退一次、只发一笔业务请求 |
| 页面 CSS、CSS Modules、CSS-in-JS | 明确宿主管理样式或约定独立的样式交付渠道 | 首屏、懒加载页面、弹层分别核对 computed style |
| document、window、history、localStorage、Cookie | 判断调用意图，改用数据快照或受控服务 | Worker 没有页面对象时也可完成业务 |
| 编辑器、图表、播放器、拖动、画布 | 整个控件移到主线程，给 Worker 暴露高层动作 | 不按每个鼠标移动或每个字形触发跨线程往返 |

若大量业务组件必须同步读取布局、全局选择器和 DOM 事件，先把最难的一页迁移出来评估。只想让搜索、索引或排版计算离开主线程时，直接使用计算 Worker 即可。

## 2. 怎么组织文件

```text
host/
  create-session.ts        一次挂载拥有 Worker、RPC、receiver、根和退出流程
  components.tsx           组件白名单，真实按钮、输入框、弹窗
  shadow-style.ts          将样式交付给本实例的 Shadow Root
  navigation.ts            页面 URL、前进后退、导航确认
contract/
  ui.ts                    组件名、props、events、slots、methods 的版本约定
  api.ts                   文件、导航、确认等跨线程请求和错误类型
remote/
  worker.ts                启动环境并建立通信，延迟加载框架
  elements.ts              在 Worker 内定义远端元素
  vue/entry.ts             Vue 根、独立 store 与内存路由
  vue/Reader.vue           业务页面和远端标签
  react/entry.tsx          React 根、路由与错误边界
  react/ui.tsx             将 JSX props 和 ref 映射到远端元素
  react/Reader.tsx         业务页面与状态
```

这是建议的职责边界。真实应用可以只交付 Vue 或 React 中的一套。宿主不必与插件使用相同框架。若宿主页面本身是 Vue，可以在 Vue 提供的空容器中装配这里的 React 宿主渲染器，并在父组件退出时卸载。另一条路线是使用核心接收器的订阅接口自行实现 Vue 宿主渲染层，需要自行覆盖节点更新、插槽、方法登记和清理。

## 3. 先让两侧对一个按钮达成一致

### Worker 中定义组件

```ts
// 仅在安装 polyfill 后加载
import {createRemoteElement, RemoteRootElement} from '@remote-dom/core/elements'

export const ButtonElement = createRemoteElement({events: ['press']})
export const TextElement = createRemoteElement({
  properties: {emphasis: {type: Boolean}},
})

customElements.define('remote-root', RemoteRootElement)
customElements.define('ui-button', ButtonElement)
customElements.define('ui-text', TextElement)
```

这些类描述允许变化的内容。宿主会为 `ui-button` 创建真实 button。若用 React 元素作为 slot 属性，再按[上游元素定义](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink/app/remote/elements.ts)注册 remote-fragment，宿主也要提供相应映射。同一 Worker 的自定义元素名称只注册一次。

### 主线程装配一份实例

```tsx
import {forwardRef} from 'react'
import {createRoot} from 'react-dom/client'
import {ThreadWebWorker} from '@quilted/threads'
import {
  RemoteReceiver, RemoteRootRenderer, createRemoteComponentRenderer,
} from '@remote-dom/react/host'

const Button = forwardRef(function Button({children, onPress}, ref) {
  return <button type="button" onClick={() => onPress?.()}>{children}</button>
})
const Text = forwardRef(function Text({children, emphasis}, ref) {
  return <span className={emphasis ? 'strong' : ''}>{children}</span>
})
const components = new Map([
  ['ui-button', createRemoteComponentRenderer(Button, {
    eventProps: {onPress: {event: 'press'}},
  })],
  ['ui-text', createRemoteComponentRenderer(Text)],
])

// 每次挂载创建新的外层元素，避免重复 attachShadow
const shell = document.createElement('article')
container.append(shell)
const shadow = shell.attachShadow({mode: 'open'})
const view = document.createElement('div')
shadow.append(view)
const hostRoot = createRoot(view)
const receiver = new RemoteReceiver()
const worker = new Worker(new URL('../remote/worker.ts', import.meta.url), {
  type: 'module',
})
const thread = new ThreadWebWorker(worker)
hostRoot.render(<RemoteRootRenderer receiver={receiver} components={components}/>)
await thread.imports.mount(receiver.connection, {framework, initialPath})
```

真实组件只解构需要的字段。把所有远端 props 展开到真实标签会扩大插件权限。这里两个简单组件没有暴露原生 ref 的方法。需要 `focus`、`open`、`close` 时，通过限定的命令接口暴露对应操作。

### Worker 入口分配一次挂载

```ts
import '@remote-dom/core/polyfill'
import '@remote-dom/react/polyfill'
import {ThreadWebWorker} from '@quilted/threads'
import './elements'

let dispose
new ThreadWebWorker(self, {
  exports: {
    async mount(connection, options) {
      const root = document.createElement('remote-root')
      root.connect(connection)
      document.body.append(root)
      const entry = options.framework === 'vue'
        ? await import('./vue/entry')
        : await import('./react/entry')
      const unmount = await entry.start(root, options)
      dispose = () => {
        unmount()
        root.remove()
      }
    },
    unmount() {
      dispose?.()
      dispose = undefined
    },
  },
})
```

这段演示一次成功的调用。它和上游一样直接使用 connection。React 连续操作时，逐条发送可能暴露[监听移除到重新注册之间的空档](04-performance.md)。建议对同步变更使用微任务批处理，方法调用另行处理，详见[队列和方法返回值](02-remote-dom-protocol.md)。正式接入还需要处理挂载未完成就退出、重复调用、初始化失败和超时，详见最后一节。

## 4. Vue 工程的改造顺序

### 4.1 让 Vite 的生产 Worker 也会编译 SFC

[官方示例的配置](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink/vite.config.js)把 `ui-*` 认作自定义元素。若省略这一步，编译器可能按 Vue 组件解析标签。对本次带动态分块的构建，关键配置如下。

```ts
import {defineConfig} from 'vite'
import vue from '@vitejs/plugin-vue'

const vuePlugin = () => vue({
  template: {
    compilerOptions: {isCustomElement: tag => tag.startsWith('ui-')},
  },
})

export default defineConfig({
  plugins: [vuePlugin()],
  worker: {
    format: 'es',
    plugins: () => [vuePlugin()],
  },
})
```

主构建与 Worker 构建分别获得新插件实例。只跑开发服务器会漏掉问题。需要 React JSX 时保证对应构建也有正确的 JSX 转换。本次混合构建使用了自动 JSX 运行时。若需要其他转换插件，也要确认它们进入 Worker 构建。[Vite Worker 配置](https://vite.dev/config/worker-options)

### 4.2 从应用入口拿掉页面依赖

```ts
// remote/vue/entry.ts
import {createApp} from 'vue'
import {createRouter, createMemoryHistory} from 'vue-router'
import {createPinia} from 'pinia'
import App from './App.vue'
import {routes} from './routes'

export async function start(root, {initialPath}) {
  const app = createApp(App)
  const router = createRouter({history: createMemoryHistory(), routes})
  app.use(createPinia())
  app.use(router)
  await router.replace(initialPath)
  await router.isReady()
  app.mount(root)
  return () => app.unmount()
}
```

[Vue Router 内存模式](https://router.vuejs.org/guide/essentials/history-mode.html)要显式提供初始位置。route component 的懒加载仍走模块图。已有持久化插件若在 import 时访问 localStorage，要从依赖入口拆出存储适配。上面的 Pinia 和路由是项目设计示例，本次计数实验没有加载它们。

### 4.3 迁移视图，保留业务事件

```vue
<script setup>
import {ref} from 'vue'
const chapter = ref(1)
function turn() { chapter.value++ }
</script>

<template>
  <ui-text>第 {{ chapter }} 章</ui-text>
  <ui-button @press="turn">下一章</ui-button>
</template>
```

生产项目可再包一层普通 Vue 组件，把 `@press` 转为应用内部使用的 emit。不要逐页分散实现相同协议。表单 v-model 要补一层 value 和 change 的双向约定，不能只换标签名。

### 4.4 一个实际失败的引用

[原始 App.vue](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/examples/kitchen-sink/app/remote/examples/App.vue#L6-L25) 用 `ref` 保存远端 modal。我们的 Worker 中，数字累加正常，点击 Close 时弹窗保留。最先失败的操作发生在 Worker 侧。

```ts
// 对照一，保留原始引用，观察是否被代理
isProxy(modal.value)                   // true
modal.value === toRaw(modal.value)     // false
modal.value.close()                    // Cannot call method close on an unconnected node

// 对照二，诊断时绕过这一层包装
toRaw(modal.value).close()             // 宿主收到 close

// 对照三，声明时保留对象身份
const modalRef = shallowRef()
```

在 SFC 中保持模板 ref 名字一致即可，例如把 `const modal = ref()` 改为 `const modal = shallowRef()`。普通计数仍使用 `ref(0)`。原因是方法调用以 this 作为 WeakMap 键，[ID 和连接记录](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/elements/internals.ts#L298-L310)登记的是原节点。传入代理对象时，查找发生在不同的键上。

这个反例只针对本次 Vue 运行时与远端元素组合。节点真的已经退出时，改用 shallowRef 也不会让连接复活。[Vue shallowRef 语义](https://vuejs.org/api/reactivity-advanced.html#shallowref) · [上游测试矩阵](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/e2e/basic.e2e.ts#L3-L18)

## 5. React 工程的改造顺序

### 5.1 在 Worker 中启动正常的 React 根

```tsx
// remote/react/entry.tsx
import {createRoot} from 'react-dom/client'
import {MemoryRouter} from 'react-router-dom'
import {App} from './App'

export function start(root, {initialPath}) {
  const app = createRoot(root)
  app.render(
    <MemoryRouter initialEntries={[initialPath]}>
      <App />
    </MemoryRouter>
  )
  return () => app.unmount()
}
```

Worker 中 ReactDOM 使用的是代理 DOM。它和主线程 React 根各自维护组件树。`root.render` 返回时不能据此判断页面已显示。对应实现见 [React createRoot](https://react.dev/reference/react-dom/client/createRoot) 与 [MemoryRouter](https://reactrouter.com/api/declarative-routers/MemoryRouter)。

### 5.2 在组件边界翻译事件

```tsx
import {useCallback, useState} from 'react'
import {createRemoteComponent} from '@remote-dom/react'
import {ButtonElement, TextElement} from '../elements'

const Text = createRemoteComponent('ui-text', TextElement)
const Button = createRemoteComponent('ui-button', ButtonElement, {
  eventProps: {onPress: {event: 'press'}},
})

export function Reader() {
  const [chapter, setChapter] = useState(1)
  const turn = useCallback(() => setChapter(previous => previous + 1), [])
  return <>
    <Text>第 {chapter} 章</Text>
    <Button onPress={turn}>下一章</Button>
  </>
}
```

这里有两个容易看反的函数。Worker 的 `createRemoteComponent` 把 JSX 变成远端元素并登记事件。主线程的 `createRemoteComponentRenderer` 消费接收器里的对象，调用真正的 React 组件。

[远端包装组件的 layout effect](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/react/source/component.tsx#L158-L193) 按引用比较前后 props。新函数会触发旧事件移除和新事件登记。跨线程时新增的成本可以直接从 mutation 记录中看到。只有闭包语义正确时才稳定函数身份。原来的 onClose 读取当前计数，强行给它空依赖会读旧值。

### 5.3 处理现有组件库

1. `useLayoutEffect` 内的真实尺寸读取移到主线程。宿主用 ResizeObserver 或专门方法报尺寸，附上布局版本，Worker 丢弃过期回复。
2. `createPortal(..., document.body)` 和 Vue Teleport 指向的是 Worker 的代理环境。给弹窗定义组件、slot 和方法，宿主在实例内提供真实 dialog。
3. React SyntheticEvent、真实 Event、DOM 引用都不作为业务参数跨线程发送。宿主即时提取 value、checked、selection 等允许的数据。阻止链接默认跳转在宿主同步执行。
4. 本次 [React 适配包](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/react/package.json#L67-L81) 声明的 peer 范围是 17 或 18。示例使用 ReactDOM 18 的 createRoot。React 19、服务端组件和 hydration 需要独立验证。

## 6. 引用远程入口，如何处理资源和 CSS

| 资源 | 推荐归属 | 必须检查 |
| --- | --- | --- |
| Worker 启动模块 | 宿主同源的固定入口 | `worker-src` 策略、响应类型、生产资源前缀 |
| 独立发布的插件入口 | 同源 Worker 按已批准版本动态导入 | [Worker 构造限制](https://developer.mozilla.org/en-US/docs/Web/API/Worker/Worker)、跨源模块 CORS、MIME、每级异步 chunk |
| 远端元素与 polyfill | 同一 Worker 内确保只有一套核心运行时 | 两份 core 的 WeakMap 彼此独立。分别打包时要统一解析到同一模块身份 |
| 真实样式 | 主线程主题、组件、按版本注册的插件样式 | CSS 插入位置、相对字体和图片的最终地址、懒加载时机 |
| 业务文件和身份 | 受控 API | Worker 的 location 表示脚本位置。路由与业务基址应显式提供 |

一个重要的发布选择是让远端入口自己打包完整的 Worker 运行环境，或者让宿主启动层提供它。两端若各自打包 Remote DOM 的节点管理代码，连接登记与事件调用可能分别落在两份模块里。检查构建图、实际模块 URL 和实例身份，不能只检查包版本号。

宿主接收可信组件样式的示意如下。样式与真实节点的语义匹配仍需调用者保证。

```ts
import css from './reader.css?inline'

const sheet = new CSSStyleSheet()
sheet.replaceSync(css)
shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet]
```

[Vite 的 CSS 导入](https://vite.dev/guide/features.html)和 [ShadowRoot.adoptedStyleSheets](https://developer.mozilla.org/en-US/docs/Web/API/ShadowRoot/adoptedStyleSheets)只解决交付。Vue scoped 的 `data-v-*`、CSS Modules 的 class、Worker 内修改的 style 是否能穿过组件映射，需要逐项验证。自定义元素的[属性更新代码](https://github.com/Shopify/remote-dom/blob/8d6504993e60433e1366624852cd5b62d20d8bfd/packages/core/source/elements/RemoteElement.ts#L641-L677)只处理特定声明和 slot。推荐让宿主组件接收 `tone`、`size`、`emphasis` 等受限参数，在宿主决定真实样式。

## 7. 完整应用还需要两份协议

### 导航协议

1. 宿主从可分享地址解析出初始位置和当前序号 12。Worker 初始化内存路由。
2. 插件请求进入第 2 章，带上来源和当前序号。宿主确认后只写一次真实历史，将新位置和序号 13 发给对应实例。
3. 用户后退时宿主重新读取当前位置，产生新的通知序号 14。Worker 应用恢复位置，禁止把这次恢复再次上报为 push。
4. 旧请求 13 晚到时按实例代次及序号判断能否提交。守卫拒绝、重定向和数据失败要有明确的处理方。

### 退出和故障协议

```text
创建会话 → Worker 环境完成 → 挂上代理根 → 宿主首个业务组件提交 → 可交互
    ↓              ↓                ↓                 ↓
关闭请求 → 禁止新业务提交 → 请求远端卸载 → 主线程清理 → 结束通信 → 终止 Worker
```

- 每次挂载保留独立的会话记录、receiver、消息端点、根和订阅。即使业务名重复，也不要复用上一代事件回调。
- 远端先安装可取消的初始化状态。每次 await 恢复后再检查代次。主动退出时调用 Vue app.unmount 或 React root.unmount，撤销定时器和订阅，回报完成。
- 主线程撤销路由和输入监听、关闭弹层、卸载宿主根、释放接收器与 RPC 引用，再终止 Worker。卸载超时或 Worker 崩溃时，宿主仍需能独立释放自己的资源。
- `worker.terminate()` 会强制结束运行，不能依赖它执行框架清理钩子。宿主忽略旧业务回调的同时，保留处理本次卸载确认的通道至完成或超时。

**验收动作**　同时打开 A、B。A 打开弹窗并启动慢请求，B 切章。关 A、同名重开、放回旧结果。核对新 A 没收到旧消息，B 的焦点和状态仍正常，旧 Worker、宿主组件、监听及通道均已退出。这个用例属于完整工程的验收要求，未包含在本次数值测试内。
