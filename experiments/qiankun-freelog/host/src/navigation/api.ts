import { localPage, type Entry } from './entries.ts'

interface Actions {
  current(): Entry
  all(): Entry[]
  jump(entry: Entry): Promise<void>
  write(href: string, replace: boolean, data: unknown): void
  reload(): Promise<void>
}

// 局部 Navigation 子集。不能把真实 Navigation 绑定给插件，否则 navigate/back 会改变主题地址。
export function createLocalNavigation(actions: Actions) {
  const views = new WeakMap<Entry, ReturnType<typeof toView>>()
  function toView(entry: Entry) {
    return Object.freeze({
      key: entry.key, id: entry.id, url: entry.href, sameDocument: true,
      get index() { return actions.all().indexOf(entry) },
      getState: () => structuredClone(entry.data),
    })
  }
  function view(entry: Entry) {
    let result = views.get(entry)
    if (!result) {
      result = toView(entry)
      views.set(entry, result)
    }
    return result
  }
  const events = new EventTarget()
  const position = () => actions.all().indexOf(actions.current())
  function changed(from: Entry, navigationType: string | null) {
    events.dispatchEvent(Object.assign(new Event('currententrychange'), { from: view(from), navigationType }))
  }

  function run(type: 'push' | 'replace' | 'traverse' | 'reload', target: () => string | Entry | undefined,
    options: { state?: unknown; info?: unknown } = {}) {
    async function commit() {
      const entry = target()
      if (entry === undefined) throw new DOMException('没有相应的历史记录', 'InvalidStateError')
      const href = typeof entry === 'string' ? localPage(entry, actions.current().href) : entry.href
      const data = typeof entry === 'string' ? structuredClone(options.state) : entry.data
      const event = Object.assign(new Event('navigate', { cancelable: true }), {
        navigationType: type, canIntercept: false, info: options.info, userInitiated: false,
        destination: { url: href, sameDocument: true, getState: () => structuredClone(data) },
      })
      if (!events.dispatchEvent(event)) throw new DOMException('插件取消了本次导航', 'AbortError')
      if (type === 'reload') {
        // 原沙盒会被终止，返回旧条目的快照。不能从新实例泄漏其窗口或条目。
        const snapshot = view(actions.current())
        await actions.reload()
        return snapshot
      }
      if (typeof entry === 'string') actions.write(href, type === 'replace', data)
      else if (entry !== actions.current()) await actions.jump(entry)
      return view(actions.current())
    }
    const committed = commit()
    const finished = committed.then(result => {
      if (type !== 'reload') events.dispatchEvent(new Event('navigatesuccess'))
      return result
    }, error => {
      events.dispatchEvent(Object.assign(new Event('navigateerror'), { error }))
      throw error
    })
    // 调用方可以只等待 committed、只等待 finished 或完全忽略返回值。
    void finished.catch(() => {})
    return { committed, finished }
  }

  const navigation = Object.assign(events, {
    entries: () => actions.all().map(view),
    navigate: (url: string, options?: { history?: 'auto' | 'push' | 'replace'; state?: unknown; info?: unknown }) =>
      run(options?.history === 'replace' ? 'replace' : 'push', () => String(url), options),
    back: () => run('traverse', () => actions.all()[position() - 1]),
    forward: () => run('traverse', () => actions.all()[position() + 1]),
    traverseTo: (key: string) => run('traverse', () => actions.all().find(entry => entry.key === key)),
    reload: () => run('reload', actions.current),
    updateCurrentEntry({ state }: { state: unknown }) {
      const entry = actions.current()
      entry.data = structuredClone(state)
      changed(entry, null)
    },
  })
  Object.defineProperties(navigation, {
    currentEntry: { get: () => view(actions.current()) },
    canGoBack: { get: () => position() > 0 },
    canGoForward: { get: () => position() + 1 < actions.all().length },
  })
  return { navigation, changed }
}
