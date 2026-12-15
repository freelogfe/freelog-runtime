import { createApplication } from './vue.js'

// /reader/ runs both as a standalone document and as MicroApp's HTML entry.
const reader = createApplication()
const controller = new AbortController()
const container = document.querySelector('#reader')
const embedded = window.__MICRO_APP_ENVIRONMENT__
const data = embedded ? window.microApp.getData() : {
  props: { label: '独立阅读器', overlay: document.body },
  capabilities: { subscribe: () => () => {}, report: () => {} },
}

function close() {
  controller.abort()
  reader.unmount()
}
if (embedded) window.unmount = close
reader.mount(container, data.props, { ...data.capabilities, signal: controller.signal })
