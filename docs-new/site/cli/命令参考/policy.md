# policy — 作者授权策略

::: info CLI 同步文档
本页自动同步自 CLI 仓库使用手册。先核对已安装版本与本页适用范围；Node.js 22.14+ 是 CLI 自身要求，不是运行时对子应用的要求。来源、发布状态及已知限制见[版本说明](/about)。
:::


[返回命令索引](./index.md) · [版本与能力限制](../版本记录.md)

本页说明命令的作用、参数和使用示例。环境、工作目录、交互问答和 JSON 输出规则见[公共约定](./index.md)。下表只列本命令的专用参数。当前版本的默认环境和能力范围见[版本记录](../版本记录.md)。

- [policy list](#policy-list)
- [policy template list](#policy-template-list)
- [policy template info](#policy-template-info)
- [policy template apply](#policy-template-apply)
- [policy set](#policy-set)

## policy list

查看当前资源的全部授权策略及资源类型层级。

### 语法

```text
freelog-cli policy list
```

### 用途与行为

列出该资源全部授权策略；不分页。类型路径是资源背景信息，不是策略层级。

### 参数

无位置参数或专用选项；适用的公共参数见[公共约定](./index.md#公共参数)。

### 输出与错误

成功时输出文本，包括资源类型路径、策略数量及已有策略。无策略时显示“共 0 条授权策略”。传入 `--json` 也不会改变成功输出。`policy template list --json` 查询的是可用模板。

退出码说明见[公共约定](./index.md#退出码)。退出码为 0 时，仍需查看返回结果是否完成了你的目标；参数错误应先修正。提交结果尚未确认或操作仍在处理中时，先查询进度，不要重复提交。

### 示例与关联入口

```sh
freelog-cli policy list --resource "id:<资源ID>"
```

[授权策略任务](../常见任务示例/授权策略.md) · [故障恢复](../参考与排障/故障排查与恢复.md)

## policy template list

浏览并选择授权策略模板；交互终端（TTY）每页 20 条。

### 语法

```text
freelog-cli policy template list
```

### 用途与行为

交互终端（TTY）每页 20 条，可翻页、选模板和编辑参数。确认前并列展示已填写的模板说明及平台编译译文，默认选择否。两处含义不一致时选择否并重新核对。非交互环境（非 TTY）显示首页。JSON 只读输出全部 `normal` 模板、参数及指纹。

### 参数

无位置参数或专用选项；适用的公共参数见[公共约定](./index.md#公共参数)。

### 输出与错误

--json 返回 schemaVersion/subject/templates；模板含 ID、全文、fingerprint，以及修改数值所需的参数编号（`slot`）、类型、默认值和限制。空列表不表示查询失败。

退出码说明见[公共约定](./index.md#退出码)。退出码为 0 时，仍需查看返回结果是否完成了你的目标；参数错误应先修正。提交结果尚未确认或操作仍在处理中时，先查询进度，不要重复提交。

### 示例与关联入口

```sh
freelog-cli policy template list --resource "id:<资源ID>" --json
```

[授权策略任务](../常见任务示例/授权策略.md) · [故障恢复](../参考与排障/故障排查与恢复.md)

## policy template info

查看一个授权策略模板的完整参数说明。

### 语法

```text
freelog-cli policy template info <templateId>
```

### 用途与行为

只读一条模板的全文、参数编号、默认值、选项、指纹及非交互命令骨架。

### 参数

| 参数 | 类型与必填 | 默认值／省略行为 | 格式、效果与组合规则 |
|---|---|---|---|
| `templateId` | 字符串；必填 | 无 | 模板编号；一个值 |

### 输出与错误

--json 返回 schemaVersion/subject/templates；模板含 ID、全文、fingerprint，以及修改数值所需的参数编号（`slot`）、类型、默认值和限制。空列表不表示查询失败。

退出码说明见[公共约定](./index.md#退出码)。退出码为 0 时，仍需查看返回结果是否完成了你的目标；参数错误应先修正。提交结果尚未确认或操作仍在处理中时，先查询进度，不要重复提交。

### 示例与关联入口

```sh
freelog-cli policy template info "<模板ID>" --resource "id:<资源ID>" --json
```

[授权策略任务](../常见任务示例/授权策略.md) · [故障恢复](../参考与排障/故障排查与恢复.md)

## policy template apply

按精确模板 ID 添加授权策略；脚本/AI 请显式传入全部参数。

### 语法

```text
freelog-cli policy template apply <templateId> [--name <name>] [--template-fingerprint <fingerprint>] [--param <slot=value>]
```

### 用途与行为

在交互终端省略指纹和参数，可通过问答编辑。使用 `--json`、在非交互环境运行，或显式提供模板指纹或参数时，走直接提交路径。直接提交须提供策略名称、模板指纹、所需参数和 `--yes`。收费模板请先在网页配置结算方式。

非交互须提供 name、template-fingerprint、每一项的修改数值及 yes；无参数模板不传 param。每个项目只填写一次，使用默认值也必须明确填写。该路径直接编译、翻译并创建，没有 dry-run；需要人工核对译文时用交互终端（TTY）流程。收费策略先完成结算设置。

### 参数

| 参数 | 类型与必填 | 默认值／省略行为 | 格式、效果与组合规则 |
|---|---|---|---|
| `templateId` | 字符串；必填 | 无 | 模板编号；一个值 |
| `--name <name>` | 字符串；是否必填见本节说明 | 无；交互终端（TTY）按提示填写，非交互必须提供 | 策略名；标识或策略/对象名称，不能用显示标题代替稳定ID；具体默认与约束见行为。 仅传一次。 |
| `--template-fingerprint <fingerprint>` | 字符串；是否必填见本节说明 | 交互终端（TTY）读取当前模板；非交互必须提供 | template list --json 返回的模板指纹；template list/info JSON返回的当前模板fingerprint；变化后重新确认，不自行编造。 仅传一次。 |
| `--param <slot=value>` | 字符串；是否必填见本节说明 | [] | 格式为“参数编号=修改数值”；编号来自模板的 slot 字段。按模板要求填写数字（number）、选项值（select）或日期时间（datetime，格式 YYYY-MM-DD HH:mm）。可为不同编号重复传入此选项，每个编号只能出现一次；脚本必须填写全部项目，采用默认值时也要填写。 |

### 输出与错误

--json 返回 {schemaVersion:1,templateId,policyName,status:"enabled"}，不包含策略ID，创建后用policy list核对。结果未知退出6。

退出码说明见[公共约定](./index.md#退出码)。退出码为 0 时，仍需查看返回结果是否完成了你的目标；参数错误应先修正。提交结果尚未确认或操作仍在处理中时，先查询进度，不要重复提交。

### 示例与关联入口

```sh
freelog-cli policy template apply "<模板ID>" --resource "id:<资源ID>"
```

[授权策略任务](../常见任务示例/授权策略.md) · [故障恢复](../参考与排障/故障排查与恢复.md)

## policy set

启用或停用策略。

### 语法

```text
freelog-cli policy set --id <policyId> [--on] [--off]
```

### 用途与行为

id必填；on/off二选一。只切换策略启用状态，已上架资源不能关闭到零条启用策略。

### 参数

| 参数 | 类型与必填 | 默认值／省略行为 | 格式、效果与组合规则 |
|---|---|---|---|
| `--id <policyId>` | 字符串；必填 | 无；必须提供 | 策略编号。 仅传一次。 |
| `--on` | 布尔开关；是否必填见本节说明 | false；须和off二选一 | 启用。 仅传一次。 |
| `--off` | 布尔开关；是否必填见本节说明 | false；须和on二选一 | 停用。 仅传一次。 |

### 输出与错误

成功时显示文字，或不单独输出结果；即使传入 --json，也不会自动变成 JSON。错误格式见公共约定。需要确认修改是否生效时，使用对应的查询命令。

退出码说明见[公共约定](./index.md#退出码)。退出码为 0 时，仍需查看返回结果是否完成了你的目标；参数错误应先修正。提交结果尚未确认或操作仍在处理中时，先查询进度，不要重复提交。

### 示例与关联入口

```sh
freelog-cli policy set --id "<策略ID>" --off --resource "id:<资源ID>"
```

[授权策略任务](../常见任务示例/授权策略.md) · [故障恢复](../参考与排障/故障排查与恢复.md)
