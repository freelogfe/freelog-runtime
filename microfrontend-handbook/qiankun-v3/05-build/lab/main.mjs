import { registry } from './kernel.mjs'
import { reader } from './surface.mjs'

const params = new URLSearchParams(location.search)
const mode = params.get('mode') || 'source'
const selection = params.get('ui')
const rows = document.querySelector('.rows')
const log = message => {
  const out = document.querySelector('#log')
  out.textContent = message + '\n' + out.textContent.slice(0, 1300)
}
function warn(e) { log(String(e)); console.error(e) }
async function vendor(name) {
  const script = document.createElement('script')
  script.src = '/vendor/' + name + '.js'
  await new Promise((ok, fail) => {
    script.onload = ok
    script.onerror = () => fail(Error('无法加载 ' + name))
    document.head.append(script)
  })
}
const versions = await fetch('/versions.json').then(response => response.json())
log(JSON.stringify(versions))
if (['vue', 'both'].includes(selection)) {
  await vendor('vue')
  if (versions.element) {
    const sheet = document.createElement('link')
    sheet.rel = 'stylesheet'
    sheet.href = '/vendor/element.css'
    document.head.append(sheet)
    await vendor('element')
  } else log('未配置 ELEMENT_PLUS_ROOT，跳过 Element Plus。原生实验仍可用。')
}
if (['react', 'both'].includes(selection)) {
  for (const key of ['react', 'react-dom', 'dayjs', 'antd']) await vendor(key)
}
window.page = 90
const apps = registry(), pending = []
apps.register('reader', reader('/' + mode + '.html'))
document.querySelector('#release').onclick = () => {
  const resume = pending.shift()
  if (resume) { resume(99); log('已放行一次') }
  else log('暂无待处理的请求')
}
for (const link of document.querySelectorAll('.controls a')) {
  if (link.search === location.search || (!location.search && link.search === '?mode=source'))
    link.className = 'on'
}
async function init(id, start) {
  const row = document.createElement('div')
  row.className = 'row'
  row.id = id
  row.innerHTML = '<div class="controls"><strong></strong><button class="open">重开</button>' +
    '<button class="close">关闭</button></div><div class="content"></div>'
  row.querySelector('strong').textContent = id + ' 栏'
  rows.append(row)
  const slot = apps.slot(row.querySelector('.content'))
  const ui = selection === 'both' ? (id === 'A' ? 'vue' : 'react') : selection
  const delayed = () => new Promise(resolve => { pending.push(resolve); log(id + ' 等待放行') })
  const open = async () => {
    const accepted = await slot.open('reader', { start, ui, delayed })
    if (accepted) log(id + ' 已挂载 · ' + slot.id)
  }
  row.querySelector('.open').onclick = () => open().catch(warn)
  row.querySelector('.close').onclick = () => slot.close().catch(warn)
  await open()
}
try {
  await Promise.all([init('A', 7), init('B', 42)])
  document.body.dataset.ready = 'yes'
} catch (e) { warn(e) }
