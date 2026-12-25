import {
  loadMicroApp, precompileModuleSource,
  type AppConfiguration, type ImportHook, type IsolationPlugin, type MicroApp,
  type ModuleSource, type Modules, type ResolveHook,
} from 'qiankun'
import { transpileAssets } from '@qiankunjs/shared'
import { type Lesson, type Log, type Scene } from './lesson.ts'

// 用一个真实监听器演示 Free / Rebuild。插件只管理自己安装的资源。
function audit(log: Log): IsolationPlugin {
  return {
    name: 'freelog-selection',
    bootstrap({ appName }) {
      log('plugins.bootstrap', appName + ' · 脚本求值前')
      return () => async () => {}
    },
    mount({ getContainer }) {
      const onSelect = () => log('selection', getContainer()?.id ?? '未挂载')
      window.addEventListener('lab:select', onSelect)
      log('plugins.mount', '订阅选曲')
      return () => {
        window.removeEventListener('lab:select', onSelect)
        log('Free', '移除本次订阅')
        // 下次挂载时框架重放 Rebuild。监听器由新的 mount 安装，不要注册两次。
        return async container => log('Rebuild', '恢复到 ' + container?.id)
      }
    },
    dispose({ appName }) { log('plugins.dispose', '最终释放 ' + appName) },
  }
}

export function modules({ first, log }: Scene): Lesson {
  // 内存里的两份模块，只有这份受信的教学源码可参与实验。URL 是模块身份，不访问外网。
  const entry = new URL('/__api__/modules/index.html', location.href).href
  const root = new URL('main.js', entry).href
  const title = new URL('title.js', entry).href
  const resolveHook: ResolveHook = (specifier, referrer) => {
    const url = new URL(specifier, referrer).href
    log('resolveHook', specifier + ' → ' + new URL(url).pathname)
    return url
  }
  let artifact: ModuleSource
  let handle: MicroApp

  async function show(alias: boolean) {
    // modules 表优先。只为入口请求调用 importHook，依赖直接从表取出。
    const table: Modules = { [title]: { source: "export const title = '暮色山谷'" } }
    const supply: ImportHook = async url => {
      if (url !== root) throw Error('未知模块 ' + url)
      log(alias ? 'loadHook' : 'importHook', '提供已编译的 main.js')
      return { source: artifact }
    }
    const configuration: AppConfiguration = {
      // HTML 从本地内存返回。模块图交给 hooks，不应再发出 JS 字节请求。
      async fetch(input) {
        if (String(input instanceof Request ? input.url : input) !== entry) throw Error('意外网络请求 ' + input)
        const html = '<html><body><p data-song>等待模块</p><script type="module" entry src="./main.js"></script></body></html>'
        return new Response(html, { headers: { 'Content-Type': 'text/html' } })
      },
      // streamTransformer 面对任意分块，不能假设每个 chunk 都含有完整标签。这里透明转发。
      streamTransformer() {
        let chars = 0
        return new TransformStream<string, string>({
          transform(chunk, controller) { chars += chunk.length; controller.enqueue(chunk) },
          flush() { log('streamTransformer', '转交 ' + chars + ' 个字符') },
        })
      },
      // 自定义 nodeTransformer 会取代默认资源转换。限本例使用，必须保留脚本的沙盒处理。
      // 这里没有共享依赖重定向，委托同版本 @qiankunjs/shared 的 transpileAssets 处理资源。
      nodeTransformer(node, opts) {
        if (node.nodeName === 'SCRIPT') log('nodeTransformer', '交给 ESM 转换器')
        return transpileAssets(node, entry, opts)
      },
      sandbox: {
        styleIsolation: true,
        // 这是代理读取未遮蔽属性时的宿主窗口。globals 只在当前应用的全局视图中生效。
        incubatorContext: window,
        globals: { labChannel: { value: alias ? '备用频道' : '主频道', writable: false } },
        // CSP 的 nonce 只能来自本页服务端授权的脚本。无策略的本地页不伪造 nonce。
        cspNonce: document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce,
        modules: table, resolveHook, plugins: [audit(log)],
        // loadHook 是 importHook 的别名。两种配置用两个独立实例比较。
        ...(alias ? { loadHook: supply } : { importHook: supply }),
      },
    }
    handle = loadMicroApp({ name: alias ? 'api-alias' : 'api-modules', entry, container: first }, configuration)
    await handle.mountPromise
    window.dispatchEvent(new Event('lab:select'))
    log('modules', first.querySelector('[data-song]')?.textContent ?? '无输出')
  }

  return {
    title: '从模块图到隔离插件',
    why: '使用受控的两模块入口，逐步观察静态依赖、沙盒全局变量和事件订阅的寿命。',
    steps: [
      { title: 'precompileModuleSource', note: '解析静态依赖并生成可复用的模块制品，此时不会执行应用。', run() {
        // globalsBaseSet 列出源码使用的裸全局名。编译器将它们连接到应用全局视图。
        artifact = precompileModuleSource({
          url: root, resolveHook, globalsBaseSet: ['labChannel'],
          source: `
            import { title } from './title.js'
            export async function bootstrap() {}
            export async function mount({ container }) {
              container.querySelector('[data-song]').textContent = labChannel + ' · ' + title
            }
            export async function unmount() {}
          `,
        })
        log('precompileModuleSource', '静态依赖 ' + artifact.deps.length + ' 个')
      } },
      { title: 'importHook + modules', note: '观察主频道的文字，以及实际进入钩子的模块。', run: () => show(false) },
      { title: 'Free → Rebuild', note: '卸载后发出一次选曲通知，重挂后再发一次。只有后者应被接收。', async run() {
        await handle.unmount()
        window.dispatchEvent(new Event('lab:select'))
        await handle.mount()
        window.dispatchEvent(new Event('lab:select'))
      } },
      { title: 'loadHook · 更换实例', note: '销毁主频道，同一份预编译模块在新全局视图下显示备用频道。', async run() {
        await handle.unload()
        await show(true)
      } },
      { title: 'dispose · 最终释放', note: '销毁后不再响应选曲事件。', async run() {
        await handle.unload()
        window.dispatchEvent(new Event('lab:select'))
      } },
    ],
  }
}
