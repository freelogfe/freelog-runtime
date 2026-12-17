# Freelog 平台使用与开发文档（新版）

独立静态站点，2026-10-29 开始重构。旧 `packages/docs` 原样保留；本目录不改运行时业务实现、不启动 CI、不发布线上。

## 开工方案与验收

目标：人和 Agent 从任务入口找到准确的 CLI、主子应用接入及平台说明。先解释平台对象和主子应用，再讲接入/调试/发行，最后查 API。关键字段、命令、返回与成功条件必须有文字，图片仅辅助。

本站提供平台业务及操作说明，覆盖作者创作发行、节点与展品运营、应用开发和访问消费。按任务给出 CLI 命令、Console 操作或节点应用使用的运行时 API。新增能力时更新任务入口、关键步骤和可核验的结果。

实施顺序：选型和目录 → 新站框架 → 核对并迁移内容 → CLI 单一来源同步 → 链接/源码/构建检查 → 浏览器检查与迁移说明。作者页和节点展品页分开；主题插件子应用没有平台统一 Node 版本限制。

按用户选择采用 VitePress **2.0.0-alpha.21**，Vue 与 Mermaid 固定依赖并提交独立 lockfile。2.0 当前带 alpha 标识；该版本选择已明确，不与1.x混用。配置依据使用 [2.0 官方文档](https://vitepress.dev/guide/getting-started)。

验收：新目录独立安装/构建，站内链接及静态资源有效，Mermaid 和代码示例可读，CLI 同步可重现/缺源时报错，Agent 文本入口存在，旧目录在操作前后未变化。浏览器验证仅验证文档呈现，不表示业务真网流程通过。

## 本地使用

```sh
cd docs-new
npm ci
npm run dev
```

```sh
npm run verify
npm run preview
```

本目录文档工具链要求 Node.js 22.14+。**这不限制主题/插件子应用的 Node.js 版本**；子应用遵循自己的构建工具要求。

`dev` 与 `build` 先检查同步源；CLI 仓库默认位于运行时仓库旁的 `freelog-runtime-cli`。换机后可设置 `FREELOG_CLI_ROOT` 指向该仓库的绝对目录；这不是认证变量，不包含凭据。CLI 源文档同步后保存在本目录，`verify` 核对源未变。若只部署固定版本的已同步站点，可执行 `npm run build:site`；此命令不从另一仓库取新内容，来源元数据须随部署产物保留。

## 内容所有权

- `site/runtime`、`site/platform`、`site/reference`、`site/library`：新版文档正文，在此维护。
- `site/cli`：生成内容，禁止手改；唯一来源是 CLI 仓库根目录的 `docs/`，其中仅放对外手册。
- `site/public/markdown`、`llms.txt`、`llms-full.txt`：构建生成的纯 Markdown 阅读副本，禁止手改，不包含源码目录或凭据。
- `source-lock.json`：同步时记录来源提交、工作树状态、文件摘要和 CLI 包版本；开发分支文档明确标识，不冒充 npm 稳定版。
- `MIGRATION.md`：迁移覆盖、旧链接、仍需人工确认的业务事实及上线前事项。

CLI 文档同步只改变格式与链接，不偷偷改业务规则；发现源文档矛盾，显式标明并回到源仓库修正。运行时源码与线上部署对应关系尚未核实，文档源码核对不替代部署验收。

运行时正文以 Freelog 实际提供的 API 和可发行的产物为准。主题和插件通过 `freelog-runtime` 接入，在挂载时获取节点运行时提供的 `freelogApp` 和 `widgetApi`。维护者可参考底层 MicroApp 源码，面向开发者的步骤应在本站正文讲清。主题和插件发行浏览器产物。Next.js、Nuxt 的服务端渲染与服务进程不属于平台托管能力，旧 URL 保留适用边界说明。

只维护运行时章节时，可在现有 CLI 镜像上执行 `npm test`、`npm run build:site` 和 `npm run preview`。切换 CLI 来源或调整 CLI 目录时，先校对站点引用、侧栏与锚点，再执行同步和整站验证。

## 发布与部署

当前CLI页面从CLI仓库根`docs/`同步。`source-lock.json`记录实际提交、包版本、`sourceDirectory: docs`、dirty状态及逐页摘要；包版本字符串相同不证明开发手册已进入npm包。当前构建及HTTP结果看`VALIDATION.md`最新记录，不把文档构建当作线上部署或全部业务验收。

本轮手册面向 CLI 1.0.1。首次将普通资源或资源合集签入本人节点可用 CLI，依赖声明、必要上游授权、补签、应用已有合同和支付由 Console 办理。候选包阶段从已固定的 CLI 源码生成预览产物。npm 发布成功且 Git 标签可用后，将 `FREELOG_CLI_RELEASE_TAG` 设为 `@freelog/cli@1.0.1`，再运行 `npm run verify` 生成正式站点。同步核对 Git 标签、安装包版本、手册版本和干净工作树。

输出目录 `site/.vitepress/dist`，部署为静态站点。当前目标站点是 dev/测试共用的 `https://widget-docs.testfreelog.com/`，不在本任务自动替换旧站。

部署前确认 CLI 文档对应的发布版本/开发候选，检查 `source-lock.json`，运行 `npm run verify`，预览后再替换静态目录。子路径部署通过 `DOCS_BASE=/子路径/` 构建；URL不含凭据。

### 唯一发布目录：site/.vitepress/dist

发布只取`site/.vitepress/dist/`中的全部内容，直接上传到OSS根目录。根目录应直接出现`index.html`、`assets/`、`markdown/`、`llms.txt`和`source-lock.json`，不要再套一层dist或preview文件夹。访问`https://widget-docs.testfreelog.com/`，不加`/preview/`。

默认构建保留文档链接的 `.html` 后缀，保证 OSS 按实际文件响应直接访问和刷新。无需设置 `DOCS_CLEAN_URLS`；只有服务器已将无扩展名路径映射到对应 `.html` 文件时，才可显式设置为 `true`。将所有未命中的文档路径回退到首页 `index.html` 不能代替该映射，否则刷新文档会显示首页。

目录首页（如 `/cli/合集/`、`/cli/节点与展品/`）仍由 VitePress 使用目录 URL，实际文件为该目录下的 `index.html`。托管侧应支持子目录首页；若目录请求返回本站首页或 404 页面，构建产物会在页面初始化前，将已知目录跳转至其显式 `index.html` 地址，并保留查询参数和锚点。此兼容处理依赖 JavaScript，发布时须同时更新根 `index.html`、`404.html` 及全部子目录文件，并清理 CDN 缓存。

重新生成OSS发布内容时，在本目录的PowerShell执行（显式设置 `false` 可覆盖终端中遗留的配置）：

```powershell
$env:DOCS_BASE = '/'
$env:DOCS_CLEAN_URLS = 'false'
npm run verify
```

对应的 Bash 命令（含 Git Bash，在 `docs-new` 目录执行）：

```bash
DOCS_BASE='/' DOCS_CLEAN_URLS='false' npm run verify
```

这里的环境变量只对本次命令及其子进程生效。

检查命令成功后再上传；`.html`链接不依赖OSS无扩展名重写。整体更新HTML、assets及其余文件，避免混用不同构建；若有CDN，刷新缓存。`artifacts/`和归档目录不是发布入口，不能用旧subpath或ZIP副本代替本次dist。

本轮没有上传或切换线上站点。替换旧站前保留线上回退，旧链接迁移见`runtime-migration.json`。docs-new源码和独立lockfile随Git提交；node_modules、dist、artifacts及本机归档忽略。换机后在本目录安装依赖，再按上面的OSS构建步骤生成dist，不能从Git直接取得构建产物。

CLI的完整业务覆盖、Console双向和三平台验证仍有已登记缺口；站点构建和本地HTTP检查不能补齐这些业务证据。页数与来源以本次同步记录为准，不手改CLI生成页或既有归档包，不把某次专项登录体验推广为所有终端均已验。
