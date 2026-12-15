import { createApp, h, onMounted, onUnmounted, shallowRef, Teleport } from 'vue'
import { createReader } from './model.js'

export function createApplication() {
  let app
  return {
    mount(container, { label, overlay }, capabilities) {
      app = createApp({
        setup() {
          const state = shallowRef()
          const reader = createReader(capabilities, next => { state.value = next })
          state.value = reader.initial
          let disconnect
          onMounted(() => { disconnect = reader.connect() })
          onUnmounted(() => disconnect?.())
          return () => {
            const page = state.value
            return h('article', { class: 'reader', 'data-instance': label }, [
              h('small', label + ' · Vue'),
              h('h2', { class: 'reader-page', 'data-lazy': !!page.lazy }, '第 ' + page.number + ' 章 · ' + page.title),
              h('p', '收到广播 ' + page.notices + ' 次'),
              h('button', { onClick: reader.turn, 'data-action': 'turn' }, '下一章'),
              h('button', { onClick: reader.toggle, 'data-action': 'note' }, '批注'),
              reader.slow && h('button', { onClick: reader.slow, disabled: page.pending, 'data-action': 'slow' }, page.pending ? '等待结果' : '挂起请求'),
              page.error && h('p', { role: 'alert' }, page.error),
              page.note && h(Teleport, { to: overlay }, h('aside', { 'data-note': label }, label + ' 的批注 · 第 ' + page.number + ' 章')),
            ])
          }
        },
      })
      app.mount(container)
    },
    unmount() { app?.unmount() },
  }
}
