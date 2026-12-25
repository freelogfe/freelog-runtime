import type { IsolationPluginContext } from 'qiankun'
import type { Report } from './probes/common.ts'

type Mount = (root: HTMLElement, name: string, report: Report) => Promise<() => void>

export function showDomLab(slot: HTMLElement, compartment: IsolationPluginContext['compartment'], vue: boolean, name: string) {
  const panel = document.createElement('details')
  panel.className = 'navigation-lab dom-lab'
  panel.dataset.domLab = name
  const title = vue ? 'Vue Teleport' : 'React Portal'
  panel.innerHTML = '<summary>DOM 与事件 · ' + title + '</summary>' +
    '<div data-probe-root></div><output aria-live="polite">正在加载…</output>' +
    '<p>点击右下角对应浮层，观察组件父级与文档计数。折叠可隐藏浮层。</p>'
  const output = panel.querySelector('output')!
  const root = panel.querySelector<HTMLElement>('[data-probe-root]')!
  const stats = output.dataset
  const report: Report = (key, value) => {
    stats[key] = value ?? String(Number(stats[key] ?? 0) + 1)
    if (!stats.ready) return
    output.textContent = [
      name + ' · ' + stats.ready,
      '窗口 ' + stats.window + ' · 节点 ' + stats.owned + ' · 浮层 ' + stats.portal,
      '按钮 ' + (stats.child ?? 0) + ' · 组件父级 ' + (stats.parent ?? 0),
      '文档点击 ' + (stats.document ?? 0) + ' · 键盘 ' + (stats.keys ?? 0),
    ].join('\n')
  }

  let closed = false
  let pending: Promise<void> | undefined
  let unmount: (() => void) | undefined
  async function start() {
    const { default: code } = await (vue ? import('virtual:dom-vue') : import('virtual:dom-react'))
    if (closed) return
    const module = await compartment.evaluateModuleScript({ code, baseUrl: location.href })
    if (closed) return
    if (typeof module.mount !== 'function') throw Error('实验模块缺少 mount')
    unmount = await (module.mount as Mount)(root, name, report)
  }
  panel.ontoggle = () => {
    if (closed) return
    const layer = document.querySelector<HTMLElement>('[data-dom-layer="' + CSS.escape(name) + '"]')
    if (layer) layer.toggleAttribute('data-probe-hidden', !panel.open)
    if (panel.open) pending ??= start().catch(error => {
      output.textContent = '实验失败 · ' + String(error)
      console.error(error)
    })
  }
  slot.append(panel)
  return async () => {
    closed = true
    panel.ontoggle = null
    await pending
    unmount?.()
    panel.remove()
  }
}
