import test from 'node:test'
import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import path from 'node:path'
import { cliSidebar } from '../site/.vitepress/cli-sidebar.mjs'
import { agentReading, nav, sidebar } from '../site/.vitepress/navigation.mjs'
import { site, filesIn, slash } from '../scripts/lib.mjs'

function sidebarEntries(items) {
  return items.flatMap((item) => item.items
    ? [...(item.link ? [item] : []), ...sidebarEntries(item.items)]
    : [item])
}

test('运行时开发、运行时 API 和 Agent 阅读各有入口', async () => {
  const navItems = Object.values(sidebar).flatMap(sidebarEntries)
  assert.ok(nav.some(({ link }) => link === '/runtime/'))
  assert.equal(nav.find(({ link }) => link === '/runtime/api/')?.text, '运行时 API')
  assert.equal(nav.find(({ link }) => link === '/agents')?.text, 'Agent 阅读')
  assert.match(agentReading.find(({ page }) => page === 'runtime/api/index.md')?.text ?? '', /运行时 API/u)
  const homepage = await readFile(path.join(site, 'index.md'), 'utf8')
  const [, frontmatter] = homepage.split(/^---\r?$/mu, 3)
  assert.match(frontmatter, /text: Agent 阅读\r?\n\s+link: \/agents\b/u)
  assert.ok(sidebar['/runtime/'].some(({ items }) => items.some(({ link }) => link === '/runtime/development')))
  assert.ok(sidebar['/runtime/api/'].some(({ items }) => items.some(({ link }) => link === '/runtime/api/base')))
  for (const { text, link } of [...nav, ...navItems]) {
    assert.doesNotMatch(text, /依赖\s*mock|依赖模拟/i)
    assert.ok(link, `${text} 缺少页面链接`)
    const page = link.endsWith('/') ? link + 'index.md' : link + '.md'
    await access(path.join(site, page))
  }
  for (const { page } of agentReading) await access(path.join(site, page))
})

test('Next.js 和 Nuxt 的旧入口不提供 SSR 接入步骤', async () => {
  for (const file of ['nextjs.md', 'nuxtjs.md']) {
    const text = await readFile(path.join(site, 'reference/frameworks', file), 'utf8')
    assert.match(text, /不(?:支持|托管|提供)[^\n。]*(?:服务端渲染|SSR)/u)
    assert.doesNotMatch(text, /<micro-app[^>]*\bssr\b|node server\.js|next start|nuxt start|nuxt\.render/i)
  }
})

test('应用开发导航与公开指南使用 Freelog 应用接入入口', async () => {
  const navItems = Object.values(sidebar).flatMap(sidebarEntries)
  assert.ok(navItems.some(({ link }) => link === '/runtime/integration/'))
  assert.ok(agentReading.some(({ page }) => page === 'runtime/integration/index.md'))
  assert.doesNotMatch(JSON.stringify([nav, navItems, agentReading]), /micro-?app/i)

  const paths = await Promise.all(['runtime', 'reference', 'library'].map((directory) => filesIn(path.join(site, directory))))
  for (const file of paths.flat().filter((file) => file.endsWith('.md'))) {
    assert.doesNotMatch(await readFile(file, 'utf8'), /micro-?app/i, slash(path.relative(site, file)))
  }
})

test('CLI 侧栏按阅读目的与业务对象分层，所有同步页面各有一个入口', async () => {
  assert.deepEqual(cliSidebar.map(({ text }) => text), [
    '开始使用', '按任务操作', '命令参考', '对象与数据', '排障与恢复', 'Agent 代办'
  ])
  const taskGroups = cliSidebar[1].items.filter(({ items }) => items)
  assert.deepEqual(taskGroups.map(({ text }) => text), ['普通资源', '资源合集', '存储空间', '节点运营', '主题与插件'])
  assert.ok(taskGroups[1].items.some(({ link }) => link === '/cli/常见任务示例/合集发布'))
  assert.ok(taskGroups[3].items.some(({ link }) => link === '/cli/常见任务示例/节点展品合集'))

  const commandGroups = cliSidebar.find(({ text }) => text === '命令参考').items
  const groupWith = (name) => commandGroups.find(({ items }) =>
    items?.some(({ link }) => link === '/cli/命令参考/' + name)
  )?.text
  assert.equal(groupWith('status'), '账号与工程')
  assert.equal(groupWith('type'), '普通资源与版本')

  const links = sidebarEntries(cliSidebar).map(({ link }) => link)
  assert.ok(links.every((link) => link?.startsWith('/cli/')))
  assert.equal(new Set(links).size, links.length)
  const fileFor = (link) => path.join(site, link.endsWith('/') ? link + 'index.md' : link + '.md')
  for (const link of links) await access(fileFor(link))
  const actual = new Set((await filesIn(path.join(site, 'cli'))).filter((file) => file.endsWith('.md')).map((file) => slash(path.relative(site, file))))
  assert.deepEqual(new Set(links.map((link) => slash(path.relative(site, fileFor(link))))), actual)
})

test('平台总览区分签约展品合集与节点自建展品合集，用户指南沿用同一术语', async () => {
  const pages = ['platform/overview.md', 'platform/resources.md', 'platform/nodes-and-exhibits.md', 'library/guide.md']
  const [overview, ...guides] = await Promise.all(pages.map(async (page) =>
    (await readFile(path.join(site, page), 'utf8')).replace(/^<a id="[^"\n]+"[^\n]*<\/a>\r?$/gm, '')
  ))
  assert.match(overview, /\| 展品合集 \| 节点上的整体可授权标的/u)
  assert.match(overview, /\| 签约展品合集 \| 资源合集签入节点后形成/u)
  assert.match(overview, /\| 节点自建展品合集 \| 由节点运营者创建并收录该节点已有的普通展品/u)
  for (const body of [overview, ...guides]) assert.doesNotMatch(body, /作者合集|单资源/u)
})
