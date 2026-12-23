// E7 两个组件树使用同一份宿主约定，局部选页不改变阅读器的路由。
function skip(ctx, name) {
  ctx.root.textContent = '跳过组件实验，未加载 ' + name
  ctx.onClose(() => ctx.root.replaceChildren())
}

function choices(start) {
  return [...new Set([start, start + 1, 7, 8, 42])].map(value =>
    ({ label: '第 ' + value + ' 页', value }))
}

function focus(ctx, name) {
  if (ctx.overlay.isConnected) ctx.overlay.querySelector('[data-ui="' + name + '"]')?.focus()
}

export function vue(ctx) {
  const V = window.Vue
  const E = window.ElementPlus
  if (!V?.createApp || !E?.ElDialog || !E.ElDrawer || !E.ElSelect || !E.ElOption)
    return skip(ctx, 'Vue 3 或 Element Plus')
  const { h, ref } = V
  const options = choices(ctx.start)
  const app = V.createApp({
    setup() {
      const page = ref(ctx.start)
      const note = ref(false)
      const menu = ref(false)
      function layer(open, target) {
        return {
          appendTo: ctx.overlay,
          destroyOnClose: true,
          modelValue: open.value,
          'onUpdate:modelValue': value => { open.value = value },
          onOpened: () => { if (open.value) focus(ctx, target) }
        }
      }
      return () => [
        h('small', ['Vue · Element Plus　选页预览 ',
          h('output', { 'data-ui': 'page' }, String(page.value))]),
        h('div', { class: 'actions' }, [
          h('div', { 'data-ui': 'select' }, [
            h(E.ElSelect, {
              modelValue: page.value, 'aria-label': '选页', style: { width: '120px' },
              appendTo: ctx.overlay, teleported: true, persistent: false,
              'onUpdate:modelValue': value => { page.value = value }
            }, () => options.map(item => h(E.ElOption, { key: item.value, ...item })))
          ]),
          h('button', { 'data-ui': 'dialog', onClick: () => { note.value = true } }, '批注对话框'),
          h('button', { 'data-ui': 'drawer', onClick: () => { menu.value = true } }, '目录抽屉')
        ]),
        h(E.ElDialog, {
          ...layer(note, 'note'), title: '第 ' + page.value + ' 页批注', width: 'min(90vw, 420px)'
        }, {
          default: () => h('input', { 'data-ui': 'note', 'aria-label': '批注', placeholder: '试写批注' }),
          footer: () => h('button', { 'data-ui': 'done', onClick: () => { note.value = false } }, '关闭')
        }),
        h(E.ElDrawer, { ...layer(menu, 'catalog'), title: '目录', size: 'min(85vw, 360px)' },
          () => h('button', { 'data-ui': 'catalog', onClick: () => { menu.value = false } },
            '返回第 ' + page.value + ' 页'))
      ]
    }
  })
  ctx.onClose(() => app.unmount())
  app.mount(ctx.root)
}

export function react(ctx) {
  const R = window.React
  const DOM = window.ReactDOM
  const A = window.antd
  if (!R?.createElement || !DOM?.createRoot || !A?.Select || !A.Modal || !A.Drawer)
    return skip(ctx, 'React 18、ReactDOM 或 Ant Design')
  const h = R.createElement
  const target = () => ctx.overlay
  const options = choices(ctx.start)
  function Widgets() {
    const [page, setPage] = R.useState(ctx.start)
    const [note, setNote] = R.useState(false)
    const [menu, setMenu] = R.useState(false)
    return h(R.Fragment, null,
      h('small', null, 'React · Ant Design　选页预览 ',
        h('output', { 'data-ui': 'page' }, String(page))),
      h('div', { className: 'actions' },
        h('div', { 'data-ui': 'select' },
          h(A.Select, {
            'aria-label': '选页', style: { width: 120 }, options, value: page,
            onChange: setPage, getPopupContainer: target, virtual: false
          })),
        h('button', { 'data-ui': 'dialog', onClick: () => setNote(true) }, '批注对话框'),
        h('button', { 'data-ui': 'drawer', onClick: () => setMenu(true) }, '目录抽屉')),
      h(A.Modal, {
        title: '第 ' + page + ' 页批注', open: note, getContainer: target,
        destroyOnClose: true, onCancel: () => setNote(false),
        afterOpenChange: open => { if (open) focus(ctx, 'note') },
        footer: h('button', { 'data-ui': 'done', onClick: () => setNote(false) }, '关闭')
      }, h('input', { 'data-ui': 'note', 'aria-label': '批注', placeholder: '试写批注' })),
      h(A.Drawer, {
        title: '目录', open: menu, getContainer: target,
        destroyOnClose: true, onClose: () => setMenu(false),
        afterOpenChange: open => { if (open) focus(ctx, 'catalog') }
      }, h('button', { 'data-ui': 'catalog', onClick: () => setMenu(false) }, '返回第 ' + page + ' 页'))
    )
  }
  const app = DOM.createRoot(ctx.root)
  ctx.onClose(() => app.unmount())
  DOM.flushSync(() => app.render(h(Widgets)))
}
