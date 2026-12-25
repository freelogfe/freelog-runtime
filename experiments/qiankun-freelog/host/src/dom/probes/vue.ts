import { createApp, h, Teleport, version } from 'vue'
import { observe, type Report } from './common.ts'

export async function mount(root: HTMLElement, name: string, report: Report) {
  const target = document.querySelector('#overlay-root') ? '#overlay-root' : 'body'
  const button = (key: string) => h('button', { [key]: '', onClick: () => report('child') }, '点击')
  const app = createApp({
    render: () => h('div', { onClick: () => report('parent') }, [
      h(Teleport, { to: 'body' }, h('span', { hidden: true, 'data-body-probe': name }, button('data-body-hit'))),
      h(Teleport, { to: target }, h('section', { class: 'fl-card' }, [
        h('strong', 'Vue Teleport'),
        h('small', name + ' · ' + version),
        button('data-hit'), h('a', { href: '/credits' }, '制作信息'),
      ])),
    ]),
  })
  app.mount(root)
  await observe(root, report)
  return () => app.unmount()
}
