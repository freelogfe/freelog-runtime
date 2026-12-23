import { globals, modules, classic } from './runners.mjs'
import { entry } from './entry.mjs'
import { pages } from './history.mjs'

export function reader(url) {
  return async signal => {
    const plan = await entry(url, signal)
    return async ctx => {
      if (!('CSSScopeRule' in window)) throw Error('本实验需要 CSS @scope')
      const box = document.createElement('section')
      const key = 'r' + crypto.randomUUID()
      box.id = key
      box.append(plan.template.cloneNode(true))
      ctx.root.append(box)
      ctx.onClose(() => box.remove())
      const overlay = document.createElement('div')
      overlay.id = key + '-layer'
      document.body.append(overlay)
      ctx.onClose(() => overlay.remove())
      const root = box.querySelector('main')
      const head = document.createElement('div')
      box.prepend(head)
      const doc = { head, body: root,
        createElement: tag => document.createElement(tag),
        querySelector: selector => box.querySelector(selector) }
      const style = css => {
        if (!ctx.valid()) return
        const sheet = document.createElement('style')
        sheet.textContent = '@scope (#' + key + ', #' + overlay.id + ') { ' + css + ' }'
        head.append(sheet)
      }
      plan.styles.forEach(style)
      const world = globals(doc, ctx.props.start)
      const program = await (plan.format === 'module' ? modules : classic)(plan.url, world, ctx)
      if (!ctx.valid()) throw ctx.signal.reason
      const api = { ...ctx.props, ...ctx, root: box.querySelector('.widgets'), overlay, style, pages }
      const app = program.create(api)
      if (typeof app?.mount !== 'function' || typeof app.unmount !== 'function')
        throw Error('应用需要 mount 与 unmount')
      return app
    }
  }
}
