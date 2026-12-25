import { createElement as h, version } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal, flushSync } from 'react-dom'
import { observe, type Report } from './common.ts'

export async function mount(root: HTMLElement, name: string, report: Report) {
  const instance = createRoot(root)
  const layer = document.getElementById('overlay-root') ?? document.body
  const button = (key: string) => h('button', { [key]: '', onClick: () => report('child') }, '点击')
  flushSync(() => instance.render(
    h('div', { onClick: () => report('parent') },
      createPortal(h('span', { hidden: true, 'data-body-probe': name }, button('data-body-hit')), document.body),
      createPortal(h('section', { className: 'fl-card' },
        h('strong', null, 'React Portal'),
        h('small', null, name + ' · ' + version),
        button('data-hit'), h('a', { href: '/version' }, '版本信息')), layer)),
  ))
  await observe(root, report)
  return () => instance.unmount()
}
