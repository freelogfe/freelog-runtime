# 一次拖动里的 585 次同步请求，哪些可以消掉

[专题入口](README.md) · [上一轮的布局事务](02-layout-transactions.md) · [逐项实测和取舍](03-sync-waits.validation.md)

如果你只能改桥，先从哪一处开始？**先合并恢复样式后的可见性检查。** 再根据宿主能否接受额外的临时节点，决定要不要跨过插入操作。滑轨坐标要另做一条路径。把提示层所有读数放进鼠标事件，会让组件读到错误时点的布局。

下文从一份实际记录推导协议。实验沿用上一轮的 Vue + Element Plus、React + Ant Design 和同一批 Vite 产物，组件照常读同步 DOM。所有新增逻辑在实验桥内。点开[实验对照](03-sync-waits.validation.md)可以看到哪些优化确实缩短了等待，哪些把开销搬到了输入队列。

## 1. 从一条记录开始数

打开第九轮实验包的 `reports/run153.json`，筛选 `app=react、mode=txn、round=0`。这是[上轮](02-layout-transactions.validation.md)的存档。它恰好也是三轮请求数 585、569、590 的中位数。按每个批次中**引发同步等待的第一个读操作**分组。

| 批次首项 | 次数 | 此刻组件要什么 | 可做的事 |
| --- | ---: | --- | --- |
| `ant-tooltip.width` | 147 | 插入前提示层的计算尺寸，同行还要高度与定位方式 | 作为一次定位的起点，先保留 |
| `ant-tooltip.offsetLeft` | 147 | 空白占位已插入后的第一次偏移，后面还有交错读写 | 有条件地合并到起点 |
| `ant-slider-handle.parent` | 147 | 占位已移除后，手柄的 `offsetParent` | 验证恢复后复用同一轮答案 |
| `ant-slider.rect` | 144 | 拖动处理器计算百分比所需的滑轨矩形 | 按输入附带，失效时重读 |

四项之和恰好为 **147 × 3 + 144 = 585**。前面三项占 75.4%。原始记录保存了累计等待 1,087.9 ms，没有每类的独立时间，不能按占比分摊毫秒数。第九轮补了逐类计时。同步批次、JS 属性读取、浏览器布局次数、向业务后端发出的 HTTP 请求，四个数要分开看。这里统计 Worker 等待专用中继回复的批次。

在实验包根目录执行下面的命令，可以独立复算，不依赖报告页面。

```js
// node --input-type=module
import { read } from './data.mjs'
const r = read('run153').find(x => x.app === 'react' && x.mode === 'txn' && x.round === 0)
const start = r.from[1], stop = r.to[1]
console.table(Object.entries(stop.sources)
  .map(([name, n]) => ({ name, count: n - (start.sources[name] ?? 0) }))
  .filter(x => x.count))
console.log(stop.sync - start.sync, (stop.wait - start.wait).toFixed(1))
```

## 2. 沿两条调用链走到浏览器

### 滑轨由输入触发

1. 鼠标移动进入 `rc-slider@11.1.5/es/hooks/useDrag.js` 第 137–164 行。组件读取滑轨的 `getBoundingClientRect()`，用位移和当前长度求比例。测量错误会改变组件值，随后也可能影响提交。
2. React 提交状态后，标题和手柄位置可能变化。`antd@5.20.6/es/slider/SliderTooltip.js` 第 20–34 行会安排对齐。打开、尺寸变化也能要求定位，`@rc-component/trigger@2.2.2/es/hooks/useAlign.js` 第 504–514 行会合并待处理的请求。因此，不能假定每次移动只对应一次定位。

### 提示层由布局变化触发

按 `useAlign.js` 第 113–227 行从上往下读。下面的 A、B、C 对应三个已经分组过的同步边界。中间的操作仍按原顺序执行。

```text
A  读计算宽高、定位方式 ── 原始树
   追加空 div
B  读 offsetLeft       ── 多了一个兄弟
   写 div.left → 读 top → 写 top 和 position → 依次处理高宽
   左上定位 → 测手柄和提示层 → 右下定位 → 再测提示层
   恢复原样式，移除 div
C  读手柄 offsetParent ── 已恢复的树
   组件决定可见性、方向和最终坐标
```

`parent` 这个短标签容易误导。`rc-util@5.43.0/es/Dom/isVisible.js` 第 5–24 行会检查目标的 `offsetParent`，某些分支还会继续读矩形。它和 DOM 的 `parentNode` 意义不同。定位祖先可能越过直接父元素，隐藏祖先也可能让结果变成 `null`。只回传“有父级”这一位会丢掉身份和空值语义。[MDN 对 offsetParent 的说明](https://developer.mozilla.org/en-US/docs/Web/API/HTMLElement/offsetParent)

## 3. 第一刀，保留两个时点，消掉 C 的往返

先在普通路径观察一轮。学习表只保存节点身份、上次读写顺序、占位插入索引和恢复的属性名。宽度、位置、父级等答案都要在**本轮**重新测量。

1. **在 A 取样。** 主线程读取宽高时，顺带查询上轮目标的 `offsetParent`，只接受可映射的节点 ID 或真实的 `null`。此时没有额外插入节点。
2. **在 B 执行上轮事务。** 使用组件真正插入的占位。逐条核对目标、字段、写入值和顺序。恢复阶段只允许源元素的指定样式逐项回到原值，随后从预期父节点和索引移除占位。
3. **在 C 消费一次。** 原事务必须恰好完成一次，目标和恢复顺序匹配，源元素的内联样式与 A 的记录一致。任何额外写入、换目标、跨微任务、未知父级或协议不匹配，都保留真实读取。记录 `avoidedParent` 的时机是实际返回答案时。

这里有一个假设，短窗口里外部布局条件稳定。即使 Worker 写入完全可追踪，宿主注入样式、字体加载和浏览器动画也不受 Worker 的序号控制。要在任意宿主保证语义时，应关闭依赖这个假设的路径。实验中把这组叫作 `tail`。

## 4. 第二刀，在 A 内真实执行 B

如果直接把 A 时的 `offsetLeft` 放入返回值，会发生什么？给容器加一条兄弟选择器就能推翻它。

```css
#outer9 > .src9 { position: absolute; left: 18px; }
#outer9:has(> .src9 + div) > .src9 { left: 71px !important; }
#outer9:has(> .src9 + div) > #inner9 { position: relative; }
```

占位前是 18，插入后必须返回 71。另一支的手柄在占位期间会改用内层定位祖先。用 B 阶段的父级回答 C 也会出错。

`span` 将四步放在一次主线程回复里。

| 主线程步骤 | Worker 取用条件 |
| --- | --- |
| 取得 A 的计算值 | 普通分组读取，不能等插入后再取 |
| 仅在已学习且结构匹配的容器尾部追加一个真实空 div | 组件随后也只插入无属性、无子节点、无监听的 HTML div，父级、顺序和索引相符 |
| 在真实树上顺序试算 B，记录几何值与预计写入 | 把临时身份绑定到组件本次创建的 ID，每一步都和实际调用核对 |
| 在 `finally` 中恢复原样式并移除临时节点，再读目标的定位祖先 | 只有恢复序列和目标验证成功才能回答 C |

这样保留了三种布局状态，只用一次往返。猜错时，之前已验证的前缀仍可能有效，后续从第一个分歧处进入正常路径。主线程也会付出额外布局成本。**完整撤销不等于没有观察者看见。** 仅仅读宽度、没有真正插入节点时，试算也可能发生。宿主对结构变化敏感时要禁用这个模式。[MutationObserver 的待处理变更记录](https://developer.mozilla.org/en-US/docs/Web/API/MutationObserver/takeRecords)

## 5. 第三刀，让滑轨坐标随当前输入一起到达

滑轨和手柄会同时移动吗？即使滑轨看起来静止，滚动、变换和容器尺寸也会影响返回的视口矩形。直接复用上一次移动的读数，缺少可靠的失效边界。[视口坐标与滚动](https://developer.mozilla.org/en-US/docs/Web/API/Element/getBoundingClientRect)

```text
主线程收到移动 → 对上次学到的目标取新矩形，附节点 ID、手势、写入序号、取样时间
                     ↓
Worker 准备派发 → 若已过期，可在派发前异步补取，保持后续输入顺序
                     ↓
组件同步读矩形 → 先冲刷待发送的 DOM 变更 → 再核对节点、序号和年龄
                     ├─ 匹配 → 直接返回本次矩形
                     └─ 失配 → 原同步测量
```

- **只服务本次派发。** 首次真实读用来学习目标。后续仅尝试处理移动中的第一个候选读数，离开事件清掉数据。主线程有待提交样式或滚动时不提供快照。跨上下文用 `performance.timeOrigin + performance.now()` 比较，实验把年龄上限设为 5 ms，遇到负值也拒绝。[时间基准换算](https://developer.mozilla.org/en-US/docs/Web/API/Performance/timeOrigin)
- **为什么补取后还会失败。** 宿主测量时序号是 41，回包到达前 Worker 刚提交了第 42 批写入。即使相隔只有 0.3 ms，也要拒绝。即便派发开始时相等，组件也可能在事件中先写宽度再读，因此还要在 getter 内检查。
- **等待去了哪里。** 补取用普通消息，Worker 还能处理其他任务，后续输入和松手需要排队。每次尝试设置 8 ms 定时器，队列超过 16 时不补取。定时器可能晚执行。另做一次有限重试，仅当第一份回复与写入竞争、到达不足 6 ms 且队列不超过 4 时再取一次，过期票据丢弃。所有参数都是实验选择。
- **仍然不能保证全局一致。** 序号只覆盖桥发出的 DOM 记录、方法、滚动、提交和导航。事件前后发生的外部变化可能未被计入。年龄阈值也无法证明矩形仍然正确。

## 6. 为什么 Vue 命中的是另一半

`element-plus@2.14.0/es/components/slider/src/composables/use-slider-button.mjs` 第 176–192 行会调用 `resetSize()`。跟到同目录 `use-slide.mjs` 第 40–41 行，找到滑轨矩形。这个读数也有机会随输入送达，桥无需知道组件名称。

再读 `use-slider-button.mjs` 第 229–233 行。位置更新后，组件在 `nextTick` 路径触发 `updatePopper()`。跟到 `es/components/tooltip/src/tooltip.vue_vue_type_script_setup_true_lang.mjs` 和 `@sxzz/popperjs-es@2.11.8/dist/index.mjs` 的 `forceUpdate`，此时参照物和浮层可能已改变。统计中的 `el-popper.position` 是这批查询的首项。单独缓存字符串 `absolute` 并不能代替整批几何读取。[计算样式对象的实时性](https://developer.mozilla.org/en-US/docs/Web/API/Window/getComputedStyle)

## 7. 对照实验包读代码

| 要验证的问题 | 入口 |
| --- | --- |
| 怎么学习和核对插入、移除及恢复 | `bridge/envelope.js` 的 `begin / write / before`，接着看 `bridge/transactions.js` |
| 怎么在三种树状态下测量 | `bridge/host.js` 的 `preview / attempt`，重点看两个 `finally` |
| 为什么输入快照可能失效 | `bridge/host.js` 的 `boxForMove` 和 `bridge/worker.js` 的 `eventRect / preflight / refreshed` |
| 怎么核对每一项耗时 | `motion.mjs` 的 `snapshot`，`metrics.mjs` 的 `measure` 和 `reports` 的原始记录 |
| 怎样主动推翻错误假设 | `guard.js` 的 `prove9` 和 `proof.mjs` 的宿主观察器、故障注入、真实鼠标驱动 |

先看[分组对照和失效证据](03-sync-waits.validation.md)，再决定哪些策略值得留在桥里。同步读的第一个真实依赖、可观察的临时操作、输入队列开销是三项独立的设计约束。
