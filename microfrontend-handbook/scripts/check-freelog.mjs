// Read-only source probes. They document the current fork, including known risks.
// A change in behaviour should prompt a review of lessons 19–22 and the assertion.
import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const packages = new URL('../../packages/', import.meta.url)
const ts = createRequire(new URL('pc-ui/package.json', packages))('typescript')
const read = name => readFileSync(new URL(name, packages), 'utf8')

// Only run trusted local source, with explicit substitutes for imported services.
// In particular do not start a React app, contact a node, or attach browser listeners.
function compile(text, fileName) {
  const result = ts.transpileModule(text, {
    fileName,
    compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.CommonJS },
    reportDiagnostics: true,
  })
  assert.deepEqual(result.diagnostics.map(d => d.messageText), [], fileName)
  return result.outputText
}

function load(name, dependencies = {}, globals = {}) {
  const file = `freelog-runtime-core/src/${name}.ts`
  const api = {}
  runInNewContext(compile(read(file), file), {
    ...globals,
    exports: api,
    require(id) {
      assert.ok(Object.hasOwn(dependencies, id), `${file} needs an explicit fixture for ${id}`)
      return dependencies[id]
    },
  }, { filename: file })
  return api
}

test('19/21 实例名称、绑定、失败登记、旧控制器转发与路由对象展开', async () => {
  const rendered = []
  const removed = []
  const engine = {
    renderApp(options) { rendered.push(options); return Promise.resolve(false) },
    unmountApp(name) { removed.push(name); return Promise.resolve(true) },
  }
  const dev = load('structure/dev')
  const widgets = load('structure/widget', {
    './dev': dev,
    './hashc': load('structure/hashc', {}, { crypto: webcrypto, TextEncoder }),
    './freelogApp': {
      devData: { type: dev.DEV_FALSE },
      freelogApp: { identify: (name, value) => [name, value] },
    },
    'freelog-runtime-api': { freelogApp: {
      getExhibitDepFileStream: async () => 'https://files.example.test/exhibits/E7/articles/L1/packages//',
    } },
    '@micro-zoe/micro-app': { default: engine },
  })
  const mount = (seq, renderWidgetOptions) => widgets.mountArticleWidget('theme', {
    topExhibitId: 'E7', articleId: 'reader', parentNid: 'T', nid: 'L1',
    container: {}, seq, renderWidgetOptions,
  })
  const old = await mount(1)
  const replacement = await mount(1, { 'router-mode': 'native' })
  assert.equal(old.name, 'w9c3f091')
  assert.equal(old.success, false)
  assert.equal(widgets.activeWidgets.get(old.name), replacement)
  assert.equal(widgets.childWidgets.get('theme').length, 2)
  assert.deepEqual(rendered.map(o => o['router-mode']), ['search', 'native'])
  assert.deepEqual(rendered[0].data.freelogApp.identify('sample'), ['w9c3f091', 'sample'])
  await old.unmount({ destroy: true })
  assert.deepEqual(removed, [replacement.name])
  assert.equal((await mount(2)).name, 'w9c3f092')
  assert.equal((await mount(0)).name, (await mount()).name)
})

test('20 直接依赖可读，嵌套依赖在取文件前被滤掉，缺失 CSS 的拼接可观察', async () => {
  const dependencyTree = [
    { nid: 'L1', parentNid: 'T', articleName: '排版', resourceType: ['前端库'], version: '1.0.0' },
    { nid: 'L2', parentNid: 'L1', articleName: '分词', resourceType: ['前端库'], version: '2.0.0' },
  ]
  const widgetsConfig = new Map([['theme', { exhibitId: 'E7', nid: 'T' }]])
  const utils = load('structure/widgetUtils', {
    './widget': { widgetsConfig },
    'freelog-runtime-api': { freelogApp: {
      getExhibitById: async () => ({ data: { errCode: 0, data: { versionInfo: { dependencyTree } } } }),
    } },
    '@micro-zoe/micro-app': {},
  }, { window: { document: { querySelectorAll: () => [] } } })
  const requests = []
  const sdk = {
    getSelfDep: () => utils.getSelfDep('theme'),
    getTopExhibitId: () => utils.getTopExhibitId('theme'),
    getSelfNid: () => utils.getSelfNid('theme'),
    async getExhibitDepFileStream(id, { nid, subFilePath, returnUrl }) {
      requests.push([id, nid, subFilePath, returnUrl])
      return returnUrl
        ? `https://files.example.test/exhibits/${id}/articles/${nid}/packages/${subFilePath}`
        : { status: 200, data: { js: { entry: 'dist/layout.js' } } }
    },
  }
  const env = { microApp: { getData: () => ({ freelogApp: sdk }) } }
  const { FreelogLibrary } = load('freelogLibrary/index')
  const library = new FreelogLibrary()
  const direct = await library.getLibraryEntryUrls('排版', env)
  assert.match(direct.cssEntryUrl, /\/dist\/undefined$/)
  assert.equal(await library.getLibraryEntryUrls('分词', 'L1', env), undefined)
  assert.deepEqual(requests, [['E7', 'L1', 'meta.json', false], ['E7', 'L1', 'dist/layout.js', true]])
})

test('22 有待处理登录先查会话，另一页面换号才在可见时分发普通监听', () => {
  const handlers = new Map()
  const events = { addEventListener(name, fn) {
    assert.equal(handlers.has(name), false, `重复登记 ${name}`)
    handlers.set(name, fn)
  } }
  const document = { ...events, body: events, visibilityState: 'visible' }
  let uid = ''
  let user = null
  const bridge = load('bridge/eventOn', {
    'doc-cookies': { getItem: key => key === 'uid' ? uid : null },
    '../structure/user': { getUserInfoForAuth: () => user },
  }, { window: events, document })
  const seen = []
  bridge.initWindowListener()
  bridge.onUserChange('reader-b', () => {
    seen.push('external')
    bridge.onUserChange('reader-b', () => seen.push('registered-during-dispatch'))
  })
  const release = bridge.watchLoginOnReturn(() => seen.push('check'))
  uid = '7'
  handlers.get('visibilitychange')()
  user = { userId: 7 }
  release()
  handlers.get('mouseenter')()
  uid = '8'
  handlers.get('focus')()
  assert.deepEqual(seen, ['check'])
  handlers.get('visibilitychange')()
  assert.deepEqual(seen, ['check', 'external'])
  assert.equal(bridge.userChangeCallback.length, 0)
})

// Extract the local function via the TSX tree so whitespace and adjacent comments
// do not define which code is being exercised. Fail if App changes its structure.
function extractFinished(side) {
  const file = `${side}/src/App.tsx`
  const tree = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true)
  const app = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'App')
  const matches = app?.body?.statements.filter(node =>
    ts.isFunctionDeclaration(node) && node.name?.text === 'loginFinished')
  assert.equal(matches?.length, 1, `检查 ${file} 的 App.loginFinished 定义`)
  return compile(matches[0].getText(tree), file)
}

for (const side of ['pc-ui', 'mobile-ui']) {
  test(`22 ${side} 的成功、取消、无监听刷新三条路径`, () => {
    const { SUCCESS, USER_CANCEL } = load('bridge/eventType')
    const output = extractFinished(side)
    const calls = []
    const state = {
      SUCCESS, USER_CANCEL,
      freelogAuth: { nodeInfo: { ownerUserId: 7 } },
      loginFromAuth: { current: false },
      authLoginCallbacks: { current: [] },
      loginCallback: [() => calls.push('onLogin')],
      loginErrorCallback: [() => calls.push('onCancel')],
      callLoginCallback: [],
      setUserInfo: (user, owner) => calls.push(['set', user.userId, owner]),
      clearEvent: () => calls.push('clear'),
      lowerUI: () => calls.push('lower'),
      reload: () => calls.push('reload'),
    }
    const finish = runInNewContext(output + '\nloginFinished', state)
    const pending = result => calls.push(['pending', result])
    const authorization = result => calls.push(['auth', result])
    state.callLoginCallback.push(pending)
    state.authLoginCallbacks.current.push(authorization)
    finish(SUCCESS, { userId: 7 })
    assert.deepEqual(calls.splice(0), [['set', 7, true], 'onLogin', 'clear', ['pending', SUCCESS]])
    assert.equal(state.loginCallback.length, 1)
    assert.equal(state.callLoginCallback.length, 0)
    assert.equal(state.authLoginCallbacks.current.length, 0)
    state.loginFromAuth.current = true
    state.callLoginCallback.push(pending)
    state.authLoginCallbacks.current.push(authorization)
    finish(USER_CANCEL)
    assert.deepEqual(calls.splice(0), [['auth', USER_CANCEL], 'onCancel', 'lower', ['pending', USER_CANCEL]])
    state.loginCallback.length = 0
    finish(SUCCESS, { userId: 8 })
    assert.deepEqual(calls, [['set', 8, false], 'reload', 'clear'])
  })
}
