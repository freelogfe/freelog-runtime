// This is also the interactive exercise. Load it in a fresh lab tab for each case.
const A = 'reader-a'
const B = 'reader-b'
const browserPath = () => location.pathname + location.search + location.hash

async function traverse(direction) {
  // Register after the engine. A synthetic "onlyForBrowser" event cannot satisfy this wait.
  await new Promise((resolve, reject) => {
    function finish(error) {
      clearTimeout(timer)
      window.removeEventListener('popstate', onPop)
      if (error) reject(error)
      else resolve()
    }
    function onPop(event) { if (event.isTrusted) finish() }
    const timer = setTimeout(() => finish(new Error('未观察到浏览器 popstate')), 4000)
    window.addEventListener('popstate', onPop)
    history[direction]()
  })
}

export async function runRouting(mode = 'search', fixture = 'empty') {
  const lab = window.__HANDBOOK_LAB__
  if (!lab?.ready || lab.snapshot().allApps.length) throw new Error('请在新的实验台页面就绪后运行')
  if (!['search', 'native', 'native-scope'].includes(mode)) throw new Error('未知实验模式')
  if (!['empty', 'other', 'own'].includes(fixture)) throw new Error('未知历史记录')
  const search = mode === 'search'
  const names = search ? [A, B] : [A]
  const steps = []
  const hostEvents = []
  let eventIndex = 0
  function onHostPop(event) {
    hostEvents.push({ path: browserPath(), trusted: event.isTrusted, onlyForBrowser: !!event.onlyForBrowser })
  }
  async function record(action) {
    // This lab uses the engine's default zero router-event-delay. Cross the queued
    // timer turn before sampling, including when the engine deliberately skips A.
    await lab.wait(0)
    await lab.wait(0)
    const { apps } = lab.snapshot()
    const childEvents = lab.events.slice(eventIndex)
      .filter(event => event.kind === 'child:popstate')
      .map(({ name, path, state, trusted }) => ({ name, path, state, trusted }))
    eventIndex = lab.events.length
    steps.push({
      action, url: browserPath(), state: structuredClone(history.state),
      paths: Object.fromEntries(names.map(name => [name, apps[name].probe.path])),
      enginePaths: Object.fromEntries(names.map(name => [name, apps[name].enginePath])),
      hostEvents: hostEvents.splice(0), childEvents,
    })
  }
  async function push(name, chapter) {
    const path = '/chapter/' + chapter
    lab.navigate(name, path)
    const deadline = performance.now() + 3000
    while (lab.snapshot().apps[name].probe.path !== path) {
      if (performance.now() > deadline) throw new Error(name + ' 未上报 ' + path)
      await lab.wait(10)
    }
    await record('push ' + name + ' ' + chapter)
  }
  async function move(direction) {
    await traverse(direction)
    await record(direction)
  }

  // Seed same-document entries before mounting. No synthetic popstate or mock router.
  if (search) {
    history.replaceState(null, '', '/v0.5?theme=%2Fhome&reader-a=%2Fchapter%2F1&reader-b=%2Fchapter%2F8')
  } else {
    const previous = fixture === 'empty' ? null : {
      __MICRO_APP_STATE__: {
        [fixture === 'own' ? A : B]: { fullPath: '/from-state', state: { page: 7 }, mode },
      },
    }
    history.replaceState(previous, '', '/from-browser?step=1')
    history.pushState(null, '', '/current')
  }
  window.addEventListener('popstate', onHostPop)
  try {
    for (const name of names) await lab.mount(name, { routerMode: mode })
    await record('mount')
    if (search) {
      await push(B, 9)
      await push(A, 2)
      await move('back')
      await move('forward')
      await push(B, 10)
      await move('back')
      await move('forward')
    } else {
      await move('back')
    }
    return { mode, ...(!search && { fixture }), steps }
  } finally {
    window.removeEventListener('popstate', onHostPop)
  }
}
