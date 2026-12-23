import { page, set, title } from './store.mjs'
import { react, vue } from './widgets.mjs'

export function create(ctx) {
  const get = name => document.querySelector('[data-action="' + name + '"]')
  const current = get('page')
  const history = ctx.pages(page, n => { set(n); paint() })
  function paint() {
    current.textContent = title()
    current.dataset.value = window.page
    current.dataset.same = String(self === window && window === globalThis)
  }
  function listen(name, fn) {
    const node = get(name)
    node.addEventListener('click', fn)
    ctx.onClose(() => node.removeEventListener('click', fn))
  }
  let annotated = false
  return {
    mount() {
      paint()
      listen('next', () => history.push(page + 1))
      listen('back', () => history.go(-1))
      listen('forward', () => history.go(1))
      listen('note', async () => {
        const { note } = await import('./notes.mjs')
        if (!ctx.valid()) return
        get('text').textContent = note()
        get('text').dataset.evaluations = window.notesEvaluated
        if (!annotated) ctx.style('.annotation { border-left: 3px solid teal; padding-left: 6px }')
        annotated = true
      })
      listen('late', async () => {
        const value = await ctx.delayed()
        if (ctx.valid()) await history.push(value)
      })
      if (ctx.ui === 'vue') vue(ctx)
      if (ctx.ui === 'react') react(ctx)
    },
    unmount() { history.stop() }
  }
}
