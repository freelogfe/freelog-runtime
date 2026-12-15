import React, { useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { createReader } from './model.js'

function Reader({ label, overlay, capabilities, committed }) {
  const [current, render] = useState()
  const [reader] = useState(() => createReader(capabilities, render))
  const page = current ?? reader.initial
  useLayoutEffect(() => {
    const disconnect = reader.connect()
    committed()
    return disconnect
  }, [reader, committed])
  return <article className="reader" data-instance={label}>
    <small>{label} · React</small>
    <h2 className="reader-page" data-lazy={!!page.lazy}>第 {page.number} 章 · {page.title}</h2>
    <p>收到广播 {page.notices} 次</p>
    <button onClick={reader.turn} data-action="turn">下一章</button>
    <button onClick={reader.toggle} data-action="note">批注</button>
    <button onClick={reader.slow} disabled={page.pending} data-action="slow">{page.pending ? '等待结果' : '挂起请求'}</button>
    {page.error && <p role="alert">{page.error}</p>}
    {page.note && createPortal(<aside data-note={label}>{label} 的批注 · 第 {page.number} 章</aside>, overlay)}
  </article>
}

export function createApplication() {
  let root
  return {
    mount(container, props, capabilities) {
      root = createRoot(container)
      // A call to root.render alone does not acknowledge the commit.
      return new Promise(committed => root.render(<Reader {...props} capabilities={capabilities} committed={committed} />))
    },
    unmount() { root?.unmount() },
  }
}
