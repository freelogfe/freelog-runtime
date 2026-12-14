import path from 'node:path'
import { mkdir, readFile, writeFile } from 'node:fs/promises'

const authority = '/platform/authorization.html'
const tasks = '/cli/常见任务示例/index.html'

// Paths are explicit static files so the redirects also work on object storage.
export const cliLegacyRoutes = {
  '/cli/00-版本选择与AI代办.html': '/cli/版本记录.html',
  '/cli/01-快速上手.html': '/cli/快速上手.html',
  '/cli/02-环境与凭据.html': '/cli/参考与排障/账号与凭据.html',
  '/cli/03-按场景操作.html': '/cli/常见任务示例/index.html',
  '/cli/04-日常路径.html': '/cli/常见任务示例/更新资源.html',
  '/cli/05-主题与插件.html': '/cli/常见任务示例/主题与插件.html',
  '/cli/06-版本工作稿.html': '/cli/参考与排障/版本工作稿.html',
  '/cli/07-单资源授权策略.html': '/cli/常见任务示例/授权策略.html',
  '/cli/08-资源管理.html': '/cli/命令参考/resource.html',
  '/cli/09-常见情况与报错.html': '/cli/参考与排障/故障排查与恢复.html',
  '/cli/10-本地文件参考.html': '/cli/参考与排障/本地数据与备份恢复.html',
  '/cli/11-命令参考.html': '/cli/命令参考/index.html',
  '/cli/12-自动化与结果处理.html': '/cli/常见任务示例/自动化发行.html',
  '/cli/合集/index.html': tasks + '#资源合集',
  '/cli/节点与展品/index.html': tasks + '#节点运营',
  '/cli/存储空间/index.html': tasks + '#存储空间',
  '/cli/合集/01-首次发行与发布.html': '/cli/常见任务示例/合集发布.html',
  '/cli/合集/02-发行后管理与边界.html': '/cli/常见任务示例/合集维护.html',
  '/cli/合集/03-合集授权策略.html': '/cli/常见任务示例/合集授权策略.html',
  '/cli/授权与支付/index.html': authority,
  '/cli/授权与支付/依赖授权.html': authority,
  '/cli/授权与支付/展品资源授权.html': authority,
  '/cli/授权与支付/支付与恢复.html': authority,
  '/cli/授权与支付/签到节点.html': '/cli/常见任务示例/节点与展品.html',
  '/cli/节点与展品/展品合集.html': '/cli/常见任务示例/节点展品合集.html',
}

const anchors = {
  '/cli/合集/index.html': {
    '失败恢复': '/cli/参考与排障/故障排查与恢复.html#合集发行与其它写操作',
    '相关命令': '/cli/命令参考/collection.html',
  },
  '/cli/节点与展品/index.html': {
    '办理授权与支付': tasks + '#办理授权与支付',
    '失败恢复': tasks + '#核验节点或展品操作',
    '相关命令': '/cli/命令参考/node.html',
  },
  '/cli/存储空间/index.html': {
    '失败恢复': '/cli/命令参考/storage.html#storage-recover',
    '相关命令': '/cli/命令参考/storage.html',
  },
  '/cli/00-版本选择与AI代办.html': {
    '从旧包迁移': '/cli/快速上手.html#升级与卸载',
  },
  '/cli/02-环境与凭据.html': {
    '验证码登录': '/cli/命令参考/login.html#login',
  },
  '/cli/04-日常路径.html': {
    '接入已有资源并发布新版本': '/cli/常见任务示例/更新资源.html',
  },
  '/cli/06-版本工作稿.html': {
    '_4-声明依赖': authority + '#依赖声明和签约',
    '4-声明依赖': authority + '#依赖声明和签约',
  },
  '/cli/07-单资源授权策略.html': {
    'ai-或脚本添加策略': '/cli/常见任务示例/授权策略.html#ai或脚本路径',
  },
  '/cli/08-资源管理.html': {
    '非公开上架': '/cli/命令参考/online.html#online',
  },
  '/cli/09-常见情况与报错.html': {
    '验证码登录失败': '/cli/参考与排障/故障排查与恢复.html#验证码登录失败',
    '参数解析错误和-json-输出': '/cli/命令参考/index.html#输出与-json-适用范围',
    '退出码与处理': '/cli/命令参考/index.html#退出码',
    '资源标题输入错误': '/cli/参考与排障/故障排查与恢复.html#资源标题输入错误',
    '中断与结果未知分开处理': '/cli/参考与排障/故障排查与恢复.html#中断与结果未知分开处理',
  },
  '/cli/11-命令参考.html': {
    '退出码': '/cli/命令参考/index.html#退出码',
    '共用参数': '/cli/命令参考/index.html#公共参数',
    '公共资源匹配参数': '/cli/命令参考/index.html#资源选择器',
    '脚本最小安全模板': '/cli/常见任务示例/自动化发行.html#脚本最小安全模板',
  },
}

const retainedAnchors = {
  '/cli/节点与展品/index.html': {
    '_1-登录、找资源和节点': '/cli/常见任务示例/节点与展品.html#_1-找到并核对目标',
    '需要新节点时': '/cli/命令参考/node.html#node-create',
    '_2-签约成展品': '/cli/常见任务示例/节点与展品.html#_2-签入并核对展品',
    '_3-添加消费策略并上架': '/cli/常见任务示例/节点与展品.html#_3-添加消费策略',
    '上架前检查整体授权': '/cli/命令参考/exhibit.html#exhibit-online',
    '上架并读回': '/cli/常见任务示例/节点与展品.html#_4-普通展品上架或主题激活',
    'ai或脚本-明确选择消费策略': '/cli/命令参考/exhibit.html#exhibit-policy-template-apply',
    '_4-日常管理与异常恢复': '/cli/常见任务示例/节点与展品.html#失败恢复',
    '编辑已创建的展品': '/cli/命令参考/exhibit.html#exhibit-update',
    '_5-已有展品切换展示版本': '/cli/命令参考/exhibit.html#exhibit-version-set',
    '_6-完善节点设置': '/cli/命令参考/node.html#node-update',
    '_6-1-展品筛选标签': '/cli/命令参考/node.html#node-update',
    '_6-2-访问状态与暂停公告': '/cli/命令参考/node.html#node-access-set',
    '_7-激活或切换节点主题': '/cli/命令参考/node.html#node-theme-use',
    '_8-已有展品的资源授权': authority + '#用哪个主体处理',
    '_9-删除节点': '/cli/命令参考/node.html#node-delete',
  },
}

function scriptJSON(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c')
}

export function legacyCliRedirectScript(base, routes = cliLegacyRoutes) {
  const selectedAnchors = Object.fromEntries(Object.keys(routes)
    .filter((key) => anchors[key] || retainedAnchors[key])
    .map((key) => [key, { ...retainedAnchors[key], ...anchors[key] }]))
  return `(() => {
    const prefix = ${scriptJSON(base.slice(0, -1))};
    let pathname;
    try { pathname = decodeURIComponent(location.pathname); } catch { return false; }
    if (!pathname.startsWith(prefix + '/cli/')) return false;
    const requested = pathname.slice(prefix.length);
    const routes = ${scriptJSON(routes)};
    const candidates = [requested, requested + '.html', requested.replace(/\\/$/, '') + '/index.html'];
    const page = candidates.find((key) => Object.hasOwn(routes, key));
    const anchors = ${scriptJSON(selectedAnchors)};
    const retained = ${scriptJSON(retainedAnchors)};
    let fragment = '';
    try { fragment = decodeURIComponent(location.hash.slice(1)); } catch {}
    const retainedPage = candidates.find((key) => Object.hasOwn(retained, key));
    const mappings = page ? anchors[page] : retained[retainedPage];
    const route = mappings && Object.hasOwn(mappings, fragment) ? mappings[fragment] : routes[page];
    if (!route) return false;
    const [file, hash] = route.split('#');
    location.replace(encodeURI(prefix + file) + location.search + (hash ? '#' + encodeURIComponent(hash) : ''));
    return true;
  })()`
}

export async function writeCliRedirects(outDir, base = '/', pages = []) {
  const redirects = Object.entries(cliLegacyRoutes).filter(([route]) => !pages.includes(route.slice(1).replace(/\.html$/, '.md')))
  const allTargets = [...redirects.flatMap(([route, target]) => [target, ...Object.values(anchors[route] ?? {})]), ...Object.values(retainedAnchors).flatMap(Object.values)]
  const targetIds = new Map()
  for (const route of new Set(allTargets)) {
    const [file, anchor] = route.split('#')
    if (!targetIds.has(file)) {
      const html = await readFile(path.join(outDir, file), 'utf8')
      targetIds.set(file, new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1])))
    }
    if (anchor && !targetIds.get(file).has(anchor)) throw new Error(`旧 CLI 路由的目标锚点不存在：${route}`)
  }

  for (const [oldPath, target] of redirects) {
    const file = path.join(outDir, oldPath)
    const link = encodeURI(base.slice(0, -1) + target)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>CLI 手册已迁移</title>
  <link rel="canonical" href="${link}">
  <script>${legacyCliRedirectScript(base, { [oldPath]: target })}</script>
</head>
<body><p>此页已迁移。<a href="${link}">打开新版 CLI 手册</a></p></body>
</html>
`, { flag: 'wx' })
  }
}
