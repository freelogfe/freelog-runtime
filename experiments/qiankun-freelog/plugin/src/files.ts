import type { AppSDK, Asset } from '../../shared/contracts.ts'

export interface FileSummary {
  result: string
  path: string
  rows: string[]
}

// Kept in a separate chunk to check where qiankun resolves late relative imports.
export async function summarize(assets: Asset[], readStylesheet: AppSDK['readStylesheet']): Promise<FileSummary> {
  const css = assets.find(asset => asset.name.endsWith('.css'))
  const bytes = css && await readStylesheet()
  if (css && css.bytes !== bytes?.byteLength) throw Error('浏览器接收长度不匹配')
  return {
    result: bytes ? '浏览器已复核 CSS 长度 · ' + bytes.byteLength + ' B' : '无站内样式文件',
    path: new URL(import.meta.url).pathname,
    rows: assets.map(({ name, bytes }) => name + ' · ' + bytes + ' B'),
  }
}
