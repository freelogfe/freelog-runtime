# 内容、依赖和前端库

- 按当前展品、合集单品或依赖身份选运行时 API。读取实际依赖链及解析版本，核对发起读取的展品及授权上下文。列表可见和 URL 获取各有单独含义，交付时用真实文件请求及读出内容证明访问。实时和缓存查询分别核对返回形状。
- 广告属于主题和插件的交互。完成消息关联该次播放与目标章节，卸载后清理订阅。平台访问能力以相应合同与访问请求为准。官方文档给出了消费者授权 API 和实例通信协议，当前未提供广告完成自动授予平台文件访问权的契约。
- 前端库分支检查构建为 UMD、根目录 `meta.json`、`nameSpace` 和真实 JS/CSS 入口一致、消费者提供所需外置依赖。先在真实应用加载本地 HTTPS 产物，再用已发行宿主版本的正式依赖树加载，核对解析版本、JS 导出和 CSS 的呈现。
- 使用 React、Vue 或 Vite 时以实际工程与目标运行时选择接入方式。Next.js/Nuxt 只走能产出完整浏览器静态文件的路径。接手旧工程时核对 0.4 到 0.5 的 API 和返回值迁移。

[运行时 API 调用约定](https://widget-docs.devfreelog.com/runtime/api/base.html) · [展品文件](https://widget-docs.devfreelog.com/runtime/api/exhibit.html) · [合集文件](https://widget-docs.devfreelog.com/runtime/api/collection.html) · [实例通信](https://widget-docs.devfreelog.com/runtime/integration/data.html) · [前端库](https://widget-docs.devfreelog.com/library/index.html) · [框架接入](https://widget-docs.devfreelog.com/reference/frameworks/index.html)
