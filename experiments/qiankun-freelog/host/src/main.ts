import './style.css'
import { createRun, json } from './run.ts'
import type { RunCatalog, GrantDecision } from '../../shared/contracts.ts'
import type { Metric } from './run.ts'

function el(id: string) {
  const element = document.getElementById(id)
  if (!element) throw Error('缺少主应用元素 ' + id)
  return element
}
const controls = document.querySelectorAll<HTMLButtonElement>('.intro button, .actions button')
let mode = 'fixture'
let account = 'A'
let revision = '1'
let active: ReturnType<typeof createRun> | null = null
let sequence = Promise.resolve()

function log(action: string, info: string) {
  const line = document.createElement('li')
  const label = document.createElement('b')
  label.textContent = action
  line.append(new Date().toLocaleTimeString('zh-CN', { hour12: false }), label, info)
  el('log').prepend(line)
  if (el('log').children.length > 40) el('log').lastChild?.remove()
}

function status(state: string, text: string) {
  el('status').dataset.state = state
  el('status').textContent = text
}

async function stop() {
  const previous = active
  active = null
  el('theme').hidden = true
  el('metrics').hidden = true
  el('media').hidden = true
  if (previous) await previous.close()
  el('theme').replaceChildren()
  el('session').textContent = ''
  el('control').hidden = true
}

function change(action: () => Promise<void> | void) {
  // Serialize rapid mode/account changes and asynchronous invalidation notifications.
  sequence = sequence.then(async () => {
    controls.forEach(button => { button.disabled = true })
    try {
      await action()
    } catch (error) {
      await stop()
      const message = error instanceof Error ? error.message : String(error)
      status('blocked', message)
      log('停止加载', message)
    } finally {
      controls.forEach(button => { button.disabled = false })
    }
  })
}

async function start() {
  status('pending', '正在核对授权与版本…')
  await stop()
  const live = mode === 'live'
  el('fixture').setAttribute('aria-pressed', String(!live))
  el('live').setAttribute('aria-pressed', String(live))
  el('account').hidden = el('version').hidden = live
  el('revoke').textContent = live ? '结束会话' : '撤销授权'
  el('source').textContent = live ? '匿名读取 music.devfreelog.com 的真实包，执行本地 Vue 和 React 构建。'
    : '用本地包模拟账号与版本变化，不访问 Freelog。'
  if (import.meta.env.DEV) {
    el('source').textContent = 'Vite 源码联调 · ' + (live ? '匿名读取 dev 依赖树' : '本地依赖树')
      + ' · 原生资源由 Vite 提供，网关验权请使用构建模式。'
  }
  const params = new URLSearchParams({ mode, account, revision })
  const data = await json<RunCatalog>('/api/open?' + params, { method: 'POST' })
  el('metrics').querySelectorAll('b').forEach(item => { item.textContent = '0' })
  el('metrics').hidden = false
  const count = (key: Metric, value?: number) => { el(key).textContent = String(value ?? Number(el(key).textContent) + 1) }
  const run = createRun(data, log, count, error => change(() => {
    if (active === run) throw error
  }))
  active = run
  el('media').hidden = false
  if (data.comparison) {
    const { partial, full, exhibitId } = data.comparison
    const result = (item: GrantDecision) => (item.allowed ? '通过' : '拒绝') + ' (' + item.code + ')'
    el('control').hidden = false
    el('control').textContent = '对照展品 ' + exhibitId + '　·　节点与作品 ' + result(partial)
      + '　·　全链路 ' + result(full) + '　·　仅查询授权'
  }
  el('session').textContent = (live ? '匿名' : '模拟账号 ' + account) + '　/　会话 ' + data.id.slice(0, 8)
  log('授权通过', data.exhibitId + ' · ' + data.code + ' · ' + data.id.slice(0, 8))
  el('theme').hidden = false
  await run.mount(el('theme'))
  status('ready', '已授权 · ' + data.code)
}

el('fixture').onclick = () => change(() => { mode = 'fixture'; return start() })
el('live').onclick = () => change(() => { mode = 'live'; return start() })
el('account').onclick = () => change(() => { account = account === 'A' ? 'B' : 'A'; return start() })
el('version').onclick = () => change(() => { revision = revision === '1' ? '2' : '1'; return start() })
el('refresh').onclick = () => change(start)
el('media').onclick = () => change(async () => {
  await active?.stopMedia()
  el('media').hidden = true
  log('媒体撤权', '本轮音视频停止交付，主题和插件保持挂载')
})
el('revoke').onclick = () => change(async () => {
  await stop()
  if (mode === 'fixture') {
    await json('/api/open?mode=fixture&account=revoked&revision=1', { method: 'POST' })
  } else {
    status('closed', '本地会话已结束')
  }
})
window.addEventListener('pagehide', event => {
  if (!event.persisted) active?.release()
})
change(start)
