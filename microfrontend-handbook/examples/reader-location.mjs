// 第 11、21 课的地址草案。只演示一个部署前缀和一个插件，不接入生产。
const base = '/v0.5'
function requireSupported(ok) {
  if (!ok) throw new Error('超出示例地址约定，请保留原链接')
}

function simplePath(path) {
  // 这里只接收 / 或连续的英文、数字、下划线、短横线组成的路径段。
  requireSupported(typeof path === 'string' && /^\/(?:[\w-]+(?:\/[\w-]+)*)?$/.test(path))
  return path
}

export function readPosition(url) {
  const path = url.pathname
  requireSupported(path === base || path.startsWith(base + '/'))
  requireSupported(['theme', 'w652207'].every(key => url.searchParams.getAll(key).length <= 1))
  const theme = path === base ? (url.searchParams.get('theme') ?? '/') : path.slice(base.length)
  return { theme: simplePath(theme), w652207: url.searchParams.get('w652207') ?? '/' }
}

export function writePosition(url, { theme, w652207 }) {
  readPosition(url)
  const next = new URL(url.href)
  next.pathname = base + simplePath(theme)
  next.searchParams.delete('theme')
  next.searchParams.set('w652207', w652207)
  return next
}
