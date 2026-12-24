// Keep graph checks identical on both sides of the local gateway.
const idPattern = /^[a-zA-Z0-9_-]+$/

export function validateCatalog(catalog) {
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
    const seen = new Set()
    let cursor = node
    while (cursor.parentNid !== '') {
      if (seen.has(cursor.nid)) throw Error('循环依赖')
      seen.add(cursor.nid)
      cursor = byNid.get(cursor.parentNid)
      if (!cursor) throw Error('依赖父节点不存在')
    }
  }
  return roots[0]
}

export function directPlugin(nodes, parentNid, nid) {
  const target = nodes.find(node => node.nid === nid)
  if (!parentNid || target?.parentNid !== parentNid || target.type !== '插件') {
    throw Error('仅能挂载当前节点的直接插件依赖')
  }
  return target
}

export function packagePath(exhibitId, node) {
  const article = node.parentNid ? '/articles/' + node.nid : ''
  return '/exhibits/' + exhibitId + article + '/packages/'
}

export function packageBase(run, node) {
  // Use path segments, not ?version=… which disappears on a relative import.
  return '/r/' + run.id + '/' + node.versionId + packagePath(run.exhibitId, node)
}
