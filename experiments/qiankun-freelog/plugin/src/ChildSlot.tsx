import { useRef, useState } from 'react'
import type { AppSDK } from '../../shared/contracts.ts'

// 字母只用于标识演示层级，实际依赖由父 NID 和子 NID 决定。
export function Layer({ depth }: { depth: number }) {
  return depth < 26 ? String.fromCharCode(65 + depth) : '第 ' + depth + ' 层'
}

export function ChildSlot({ sdk, plugin }: { sdk: AppSDK; plugin: AppSDK['plugins'][number] }) {
  const slot = useRef<HTMLDivElement>(null)
  const dispose = useRef<(() => Promise<void>) | undefined>(undefined)
  const [state, setState] = useState<'idle' | 'busy' | 'mounted'>('idle')
  const [error, setError] = useState('')
  const mounted = state === 'mounted'
  async function toggle() {
    if (!slot.current || state === 'busy') return
    setState('busy')
    setError('')
    try {
      if (dispose.current) {
        await dispose.current()
        dispose.current = undefined
      } else {
        // C 只决定何时挂载、装到哪里。A 复用同一套授权和 qiankun 实例管理。
        dispose.current = await sdk.mountPlugin(plugin.nid, slot.current)
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      if (slot.current) setState(dispose.current ? 'mounted' : 'idle')
    }
  }
  return <div className="child-slot">
    <button disabled={state === 'busy'} onClick={toggle}
      data-load={!mounted ? plugin.nid : undefined} data-unload={mounted ? plugin.nid : undefined}>
      {state === 'busy' ? '处理中…' : mounted ? '卸载' : '加载'} <Layer depth={(sdk.depth ?? 2) + 1} /> · {plugin.title}
    </button>
    {error && <div role="alert">{error}</div>}
    <div className="child-container" ref={slot} data-child={plugin.nid}></div>
  </div>
}
