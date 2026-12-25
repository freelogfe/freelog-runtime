// 这段模块和框架一起在被测隔间执行。故意留下订阅，用于检验宿主的兜底回收。
export type Report = (key: string, value?: string) => void
export async function observe(root: HTMLElement, report: Report) {
  const owns = (node: Node) => node.ownerDocument === document && node.ownerDocument.defaultView === window
  const create = document.createElement
  await Promise.resolve()
  const box = create('div')
  box.innerHTML = '<b>延迟节点</b>'
  const fragment = document.createDocumentFragment()
  const text = document.createTextNode('文本')
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const clone = box.cloneNode(true)
  const nodes = [root, box, box.firstChild!, fragment, text, svg, clone.firstChild!, document.importNode(svg)]
  report('owned', nodes.filter(owns).length + '/' + nodes.length)
  report('window', document.defaultView === window ? '实例' : '宿主')
  report('body', document.body === document.querySelector('body') ? '一致' : '不同')
  box.hidden = true
  box.dataset.dynamic = ''
  box.append(text, svg)
  fragment.append(box)
  root.append(fragment)
  report('attached', owns(box.firstChild!) ? '实例' : '宿主')
  report('native', root.getRootNode() === document ? '代理' : '真实文档')
  const layer = document.getElementById('overlay-root') ?? document.body
  const button = layer.querySelector('button[data-hit]')!
  report('portal', owns(button) ? '实例' : '宿主')
  report('target', layer === document.body ? 'body' : '外部')
  const hit = () => report('document')
  document.addEventListener('click', hit, true)
  document.addEventListener('click', hit, { capture: true }) // 去重
  document.addEventListener('click', hit)
  document.removeEventListener('click', hit, false) // 不能误删捕获监听
  document.addEventListener('click', { handleEvent() { report('once') } }, { once: true })
  const abort = new AbortController()
  document.addEventListener('click', () => report('aborted'), { signal: abort.signal })
  abort.abort()
  window.addEventListener('keydown', () => report('keys'))
  document.onkeydown = () => report('replaced')
  document.onkeydown = () => report('property')
  document.addEventListener('fl-check', () => report('docLeak'))
  window.addEventListener('fl-check', () => report('winLeak'))
  box.addEventListener('fl-check', () => report('nodeLeak'))
  report('ready', '已就绪')
}
