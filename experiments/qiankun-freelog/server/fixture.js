import { check } from './dev.js'

export function fixture(account, revision) {
  check(['A', 'B'].includes(account), '模拟授权已撤销', 403)
  check(['1', '2'].includes(revision), '模拟版本错误', 400)
  const dependency = (nid, articleId, articleName, version) => ({
    nid, articleId, articleName, type: '插件', parentNid: 'root',
    version: version + '.0.0', versionId: articleId + '-v' + version,
  })
  return {
    nodeId: 1, exhibitId: 'local-music', code: 201,
    nodes: [
      { nid: 'root', parentNid: '', articleId: 'theme', articleName: '声音档案馆', type: '主题',
        version: revision + '.0.0', versionId: 'music-v' + revision },
      dependency('track', 'share', '单曲分享', revision),
      dependency('album', 'share', '专辑分享', revision),
      dependency('comments', 'notes', '听众评论', '1'),
    ],
  }
}
