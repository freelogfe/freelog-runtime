import { createApp } from 'vue'
import App from './App.vue'
import './style.css'

let app
export async function bootstrap() {}

export async function mount({ container, sdk }) {
  app = createApp(App, { sdk })
  const theme = app.mount(container.querySelector('.music-theme'))
  await theme.open()
}

export async function unmount() {
  app?.unmount()
  app = undefined
}
