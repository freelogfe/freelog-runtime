# node — 节点

::: info CLI 同步文档
本页自动同步自 CLI 仓库使用手册。先核对已安装版本与本页适用范围；Node.js 22.14+ 是 CLI 自身要求，不是运行时对子应用的要求。来源、发布状态及已知限制见[版本说明](/about)。
:::


[返回命令索引](./index.md) · [版本与能力限制](../版本记录.md)

本页说明命令的作用、参数和使用示例。环境、工作目录、交互问答和 JSON 输出规则见[公共约定](./index.md)。下表只列本命令的专用参数。当前版本的默认环境和能力范围见[版本记录](../版本记录.md)。

- [node create](#node-create)
- [node recover](#node-recover)
- [node show](#node-show)
- [node update](#node-update)
- [node access set](#node-access-set)
- [node delete](#node-delete)
- [node theme list](#node-theme-list)
- [node theme current](#node-theme-current)
- [node theme use](#node-theme-use)
- [node list](#node-list)

## node create

创建节点（每人最多3个，必须专门确认，--yes不能替代）。

### 语法

```text
freelog-cli node create [--title <title>] [--name <name>] [--domain <prefix>] [--confirm-create <name>]
```

### 用途与行为

每人最多3个，创建占用名额。交互终端（TTY）专门确认；非交互须全部字段及confirm-create精确匹配name，普通yes不能代替。

每人最多3个节点，创建会占用名额。交互终端（TTY）单独确认；非交互明确title/name/domain及完全匹配name的confirm-create，普通yes不能代替。

### 参数

| 参数 | 类型与必填 | 默认值／省略行为 | 格式、效果与组合规则 |
|---|---|---|---|
| `--title <title>` | 字符串；是否必填见本节说明 | 无；交互终端（TTY）按提示填写，非交互必须提供 | 节点标题，不超过100字符。 仅传一次。 |
| `--name <name>` | 字符串；是否必填见本节说明 | 无；交互终端（TTY）按提示填写，非交互必须提供 | 节点标识，2至24位中文、字母或数字；标识或策略/对象名称，不能用显示标题代替稳定ID；具体默认与约束见行为。 仅传一次。 |
| `--domain <prefix>` | 字符串；非交互必填 | 交互终端询问 | 去掉首尾空白并转换为小写后，须为 4 至 24 个英文字母、数字或短横线，首尾须为字母或数字。 |
| `--confirm-create <name>` | 字符串；是否必填见本节说明 | 交互终端（TTY）专用确认；非交互必须提供 | 专门确认创建此标识的节点并占用名额；精确匹配本次name；普通yes不能替代。 仅传一次。 |

### 输出与错误

始终输出 nodeId/ownerUserId/status/nodeTitle/nodeName/nodeDomain，核对所有者及节点标识；节点创建不等于主题或展品可访问。

退出码说明见[公共约定](./index.md#退出码)。退出码为 0 时，仍需查看返回结果是否完成了你的目标；参数错误应先修正。提交结果尚未确认或操作仍在处理中时，先查询进度，不要重复提交。

### 示例与关联入口

```sh
freelog-cli node create --title "我的内容站" --name mysite --domain my-site --confirm-create mysite
```

[节点与展品任务](../常见任务示例/节点与展品.md) · [故障恢复](../参考与排障/故障排查与恢复.md)

## node recover

只读核验节点创建、资料、访问或删除；--apply --yes仅收尾，不重发。

### 语法

```text
freelog-cli node recover [operationId] [--apply]
```

### 用途与行为

不带operationId仅列结果尚未确认的操作摘要；带ID默认只读核验创建、资料、访问和删除操作。收尾必须给operationId及--apply --yes，不重新提交。

### 参数

| 参数 | 类型与必填 | 默认值／省略行为 | 格式、效果与组合规则 |
|---|---|---|---|
| `operationId` | 字符串；可选 | 列出当前账号和环境的结果尚未确认的操作摘要 | 原错误返回结果中的操作ID，不是资源ID；一个值 |
| `--apply` | 布尔开关；是否必填见本节说明 | false；只读核验 | 收尾已核验操作，需要 --yes。 仅传一次。 |

### 输出与错误

无操作ID列结果尚未确认的操作；指定ID返回 operationId/confirmed/closed 等诊断，部分分支另含 state/node/outcome。outcome不是所有分支必有；closed表示记录收尾，不代替业务核验。

退出码说明见[公共约定](./index.md#退出码)。退出码为 0 时，仍需查看返回结果是否完成了你的目标；参数错误应先修正。提交结果尚未确认或操作仍在处理中时，先查询进度，不要重复提交。 恢复只核验和收尾，不是重试提交。

### 示例与关联入口

```sh
freelog-cli node recover "<操作ID>"
```

[节点与展品任务](../常见任务示例/节点与展品.md) · [故障恢复](../参考与排障/故障排查与恢复.md)

## node show

查询本人节点资料及真实当前主题ID。

### 语法

```text
freelog-cli node show <nodeId>
```

### 用途与行为

只读本人节点资料及当前主题ID。

### 参数

| 参数 | 类型与必填 | 默认值／省略行为 | 格式、效果与组合规则 |
|---|---|---|---|
| `nodeId` | 字符串；必填 | 无 | 精确目标ID；类型见用途；一个值 |

### 输出与错误

输出节点资料 JSON，包含 `nodeId`、`ownerUserId`、`status`、`accessMode` 及标题、域名、简介、图片、主题、暂停信息和筛选标签。`nodeThemeId` 为有效 ID 时表示当前激活的主题。空字符串表示没有激活主题，`null` 表示无法确定。

退出码说明见[公共约定](./index.md#退出码)。退出码为 0 时，仍需查看返回结果是否完成了你的目标；参数错误应先修正。提交结果尚未确认或操作仍在处理中时，先查询进度，不要重复提交。

### 示例与关联入口

```sh
freelog-cli node show "<节点ID>"
```

[节点与展品任务](../常见任务示例/节点与展品.md) · [故障恢复](../参考与排障/故障排查与恢复.md)

## node update

仅修改明确提供的节点资料；图片不裁剪。

### 语法

```text
freelog-cli node update <nodeId> [--title <text>] [--intro <text>] [--logo <path>] [--cover <path>] [--filter-tag <text>] [--clear-filter-tags]
```

### 用途与行为

至少提供一项明确修改，省略的字段保留原值。标题最多 100 字符，简介最多 1000 字符。图标和封面须为本地 JPG 或 PNG，最多 5 MiB，直接上传。`--filter-tag` 可重复，表示完整的新列表，最多 20 个互不重复的非空标签，每项最多 20 字符。清空时使用 `--clear-filter-tags`。

### 参数

| 参数 | 类型与必填 | 默认值／省略行为 | 格式、效果与组合规则 |
|---|---|---|---|
| `nodeId` | 字符串；必填 | 无 | 精确目标ID；类型见用途；一个值 |
| `--title <text>` | 字符串；是否必填见本节说明 | 保留对应字段原值；不补问 | 节点标题，非空且最多100字符。 仅传一次。 |
| `--intro <text>` | 字符串；是否必填见本节说明 | 保留对应字段原值；不补问 | 节点简介，最多1000字符，空串清空。 仅传一次。 |
| `--logo <path>` | 字符串；是否必填见本节说明 | 保留对应字段原值；不补问 | 本地JPG或PNG，最多5MiB。 仅传一次。 |
| `--cover <path>` | 字符串；是否必填见本节说明 | 保留对应字段原值；不补问 | 本地横幅JPG或PNG，最多5MiB。 仅传一次。 |
| `--filter-tag <text>` | 字符串；可重复 | 保留原标签 | 替换成给出的完整列表，最多 20 项，每项非空白且最多 20 字符。值原样保留，精确重复的项会被拒绝。与 `--clear-filter-tags` 互斥。 |
| `--clear-filter-tags` | 布尔开关；是否必填见本节说明 | 保留对应字段原值；不补问 | 明确清空展品筛选标签，与 --filter-tag 互斥。 仅传一次。 |

### 输出与错误

始终输出 {nodeId,changed,fields,node}；fields是本次字段，node是读回资料，changed=false表示无需修改。

退出码说明见[公共约定](./index.md#退出码)。退出码为 0 时，仍需查看返回结果是否完成了你的目标；参数错误应先修正。提交结果尚未确认或操作仍在处理中时，先查询进度，不要重复提交。

### 示例与关联入口

```sh
freelog-cli node update "<节点ID>" --title "我的内容站" --yes
```

[节点与展品任务](../常见任务示例/节点与展品.md) · [故障恢复](../参考与排障/故障排查与恢复.md)

## node access set

暂停或恢复节点访问。

### 语法

```text
freelog-cli node access set <nodeId> --mode <mode> [--message <text>]
```

### 用途与行为

mode必填public/private/paused；message只在明确给出时修改，空串清空。不删除节点。

### 参数

| 参数 | 类型与必填 | 默认值／省略行为 | 格式、效果与组合规则 |
|---|---|---|---|
| `nodeId` | 字符串；必填 | 无 | 精确目标ID；类型见用途；一个值 |
| `--mode <mode>` | 字符串；必填 | 无；必须提供 | 访问状态：public公开、private仅本人、paused暂停；可选：public / private / paused 仅传一次。 |
| `--message <text>` | 字符串；是否必填见本节说明 | 保留现有公告 | 明确修改暂停公告，最多100字符；空串清空，省略保留。 仅传一次。 |

### 输出与错误

始终输出 {nodeId,changed,node}；node是当前读回节点，按其中访问状态核对目标。

退出码说明见[公共约定](./index.md#退出码)。退出码为 0 时，仍需查看返回结果是否完成了你的目标；参数错误应先修正。提交结果尚未确认或操作仍在处理中时，先查询进度，不要重复提交。

### 示例与关联入口

```sh
freelog-cli node access set "<节点ID>" --mode paused --message "维护中" --yes
```

[节点与展品任务](../常见任务示例/节点与展品.md) · [故障恢复](../参考与排障/故障排查与恢复.md)

## node delete

不可恢复地删除已暂停且资金安全检查通过的本人节点；--yes不能代替专用确认。

### 语法

```text
freelog-cli node delete <nodeId> [--dry-run] [--confirm-delete <nodeName>]
```

### 用途与行为

节点须已暂停，且总余额、可用余额和冻结余额均为零，或平台明确无金融账户。dry-run只读预检，与confirm-delete互斥。实际删除需精确节点标识，非交互另需yes。不自动暂停、提现、解约，不承诺名额返还。

### 参数

| 参数 | 类型与必填 | 默认值／省略行为 | 格式、效果与组合规则 |
|---|---|---|---|
| `nodeId` | 字符串；必填 | 无 | 精确目标ID；类型见用途；一个值 |
| `--dry-run` | 布尔开关；是否必填见本节说明 | false；按实际删除路径校验 | 只读检查当前条件和影响，不暂停、不删除、不建记录。 仅传一次。 |
| `--confirm-delete <nodeName>` | 字符串；是否必填见本节说明 | 无；执行删除须精确确认，dry-run不需要 | 专用确认：完整节点标识，必须精确匹配；非交互还需 --yes；精确节点标识nodeName；与dry-run互斥，非交互同时yes。 仅传一次。 |

### 输出与错误

始终输出JSON。dry-run结果含dryRun/nodeId/canDelete/reasons/alreadyDeleted/preview；先读reasons，不代表执行删除。实际删除含nodeId/deleted/alreadyDeleted/deleteSent，deleted或alreadyDeleted须结合查询理解，不推断名额返还。

退出码说明见[公共约定](./index.md#退出码)。退出码为 0 时，仍需查看返回结果是否完成了你的目标；参数错误应先修正。提交结果尚未确认或操作仍在处理中时，先查询进度，不要重复提交。

### 示例与关联入口

```sh
freelog-cli node delete "<节点ID>" --dry-run
```

[节点与展品任务](../常见任务示例/节点与展品.md) · [故障恢复](../参考与排障/故障排查与恢复.md)

## node theme list

查询节点已有的主题展品。

### 语法

```text
freelog-cli node theme list [--node <id>] [--page <n>]
```

### 用途与行为

查看本人节点主题展品，page每页50；未给node时交互终端（TTY）可选择，JSON/非交互须node。

### 参数

| 参数 | 类型与必填 | 默认值／省略行为 | 格式、效果与组合规则 |
|---|---|---|---|
| `--node <id>` | 字符串；是否必填见本节说明 | 交互终端（TTY）选择本人节点；非交互须提供 | 本人节点ID；交互时可选择。 仅传一次。 |
| `--page <n>` | 字符串；是否必填见本节说明 | 1 | 从 1 开始的整数，每页 50 条。页码格式错误或超出可查询范围时会报错。重复指定时采用最后一个值；建议只传一次。 |

### 输出与错误

始终输出分页JSON，page/pageSize/total/hasPrevious/hasNext/data，另含nodeId/nodeThemeId；data每项current表示是否当前主题。

退出码说明见[公共约定](./index.md#退出码)。退出码为 0 时，仍需查看返回结果是否完成了你的目标；参数错误应先修正。提交结果尚未确认或操作仍在处理中时，先查询进度，不要重复提交。

### 示例与关联入口

```sh
freelog-cli node theme list --node "<节点ID>" --json
```

[节点与展品任务](../常见任务示例/节点与展品.md) · [故障恢复](../参考与排障/故障排查与恢复.md)

## node theme current

查询节点当前生效的主题。

### 语法

```text
freelog-cli node theme current [--node <id>]
```

### 用途与行为

查询指定本人节点当前激活主题；未给node时交互终端（TTY）可选择。

### 参数

| 参数 | 类型与必填 | 默认值／省略行为 | 格式、效果与组合规则 |
|---|---|---|---|
| `--node <id>` | 字符串；是否必填见本节说明 | 交互终端（TTY）选择本人节点；非交互须提供 | 本人节点ID；交互时可选择。 仅传一次。 |

### 输出与错误

始终输出 {nodeId,nodeThemeId,theme}，核对当前激活主题。

退出码说明见[公共约定](./index.md#退出码)。退出码为 0 时，仍需查看返回结果是否完成了你的目标；参数错误应先修正。提交结果尚未确认或操作仍在处理中时，先查询进度，不要重复提交。

### 示例与关联入口

```sh
freelog-cli node theme current --node "<节点ID>"
```

[节点与展品任务](../常见任务示例/节点与展品.md) · [故障恢复](../参考与排障/故障排查与恢复.md)

## node theme use

确认节点授权和消费策略后激活已有主题展品。

### 语法

```text
freelog-cli node theme use <exhibitId>
```

### 用途与行为

确认来源授权与消费策略后激活已有主题展品；也用于切换主题，不创建节点、不重新签约资源。

目标必须是本人节点已有主题展品，并满足来源授权和消费策略条件。激活后读 node theme current；不是创建或签入另一资源。

### 参数

| 参数 | 类型与必填 | 默认值／省略行为 | 格式、效果与组合规则 |
|---|---|---|---|
| `exhibitId` | 字符串；必填 | 无 | 精确目标ID；类型见用途；一个值 |

### 输出与错误

新切换返回结果为 exhibitId/nodeId/nodeThemeId/onlineStatus/reused:false/previousTheme；已经是当前主题时仅有 exhibitId/nodeId/onlineStatus:1/reused:true，不保证nodeThemeId或previousTheme总存在。

退出码说明见[公共约定](./index.md#退出码)。退出码为 0 时，仍需查看返回结果是否完成了你的目标；参数错误应先修正。提交结果尚未确认或操作仍在处理中时，先查询进度，不要重复提交。

### 示例与关联入口

```sh
freelog-cli node theme use "<主题展品ID>" --yes
```

[节点与展品任务](../常见任务示例/节点与展品.md) · [故障恢复](../参考与排障/故障排查与恢复.md)

## node list

分页查询本人节点。

### 语法

```text
freelog-cli node list [--page <n>]
```

### 用途与行为

只读当前账号节点，每页 50 条，从第 1 页开始。交互终端（TTY）可翻页；使用 JSON 或非交互调用时每次返回一页，可用 `--page` 指定页码。不接受 `--resource`。

### 参数

| 参数 | 类型与必填 | 默认值／省略行为 | 格式、效果与组合规则 |
|---|---|---|---|
| `--page <n>` | 字符串；是否必填见本节说明 | 1 | 从 1 开始的整数，每页 50 条。页码格式错误或超出可查询范围时会报错。重复指定时采用最后一个值；建议只传一次。 |

### 输出与错误

始终输出分页JSON：page/pageSize/total/hasPrevious/hasNext/data。data是当前账号节点；不能据空页断定创建失败。

退出码说明见[公共约定](./index.md#退出码)。退出码为 0 时，仍需查看返回结果是否完成了你的目标；参数错误应先修正。提交结果尚未确认或操作仍在处理中时，先查询进度，不要重复提交。

### 示例与关联入口

```sh
freelog-cli node list --json
```

[节点与展品任务](../常见任务示例/节点与展品.md) · [故障恢复](../参考与排障/故障排查与恢复.md)
