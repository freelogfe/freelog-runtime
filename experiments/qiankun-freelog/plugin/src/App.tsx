import { useLayoutEffect, useRef, useState } from 'react'
import { openPanel } from '../../shared/native.ts'
import type { AppSDK, PackageReport } from '../../shared/contracts.ts'
import type { FileSummary } from './files.ts'
import { ChildSlot, Layer } from './ChildSlot.tsx'
import { PluginPages } from './PluginPages.tsx'

export default function App({ sdk, report, message }: { sdk: AppSDK; report: PackageReport; message?: string }) {
  const { self } = sdk
  const [expanded, setExpanded] = useState(false)
  const [detail, setDetail] = useState<FileSummary | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [visible, setVisible] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (visible && panel.current) return openPanel(panel.current, sdk)
  }, [visible, sdk])
  async function toggle() {
    if (!detail) {
      try {
        setBusy(true)
        const { summarize } = await import('./files.ts')
        setDetail(await summarize(report.assets, sdk.readStylesheet))
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
        return
      } finally {
        setBusy(false)
      }
    }
    setExpanded(value => !value)
  }
  const total = report.assets.reduce((size, file) => size + file.bytes, 0)
  return <article data-report="plugin" data-instance={self.instance} data-nid={self.nid}>
    <div className="line"><span className="kind">{sdk.depth && <><Layer depth={sdk.depth} /> · </>}REACT　/　插件</span>
      <span className="cache">{report.cached ? '复用摘要' : '首次读取'}</span></div>
    <h4>{self.articleName}</h4>
    {message && <strong data-notice>{message}</strong>}
    <PluginPages self={self} />
    {sdk.plugins.map(plugin => <ChildSlot key={plugin.nid} sdk={sdk} plugin={plugin} />)}
    <div className="line bottom">
      <span>{report.assets.length} 个文件　·　{(total / 1024).toFixed(1)} KiB</span>
      <button className="files" disabled={busy} onClick={toggle} aria-expanded={expanded}>
        {busy ? '校验中…' : expanded ? '收起' : '查看文件'}
      </button>
    </div>
    {error && <div role="alert">{error}</div>}
    {expanded && detail && <div className="list" data-chunk={detail.path}>
      {detail.rows.map(row => <div key={row}>{row}</div>)}
      <strong>{detail.result}</strong>
    </div>}
    <button className="native-open" aria-expanded={visible} onClick={() => setVisible(!visible)}>
      {visible ? '收起插件资源' : '验证插件资源'}
    </button>
    <div className="native-box" ref={panel} hidden={!visible}></div>
  </article>
}
