import { createRoot, type Root } from 'react-dom/client'
import { flushSync } from 'react-dom'
import App from './App.tsx'
import './index.css'
import type { BootstrapContext } from 'qiankun'
import type { AppProps, PackageReport, UpdateProps } from '../../shared/contracts.ts'
import { standaloneSDK } from '../../shared/standalone.ts'

let root: Root | undefined

let report: PackageReport | undefined

// 冷加载时记录稳定身份。不能在这里读取随挂载变化的 sdk 或查询 React 根节点。
export async function bootstrap({ name, entry }: BootstrapContext) {
  if (import.meta.env.DEV) console.debug('[React bootstrap]', name, entry)
}

// mount 获取当前容器和本轮数据。每次重挂都需要新的 React Root。
export async function mount({ container, sdk, message }: AppProps) {
  const target = container.querySelector<HTMLElement>('.resource-plugin')
  if (!target) throw Error('未找到插件挂载点')
  report = await sdk.readPackage()
  root = createRoot(target)
  await update({ sdk, message })
}

// 同一份 Root 再 render 可以保留展开等状态。这里用 flushSync 让宿主在
// await update() 后即可读到本轮文字，避免重建组件树。更新不用于切换账号。
export async function update({ sdk, message }: UpdateProps) {
  const instance = root
  const current = report
  if (!instance || !current) throw Error('插件尚未挂载')
  flushSync(() => instance.render(<App sdk={sdk} report={current} message={message} />))
}

// 在沙盒释放前让 React 清理 effect，并丢弃本轮报告。
export async function unmount() {
  root?.unmount()
  root = undefined
  report = undefined
  // React's development build queues a passive-effects task that reads window.event.
  // Yield before qiankun revokes the window proxy after this lifecycle returns.
  if (import.meta.env.DEV) await new Promise<void>(resolve => window.setTimeout(resolve, 0))
}

// 独立访问开发服务器时没有宿主，需要主动调用一次 mount。
if (!window.__POWERED_BY_QIANKUN__) {
  void mount({ container: document.body, sdk: standaloneSDK('plugin') })
}
