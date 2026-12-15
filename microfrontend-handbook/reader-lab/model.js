// One model per mount. No mutable module-level chapter, subscription or timer.
export function createReader({ signal, subscribe, request, report }, render) {
  let state = { number: 1, title: '海上的灯', notices: 0, note: false, pending: false }
  let revision = 0
  function update(patch) {
    if (signal.aborted) return
    state = { ...state, ...patch }
    render(state)
  }
  async function openChapter(slow) {
    const mine = ++revision
    update({ pending: slow, error: null })
    try {
      const number = slow ? await request(signal) : state.number + 1
      if (signal.aborted || mine !== revision) return
      const { chapter } = await import('./chapter.js')
      if (signal.aborted || mine !== revision) return
      update({ ...chapter(number), lazy: true, pending: false })
    } catch (error) {
      if (mine === revision) update({ error: error.message, pending: false })
    }
  }
  return {
    initial: state,
    turn: () => openChapter(false),
    slow: request && (() => openChapter(true)),
    toggle: () => update({ note: !state.note }),
    connect() {
      const off = subscribe(() => update({ notices: state.notices + 1 }))
      report('ready')
      return () => {
        off()
        report('cleanup')
      }
    },
  }
}
