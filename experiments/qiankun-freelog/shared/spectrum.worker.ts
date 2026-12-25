import type { SpectrumResult } from './spectrum.ts'

function send(message: SpectrumResult) {
  self.postMessage(message)
}

// This extra fetch resolves against the emitted worker module, not the page URL.
const source = new URL('./assets/levels.csv', import.meta.url)
fetch(source).then(async response => {
  if (!response.ok) throw Error('取样失败 ' + response.status)
  const values = (await response.text()).trim().split(',').map(Number)
  send({ entry: self.location.pathname, source: source.pathname, values })
}).catch((error: unknown) => send({ error: error instanceof Error ? error.message : String(error) }))
