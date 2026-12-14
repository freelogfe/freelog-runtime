import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, unlink, access, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { markdownTarget, exportAgent } from '../scripts/agent-export.mjs'

test('Markdown 导出保留下载文件，页面与清单支持子路径', () => {
  assert.equal(markdownTarget('/source-lock.json', 'agents.md', '/docs/'), '/docs/source-lock.json')
  assert.equal(markdownTarget('/llms.txt', 'agents.md', '/docs/'), '/docs/llms.txt')
  assert.equal(markdownTarget('./widget.md#getselfdep', 'runtime/api/index.md', '/docs/'), '/docs/markdown/runtime/api/widget.md#getselfdep')
  assert.equal(markdownTarget('/cli/', 'index.md', '/docs/'), '/docs/markdown/cli/index.md')
})

test('移除正文后导出不会保留失效页面，清单摘要与文本匹配', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'freelog-docs-export-'))
  try {
    const sourceRoot = path.join(root, 'site')
    const publicRoot = path.join(sourceRoot, 'public')
    const lockFile = path.join(root, 'lock.json')
    await mkdir(sourceRoot)
    await writeFile(lockFile, JSON.stringify({ channel: 'development', cliHandbookVersion: '1.0.0', cliPackageVersion: '0.12.0' }))
    await writeFile(path.join(sourceRoot, 'kept.md'), '# 保留\n')
    await writeFile(path.join(sourceRoot, 'command.md'), '```sh\n# 这是一行命令注释\n```\n')
    await writeFile(path.join(sourceRoot, 'moved.md'), '---\nsearch: false\noutline: false\n---\n# 旧地址提示\n\n[新地址](./kept.md)\n')
    await writeFile(path.join(sourceRoot, 'removed.md'), '# 移除\n')
    await exportAgent({ sourceRoot, publicRoot, lockFile, base: '/preview/' })
    await unlink(path.join(sourceRoot, 'removed.md'))
    await exportAgent({ sourceRoot, publicRoot, lockFile, base: '/preview/' })
    await assert.rejects(access(path.join(publicRoot, 'markdown/removed.md')))
    const manifest = JSON.parse(await readFile(path.join(publicRoot, 'markdown-manifest.json'), 'utf8'))
    assert.deepEqual(manifest.pages.map((p) => p.path), ['/preview/markdown/command.md', '/preview/markdown/kept.md', '/preview/markdown/moved.md'])
    assert.match(manifest.pages[0].sha256, /^[a-f0-9]{64}$/)
    assert.doesNotMatch(await readFile(path.join(publicRoot, 'llms-full.txt'), 'utf8'), /# 移除/)
    assert.doesNotMatch(await readFile(path.join(publicRoot, 'llms-full.txt'), 'utf8'), /旧地址提示|moved\.md/)
    assert.match(await readFile(path.join(publicRoot, 'markdown/moved.md'), 'utf8'), /\/preview\/markdown\/kept\.md/)
    const index = await readFile(path.join(publicRoot, 'llms.txt'), 'utf8')
    for (const file of ['llms.txt', 'llms-full.txt']) {
      const bytes = await readFile(path.join(publicRoot, file))
      assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], `${file} needs a UTF-8 signature when the host sends text/plain without charset`)
      assert.match(new TextDecoder().decode(bytes), /^# Freelog 平台使用与开发文档/u)
    }
    assert.match(index, /CLI 1\.0\.0 手册预览/u)
    assert.doesNotMatch(index, /0\.12\.0/u)
    assert.match(index, /\[command\.md\]\(\/preview\/markdown\/command\.md\)/)
    assert.doesNotMatch(index, /这是一行命令注释|\/preview\/markdown\/runtime\/index\.md|moved\.md/)
  } finally {
    // The only recursive removal is the exact directory returned by mkdtemp.
    assert.ok(root.startsWith(path.join(tmpdir(), 'freelog-docs-export-')))
    await rm(root, { recursive: true, force: true })
  }
})
