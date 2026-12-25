import { createApp, type App as VueApp } from 'vue'
import App from './App.vue'
import { createAppRouter } from './router.ts'
import './style.css'
import type { BootstrapContext } from 'qiankun'
import type { AppProps, UpdateProps } from '../../shared/contracts.ts'
import { standaloneSDK } from '../../shared/standalone.ts'

let app: VueApp | undefined
let router: ReturnType<typeof createAppRouter> | undefined

let view: InstanceType<typeof App> | undefined

// 每份已加载实例初始化一次。这里仅有固定的 name、entry，没有容器与本轮 sdk。
export async function bootstrap({ name, entry }: BootstrapContext) {
  if (import.meta.env.DEV) console.debug('[Vue bootstrap]', name, entry)
}

// 每次挂载都在本次容器内找根节点。多个主题同屏时不能使用全局的 #app。
export async function mount({ container, sdk, message }: AppProps) {
  const target = container.querySelector<HTMLElement>('.music-theme')
  if (!target) throw Error('未找到主题挂载点')
  const instance = createApp(App, { sdk, message })
  app = instance
  router = createAppRouter(sdk.self.type === '插件')
  instance.use(router)
  await router.isReady()
  view = instance.mount(target) as InstanceType<typeof App>
  await view.open()
}

// 可选生命周期。保留 Vue 组件树及其局部状态，等本轮 DOM 更新后才完成。
export async function update({ message }: UpdateProps) {
  if (!view) throw Error('主题尚未挂载')
  await view.setMessage(message)
}

// 卸载会触发组件内的 onBeforeUnmount，释放 Worker 和媒体监听。
export async function unmount() {
  app?.unmount()
  router?.options.history.destroy()
  router = undefined
  view = undefined
  app = undefined
}

// Vite 独立运行时自行启动。嵌入时由 qiankun 调用 mount，避免重复渲染。
if (!window.__POWERED_BY_QIANKUN__) {
  void mount({ container: document.body, sdk: standaloneSDK('theme') })
}
