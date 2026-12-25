import type { AppSDK } from './contracts.ts'

// Standalone Vite entry points have no Freelog session. Keep the real UI and
// local assets available without contacting a node or pretending to authorize it.
export function standaloneSDK(kind: 'theme' | 'plugin'): AppSDK {
  const theme = kind === 'theme'
  const self = {
    nid: kind, parentNid: theme ? '' : 'theme', articleId: kind, versionId: 'local',
    version: '0.0.0', articleName: theme ? '声音档案馆 · 独立开发' : '单曲分享 · 独立开发',
    type: theme ? '主题' : '插件', instance: kind, exhibitId: 'standalone',
  }
  const { signal } = new AbortController()
  return {
    self,
    plugins: [],
    watchMedia: () => signal,
    async mountPlugin() { throw Error('请通过主应用联调插件') },
    async readPackage() {
      const response = await fetch('./index.html')
      if (!response.ok) throw Error('独立入口无法读取')
      const bytes = (await response.arrayBuffer()).byteLength
      return { assets: [{ name: 'index.html', bytes }], cached: false, nid: kind, versionId: self.versionId }
    },
    async readStylesheet() { throw Error('独立模式未接入展品样式复核') },
  }
}
