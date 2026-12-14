import test from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { legacyCliRedirectScript } from '../site/.vitepress/cli-legacy.mjs'
import { directoryFallbackScript } from '../site/.vitepress/static-hosting.mjs'

const pages = ['index.md', 'cli/index.md', 'cli/常见任务示例/index.md', 'cli/命令参考/index.md', 'cli/快速上手.md']

function redirects(script, url) {
  const target = new URL(url, 'https://docs.example')
  const calls = []
  runInNewContext(script, { location: {
    pathname: target.pathname,
    search: target.search,
    hash: target.hash,
    replace: (value) => calls.push(value)
  } })
  return calls
}

test('目录请求误返回首页时，按实际目录跳转到 index.html 并保留查询和锚点', () => {
  const script = directoryFallbackScript(pages)
  for (const directory of ['/cli/', '/cli/常见任务示例/', '/cli/命令参考/']) {
    const encoded = encodeURI(directory)
    assert.deepEqual(redirects(script, encoded + '?from=nav#section'), [encoded + 'index.html?from=nav#section'])
  }
})

test('显式 HTML 不重复跳转，首页、未知目录及非法编码不被误导向', () => {
  const script = directoryFallbackScript(pages)
  for (const url of ['/', '/index.html', '/cli/常见任务示例/index.html', '/cli/快速上手.html', '/missing/', '/cli/%E5/']) {
    assert.deepEqual(redirects(script, url), [], url)
  }
})

test('目录回退支持子路径部署且不影响部署范围外的 URL', () => {
  const script = directoryFallbackScript(pages, '/docs/')
  const directory = encodeURI('/docs/命令参考/')
  assert.deepEqual(redirects(script, directory), [])
  const cliDirectory = encodeURI('/docs/cli/命令参考/')
  assert.deepEqual(redirects(script, cliDirectory), [cliDirectory + 'index.html'])
  assert.deepEqual(redirects(script, '/cli/'), [])
  assert.deepEqual(redirects(script, '/docs/'), [])
})

test('旧 CLI 目录、编号页面、锚点和无扩展名路径改用当前手册', () => {
  const script = directoryFallbackScript(['index.md', 'cli/命令参考/index.md', 'cli/快速上手.md'])
  const urls = [
    ['/cli/01-快速上手.html?from=bookmark', '/cli/快速上手.html?from=bookmark'],
    ['/cli/11-命令参考.html#退出码', '/cli/命令参考/index.html#退出码'],
    ['/cli/08-资源管理.html#非公开上架', '/cli/命令参考/online.html#online'],
    ['/cli/06-版本工作稿#_4-声明依赖', '/platform/authorization.html#依赖声明和签约'],
    ['/cli/授权与支付/', '/platform/authorization.html'],
    ['/cli/授权与支付', '/platform/authorization.html'],
    ['/cli/合集/', '/cli/常见任务示例/index.html#资源合集'],
    ['/cli/存储空间', '/cli/常见任务示例/index.html#存储空间'],
    ['/cli/节点与展品/index.html?ref=bookmark#办理授权与支付', '/cli/常见任务示例/index.html?ref=bookmark#办理授权与支付'],
    ['/cli/节点与展品/#需要新节点时', '/cli/命令参考/node.html#node-create'],
  ]
  for (const [source, target] of urls) assert.deepEqual(redirects(script, source), [encodeURI(target)])
  assert.deepEqual(redirects(script, '/cli/快速上手.html'), [])
  const subpath = directoryFallbackScript([], '/preview/')
  assert.deepEqual(redirects(subpath, '/preview/cli/授权与支付/'), ['/preview/platform/authorization.html'])
  assert.deepEqual(redirects(subpath, '/preview/cli/节点与展品/'), [encodeURI('/preview/cli/常见任务示例/index.html#节点运营')])
  assert.deepEqual(redirects(subpath, '/cli/授权与支付/'), [])
})

test('保留的节点手册入口只迁移已登记的旧章节锚点', () => {
  const script = legacyCliRedirectScript('/preview/', {})
  const directory = '/preview/cli/节点与展品/'
  const newTarget = encodeURI('/preview/cli/命令参考/node.html?ref=bookmark#node-create')
  for (const page of [directory, directory + 'index.html']) {
    assert.deepEqual(redirects(script, page + '?ref=bookmark#需要新节点时'), [newTarget])
    assert.deepEqual(redirects(script, page + '#适用对象'), [])
    assert.deepEqual(redirects(script, page), [])
  }
})
