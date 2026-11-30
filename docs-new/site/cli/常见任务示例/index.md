# 常见任务示例

::: info CLI 同步文档
本页自动同步自 CLI 仓库使用手册。先核对已安装版本与本页适用范围；Node.js 22.14+ 是 CLI 自身要求，不是运行时对子应用的要求。来源、发布状态及已知限制见[版本说明](/about)。
:::


任务示例说明执行顺序、停顿和结果核对；每条命令的参数、默认值和输出统一查[命令参考](../命令参考/index.md)。运行前确认[版本与生产限制](../版本记录.md)。

| 目标 | 示例 | 涉及的主要命令 |
|---|---|---|
| 从一个文件首次上架 | [首次发行](./首次发行.md) | create、create-version、policy、online |
| 已有资源发布新版 | [更新资源](./更新资源.md) | bind、version draft pull、update-version |
| 构建主题/插件后发行 | [主题与插件](./主题与插件.md) | init、template、create、update-version |
| 发布作者合集 | [合集发布](./合集发布.md) | collection create/item/form/publish |
| 修改已有合集 | [合集维护](./合集维护.md) | collection bind/form/item/publish |
| 从存储对象发行 | [存储文件发行](./存储文件发行.md) | storage、create、create-version |
| 创建作者策略 | [授权策略](./授权策略.md)、[合集授权策略](./合集授权策略.md) | policy template、collection policy |
| 签入和运营展品 | [节点与展品](./节点与展品.md) | market、node、exhibit |
| 节点内组织展品 | [节点展品合集](./节点展品合集.md) | exhibit collection |
| 自动化更新一次版本 | [自动化发行](./自动化发行.md) | version、update-version |

先确认工作目录、账号和精确 ID。每步明确成功再继续；写入超时或结果未知时转[故障排查与恢复](../参考与排障/故障排查与恢复.md)，不把整份示例作为可连续运行的脚本。
