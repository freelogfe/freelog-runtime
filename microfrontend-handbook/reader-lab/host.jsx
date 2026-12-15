import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createRuntime } from '../foundations-lab/runtime.mjs'

const paths = { vue: 'Vue · 手写宿主', react: 'React · 手写宿主', micro: 'Vue · MicroApp iframe' }
const requested = new URLSearchParams(location.search).get('mode')
const mode = Object.hasOwn(paths, requested) ? requested : 'vue'

async function createDriver() {
  if (mode !== 'micro') {
    const runtime = createRuntime()
    return options => runtime.mount({ ...options, entry: '/reader/' + mode + '.js' })
  }

  // The local bundler ESM references process.env. Scope this bridge to the engine page.
  window.process ??= { env: { NODE_ENV: 'production' } }
  const url = '/engine.js'
  const { default: engine, removeDomScope } = await import(/* @vite-ignore */ url)
  engine.start({ iframeSrc: location.origin + '/empty.html' })
  return async ({ name, container, props, capabilities }) => {
    // Wait for both the engine lifecycle and the Vue commit in the child realm.
    const ready = Promise.withResolvers()
    const bridge = { ...capabilities, report(event) {
      removeDomScope()
      capabilities.report(event)
      if (event === 'ready') ready.resolve()
    } }
    const mounted = await engine.renderApp({
      name, container, url: location.origin + '/reader/', iframe: true, 'router-mode': 'pure',
      data: { props, capabilities: bridge },
    })
    if (!mounted) throw new Error(name + ' 引擎挂载失败')
    await ready.promise
    return {
      async unmount() {
        const done = await engine.unmountApp(name, { destroy: true, clearData: true })
        if (!done) throw new Error(name + ' 引擎卸载失败')
      },
    }
  }
}

function createDesk(paint) {
  const generations = { A: 0, B: 0 }
  const handles = {}
  const listeners = new Set()
  const held = []
  const events = []
  let cleaned = 0
  let discarded = 0
  let mount
  function record(line) {
    events.unshift(line)
    paint({ listeners: listeners.size, pending: held.length, cleaned, discarded, events: events.slice(0, 10) })
  }
  async function open(slot) {
    const label = slot + ' · ' + (++generations[slot])
    const capabilities = {
      subscribe(receive) {
        listeners.add(receive)
        return () => listeners.delete(receive)
      },
      request(signal) {
        // Simulate a non-cancellable result. The host keeps the original signal across remounts.
        return new Promise(resolve => {
          held.push(() => {
            if (signal.aborted) {
              discarded++
              record(label + ' 已退出，丢弃第 99 章')
              resolve(null)
            } else {
              record(label + ' 收到第 99 章')
              resolve(99)
            }
          })
          record(label + ' 请求第 99 章，等待放行')
        })
      },
      report(event) {
        if (event === 'cleanup') cleaned++
        record(label + (event === 'ready' ? ' 已提交' : ' 已清理'))
      },
    }
    handles[slot] = await mount({
      name: 'reader-' + slot.toLowerCase(), container: document.getElementById(slot),
      props: { label, overlay: document.getElementById('notes') }, capabilities,
    })
  }
  return {
    async start() {
      mount = await createDriver()
      await open('A')
      await open('B')
    },
    async closeA() {
      await handles.A.unmount()
      delete handles.A
    },
    reopenA: () => open('A'),
    release: () => held.shift()?.(),
    broadcast() {
      for (const receive of listeners) receive()
      record('广播已发给 ' + listeners.size + ' 个订阅者')
    },
  }
}

function Host() {
  const desk = useRef()
  const [stats, paint] = useState({ events: [], pending: 0 })
  const [status, setStatus] = useState('busy')
  const [error, setError] = useState('')
  async function run(action, next) {
    setStatus('busy')
    try {
      await action()
      setStatus(next)
    } catch (failure) {
      setError(failure.message)
      setStatus('failed')
    }
  }
  useEffect(() => {
    desk.current = createDesk(paint)
    run(desk.current.start, 'ready')
  }, [])
  return <main data-status={status}>
    <header>
      <small>微前端手册 / React 宿主</small>
      <h1>同一本书，两段独立的阅读进度</h1>
      <nav>{Object.entries(paths).map(([id, label]) =>
        <a key={id} href={'/?mode=' + id} aria-current={mode === id ? 'page' : undefined}>{label}</a>)}
        <a href="/reader/">独立打开 Vue</a>
        <a href="/missing-css/">故障练习 · 章节样式缺失</a></nav>
    </header>
    <p>先让 B 翻页，再在 A 打开批注并挂起请求。卸载 A，同名重挂后放行旧请求。哪一栏会收到第 99 章？</p>
    <section className="slots"><div id="A"></div><div id="B"></div></section>
    <div id="notes"></div>
    <section className="controls">
      <button id="close" disabled={status !== 'ready'} onClick={() => run(desk.current.closeA, 'closed')}>卸载 A</button>
      <button id="reopen" disabled={status !== 'closed'} onClick={() => run(desk.current.reopenA, 'ready')}>同名重挂 A</button>
      <button id="release" disabled={!stats.pending} onClick={() => desk.current.release()}>放行最早请求（{stats.pending}）</button>
      <button id="broadcast" disabled={!['ready', 'closed'].includes(status)} onClick={() => desk.current.broadcast()}>广播一次</button>
    </section>
    {error && <p role="alert">{error}</p>}
    <section className="trace">
      <h2>宿主记录</h2>
      <p>订阅 <b id="listeners">{stats.listeners}</b>　清理 <b id="cleaned">{stats.cleaned}</b>　丢弃 <b id="discarded">{stats.discarded}</b></p>
      <ol reversed>{stats.events.map((line, i) => <li key={i}>{line}</li>)}</ol>
    </section>
  </main>
}

createRoot(document.getElementById('host')).render(<Host />)
