import { prefetchApps, type AppMetadata } from 'qiankun'
import { type Lesson, type Scene } from './lesson.ts'

export function prefetch({ log }: Scene): Lesson {
  return {
    title: '已废弃的手动预取',
    why: '仅用于认识旧接口。3.1 的流式加载器会自行发现资源，展品实验不主动预取付费内容。',
    steps: [
      { title: 'prefetchApps · 空闲时读取', note: '点击后请求教学用 HTML、脚本和样式。不会挂载应用。', run() {
        const app: AppMetadata = { name: 'prefetch-demo', entry: new URL('/__api__/index.html', location.href).href }
        // 已废弃。返回 void，不承诺预取完成。离线、弱网或省流模式可能直接跳过。
        // 传入专用下载函数，所有字节均来自内存。延迟回调仍会在右侧逐条出现。
        prefetchApps([app], async input => {
          const url = new URL(input instanceof Request ? input.url : input)
          log('预取请求', url.pathname)
          return new Response(url.href === app.entry
            ? '<link rel="stylesheet" href="./demo.css"><script src="./demo.js"></script>' : '')
        })
        log('prefetchApps', '调用已返回，等待空闲回调')
      } },
    ],
  }
}
