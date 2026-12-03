// Labels live here; the content itself is generated from the CLI source manual.
export const cliSidebar = [
  { text: '开始使用', items: [
    { text: '手册首页', link: '/cli/' },
    { text: '快速上手', link: '/cli/快速上手' },
    { text: '版本记录与支持范围', link: '/cli/版本记录' }
  ] },
  { text: '按任务操作', items: [
    { text: '任务总览', link: '/cli/常见任务示例/' },
    { text: '单资源', collapsed: true, items: [
      { text: '首次发行', link: '/cli/常见任务示例/首次发行' },
      { text: '更新已有资源', link: '/cli/常见任务示例/更新资源' },
      { text: '添加作者授权策略', link: '/cli/常见任务示例/授权策略' }
    ] },
    { text: '作者合集', collapsed: true, items: [
      { text: '作者合集概览', link: '/cli/合集/' },
      { text: '发布合集', link: '/cli/常见任务示例/合集发布' },
      { text: '维护合集表单与目录', link: '/cli/常见任务示例/合集维护' },
      { text: '添加合集自身策略', link: '/cli/常见任务示例/合集授权策略' }
    ] },
    { text: '存储空间', collapsed: true, items: [
      { text: '存储管理概览', link: '/cli/存储空间/' },
      { text: '从存储文件发行', link: '/cli/常见任务示例/存储文件发行' }
    ] },
    { text: '节点运营', collapsed: true, items: [
      { text: '节点与展品概览', link: '/cli/节点与展品/' },
      { text: '签入节点并展示资源', link: '/cli/常见任务示例/节点与展品' },
      { text: '组织节点展品合集', link: '/cli/常见任务示例/节点展品合集' }
    ] },
    { text: '主题与插件', collapsed: true, items: [
      { text: '构建与发行', link: '/cli/常见任务示例/主题与插件' }
    ] }
  ] },
  { text: '命令参考', collapsed: true, items: [
    { text: '命令索引与公共约定', link: '/cli/命令参考/' },
    { text: '账号与工程', collapsed: true, items: [
      { text: 'login · 登录', link: '/cli/命令参考/login' },
      { text: 'logout · 退出登录', link: '/cli/命令参考/logout' },
      { text: 'init · 初始化项目', link: '/cli/命令参考/init' },
      { text: 'template · 项目模板', link: '/cli/命令参考/template' },
      { text: 'status · 查看本地状态', link: '/cli/命令参考/status' }
    ] },
    { text: '单资源与版本', collapsed: true, items: [
      { text: 'type · 资源类型', link: '/cli/命令参考/type' },
      { text: 'create · 创建资源', link: '/cli/命令参考/create' },
      { text: 'bind · 绑定已有资源', link: '/cli/命令参考/bind' },
      { text: 'version · 管理版本与工作稿', link: '/cli/命令参考/version' },
      { text: 'create-version · 发行首版', link: '/cli/命令参考/create-version' },
      { text: 'update-version · 发行新版', link: '/cli/命令参考/update-version' },
      { text: 'resource · 资源查询与维护', link: '/cli/命令参考/resource' },
      { text: 'update · 修改资源资料', link: '/cli/命令参考/update' },
      { text: 'policy · 作者授权策略', link: '/cli/命令参考/policy' },
      { text: 'validate · 上架预检', link: '/cli/命令参考/validate' },
      { text: 'online · 资源上架', link: '/cli/命令参考/online' },
      { text: 'offline · 资源下架', link: '/cli/命令参考/offline' }
    ] },
    { text: 'collection · 作者合集', link: '/cli/命令参考/collection' },
    { text: 'storage · 线上存储', link: '/cli/命令参考/storage' },
    { text: '资源市场、节点与展品', collapsed: true, items: [
      { text: 'market · 资源市场', link: '/cli/命令参考/market' },
      { text: 'node · 节点', link: '/cli/命令参考/node' },
      { text: 'exhibit · 节点展品', link: '/cli/命令参考/exhibit' }
    ] }
  ] },
  { text: '对象与数据', items: [
    { text: '平台对象与术语', link: '/cli/术语说明' },
    { text: '账号与凭据', link: '/cli/参考与排障/账号与凭据' },
    { text: '版本工作稿', link: '/cli/参考与排障/版本工作稿' },
    { text: '合集表单与收录规则', link: '/cli/参考与排障/合集表单与收录规则' },
    { text: '展品配置与收录规则', link: '/cli/参考与排障/展品配置与收录规则' }
  ] },
  { text: '排障与恢复', items: [
    { text: '故障排查', link: '/cli/参考与排障/故障排查与恢复' },
    { text: '操作恢复', link: '/cli/参考与排障/操作恢复' },
    { text: '本地数据与备份', link: '/cli/参考与排障/本地数据与备份恢复' }
  ] },
  { text: 'Agent 代办', items: [
    { text: 'Agent 文档', link: '/cli/agent/' },
    { text: 'Agent 使用指南', link: '/cli/agent/agent-quickstart' },
    { text: 'Agent 完整发行示例', link: '/cli/agent/publish-agent-example' },
    { text: '自动化发行', link: '/cli/常见任务示例/自动化发行' }
  ] }
]
