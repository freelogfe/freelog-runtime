import '../style.css'
import './style.css'
import { isRuntimeCompatible } from 'qiankun'
import { manual } from './manual.ts'
import { routes } from './routes.ts'
import { modules } from './modules.ts'
import { failures } from './failures.ts'
import { prefetch } from './prefetch.ts'
import type { Lesson, Log, Scene } from './lesson.ts'

const lessons: Record<string, [string, (scene: Scene) => Lesson]> = {
  react: ['01  React 实例', scene => manual(scene, 'plugin')],
  vue: ['02  Vue 实例', scene => manual(scene, 'theme')],
  routes: ['03  路由调度', routes],
  modules: ['04  ESM 沙盒', modules],
  failures: ['05  错误处理', failures],
  prefetch: ['06  旧版预取', prefetch],
}

function el<T extends HTMLElement = HTMLElement>(id: string) {
  const target = document.getElementById(id)
  if (!target) throw Error('缺少实验元素 ' + id)
  return target as T
}
const journal = el('events')
const log: Log = (api, detail) => {
  const item = document.createElement('li')
  item.dataset.api = api
  const label = document.createElement('code')
  label.textContent = api
  item.append(label, document.createTextNode(detail))
  journal.append(item)
  journal.scrollTop = journal.scrollHeight
}

// single-spa 的路由注册在页面内持续存在。各实验使用独立文档，避免重复注册及监听器串场。
const key = new URLSearchParams(location.search).get('lesson') ?? ''
const id = Object.hasOwn(lessons, key) ? key : 'react'
for (const [name, [label]] of Object.entries(lessons)) {
  const link = document.createElement('a')
  link.textContent = label
  link.href = '/api.html?lesson=' + name
  if (id === name) link.setAttribute('aria-current', 'page')
  el('lessons').append(link)
}
el<HTMLAnchorElement>('reset').href = '/api.html?lesson=' + id
if (location.hash && !(id === 'routes' && ['#theme', '#plugin'].includes(location.hash))) {
  history.replaceState(null, '', location.pathname + location.search)
}

// 只检查 Proxy、TransformStream、URL.createObjectURL。ESM 能否链接还需实际加载验证。
const compatible = isRuntimeCompatible()
log('isRuntimeCompatible', String(compatible))
el('compat').textContent = compatible ? '浏览器基础检测通过 · 示例仅使用本地数据' : '浏览器缺少基础运行能力'
const lesson = lessons[id][1]({ first: el('first'), second: el('second'), log })
el('topic').textContent = lesson.title
el('why').textContent = lesson.why
const rows = lesson.steps.map(step => {
  const row = document.createElement('li')
  const title = document.createElement('b')
  title.textContent = step.title
  row.append(title, step.note)
  el('plan').append(row)
  return row
})
const next = el<HTMLButtonElement>('next')
const all = el<HTMLButtonElement>('all')
const result = el('result')
let index = 0
let running = false
function status(state: 'ready' | 'running' | 'failed' | 'done', text: string) {
  result.dataset.state = state
  result.textContent = text
  next.disabled = all.disabled = !compatible || state !== 'ready'
  if (rows[index]) rows[index].dataset.state = 'current'
}
async function execute(continuous: boolean) {
  if (running || !compatible) return
  running = true
  try {
    do {
      status('running', '执行中 · ' + lesson.steps[index].title)
      await lesson.steps[index].run()
      rows[index].dataset.state = 'done'
      index++
    } while (continuous && index < rows.length)
    const done = index === rows.length
    status(done ? 'done' : 'ready', done ? '全部步骤已执行' : '已完成 ' + index + ' / ' + rows.length)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    status('failed', '执行中断 · ' + message)
    log('执行中断', message)
  } finally {
    running = false
  }
}
next.onclick = () => void execute(false)
all.onclick = () => void execute(true)
status('ready', '共 ' + rows.length + ' 步')
