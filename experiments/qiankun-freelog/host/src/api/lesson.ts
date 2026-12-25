import type { LifeCycles } from 'qiankun'
import type { UpdateProps } from '../../../shared/contracts.ts'

export type Log = (api: string, detail: string) => void
export type Scene = { first: HTMLElement; second: HTMLElement; log: Log }
export type Step = { title: string; note: string; run(): Promise<void> | void }
export type Lesson = { title: string; why: string; steps: Step[] }

// 五个钩子运行在主应用中。第二个参数是子应用的全局视图，可用来核对注入值。
// beforeLoad 是加载过程中的通知，调用时请求可能已发出。授权检查应在加载之前完成。
export function observe(log: Log): LifeCycles<UpdateProps> {
  return {
    beforeLoad: async (app, global) => log('beforeLoad', app.name + ' · ' +
      (global === window ? '宿主窗口' : '独立全局视图')),
    // 同阶段可以传数组。框架按顺序等待每个函数返回的 Promise。
    beforeMount: [
      async (app, global) => {
        log('beforeMount', app.name + ' · 准备挂载')
        // 从传入的全局视图读取标记。宿主自己的 window 不代表当前子应用。
        log('__POWERED_BY_QIANKUN__', String(global.__POWERED_BY_QIANKUN__))
        log('__INJECTED_PUBLIC_PATH_BY_QIANKUN__', global.__INJECTED_PUBLIC_PATH_BY_QIANKUN__ ?? '未注入')
      },
      async app => log('beforeMount[1]', '容器已连接 ' + app.container.isConnected),
    ],
    afterMount: async app => log('afterMount', app.name + ' · 已渲染'),
    beforeUnmount: async app => log('beforeUnmount', app.name + ' · 即将拆除视图'),
    afterUnmount: async app => log('afterUnmount', app.name + ' · 本次挂载结束'),
  }
}

// 等真实事件或生命周期。不用猜 Vite 首次编译需时，也不把 start() 当成可等待的挂载结果。
export async function within<T>(pending: Promise<T>, action: string, ms = 15000): Promise<T> {
  let timer: number | undefined
  try {
    return await Promise.race([pending, new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(Error(action + ' 等待超时')), ms)
    })])
  } finally {
    clearTimeout(timer)
  }
}
