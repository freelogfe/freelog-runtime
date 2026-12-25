import { loadMicroApp, unloadMicroApp, type MicroApp } from 'qiankun'
import { openApps } from './apps.ts'
import { observe, type Lesson, type Scene } from './lesson.ts'

// 两个容器同时挂载同名应用，区分“当前视图、该句柄使用的实例、同名应用的全部实例”。
export function manual({ first, second, log }: Scene, kind: 'theme' | 'plugin'): Lesson {
  const name = 'api-' + kind
  let apps: Awaited<ReturnType<typeof openApps>>
  let left: MicroApp
  let right: MicroApp
  let primary: ReturnType<typeof apps.describe>
  let other: typeof primary
  async function mount(spec: typeof primary) {
    await apps.check()
    // 第一参描述应用和容器，第二参随实例生效，第三参是宿主观察钩子。无需另调 start。
    const handle = loadMicroApp(spec.app, spec.configuration, observe(log))
    log('loadMicroApp', spec.app.container.id + ' · 已返回句柄')
    // 三个 Promise 指向首次加载、初始化和挂载。getStatus 是读取当时的快照。
    await handle.loadPromise
    log('loadPromise', '已取得生命周期')
    await handle.bootstrapPromise
    log('bootstrapPromise', '初始化完成')
    await handle.mountPromise
    log('mountPromise', '首次视图已就绪')
    log('getStatus', handle.getStatus())
    return handle
  }

  return {
    title: kind === 'plugin' ? '控制 React 插件' : '控制 Vue 主题',
    why: '展开资源面板再执行更新，观察面板状态。随后对比重挂和销毁对两个实例的影响。',
    steps: [
      { title: 'loadMicroApp · 首次挂载', note: '创建第一个实例，观察五个宿主钩子中的前三个。', async run() {
        apps = await openApps(log)
        primary = apps.describe(kind, first, name)
        left = await mount(primary)
      } },
      { title: 'update · 原地更新', note: '修改应用内文字，保留组件树。', async run() {
        // 应用没有导出 update 时这个方法不存在。在 mountPromise 完成后再检查。
        // 显式传全量业务属性，不假定框架会合并旧 props 或重新注入 container。
        if (!left.update) throw Error('当前应用未导出 update')
        await left.update({ sdk: primary.sdk, message: '已更新 · 保留当前组件树' })
        log('update', first.querySelector('[data-notice]')?.textContent ?? '未发现提示')
      } },
      { title: 'unmount · 移除视图', note: '结束本次挂载，实例可供复用。', async run() {
        await left.unmount()
        await left.unmountPromise
        log('unmountPromise', '首次卸载完成')
        log('unmount', left.getStatus())
      } },
      { title: 'mount · 重新挂载', note: '已有实例再次挂载，组件局部状态重新初始化。', async run() {
        await apps.check()
        // 重挂要等待本次 mount() 的返回值，首次 mountPromise 已经完成。
        await left.mount()
        log('mount', left.getStatus())
      } },
      { title: 'loadMicroApp · 同名并存', note: '为另一个容器创建独立实例。', async run() {
        other = apps.describe(kind, second, name)
        right = await mount(other)
      } },
      { title: 'unload · 销毁第一个实例', note: '释放这个实例及其关联句柄，观察第二个实例。', async run() {
        await left.unload()
        log('unload', '第二个实例仍为 ' + right.getStatus())
      } },
      { title: 'unloadMicroApp · 按名称回收', note: '一并清理同名手动实例，包括空闲实例。', async run() {
        await unloadMicroApp(name)
        log('unloadMicroApp', name + ' · 余下实例已销毁')
      } },
    ],
  }
}
