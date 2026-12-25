import {
  addErrorHandler, removeErrorHandler, loadMicroApp, registerMicroApps,
  start, navigateToUrl, LoadAppTimeoutError, QiankunError, type AppConfiguration,
} from 'qiankun'
import { within, type Lesson, type Scene } from './lesson.ts'

export function failures({ first, log }: Scene): Lesson {
  // 只阻塞虚构的本地入口。不改全局 fetch，不访问真实授权服务。
  const config: AppConfiguration = {
    // 预算从取得容器开始，覆盖入口流与生命周期解析，不覆盖应用自己的 mount。
    loadTimeout: 80,
    fetch: (_input, init) => new Promise<Response>((resolve, reject) => {
      const timer = window.setTimeout(() => resolve(new Response('迟到的入口')), 1000)
      init?.signal?.addEventListener('abort', () => {
        clearTimeout(timer)
        reject(init.signal?.reason)
      }, { once: true })
    }),
  }
  const entry = new URL('/__api__/slow.html', location.href).href
  const describe = (error: unknown) => {
    // 先判断基类并读取稳定错误码，再按子类取专属字段，不匹配本地化的错误文字。
    if (!(error instanceof QiankunError)) throw error
    log('QiankunError', error.code)
    if (!(error instanceof LoadAppTimeoutError)) throw error
    log('LoadAppTimeoutError', error.appName + ' · 预算 ' + error.loadTimeout +
      ' ms · 实际 ' + Math.round(error.elapsed) + ' ms')
  }
  let report: (error: Error) => void
  const received = new Promise<Error>(resolve => { report = resolve })
  const onError = (error: Error & { appOrParcelName: string }) => {
    log('全局回调', error.appOrParcelName)
    report(error)
  }
  return {
    title: '同一种超时，两条错误通道',
    why: '故意让本地入口超过加载预算。观察手动加载与路由加载分别在哪里收到错误。',
    steps: [
      { title: 'addErrorHandler', note: '注册路由错误处理器并保留函数引用。', run() {
        addErrorHandler(onError)
        log('addErrorHandler', '监听已启用')
      } },
      { title: '手动加载超时', note: '首次挂载失败由句柄 Promise 报告。', async run() {
        const app = loadMicroApp({ name: 'slow-manual', entry, container: first }, config)
        try {
          await app.mountPromise
          throw Error('未触发预期的挂载超时')
        } catch (error) {
          log('mountPromise', '首次手动加载被拒绝')
          describe(error)
        }
      } },
      { title: '路由加载超时', note: '通过全局回调取得应用名及错误类型。', async run() {
        registerMicroApps([{ name: 'slow-route', entry, container: first, configuration: config,
          activeRule: location => location.hash === '#failure' }])
        start()
        navigateToUrl('#failure')
        const error = await within(received, '路由错误回调')
        describe(error)
        navigateToUrl('#done')
      } },
      { title: 'removeErrorHandler', note: '用同一函数移除两次，观察 true 和 false。', run() {
        log('removeErrorHandler', '第一次 ' + removeErrorHandler(onError))
        log('removeErrorHandler', '再次移除 ' + removeErrorHandler(onError))
      } },
    ],
  }
}
