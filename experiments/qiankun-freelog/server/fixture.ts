import type { Catalog } from '../shared/contracts.ts'
import { check } from './dev.ts'

export function fixture(account: string, revision: string | null): Catalog {
  check(['A', 'B'].includes(account), '模拟授权已撤销', 403)
  check(revision === '1' || revision === '2', '模拟版本错误', 400)
  const dependency = (nid: string, articleId: string, articleName: string, version: string, parentNid = 'root') => ({
    nid, articleId, articleName, type: '插件', parentNid,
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
      dependency('lyrics', 'lyric', '同步歌词', revision, 'track'),
      dependency('translations', 'translation', '歌词翻译', revision, 'lyrics'),
      // 再用相同的两个构建交替嵌套，检验复用包和递归深度不会改变路由归属。
      dependency('source', 'lyric', '原文对照', revision, 'translations'),
      dependency('annotation', 'translation', '文本批注', revision, 'source'),
      dependency('citation', 'lyric', '引用段落', revision, 'annotation'),
      dependency('author', 'translation', '作者资料', revision, 'citation'),
    ],
  }
}
