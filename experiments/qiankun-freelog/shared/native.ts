import type { AppSDK } from './contracts.ts'
import type { SpectrumResult } from './spectrum.ts'
import './native.css'
import sleeve from './assets/sleeve.svg'
import audioURL from './assets/chime.wav'
import videoURL from './assets/clip.webm'

// One shared diagnostic panel, bundled independently in both apps.
export function openPanel(box: HTMLElement, sdk: AppSDK) {
  box.innerHTML = `
    <div class="native-banner">
      <img alt="暮色山谷">
      <div><div class="native-label"><span class="native-icon" aria-hidden="true">&#xe000;</span>暮色山谷</div>
        <div class="native-bars" aria-hidden="true"></div></div>
    </div>
    <p class="native-state" role="status">正在读取 Worker 采样…</p>
    <div class="native-players">
      <audio controls preload="none" aria-label="试听本地和音"></audio>
      <video controls muted playsinline preload="none" aria-label="预览本地频谱"></video>
    </div>`
  function get<K extends keyof HTMLElementTagNameMap>(selector: K): HTMLElementTagNameMap[K]
  function get(selector: string): HTMLElement
  function get(selector: string) {
    const node = box.querySelector<HTMLElement>(selector)
    if (!node) throw Error('资源面板缺少元素 ' + selector)
    return node
  }
  get('img').src = sleeve
  const audio = get('audio')
  const video = get('video')
  video.poster = sleeve
  const state = get('.native-state')
  const status = sdk.watchMedia()
  function stopMedia() {
    for (const media of [audio, video]) {
      media.pause()
      media.removeAttribute('src')
      media.load()
    }
    get('.native-players').hidden = true
    state.textContent = '媒体授权已结束，其他文件仍可用'
  }
  if (status.aborted) stopMedia()
  else {
    audio.src = audioURL
    video.src = videoURL
    status.addEventListener('abort', stopMedia, { once: true })
  }

  const worker = new Worker(new URL('./spectrum.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }: MessageEvent<SpectrumResult>) => {
    if ('error' in data) {
      state.textContent = data.error
      return
    }
    box.dataset.worker = data.entry
    box.dataset.source = data.source
    for (const height of data.values) {
      const bar = document.createElement('i')
      bar.style.height = height + '%'
      get('.native-bars').appendChild(bar)
    }
    if (!status.aborted) state.textContent = 'Worker 已读取 ' + data.values.length + ' 个采样点 · 本地音视频'
  }
  worker.onerror = () => { state.textContent = 'Worker 加载失败' }
  return () => {
    worker.terminate()
    delete box.dataset.worker
    delete box.dataset.source
    status.removeEventListener('abort', stopMedia)
    if (!status.aborted) stopMedia()
    box.replaceChildren()
  }
}
