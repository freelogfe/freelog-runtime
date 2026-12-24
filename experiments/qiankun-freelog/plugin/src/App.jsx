import { useState } from 'react'

export default function App({ sdk, report }) {
  const { self } = sdk
  const [expanded, setExpanded] = useState(false)
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function toggle() {
    if (!detail) {
      try {
        setBusy(true)
        const { summarize } = await import('./files.js')
        setDetail(await summarize(report.assets, sdk.readStylesheet))
      } catch (e) {
        setError(e.message)
        return
      } finally {
        setBusy(false)
      }
    }
    setExpanded(value => !value)
  }
  const total = report.assets.reduce((size, file) => size + file.bytes, 0)
  return <article data-report="plugin" data-instance={self.instance} data-nid={self.nid}>
    <div className="line"><span className="kind">REACT　/　插件</span>
      <span className="cache">{report.cached ? '复用摘要' : '首次读取'}</span></div>
    <h4>{self.articleName}</h4>
    <div className="version">NID {self.nid}　 ·　 v{self.version}</div>
    <div className="line bottom">
      <span>{report.assets.length} 个文件　·　{(total / 1024).toFixed(1)} KiB</span>
      <button className="files" disabled={busy} onClick={toggle} aria-expanded={expanded}>
        {busy ? '校验中…' : expanded ? '收起' : '查看文件'}
      </button>
    </div>
    {error && <div role="alert">{error}</div>}
    {expanded && <div className="list" data-chunk={detail.path}>
      {detail.rows.map(row => <div key={row}>{row}</div>)}
      <strong>{detail.result}</strong>
    </div>}
  </article>
}
