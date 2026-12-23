# 03 双浏览器实测与复核方法

[对照目录](README.md) · [加载与退出](01-loading-and-lifecycle.md) · [隔离机制](02-isolation.md)

**共 14 个场景，每个浏览器各跑一次，得到 28 份记录。** 自动核对共 494 项，包含预期出现的异常行为。通过表示结果与表中观测相符。两个浏览器均属 Chromium 家族。

## 1. 实验边界

| 项目 | 条件 |
| --- | --- |
| 引擎一 | 本地 `packages/micro-app2/lib/index.esm.js`，构建核对见[第 47 轮](../microapp/01-sandbox.validation.md) |
| 引擎二 | [qiankun v3.1.0 固定提交](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/package.json)，直接从 TypeScript 入口打包。四个 workspace 包指向各自的 src/index.ts |
| 实验构建 | Node 22.18，esbuild 0.21.5，浏览器 ESM，ES2022，生产常量，禁用开发与性能标志，注入版本 3.1.0 |
| 第三方库 | lodash 4.18.1、compare-versions 6.1.1、es-module-lexer 2.3.1，与提供仓库锁文件的完整性摘要核对 |
| 浏览器 | Chrome 159.0.8154.110，Edge 139.0.3405.102，headless，1440 × 1080，独立临时配置 |
| 网络 | 回环地址、同源合成页面，每个场景新文档。HTML、CSS、JS 均返回 no-store，HTML 每请求一次版本加一 |

构建文件 SHA-256 用于识别本次运行字节。不同路径下重新打包可能因源码路径注释改变摘要。

```text
MicroApp  e2fbbef4c38ac26a4839f9fea0f0a03832dda81e7f6b73282e851282e72f1a36
qiankun   4afc60644f4b759349f877810dfefa4b0d672ca163103515bc5325b63ca51f72
```

实验没有运行 qiankun 官方全套测试，未使用正式发布包，没有访问线上展品或登录服务。合成阅读器尽量共用同一段业务函数。经典入口由同一 IIFE 包装，模块入口静态导入一个 dep.js。MicroApp 通过 window.mount 和 window.unmount 暴露钩子，qiankun 经典入口写 window.alpha，ESM 只用命名导出。跨窗口实验用宿主提供的记录器回传结果，该引用只用于测量。

## 2. 前八个场景怎么重复

1. 宿主在容器外放一个 `#outside`。它和子节点 `#point` 共享两个 class。宿主对象 `shared49.n` 初值 0。脚本写 `window.mark49`，找到 shared49 时递增 n。
2. 首次 mount 时，记录 Array 身份、普通查询、body 和 head。业务注入动态样式，注册 6 个监听与 2 个周期任务。约 125 毫秒后拍第一张快照。qiankun 另调用 update。
3. 做一次普通 unmount，立即派发事件，放行一个预先登记的 Promise，约 140 毫秒后再读计数。
4. 同名同址复挂，传入新输入。只在每次入口求值后的第一次 mount 登记副作用，避免重挂时重复注册干扰判断。
5. 在活动状态下，MicroApp 用 `destroy: true`，qiankun 用句柄 unload。约 105 毫秒后再读。重新打开，分开统计第一代和第二代的事件与计时器。

**样式读数**均为首次挂载。外部节点的两个数对应子应用静态 padding-top 和动态 padding-right，单位 px。所有组中子节点自身均为 1 和 13，且宿主添加的 border-left 均为 7px。挂载时宿主都没读到新属性 mark49。

| 场景 | 与宿主 Array 相同 | 宿主 n | 子应用能查到 #outside | 对外样式 | 普通卸载后仍响应的编号 | 两项计时器是否增长 |
| --- | --- | ---: | --- | --- | --- | --- |
| with-classic | 是 | 1 | 否 | 0 / 0 | 无 | 两项增长 |
| iframe-classic | 否 | 0 | 否 | 0 / 0 | 无 | 两项增长 |
| iframe-esm | 否 | 0 | 否 | 0 / 0 | 无 | 两项增长 |
| q-classic | 是 | 1 | 是 | 1 / 13 | 2、4 | 都停 |
| css-classic | 是 | 1 | 是 | 0 / 0 | 2、4 | 都停 |
| q-esm | 是 | 1 | 是 | 1 / 13 | 2、4、6 | 裸调用仍增长 |
| css-esm | 是 | 1 | 是 | 0 / 0 | 2、4、6 | 裸调用仍增长 |
| q-clean | 是 | 1 | 是 | 1 / 13 | 无 | 都停 |

`css-` 表示仅开启 qiankun 的 styleIsolation。`q-clean` 相对 q-esm 只增加子应用卸载时的显式清理。MicroApp 此处是有钩子的 UMD 识别路径。with 下没有把原生 ESM 硬塞进经典包装，故表中没有 with-esm。

## 3. 监听和计时器如何排除误判

```js
// 示意代码。业务 mount 内使用三种登记方式
for (let i = 1; i <= 4; i++) {
  window.addEventListener('sample49', () => note(i))
}
window.addEventListener('one49', () => note(5))
addEventListener('bare49', () => note(6))
window.setInterval(() => tick('window'), 20)
setInterval(() => tick('bare'), 20)
```

- 首次挂载按 sample49、one49、bare49 各派发一次，所有组都出现 1 至 6。编号 5 在退出后消失，排除代理对所有监听都无效。2、4 与[遍历删除跳项](../qiankun-v3/07-source/11-effects-and-review.md)一致。6 只在未显式清理的 qiankun ESM 组残留，对应[模块绑定与资源登记时机](../qiankun-v3/06-qiankun/08-effects-and-limits.md)。
- q-esm 两个浏览器的第一代裸计时器，在普通卸载、等待后、完整释放后及再开后的计数依次为 7、14、27、34。同期 window 计数均为 7。q-clean 的两项都保持 7。绝对次数与调度有关，应断言是否继续增长。
- 第一代监听在 q-esm 完整释放后仍可收到 2、4、6。再次打开时要看回调携带的代号，不能把旧代收到的 6 计入新代。MicroApp 三个样本的监听在普通卸载时不再响应，复挂后重新出现，活动实例完整销毁后旧计时停止。
- 所有基线样本中，先登记再于卸载后放行的 then 都执行了。它只向宿主记录器写一条标记。这个结果证明闭包仍可被调用，未测试它一定能继续修改原 DOM。

## 4. 剩余六个场景各证明什么

| 场景 | 操作 | 观察 |
| --- | --- | --- |
| q-stream | 暂扣 HTML 尾部，beforeLoad 等入口求值，默认超时配置 | beforeLoad 开始 → 入口求值 → beforeLoad 结束 → bootstrap → mount，此时查不到尾部。放行后才出现 |
| q-timeout | 同样入口，加载预算改 4500ms，求值后再等约 100ms 才放尾部 | 等待时 mount 次数为 0，放行后 mount 可见尾部。没有触发超时错误 |
| q-queue | 同元素申请 A 和 B，A 退出后 B 挂载，另在 aside 同名开 C | 等待时 B 为 MOUNTING。三次 mount 的求值代号依次为 1、1、2。终止 B 后 C 仍在 |
| q-route | 依次进入 /watch/1、/watch/2?x=22、/home、/watch/3、/home | 求值和 bootstrap 各一次，mount 和 unmount 各两次 |
| q-twins | 两个相邻元素，同名 alpha，开启样式隔离，第一份写 10px，第二份写 20px | 两份都为 20px，释放第二份后第一份恢复 10px |
| q-siblings | 仅将第二份改为 beta | 两份分别为 10px、20px，释放第二份后第一份仍为 10px |

两组并行 ESM 场景都只有一次入口模块请求，但有两次求值。分别观察网络、运行实例和 CSS 匹配才看得出差别。流式两组的放行策略也不同，用来检验两个可控时序。正值预算额外等待的因果依据见 [loadApp 的分支](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/packages/qiankun/src/core/loadApp.ts#L360)。

## 5. 复核与局限

独立实验包名为 `microapp-qiankun-lab.zip`。解压后用浏览器直接打开 `comparison.html` 切换场景和浏览器。执行 `node check.mjs` 可离线核对原始记录。重新构建和采集的命令见包内 README。实验包单独交付，手册正文保留不依赖附件的输入和结果。

实验附件中的 `build.cjs` 从本地提交构建，`run.mjs` 在回环服务器和独立浏览器执行，`host.mjs` 控制顺序，`child.js` 提供共同业务体，`check.mjs` 检查两份 JSON。trace 每行先给求值代号，再给动作。snaps 区分 mounted、unmounted、after、warm、end、cold。network 为服务端实际收到的路径。先看具体场景的 trace，再查快照和请求数，避免只看最终值。

这些实验回答功能和时序问题。WebKit、Firefox、真实 Vite 生产分块、严格 CSP、嵌套样式边界、真实账号隔离、强制 GC 后内存与吞吐量均未在本轮验证。上游的[模块测试](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/e2e/tests/esm-sandbox.spec.ts)、[实例缓存](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/e2e/tests/instance-cache.spec.ts)、[终止流程](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/e2e/tests/unload.spec.ts)和[样式隔离](https://github.com/umijs/qiankun/blob/0a4121cda4af4608729dadc83c2c4a879cd4513e/e2e/tests/style-isolation.spec.ts)可作为下一组对照依据。

[返回对照总表](README.md) · [MicroApp 原有实验](../microapp/04-browser-lab.md) · [qiankun 源码](../qiankun-v3/README.md)
