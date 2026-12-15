import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { markdownFiles } from './markdown-check.mjs'
import { checkCourse } from './course-check.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const pages = new Map(markdownFiles(root).map(file =>
  [path.relative(root, file).replaceAll('\\', '/'), readFileSync(file, 'utf8')]))

test('全书可以沿正文跨部连续读到最后一课', () => {
  assert.deepEqual(checkCourse(pages), [])
})
test('目录或正文即便没有死链接，也应拒绝漏课、回环和两条下一课', () => {
  for (const [page, change] of [
    ['README.md', s => s.replaceAll('microapp/17.md', 'microapp/16.md')],
    ['foundations/08.md', s => s.replaceAll('../architecture/09.md', '01.md')],
    ['microapp/17.md', s => s + '\n[下一课](18.md)'],
  ]) {
    const changed = new Map(pages)
    changed.set(page, change(pages.get(page)))
    assert.ok(checkCourse(changed).length > 0, page)
  }
})
