import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import App from './App.jsx'
import './index.css'

let root
export async function bootstrap() {}

export async function mount({ container, sdk }) {
  const report = await sdk.readPackage()
  root = createRoot(container.querySelector('.resource-plugin'))
  flushSync(() => root.render(<App sdk={sdk} report={report} />))
}

export async function unmount() {
  root?.unmount()
  root = undefined
}
