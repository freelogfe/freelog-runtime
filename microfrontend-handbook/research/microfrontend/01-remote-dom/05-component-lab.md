# 复现实验 · 两个框架，一套宿主，一个真实浏览器

[专题首页](README.md) · [如何解释结果](04-performance.md) · [源码路径](02-remote-dom-protocol.md)

本页是研究用的可执行讲义。上游两个示例组件来自固定提交。本页提供自己的宿主、环境入口和计时逻辑。使用本地已有工具链，构建留在内存，只向本机随机端口提供实验页面。没有 npm install，也不依赖 Freelog 的账号、API 或运行时。

## 1. 准备输入

在仓库根目录使用 PowerShell 7、Node 22、Git 和 tar。需要仓库中已安装的 `packages/pc-ui`、`docs-new` 依赖。版本见[测量说明](04-performance.md)。环境变量 `HANDBOOK_BROWSER` 可以指定已有 Chromium 可执行文件的绝对路径，脚本默认寻找本机 Playwright 的 1243 版 Headless Shell。

下面只在新建的系统临时目录准备外部源码和三份依赖的归档。校验通过后才解包。需要访问 GitHub 和 npm 公共注册表。复跑时可复用同一个 `STUDY_DIR`。临时源码与每轮独立的浏览器配置位于这个目录内。

<details>
<summary>PowerShell · 固定提交和归档校验</summary>

```powershell
$ErrorActionPreference = 'Stop'
$env:STUDY_DIR = Join-Path ([IO.Path]::GetTempPath()) ("freelog-remote-dom-study-" + [guid]::NewGuid().ToString('N'))
$rev = '8d6504993e60433e1366624852cd5b62d20d8bfd'
git init --quiet $env:STUDY_DIR
if ($LASTEXITCODE) { throw 'init failed' }
git -C $env:STUDY_DIR fetch --depth 1 https://github.com/Shopify/remote-dom.git $rev
if ($LASTEXITCODE) { throw 'fetch failed' }
git -C $env:STUDY_DIR checkout --quiet --detach FETCH_HEAD
if ((git -C $env:STUDY_DIR rev-parse HEAD) -ne $rev) { throw 'unexpected revision' }
$lock = Get-Content -Raw -Encoding UTF8 (Join-Path $env:STUDY_DIR 'pnpm-lock.yaml')
$base = New-Item -ItemType Directory -Path (Join-Path $env:STUDY_DIR 'probe-packages')
foreach ($pair in @('@quilted/threads@3.0.0','@quilted/events@2.1.1','@preact/signals-core@1.8.0')) {
  $expected = [regex]::Match($lock, [regex]::Escape("'$pair':") + '\s+resolution: \{integrity: sha512-([^}]+)').Groups[1].Value
  $name = $pair.Split('@')[1]
  $version = $pair.Split('@')[2]
  $short = $name.Split('/')[1]
  $archive = Join-Path $base.FullName "$short.tgz"
  Invoke-WebRequest "https://registry.npmjs.org/@$name/-/$short-$version.tgz" -OutFile $archive
  $digest = [Convert]::ToBase64String([System.Security.Cryptography.SHA512]::HashData([IO.File]::ReadAllBytes($archive)))
  if ($digest -cne $expected) { throw "hash mismatch $short" }
  $dest = New-Item -ItemType Directory -Path (Join-Path $base.FullName $short)
  tar -xzf $archive -C $dest.FullName
  if ($LASTEXITCODE) { throw 'unpack failed' }
}
Write-Output $env:STUDY_DIR
```

</details>

## 2. 运行与观察

先看下方三个代码块，再在同一 PowerShell 会话中运行下面的命令。它从本页读取 Node 实验代码，后者按语言标签取得本页的 TS 和 TSX 输入。只对你信任并已核对过的本地讲义运行这种命令。

```powershell
$guide = Get-Content -Raw -Encoding UTF8 'microfrontend-handbook/research/microfrontend/01-remote-dom/05-component-lab.md'
$runner = [regex]::Match($guide, '(?s)\x60{3}js\r?\n(.*?)\r?\n\x60{3}').Groups[1].Value
if (!$runner) { throw 'No runner' }
$runner | node
```

首次使用默认值，每个框架应得到 `You clicked 33 times!`、一次远端 close 调用、红色按钮、文档级查询看不到 dialog。每次更改一个条件后，再执行 `$runner | node`。取消相应环境变量可恢复默认。

| 改变一项 | 预期现象 |
| --- | --- |
| `$env:RAW_VUE = '1'` | esbuild 保留原始 modal ref。当前组合可能停在 close/reset，见[引用诊断](03-framework-integration.md) |
| `$env:STABLE = '1'` | esbuild 将 React 两个独立于 count 的回调固定，比较 ops 的最后一项 |
| `$env:UNBATCHED = '1'` | 仅关闭按钮实验的微任务批处理，连续点击时可能在监听替换期间丢失点击 |
| `$env:AUTO_EVENTS = '1'` | 宿主改为按事件名自动映射，可与 UNBATCHED 组合，复核[监听替换实验](04-performance.md) |
| `$env:PERF = '1'` | 运行 6 组，每组 23 次文本更新。独立运行两轮，去掉每组开头 3 次，按路径合并样本 |
| `$env:VITE_CASE = 'es'` | 走 Vite 生产构建，启用独立的 Worker Vue 插件，输出模块分块名 |
| `$env:VITE_CASE = 'noVue'` | 预期构建失败，Worker 缺少 SFC 解析 |
| `$env:VITE_CASE = 'iife'` | 预期构建失败，当前多块输出与 IIFE 冲突 |

例如运行完性能组后，执行 `$env:PERF = $null`。Vite 实验始终使用修正后的 Vue 引用，RAW_VUE 与 STABLE 两项只应用于 esbuild。主实验与生产构建原始核验分别点了 33 次与 8 次，下面的统一复跑入口默认都点 33 次。

`stats.ops` 顺序是插入、删除、文本、属性或监听。`stats.batches` 是接收端 mutate 调用次数。`start` 是首次构造子树的计数。性能组在 23 次变更后应比 start 多 4,600 条文本记录，批处理组只多 23 个批次。

## 3. 试验代码和边界

下面是从实验整理出的可复跑版本。只将打包时的示例输入做内存替换。Vue SFC 由原始文件编译，React 从上游 TSX 构建。宿主组件在自己的 Shadow Root 里实现按钮、文字、插槽和 dialog。这里直接调用按钮 click，未模拟无障碍操作、物理触摸或真实输入法。

<details>
<summary>Worker 入口 · 安装环境、动态导入、造出 200 个代理文本</summary>

```ts
import '@remote-dom/core/polyfill';
import '@remote-dom/react/polyfill';
import { ThreadWebWorker } from '@quilted/threads';
import './elements.ts';
import { BatchingRemoteConnection } from '@remote-dom/core/elements';
let root, nodes = [], index = 0;
new ThreadWebWorker(self, { exports: {
        async render(connection, api) {
            root = document.createElement('remote-root');
            root.connect(api.batch ? new BatchingRemoteConnection(connection) : connection);
            document.body.append(root);
            if (api.example === 'vue')
                (await import('./examples/vue.ts')).renderUsingVue(root, api);
            if (api.example === 'react')
                (await import('./examples/react.tsx')).renderUsingReact(root, api);
            if (api.example === 'many') {
                const wrap = document.createElement('ui-stack');
                for (let i = 0; i < api.size; i++) {
                    const n = document.createElement('ui-text'), t = document.createTextNode('A');
                    n.append(t);
                    wrap.append(n);
                    nodes.push(t);
                }
                root.append(wrap);
            }
            const el = document.createElement('div');
            return { rect: typeof el.getBoundingClientRect, style: typeof el.style, computed: typeof getComputedStyle, history: typeof history, location: location.pathname };
        },
        update() { index++; for (const n of nodes)
            n.data = (index % 2) ? 'B' : 'A'; return index; },
        clear() { root.replaceChildren(); root.remove(); }
    } });
```

</details>

<details>
<summary>主线程 · 组件实现、RPC 计数、弹窗校验和计时终点</summary>

```tsx
import React, { forwardRef, useRef, useImperativeHandle } from 'react';
import { createRoot } from 'react-dom/client';
import { ThreadWebWorker } from '@quilted/threads';
import { RemoteRootRenderer, RemoteFragmentRenderer, RemoteReceiver, createRemoteComponentRenderer as wrap } from '@remote-dom/react/host';
// 点击测试和更新测试共用同一宿主，每个会话都有独立 Shadow Root。
const pause = n => new Promise(ok => setTimeout(ok, n));
let errors = [];
window.onerror = (m, s, l, c, e) => errors.push(String(e?.stack || m));
window.onunhandledrejection = e => errors.push(String(e.reason?.stack || e.reason));
const Components = new Map([
    ['ui-stack', wrap(forwardRef(({ children }, ref) => <div>{children}</div>))],
    ['ui-text', wrap(forwardRef(({ children }, ref) => <span>{children}</span>))],
    ['ui-button', wrap(forwardRef(({ children, modal, onPress }, ref) => {
            const sub = useRef(null);
            return <><button onClick={() => {
                if (onPress) return onPress();
                if (modal) return sub.current?.querySelector('dialog')?.showModal();
                errors.push('Button clicked without a press handler');
            }}>{children}</button><section ref={sub}>{modal}</section></>;
        }), { eventProps: { onPress: { event: 'press' } } })],
    ['ui-modal', wrap(forwardRef(({ children, primaryAction, onClose }, ref) => {
            const d = useRef(null);
            useImperativeHandle(ref, () => ({ open() { d.current.showModal(); }, close() { d.current.close(); } }));
            return <dialog ref={d} onClose={() => onClose?.()}>{children}{primaryAction}</dialog>;
        }), { eventProps: { onClose: { event: 'close' } } })],
    ['remote-fragment', RemoteFragmentRenderer]
]);
async function mount(example, batch = false, size = 0, color = 'red') {
    const shell = document.createElement('article');
    document.body.append(shell);
    const sr = shell.attachShadow({ mode: 'open' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('button{color:' + color + '}');
    sr.adoptedStyleSheets = [sheet];
    const view = document.createElement('div');
    sr.append(view);
    const receiver = new RemoteReceiver(), root = createRoot(view);
    const stats = { batches: 0, records: 0, ops: [0, 0, 0, 0], calls: 0 };
    const alerts = [];
    const proxy = { mutate(records) { stats.batches++; stats.records += records.length; for (const a of records)
            stats.ops[a[0]]++; receiver.connection.mutate(records); }, call(...a) { stats.calls++; return receiver.connection.call(...a); } };
    const worker = new Worker('/worker.js', { type: 'module' });
    worker.onerror = e => errors.push(e.message + ' ' + e.lineno);
    const rpc = new ThreadWebWorker(worker);
    const wait = async (predicate, label) => { for (let i = 0; i < 115; i++) {
        if (predicate())
            return;
        await pause(8);
    } throw Error(label + ' ' + view.innerHTML.slice(0, 320) + ' ' + errors.join()); };
    root.render(<RemoteRootRenderer components={Components} receiver={receiver}/>);
    const info = await Promise.race([rpc.imports.render(proxy, { example, sandbox: 'worker', batch, size, alert(x) { alerts.push(x); } }), pause(5000).then(() => { throw Error('render timeout ' + errors.join()); })]);
    const btn = t => [...view.querySelectorAll('button')].find(b => b.textContent.trim() === t);
    const release = async () => { await rpc.imports.clear(); await wait(() => view.childNodes.length === 0, 'clear'); root.unmount(); rpc.close(); worker.terminate(); shell.remove(); };
    return { info, sr, view, stats, btn, wait, alerts, rpc, release };
}
// 在真实 DOM 达到期望值时停止。不读取布局。
function measure(view, fn, condition) {
    return new Promise((resolve, reject) => {
        const observer = new MutationObserver(() => { if (condition()) {
            const t = performance.now() - start;
            observer.disconnect();
            clearTimeout(tid);
            resolve(t);
        } });
        observer.observe(view, { childList: true, characterData: true, subtree: true });
        const tid = setTimeout(() => { observer.disconnect(); reject(Error('measure ' + view.textContent.slice(0, 85) + errors.join())); }, 6000);
        const start = performance.now();
        fn();
    });
}
async function demo(example) {
    const x = await mount(example, true);
    const { sr, view, btn, stats, alerts, wait, info } = x;
    await wait(() => btn('Open modal') && btn('Click me!'), 'no button');
    await pause(30);
    const outside = document.querySelector('dialog') === null;
    const color = getComputedStyle(btn('Open modal')).color;
    btn('Open modal').click();
    await wait(() => view.querySelector('dialog[open]'), 'failed to open');
    const span = () => btn('Click me!').parentElement.querySelector('span span');
    const t = [];
    for (let i = 1; i <= 33; i++) {
        const time = await measure(view, () => btn('Click me!').click(), () => span()?.textContent === String(i));
        t.push(time);
    }
    await pause(40);
    btn('Close').click();
    await wait(() => alerts.length === 1 && !view.querySelector('dialog[open]') && span().textContent === '0', 'close/reset');
    const result = { example, info, outside, color, alerts, stats: structuredClone(stats), clicks: t };
    await x.release();
    return result;
}
async function bench(batch, size) {
    const x = await mount('many', batch, size);
    const { view, stats, rpc, wait } = x;
    await wait(() => view.querySelectorAll('span').length === size, 'size');
    await pause(30);
    const start = structuredClone(stats), times = [];
    for (let i = 1; i <= 23; i++) {
        const expected = (i % 2 ? 'B' : 'A').repeat(size);
        times.push(await measure(view, () => rpc.imports.update(), () => view.lastElementChild.lastElementChild.textContent === expected.at(-1)));
        if (view.textContent !== expected)
            throw Error('not all rows committed');
    }
    const result = { batch, size, start, stats: structuredClone(stats), times };
    await x.release();
    return result;
}
async function local(size) {
    const shell = document.createElement('article');
    document.body.append(shell);
    const sr = shell.attachShadow({ mode: 'open' });
    const view = document.createElement('div');
    sr.append(view);
    const root = createRoot(view);
    const rows = v => <div>{Array.from({ length: size }, (_, i) => <span key={i}>{v}</span>)}</div>;
    await measure(view, () => root.render(rows('A')), () => view.querySelectorAll('span').length === size);
    await pause(30);
    const times = [];
    for (let i = 1; i <= 23; i++) {
        const value = i % 2 ? 'B' : 'A';
        times.push(await measure(view, () => root.render(rows(value)), () => view.lastElementChild.lastElementChild.textContent === value));
        if (view.textContent !== value.repeat(size))
            throw Error('local mismatch');
    }
    root.unmount();
    shell.remove();
    return { size, local: true, times };
}
async function run() {
    const r = { ua: navigator.userAgent, errors, data: [] };
    const suite = location.search === '?perf'
        ? [() => local(200), () => bench(false, 200), () => bench(true, 200), () => bench(true, 200), () => bench(false, 200), () => local(200)]
        : [() => demo('vue'), () => demo('react')];
    for (const f of suite) {
        try {
            r.data.push(await f());
        }
        catch (e) {
            r.data.push({ error: e.stack });
        }
    }
    return r;
}
run().then(r => fetch('/result', { method: 'POST', body: JSON.stringify(r) }));
```

</details>

<details>
<summary>Node · 内存构建、启动 Chromium、检查返回结果</summary>

```js
const fs = require('fs'), path = require('path'), http = require('http'), { spawn } = require('child_process'), { createRequire } = require('module'), rd = process.env.STUDY_DIR;
const vReq = createRequire(path.resolve('docs-new/package.json')), pReq = createRequire(path.resolve('packages/pc-ui/package.json'));
const es = createRequire(pReq.resolve('vite'))('esbuild'), compiler = vReq('@vue/compiler-sfc');
const alias = {
    '@remote-dom/core/polyfill': rd + '/packages/core/source/polyfill/polyfill.ts',
    '@remote-dom/core/elements': rd + '/packages/core/source/elements.ts',
    '@remote-dom/core/receivers': rd + '/packages/core/source/receivers.ts',
    '@remote-dom/polyfill': rd + '/packages/polyfill/source/index.ts',
    '@remote-dom/react/polyfill': rd + '/packages/react/source/polyfill.ts',
    '@remote-dom/react/host': rd + '/packages/react/source/host.ts',
    '@remote-dom/react': rd + '/packages/react/source/index.ts',
    '@quilted/threads': rd + '/probe-packages/threads/package/build/esm/index.mjs',
    '@quilted/events': rd + '/probe-packages/events/package/build/esm/index.mjs',
    '@preact/signals-core': rd + '/probe-packages/signals-core/package/dist/signals-core.module.js',
    'vue': path.resolve('docs-new/node_modules/vue/dist/vue.runtime.esm-browser.prod.js'),
    'react': path.dirname(pReq.resolve('react')),
    'react-dom': path.dirname(pReq.resolve('react-dom')),
};
const opts = { format: 'esm', platform: 'browser', bundle: true, write: false, minify: false, logLevel: 'silent', jsx: 'automatic', alias, define: { 'process.env.NODE_ENV': '"production"' }, plugins: [{ name: 'test-vue', setup(b) {
                if (process.env.STABLE === "1")
                    b.onLoad({ filter: /examples[\\/]react\.tsx$/ }, ({ path: f }) => {
                        const source = fs.readFileSync(f, 'utf8').replace('import {useState, useRef}', 'import {useState, useRef, useCallback}').replace('const primaryAction = (', 'const closeIt=useCallback(()=>modalRef.current?.close(),[]); const bump=useCallback(()=>setCount(n=>n+1),[]); const primaryAction = (').replace('onPress={() => modalRef.current?.close()}', 'onPress={closeIt}').replace(/onPress=\{\(\) => \{\s*setCount\(\(count\) => count \+ 1\);\s*\}\}/, 'onPress={bump}');
                        return { contents: source, loader: 'tsx' };
                    });
                b.onLoad({ filter: /\.vue$/ }, ({ path: f }) => {
                    const input = fs.readFileSync(f, 'utf8');
                    const d = compiler.parse(process.env.RAW_VUE === '1' ? input : input.replace("import {ref} from 'vue'", "import {ref, shallowRef} from 'vue'").replace("const modal = ref<", "const modal = shallowRef<"), { filename: f }).descriptor;
                    return { contents: compiler.compileScript(d, { id: 'probe', inlineTemplate: true, templateOptions: { compilerOptions: { isCustomElement: t => t.startsWith('ui-') } } }).content, loader: 'ts' };
                });
            } }] };
async function bundle(code) { return (await es.build({ ...opts, stdin: { contents: code, loader: 'tsx', resolveDir: rd + '/examples/kitchen-sink/app/remote' } })).outputFiles[0].text; }
if (!rd || !fs.existsSync(rd + '/examples/kitchen-sink/app/remote/elements.ts'))
    throw Error('Set STUDY_DIR first');
const markdown = fs.readFileSync('microfrontend-handbook/research/microfrontend/01-remote-dom/05-component-lab.md', 'utf8').replace(/\r\n/g, '\n');
const extract = (lang) => markdown.split('\x60\x60\x60' + lang + '\n')[1].split('\n\x60\x60\x60')[0];
let hostCode = extract('tsx');
if (process.env.UNBATCHED === '1')
    hostCode = hostCode.replace('mount(example, true)', 'mount(example, false)');
if (process.env.AUTO_EVENTS === '1')
    hostCode = hostCode.replaceAll(/, \{ eventProps: \{ on(?:Press|Close): \{ event: '(?:press|close)' \} \} \}/g, '');
const workerCode = extract('ts');
async function viteFiles() {
    const { pathToFileURL } = require('url');
    const { build } = await import(pathToFileURL(path.resolve('packages/pc-ui/node_modules/vite/dist/node/index.js')).href);
    const { default: vue } = await import(pathToFileURL(path.resolve('docs-new/node_modules/@vitejs/plugin-vue/dist/index.mjs')).href);
    const proj = rd.replaceAll('\\', '/') + '/examples/kitchen-sink/app';
    const fmt = process.env.VITE_CASE ?? 'es';
    const vu = () => vue({ compiler, template: { compilerOptions: { isCustomElement: t => t.startsWith('ui-') } } });
    const inputPlugin = () => ({ name: 'in-memory', enforce: 'pre', resolveId(id) { if (id === './App.vue')
            return path.dirname(rd).replaceAll('\\', '/') + '/probe-App.vue'; }, load(id) {
            if (id === proj + '/host.tsx')
                return hostCode.replace("new Worker('/worker.js',", "new Worker(new URL('./remote/worker/sandbox.ts',import.meta.url),");
            if (id === proj + '/remote/worker/sandbox.ts')
                return workerCode.replaceAll("'./elements", "'../elements").replaceAll("'./examples/", "'../examples/");
            if (id.endsWith('App.vue'))
                return fs.readFileSync(proj + '/remote/examples/App.vue', 'utf8').replace("import {ref} from 'vue'", "import {ref, shallowRef} from 'vue'").replace("const modal = ref<", "const modal = shallowRef<");
        } });
    const resultV = await build({ configFile: false, root: proj, envFile: false, publicDir: false, logLevel: 'silent', resolve: { alias: Object.entries(alias).map(([find, replacement]) => ({ find, replacement: replacement.replaceAll('\\', '/') })) }, esbuild: { jsx: 'automatic', tsconfigRaw: '{}' }, build: { write: false, minify: false, rollupOptions: { input: proj + '/host.tsx', output: { entryFileNames: 'host.js' } } }, worker: { format: fmt === 'iife' ? 'iife' : 'es', plugins: () => fmt === 'noVue' ? [inputPlugin()] : [inputPlugin(), vu()] }, plugins: [inputPlugin(), vu()] });
    return new Map(resultV.output.map(o => ['/' + o.fileName, o.type === 'chunk' ? o.code : o.source]));
}
async function main() {
    const files = process.env.VITE_CASE ? await viteFiles() : new Map([['/host.js', await bundle(hostCode)], ['/worker.js', await bundle(workerCode)]]);
    console.log([...files.keys()]);
    const browser = process.env.HANDBOOK_BROWSER || path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-win64/chrome-headless-shell.exe');
    if (!fs.existsSync(browser))
        throw Error('Set HANDBOOK_BROWSER to an installed Chromium executable');
    const profile = fs.mkdtempSync(rd + '/probe-profile-');
    let processBrowser, err = '', result;
    const server = http.createServer((req, res) => {
        const url = req.url;
        if (url === '/result' && req.method === 'POST') {
            let body = '';
            req.on('data', d => body += d);
            req.on('end', () => { res.end('ok'); result = body; });
        }
        else if (url === '/' || url === '/?perf') {
            res.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8' });
            res.end('<!DOCTYPE html><title>Remote test</title><style>button{color:lime!important}</style><body><script type=module src=/host.js></script>');
        }
        else if (files.has(url)) {
            res.writeHead(200, { 'Content-Type': 'text/javascript' });
            res.end(files.get(url));
        }
        else {
            res.writeHead(404);
            res.end();
        }
    });
    try {
        await new Promise(ok => server.listen(0, '127.0.0.1', ok));
        const site = 'http://127.0.0.1:' + server.address().port + '/' + (process.env.PERF === '1' ? '?perf' : '');
        processBrowser = spawn(browser, ['--headless', '--user-data-dir=' + profile, '--no-first-run', '--disable-background-networking', '--disable-default-apps', '--disable-extensions', '--disable-background-timer-throttling', site], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
        processBrowser.stderr.on('data', d => err = (err + d).slice(-1800));
        for (let i = 0; i < 420 && !result && processBrowser.exitCode == null; i++)
            await new Promise(ok => setTimeout(ok, 100));
        if (!result)
            throw Error('Timeout ' + err);
        const data = JSON.parse(result);
        console.log(result);
        if (data.errors.length || data.data.some(d => d.error))
            throw Error('Probe failed');
        for (const d of data.data) {
            if (d.example && (!d.outside || d.color !== 'rgb(255, 0, 0)' || d.alerts[0] !== 'You clicked 33 times!' || d.stats.calls !== 1))
                throw Error('UI mismatch');
            if (d.times && !d.local && (d.stats.records - d.start.records !== 4600 || d.stats.batches - d.start.batches !== (d.batch ? 23 : 4600)))
                throw Error('Update counts');
        }
    }
    finally {
        if (processBrowser && processBrowser.exitCode == null)
            processBrowser.kill();
        server.closeAllConnections();
        server.close();
    }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
```

</details>

## 4. 如何读一次失败

1. 打包器提示找不到依赖，先确认准备路径与本地版本。这里显式别名指向固定源码和本机已安装包。Vite 组使用虚拟 SFC 路径，以免上游工作区的 tsconfig 继承链要求额外安装工具。
2. 已创建代理元素，页面为空，先看 `errors`，再检查宿主组件表是否包含全部远端标签和 remote-fragment。
3. 计数正常而 Close 超时，比较 RAW_VUE 两组，查看方法是否到达主线程。对照直接调用 `toRaw(modal.value).close()` 可以区分代理身份与真实断连。
4. 退出实验用的是清空远端子树、销毁整个 Worker、卸载宿主根。上游这两个入口没有返回框架卸载器。样本不能证明应用自行释放了所有外部资源，正式项目需按[退出协议](03-framework-integration.md)另行验证。
