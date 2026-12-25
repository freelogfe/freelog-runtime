import type { Catalog, CatalogNode, RunCatalog } from './contracts.ts'

// Keep graph checks identical on both sides of the local gateway.
const idPattern = /^[a-zA-Z0-9_-]+$/

export function validateCatalog(catalog: Pick<Catalog, 'exhibitId' | 'nodes'>) {
  const { exhibitId, nodes } = catalog
  const byNid = new Map(nodes.map(node => [node.nid, node]))
  const roots = nodes.filter(node => node.parentNid === '')
  if (typeof exhibitId !== 'string' || !idPattern.test(exhibitId) || roots.length !== 1 || byNid.size !== nodes.length) {
    throw Error('展品 ID、根节点或 NID 唯一性异常')
  }
  for (const node of nodes) {
    if (![node.nid, node.articleId, node.versionId].every(v => typeof v === 'string' && idPattern.test(v))) {
      throw Error('依赖缺少合法的 NID、作品 ID 或版本 ID')
    }
    const seen = new Set<string>()
    let cursor = node
    while (cursor.parentNid !== '') {
      if (seen.has(cursor.nid)) throw Error('循环依赖')
      seen.add(cursor.nid)
      const parent = byNid.get(cursor.parentNid)
      if (!parent) throw Error('依赖父节点不存在')
      cursor = parent
    }
  }
  return roots[0]
}

// 真实节点目前只对主题的直接插件做了 dep 核对。更深层级仅开放给本地样本。
export function availablePlugins(catalog: RunCatalog, root: CatalogNode) {
  return catalog.nodes.filter(n => n.type === '插件'
    && (catalog.mode === 'fixture' || n.parentNid === root.nid))
}

// 本地歌词插件与主题使用同一份 Vue 构建，分别运行在虚拟窗口和真实业务地址中。
export function localBuild(catalog: RunCatalog, node: CatalogNode) {
  return !node.parentNid || (catalog.mode === 'fixture' && node.articleId === 'lyric') ? 'theme' : 'plugin'
}

export function directPlugin(nodes: CatalogNode[], parentNid: string, nid: string) {
  const target = nodes.find(node => node.nid === nid)
  if (!parentNid || target?.parentNid !== parentNid || target.type !== '插件') {
    throw Error('仅能挂载当前节点的直接插件依赖')
  }
  return target
}

export function packagePath(exhibitId: string, node: Pick<CatalogNode, 'nid' | 'parentNid'>) {
  const article = node.parentNid ? '/articles/' + node.nid : ''
  return '/exhibits/' + exhibitId + article + '/packages/'
}

export function packageBase(run: Pick<RunCatalog, 'id' | 'exhibitId'>, node: CatalogNode) {
  // Use path segments, not ?version=… which disappears on a relative import.
  return '/r/' + run.id + '/' + node.versionId + packagePath(run.exhibitId, node)
}
