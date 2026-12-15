# 路由实验 · 按一次后退，谁会收到事件

[第 17 课](../microapp/17.md) · [实验台](README.md) · [本次浏览器记录](../evidence/routing.json) · [验证范围](../reference/validation.md)

先写下两个预测。A 切换到第 2 章再后退，B 留在第 9 章，它的事件数是 0 还是 1？如果浏览器后退到一条只给 B 保存状态的记录，处于 `native` 模式的 A 会跟着地址栏走吗？

## 1. 运行和复查

在仓库根目录使用 Node.js 22.18 或更高版本和本机 Chrome、Edge 或 Chromium。脚本自动启动仅监听本机的临时服务，创建独立浏览器配置，每个场景加载新文档。可用环境变量 `HANDBOOK_BROWSER` 指定浏览器可执行文件。

```powershell
# 跑 7 组断言，保留已入库的报告
node microfrontend-handbook/scripts/check-routing.mjs --check

# 需要生成本机报告时运行这一条，全部通过才写入 evidence/routing.json
node microfrontend-handbook/scripts/check-routing.mjs
```

想打断点时，运行 `node microfrontend-handbook/labs/serve.mjs`，用新标签打开终端打印的根地址，等实验台显示“已就绪”。在开发者工具控制台运行下面两行。

```js
const { runRouting } = await import('/routing.js')
console.table((await runRouting('search')).steps)
```

换到另一个新标签，再次打开**实验台根地址**，用以下两行跑原生模式。将第二个参数换为 `empty` 或 `own`，也可把第一个参数改为 `native-scope`。每组都从新页面开始，避免继承已挂载实例。

```js
const { runRouting } = await import('/routing.js')
console.log((await runRouting('native', 'other')).steps)
```

## 2. 两个 search 实例共享一条历史栈

[实验脚本](routing.js) 先用 `replaceState` 放入以下初始地址，初始 `history.state` 为 `null`。A、B 分别是 `reader-a` 和 `reader-b`。`theme` 只用来观察已有参数是否被保留，页面没有挂载真实主题。

```text
/v0.5?theme=%2Fhome&reader-a=%2Fchapter%2F1&reader-b=%2Fchapter%2F8
```

下表缩写了 [search.steps](../evidence/routing.json) 中的路径和状态。A2 指 A 的 `fullPath` 为 `/chapter/2` 且 `state` 为 `{ chapter: 2 }`。事件列只计算该步收到的 `popstate`。

| 动作 | A 的章节 | B 的章节 | 宿主 state 中的应用记录 | 宿主事件 | A / B 收到次数 |
| --- | ---: | ---: | --- | --- | --- |
| 根据地址挂载 | 1 | 8 | 无 | 无 | 0 / 0 |
| B 去第 9 章 | 1 | 9 | B9 | 引擎合成 | 0 / 0 |
| A 去第 2 章 | 2 | 9 | A2、B9 | 引擎合成 | 0 / 0 |
| 后退 | 1 | 9 | B9 | 浏览器 | 1 / 1 |
| 前进 | 2 | 9 | A2、B9 | 浏览器 | 1 / 1 |
| B 去第 10 章 | 2 | 10 | A2、B10 | 引擎合成 | 0 / 0 |
| 后退 | 2 | 9 | A2、B9 | 浏览器 | 1 / 1 |
| 前进 | 2 | 10 | A2、B10 | 浏览器 | 1 / 1 |

重点检查第一次后退的 `search.steps[3]`。

1. 地址中包含 `reader-a=%2Fchapter%2F1`，记录里只有 B。A 从 query 恢复路径，收到的 `event.state` 却是 `null`。两份数据的来源不同。
2. B 仍在第 9 章，也收到了一次事件。业务按路径变化重新取数时，要比较前后路径，单靠事件次数会重复加载。
3. 对照上一步。子应用 `pushState` 后宿主记录到 `trusted: false`、`onlyForBrowser: true`。这是引擎主动派发给宿主的事件。后退时宿主收到浏览器发出的 `trusted: true` 事件，引擎随后给 A、B 各合成一次事件。

## 3. 地址栏已变，为什么 A 仍在原页

每组只挂载 A。在挂载前先用 `replaceState` 写入目标地址 `/from-browser?step=1`，再用 `pushState` 进入 `/current`。挂载后执行真实的 `history.back()`。三组只改变前一条记录的 state。B 仅作为历史记录里的名字存在。

本次 `native` 和 `native-scope` 在这三组输入下结果一致。查看报告的 `native[]`，按 `mode` 和 `fixture` 定位。

| fixture | 后退目标的 history.state | 最终宿主地址 | A 的路径 | A 的事件 |
| --- | --- | --- | --- | --- |
| `empty` | `null` | `/from-browser?step=1` | `/from-browser?step=1` | 1 次，state 为 `null` |
| `other` | 只有 B 的记录 | `/from-browser?step=1` | `/current` | 0 次 |
| `own` | A 的 `fullPath` 为 `/from-state` | `/from-state` | `/from-state` | 1 次，state 为 `{ page: 7 }` |

按以下顺序复核 `steps[1]`。

1. 看 `hostEvents[0].path`。三种输入都先到 `/from-browser?step=1`。在 [addHistoryListener](../../packages/micro-app2/src/sandbox/router/event.ts) 对照活动实例、`onlyForBrowser` 和历史记录检查。`other` 在这里被跳过，A 没执行后面的路径选择。
2. 看 `paths` 和 `enginePaths`。前者来自[子应用](child.js)实际展示的路径，后者来自[宿主](host.js)读取的 `microApp.router.current`。两份值应一致。允许恢复时，[getMicroPathFromURL](../../packages/micro-app2/src/sandbox/router/core.ts) 优先取 A 的 `fullPath`，缺失时才取浏览器路径。
3. 比较 `hostEvents[0].path` 和 `url`。只有 `own` 最终地址不同。继续跟进 [updateMicroLocation](../../packages/micro-app2/src/sandbox/router/location.ts)，观察引擎如何用 `replaceState` 把宿主地址改成 A 的记录。

## 4. 证据边界

[检查脚本](../scripts/check-routing.mjs) 运行的是本地同源、`with` 沙箱、经典脚本。服务直接提供 `packages/micro-app2/lib/index.esm.js`，报告的 `engine.engineSha256` 标记实际传输的字节。源码链接用于定位判断，实验不执行重建。

脚本等待真实后退或前进事件，并在默认路由延迟下跨过定时器任务后采样。若修改了 `router-event-delay`，需同步调整采样条件。实验服务器只响应白名单路径，`/v0.5` 等地址用同文档历史构造，直接刷新可能返回 404。真实节点部署回退、主题路由配置、跨域和其他浏览器仍需独立验证。
