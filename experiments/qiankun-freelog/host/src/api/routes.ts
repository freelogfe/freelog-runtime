import {
  microApps, navigateToUrl, registerMicroApps, runAfterFirstMounted, setDefaultMountApp,
  start, started, unloadApplication, type LifeCycles, type RegistrableApp,
} from 'qiankun'
import type { UpdateProps } from '../../../shared/contracts.ts'
import { openApps } from './apps.ts'
import { observe, within, type Lesson, type Scene } from './lesson.ts'

export function routes({ first, log }: Scene): Lesson {
  let apps: Awaited<ReturnType<typeof openApps>>
  let finished: ((name: string) => void) | undefined

  // start 和 navigateToUrl 均不返回“界面已经就绪”的 Promise。用 afterMount 作为观察点。
  async function expectMount(name: string, action: () => void) {
    const mounted = new Promise<void>(resolve => {
      finished = current => { if (current === name) resolve() }
    })
    try {
      action()
      await within(mounted, name)
    } finally {
      finished = undefined
    }
  }

  return {
    title: '由地址决定挂载谁',
    why: '这里由 A 根据 #theme 和 #plugin 切换应用。要看 B 内部换页和 C 的独立路由，请点右上角的主题路由链接。',
    steps: [
      { title: 'registerMicroApps · 声明规则', note: '登记两个应用，读取注册表和启动状态。', async run() {
        apps = await openApps(log)
        const items: RegistrableApp<UpdateProps>[] = (['theme', 'plugin'] as const).map(kind => {
          const { app, configuration } = apps.describe(kind, first, kind)
          // activeRule 必须能同步判断。两个互斥条件避免争用同一容器。
          return { ...app, activeRule: location => location.hash === '#' + kind, configuration }
        })
        const hooks: LifeCycles<UpdateProps> = {
          ...observe(log),
          afterMount: async app => {
            log('afterMount', app.name)
            finished?.(app.name)
          },
        }
        // 路由配置跟着注册项传入，第二参是共享钩子。不要把它当作 loadMicroApp 的第二参。
        registerMicroApps(items, hooks)
        log('registerMicroApps', '注册完成，尚未手动挂载')
        // microApps 是注册记录，started 是动态导出值。只读它们，不直接写数组或拷贝初值。
        log('microApps', microApps.map(app => app.name).join(' · '))
        log('started', String(started))
      } },
      { title: 'start · 默认进入主题', note: '首次没有匹配项时进入 #theme，记录第一次挂载。', async run() {
        await apps.check()
        // 只响应第一次 no-app-change 且没有已挂应用的情况，不能拿它当永久 404 规则。
        if (!location.hash) {
          setDefaultMountApp('#theme')
          log('setDefaultMountApp', '首次空路由 → #theme')
        } else log('深链', '保留 ' + location.hash)
        // 必须在首次挂载事件前订阅，不会重放历史事件。
        runAfterFirstMounted(() => log('runAfterFirstMounted', '首次完成 · ' + location.hash))
        const target = location.hash === '#plugin' ? 'plugin' : 'theme'
        await expectMount(target, () => {
          // 3.1 的 start 只接收路由启动选项。重复调用不会反复初始化。
          start({ urlRerouteOnly: true })
          log('start', '按 URL 变化调度')
          log('started', String(started))
        })
      } },
      { title: 'navigateToUrl · 切换应用', note: '触发真实地址变化，让路由器负责卸载和挂载。', async run() {
        await apps.check()
        const next = location.hash === '#plugin' ? 'theme' : 'plugin'
        log('navigateToUrl', '#' + next)
        await expectMount(next, () => navigateToUrl('#' + next))
      } },
      { title: 'unloadApplication · 离开后回收', note: '先登记销毁请求，再离开当前路由。', async run() {
        const current = location.hash.slice(1)
        const next = current === 'theme' ? 'plugin' : 'theme'
        await apps.check()
        // waitForUnmount 会等待路由离开。在导航前 await 它会让流程卡在当前页。
        const retiring = unloadApplication(current, { waitForUnmount: true })
        await Promise.all([within(retiring, '销毁路由应用'), expectMount(next, () => navigateToUrl('#' + next))])
        log('unloadApplication', current + ' 已销毁，注册记录仍有 ' + microApps.length + ' 条')
      } },
      { title: '再次进入 · 检查重新加载', note: '保留的注册规则重新触发加载，首次挂载回调不会重复。', async run() {
        await apps.check()
        const next = location.hash === '#plugin' ? 'theme' : 'plugin'
        await expectMount(next, () => navigateToUrl('#' + next))
        log('navigateToUrl', '已重新进入 ' + location.hash)
      } },
    ],
  }
}
