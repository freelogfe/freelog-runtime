# 同一份 SFC 与 JSX 在七种环境里运行

[专题入口](README.md) · [结果与原理](06-native-dom.md) · [受控插件](08-controlled-plugins.md) · [自由主题](09-free-themes.md)

**要验证的猜想**　能否让开发者只写原生标签，宿主无需为这些标签提供框架组件？看下面两段页面代码。五种 Worker 实验不改页面源码。另两组直接在真实浏览器文档内运行同一组件。为了在同一个测试页切换对照，宿主包也包含示例组件，镜像组只在 Worker 内挂载它们。各模式都在本机完成，不依赖业务账号或站点。

## 1. 普通前端页面

两份页面都用原生 button、input、svg。点击的是按钮里的 span。观察输入框旁的 p，能区分用户眼中输入框已改变与框架状态已改变。最后一个复选框专门测试同步取消默认动作。

<!-- source vue -->
```vue
<script setup>
import {ref} from 'vue'
const count = ref(0), text = ref('start'), canceled = ref(0)
const where = ref('idle')
function press(e) {
  count.value++
  where.value = typeof e.currentTarget.getBoundingClientRect
}
function cancel(e) { e.preventDefault(); canceled.value++ }
</script>
<template>
  <article>
    <button :class="count ? 'on' : 'off'" :style="{color: count ? 'red' : 'blue'}" @click="press"><span>{{count}}</span></button>
    <output>{{where}}</output>
    <input type="text" v-model="text" />
    <p>{{text}}</p>
    <input type="checkbox" @click="cancel" />
    <b>{{canceled}}</b>
    <svg width="16" height="16"><circle cx="8" cy="8" r="6" /></svg>
  </article>
</template>
```

<!-- source react -->
```tsx
import {useState} from 'react'
export default function App() {
  const [count, setCount] = useState(0), [text, setText] = useState('start')
  const [canceled, setCanceled] = useState(0), [where, setWhere] = useState('idle')
  function press(e) {
    setCount(c => c + 1)
    setWhere(typeof e.currentTarget.getBoundingClientRect)
  }
  return <article>
    <button className={count ? 'on' : 'off'} style={{color: count ? 'red' : 'blue'}} onClick={press}><span>{count}</span></button>
    <output>{where}</output>
    <input type="text" value={text} onChange={e => setText(e.target.value)} />
    <p>{text}</p>
    <input type="checkbox" onClick={e => {e.preventDefault(); setCanceled(c => c + 1)}} />
    <b>{canceled}</b>
    <svg width="16" height="16"><circle cx="8" cy="8" r="6" /></svg>
  </article>
}
```

<!-- source app -->
```tsx
import {createApp} from 'vue'
import {createRoot} from 'react-dom/client'
import VuePage from './Page.vue'
import ReactPage from './Page.tsx'
export function mount(view, kind) {
  if (kind === 'vue') {
    const app = createApp(VuePage)
    app.mount(view)
    return () => app.unmount()
  }
  const root = createRoot(view)
  root.render(<ReactPage/>)
  return () => root.unmount()
}
```

## 2. 如何独立复现

1. 在仓库根目录按[原实验的准备输入](05-component-lab.md)设置 `STUDY_DIR`。只需要其第一节。这里实际只引用固定提交的 Shopify 源码和本机已有 Vue、React、esbuild。通信采用浏览器原生 postMessage。
2. 确认本页代码来自自己核对过的本地讲义。在同一 PowerShell 7 会话中运行下方命令。Node 进程读取本页示例，在内存打包，启动本机两个回环端口和单独的临时浏览器配置。不会改业务工程。
3. 默认浏览器路径与原实验相同，可用 `HANDBOOK_BROWSER` 指向另一个 Chromium。关闭额外的计时时，将 PERF 设为 0。终端返回一行 JSON。脚本检查两种框架各七组结果，故意保留的反例也需与预期一致。

```powershell
$guide = Get-Content -Raw -Encoding UTF8 'microfrontend-handbook/research/microfrontend/01-remote-dom/06-native-dom.validation.md'
$runner = [regex]::Match($guide, '(?s)\x60{3}js\r?\n(.*?)\r?\n\x60{3}').Groups[1].Value
if (!$runner -or !$env:STUDY_DIR) { throw 'Missing runner or study directory' }
$env:PERF = '1'
$runner | node
if ($LASTEXITCODE) { throw 'Probe failed' }
```

| 输出字段 | 观察内容 |
| --- | --- |
| initial、value、echo | 真实初值、输入后的真值、业务状态渲染的文字 |
| handler、checked、acks | 取消回调执行次数、真实勾选状态、代理事件及其 defaultPrevented |
| number、border、inline | 普通点击、class 匹配真实样式表、内联颜色 |
| measure、svg | 回调读取测量方法的类型，真实 circle 是否为 SVGElement |
| ops | 首次挂载到功能断言结束的插入、删除、文本、成员更新数，不含额外计时和卸载 |
| empty、blocked、globalQuery | 卸载后根是否为空，帧是否被禁止访问父文档，当前文档可否直接查到 article |
| routes、sameUrl | 父页写入与后退时，帧收到的路径序列、帧自身地址是否保持不变 |
| search、times | 独立计算 Worker 的筛选结果和每次追加点击的提交耗时 |

## 3. 平台侧实现

<details>
<summary>Worker 环境、输入适配、命名空间补充与事件重放</summary>

<!-- source worker -->
```ts
import '@remote-dom/core/polyfill'
import '@remote-dom/react/polyfill'
import {RemoteRootElement, BatchingRemoteConnection, remoteId, updateRemoteElementProperty} from '@remote-dom/core/elements'
customElements.define('remote-root', RemoteRootElement)
const root = document.createElement('remote-root')
document.body.append(root)
const namespaces = new Map()
function annotate(node) {
  if(node.type!==1)return
  if(namespaces.has(node.id))node.ns=namespaces.get(node.id)
  for(const child of node.children)annotate(child)
}
const out = new BatchingRemoteConnection({mutate(records){
  if(namespaces.size) for(const r of records)if(r[0]===0)annotate(r[2])
  postMessage({records})
}})
root.connect(out)
let unmount, patched=false
const raw = new WeakMap()
function adaptInputs() {
  patched=true
  document.oninput=null
  const create = document.createElement.bind(document)
  class Input extends Element {
    get type(){return this.getAttribute('type') || 'text'}
    set type(v){this.setAttribute('type', v)}
    get value(){return raw.get(this) ?? ''}
    set value(v){
      raw.set(this,String(v))
      updateRemoteElementProperty(this,'value',String(v))
    }
  }
  document.createElement=(tag,...args)=>{
    const el=create(tag,...args)
    if(tag==='input') Object.setPrototypeOf(el,Input.prototype)
    if(tag==='button'){
      const style=el.style
      let color=''
      Object.defineProperty(style,'color',{
        get(){return color},
        set(v){
          if(v!=='red' && v!=='blue')return
          color=v
          el.setAttribute('style','color:'+v)
        }
      })
    }
    return el
  }
}
function byId(n, id) {
  if (remoteId(n) === id) return n
  for (const child of n.childNodes ?? []) {
    const found = byId(child, id)
    if (found) return found
  }
}
self.onmessage = async ({data: m}) => {
  try {
    if (m.kind) {
      if(m.mode==='extended'||m.mode==='native')adaptInputs()
      if(m.mode==='native'){
        const create=document.createElementNS.bind(document)
        document.createElementNS=(ns,name,...args)=>{
          const el=create(ns,name,...args)
          namespaces.set(remoteId(el),el.namespaceURI)
          return el
        }
      }
      unmount = (await import('./app')).mount(root, m.kind)
    } else if (m.done) {
      unmount()
      out.flush()
      postMessage({done:true})
    } else if (m.type) {
      const el = byId(root, m.id)
      if (!el) throw Error('no target ' + m.id)
      if (m.value != null) {
        if(patched) raw.set(el,m.value)
        else el.value=m.value
      }
      if (m.checked != null) el.checked = m.checked
      const ev = new Event(m.type,{bubbles:true,cancelable:m.type==='click',composed:true})
      if (m.type === 'click') Object.assign(ev,{button:0,buttons:0})
      el.dispatchEvent(ev)
      postMessage({ack:m.type, prevented:ev.defaultPrevented})
    }
  } catch (e) { postMessage({error:String(e.stack || e)}) }
}
```

</details>

<details>
<summary>原生节点接收器、真实事件采样、三种容器及断言输入</summary>

<!-- source host -->
```tsx
import {DOMRemoteReceiver} from '@remote-dom/core/receivers'
import {remoteId, setRemoteId} from '@remote-dom/core/elements'
import {mount} from './app'
const wait = ms => new Promise(done => setTimeout(done, ms))
const errors = []
window.addEventListener('error', e => errors.push(e.message))
window.addEventListener('unhandledrejection', e => errors.push(String(e.reason)))
const css = '.on{border-top-width:7px;border-top-style:solid}.off{border-top-width:2px;border-top-style:solid}'
async function until(ok, label) {
  for(let i=0;i<450;i++){if(ok()) return; await wait(10)}
  throw Error(label + ' ' + errors.join())
}
// 仅处理讲义中的九个标签。省略生产级的整批预检和资源预算。
function nativeReceiver(root, rules){
  const nodes=new Map([['~',root]])
  const svg='http://www.w3.org/2000/svg'
  function member(el,k,v,channel) {
    if(channel===1 && el.localName==='input' && k==='value' && typeof v==='string'){
      if(el.value!==v) el.value=v
      return
    }
    if(channel!==2 || !rules[el.localName]?.includes(k))throw Error('member '+k)
    if(v==null){el.removeAttribute(k);return}
    if(typeof v!=='string')throw Error('attribute')
    if(k==='style' && !/^color:(red|blue)$/.test(v))throw Error('color')
    if(k==='type' && !['checkbox','text'].includes(v))throw Error('input type')
    el.setAttribute(k,v)
  }
  function attach(n) {
    if(nodes.has(n.id))throw Error('duplicate')
    let el
    if(n.type===1 && Object.hasOwn(rules,n.element)){
      const graphic=n.element==='svg'||n.element==='circle'
      if(graphic!==(n.ns===svg))throw Error('namespace')
      el=graphic?document.createElementNS(svg,n.element):document.createElement(n.element)
      for(const [k,v] of Object.entries(n.attributes??{}))member(el,k,v,2)
      for(const [k,v] of Object.entries(n.properties??{}))member(el,k,v,1)
      for(const child of n.children)el.append(attach(child))
    }else if(n.type===3)el=document.createTextNode(n.data)
    else if(n.type===8)el=document.createComment(n.data)
    else throw Error('node')
    nodes.set(n.id,el)
    setRemoteId(el,n.id)
    return el
  }
  function release(el){
    nodes.delete(remoteId(el))
    for(const child of el.childNodes)release(child)
  }
  return {connection:{mutate(batch){
    for(const [op,id,a,b,t] of batch){
      const el=nodes.get(id)
      if(!el)throw Error('target')
      if(op===0)el.insertBefore(attach(a),el.childNodes[b]??null)
      else if(op===1){
        const child=el.childNodes[a]
        release(child)
        child.remove()
      }else if(op===2 && (el.nodeType===3||el.nodeType===8))el.data=a
      else if(op===3 && el!==root)member(el,a,b,t??1)
      else throw Error('operation')
    }
  }}}
}
function receiver(root,mode) {
  const attrs = {article:[],button:['class','style'],span:[],output:[],input:['type','value','checked'],p:[],b:[],svg:['width','height'],circle:['cx','cy','r']}
  if(mode==='native')return nativeReceiver(root,attrs)
  const elements = Object.fromEntries(Object.entries(attrs).map(([tag, attributes]) =>
    [tag, {attributes, properties:tag==='input'?{value:{type:'string',attribute:false}}:{}, events:{}, methods:[]}]
  ))
  return new DOMRemoteReceiver({root, elements})
}
// 从调用 click() 到计数文本已提交。读文本，不强制布局。
async function clicks(view) {
  const current = () => view.querySelector('button span')
  const samples=[]
  for(let i=2;i<=86;i++) {
    const ms=await new Promise((resolve,reject)=>{
      const ob=new MutationObserver(()=>{
        if(current().textContent!==String(i))return
        const elapsed=performance.now()-t
        clearTimeout(deadline)
        ob.disconnect()
        resolve(elapsed)
      })
      ob.observe(view,{subtree:true,characterData:true,childList:true})
      const deadline=setTimeout(()=>{ob.disconnect();reject(Error('missed '+i))},1800)
      const t=performance.now()
      current().click()
    })
    if(i>=7)samples.push(ms)
  }
  return samples
}
async function run(kind, mode) {
  const shell = document.body.appendChild(document.createElement('section'))
  const scope = mode === 'frame' ? shell : shell.attachShadow({mode:'open'})
  const style = scope.appendChild(document.createElement('style'))
  style.textContent = css
  const view = scope.appendChild(document.createElement('div'))
  const q = sel => view.querySelector(sel)
  const acks = [], ops = [0,0,0,0]
  let unmount, worker, stopped=false
  const remote = mode!=='shadow' && mode!=='frame'
  const replay = remote && mode!=='plain'
  if(remote){
    const dom = receiver(view,mode)
    worker = new Worker('/mirror.js', {type:'module'})
    worker.onerror = e => errors.push(e.message)
    worker.onmessage = ({data:m}) => {
      if(m.error) errors.push(m.error)
      if(m.ack) acks.push([m.ack,m.prevented])
      if(m.done) stopped=true
      if(m.records){
        for(const r of m.records)ops[r[0]]++
        dom.connection.mutate(m.records)
      }
    }
    if(replay){
      for(const type of ['click','input'])view.addEventListener(type, e => {
        const target=e.composedPath()[0], msg={type,id:remoteId(target)}
        if (target.type==='text')msg.value=target.value
        if (target.type==='checkbox') {
          msg.checked=target.checked
          if(type==='click' && (mode!=='bridge')) e.preventDefault()
        }
        worker.postMessage(msg)
      },true)
    }
    worker.postMessage({kind,mode})
    unmount = async () => {
      worker.postMessage({done:true})
      await until(() => stopped, 'missing cleanup')
    }
  } else {
    unmount=mount(view,kind)
  }
  try {
    await until(()=>q('circle') && q('p'), 'no tree')
    const box = q('input[type=checkbox]'), field = q('input[type=text]')
    const initial = field.value
    q('button span').click()
    if(replay)await until(()=>acks.length>0,'missing click')
    if(mode!=='plain') await until(()=>q('span').textContent==='1','count')
    else await wait(80)
    const button = q('button')
    const report = {kind,mode,initial,number:q('span').textContent,cls:button.className,
      border:getComputedStyle(button).borderTopWidth,inline:button.style.color,
      measure:q('output').textContent,svg:q('circle') instanceof SVGElement}
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'abc')
    field.dispatchEvent(new InputEvent('input',{bubbles:true,composed:true,data:'abc'}))
    box.click()
    if(replay)await until(()=>acks.length>=(mode==='bridge'?4:3),'missing event')
    if(mode!=='plain') await until(()=>q('b').textContent==='1','check handler')
    await wait(80)
    Object.assign(report,{echo:q('p').textContent,value:field.value,checked:box.checked,
      handler:q('b').textContent, acks:acks.slice(), ops:ops.slice(),globalQuery:!!document.querySelector('article')})
    if(mode==='shadow'){
      const compute = new Worker('/filter.js')
      try {
        report.search = await new Promise((resolve,reject) => {
          compute.onmessage = e => resolve(e.data)
          compute.onerror = reject
          compute.postMessage({items:['abc','ab','a','dabc'],query:q('p').textContent})
        })
      } finally {compute.terminate()}
    }
    if(PERF && ['native','shadow','frame'].includes(mode))report.times=await clicks(view)
    await unmount()
    report.empty=view.childNodes.length===0
    return report
  } finally {worker?.terminate(); shell.remove()}
}
async function frame(kind) {
  const other=FRAME_ORIGIN
  const f=document.createElement('iframe')
  f.setAttribute('sandbox','allow-scripts allow-same-origin')
  let report
  let routeStep=0
  const start=location.pathname
  const message=(type,path)=>f.contentWindow.postMessage({type,path},other)
  const onpop=()=>{
    if(routeStep!==1 || location.pathname!==start)return
    routeStep=2
    message('restore',start)
  }
  const onmessage=e=>{
    if(e.source!==f.contentWindow || e.origin!==other)return
    const m=e.data
    if(m.type==='navigate'){
      if(routeStep!==0 || m.path!=='/read/2')return
      routeStep=1
      history.pushState({chapter:2},'',m.path)
      message('commit',location.pathname)
    } else if(m.type==='received' && routeStep===1 && m.path===location.pathname){
      history.back()
    } else if(m.type==='result')report=m.report
  }
  window.addEventListener('popstate',onpop)
  window.addEventListener('message',onmessage)
  try {
    f.src=other+'/?frame='+kind
    document.body.append(f)
    await until(()=>report,'frame')
    return report
  } finally {
    window.removeEventListener('message',onmessage)
    window.removeEventListener('popstate',onpop)
    f.remove()
  }
}
async function main() {
  const kind=new URL(location.href).searchParams.get('frame')
  if(kind){
    try {
      let blocked=false
      try {void parent.document.body}catch(e){blocked=e.name==='SecurityError'}
      const framePath=location.href
      const routes=[]
      const onmessage=e=>{
        if(e.source!==parent || e.origin!==HOST_ORIGIN)return
        const {type,path}=e.data
        if(type==='commit' && path==='/read/2'){
          routes.push(path)
          parent.postMessage({type:'received',path},HOST_ORIGIN)
        }else if(type==='restore' && path==='/')routes.push(path)
      }
      window.addEventListener('message',onmessage)
      parent.postMessage({type:'navigate',path:'/read/2'},HOST_ORIGIN)
      await until(()=>routes.length===2,'history')
      window.removeEventListener('message',onmessage)
      const result=await run(kind,'frame')
      parent.postMessage({type:'result',report:{...result,blocked,errors,routes,sameUrl:location.href===framePath}},HOST_ORIGIN)
    } catch(e) {parent.postMessage({type:'result',report:{error:String(e)}},HOST_ORIGIN)}
    return
  }
  const rows=[]
  const testRoot=document.createElement('div')
  const deny=receiver(testRoot,'native')
  for (const probe of [{element:'video'},{element:'button',attributes:{title:'other'}}]) {
    let rejected=false
    try {deny.connection.mutate([[0,'~',{id:'test',type:1,children:[],...probe},0]])}
    catch(e){rejected=true}
    if(!rejected || testRoot.childNodes.length)errors.push('policy')
  }
  for(const name of ['vue','react']) {
    for(const mode of ['plain','bridge','intent','extended','native','shadow','frame']){
      try {rows.push(await (mode==='frame'?frame(name):run(name,mode)))}
      catch(e){rows.push({name,mode,error:String(e)})}
    }
  }
  await fetch('/result',{method:'POST',body:JSON.stringify({ua:navigator.userAgent,rows,errors})})
}
main()
```

</details>

<details>
<summary>Node 运行器、浏览器启动与预期结果</summary>

```js
const source = require('node:fs').readFileSync('microfrontend-handbook/research/microfrontend/01-remote-dom/06-native-dom.validation.md','utf8').replace(/\r\n/g,'\n')
function read(key) {
  const part=source.split('<!-- source '+key+' -->\n')[1]
  if(!part)throw Error('missing '+key)
  return part.slice(part.indexOf('\n')+1).split('\n\x60\x60\x60')[0]
}
const fs = require('node:fs'), path=require('node:path'), http=require('node:http')
const {createRequire} = require('node:module'),{spawn}=require('node:child_process')
const rd = process.env.STUDY_DIR
const req=createRequire(path.resolve('packages/pc-ui/package.json'))
const compiler=createRequire(path.resolve('docs-new/package.json'))('@vue/compiler-sfc')
const es=createRequire(req.resolve('vite'))('esbuild')
const alias={
  '@remote-dom/core/polyfill': rd+'/packages/core/source/polyfill/polyfill.ts',
  '@remote-dom/core/elements':rd+'/packages/core/source/elements.ts',
  '@remote-dom/core/receivers':rd+'/packages/core/source/receivers.ts',
  '@remote-dom/polyfill':rd+'/packages/polyfill/source/index.ts',
  '@remote-dom/react/polyfill':rd+'/packages/react/source/polyfill.ts',
  'vue':path.resolve('docs-new/node_modules/vue/dist/vue.runtime.esm-browser.prod.js'),
  'react':path.dirname(req.resolve('react')),
  'react-dom':path.dirname(req.resolve('react-dom'))
}
const sources={app:read('app'), 'Page.tsx':read('react'), 'Page.vue':read('vue')}
const plugin={name:'inline-pages',setup(b){
  b.onResolve({filter:/^\.\/(app|Page\.tsx|Page\.vue)$/}, a => ({path:a.path.slice(2),namespace:'lab'}))
  b.onLoad({filter:/.*/,namespace:'lab'}, a => {
    let contents=sources[a.path]
    if(a.path==='Page.vue') {
      const {descriptor}=compiler.parse(contents,{filename:a.path})
      contents=compiler.compileScript(descriptor,{id:'page',inlineTemplate:true}).content
    }
    return {contents,loader:'tsx',resolveDir:rd}
  })
}}
async function build(entry,origins) {
  const x=await es.build({stdin:{contents:read(entry),loader:'tsx',resolveDir:rd},write:false,
    platform:'browser',format:'esm',bundle:true,tsconfigRaw:'{}',jsx:'automatic',alias,plugins:[plugin],
    define:{...origins,'process.env.NODE_ENV':'"production"'}})
  return x.outputFiles[0].text
}
const files=new Map()
let resolve, reject
const finished=new Promise((yes,no)=>{resolve=yes;reject=no})
function serve(req,res) {
  const key=req.url.split('?')[0]
  if(key==='/result' && req.method==='POST'){
    let body=''
    req.on('data',s=>body+=s)
    req.on('end',()=>{res.end('ok');resolve(body)})
  } else if(key==='/') {
    res.setHeader('Content-Type','text/html;charset=utf-8')
    res.end('<!doctype html><body><script type=module src="/host.js"></script>')
  } else if(files.has(key)) {
    res.setHeader('Content-Type','text/javascript')
    res.end(files.get(key))
  } else {res.writeHead(404);res.end()}
}
async function main(){
  const servers=[http.createServer(serve),http.createServer(serve)]
  let chrome,timer
  try {
    const [host,frame]=await Promise.all(servers.map(s=>new Promise(ok=>{
      s.listen(0,'127.0.0.1',()=>ok('http://127.0.0.1:'+s.address().port))
    })))
    const origins={PERF:JSON.stringify(process.env.PERF==='1'),HOST_ORIGIN:JSON.stringify(host),FRAME_ORIGIN:JSON.stringify(frame)}
    files.set('/host.js',await build('host',origins))
    files.set('/mirror.js',await build('worker',origins))
    files.set('/filter.js','onmessage=({data:m})=>postMessage(m.items.filter(x=>x.includes(m.query)))')
    const browser=process.env.HANDBOOK_BROWSER || path.join(process.env.LOCALAPPDATA,'ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-win64/chrome-headless-shell.exe')
    if(!fs.existsSync(browser))throw Error('HANDBOOK_BROWSER')
    const dir=fs.mkdtempSync(path.join(rd,'probe-profile-'))
    chrome=spawn(browser,['--headless','--user-data-dir='+dir,'--no-first-run','--disable-extensions','--disable-background-networking','--disable-background-timer-throttling',host],{windowsHide:true,stdio:'ignore'})
    chrome.once('error',reject)
    timer=setTimeout(()=>reject(Error('Timeout')),40000)
    const data=JSON.parse(await finished)
    console.log(JSON.stringify(data))
    const assert=require('node:assert/strict')
    assert.equal(data.errors.length,0)
    assert.equal(data.rows.length,14)
    for(const r of data.rows){
      const local=['shadow','frame'].includes(r.mode)
      const patched=local||['extended','native'].includes(r.mode)
      const active=r.mode!=='plain'
      assert.equal(r.error,undefined)
      assert.equal(r.errors?.length??0,0)
      assert.equal(r.empty,true)
      assert.equal(r.number,active?'1':'0')
      assert.equal(r.handler,r.number)
      assert.equal(r.border,active?'7px':'2px')
      assert.equal(r.initial,patched?'start':'')
      assert.equal(r.echo,patched||(active&&r.kind==='vue')?'abc':'start')
      assert.equal(r.inline,patched?'red':'')
      assert.equal(r.checked,['plain','bridge'].includes(r.mode))
      if(active&&!local)assert.deepEqual(r.acks[2],['click',true])
      assert.equal(r.measure,local?'function':active?'undefined':'idle')
      assert.equal(r.svg,local||r.mode==='native')
      assert.equal(r.globalQuery,r.mode==='frame')
      if(r.mode==='frame'){
        assert.equal(r.blocked,true)
        assert.deepEqual(r.routes,['/read/2','/'])
        assert.equal(r.sameUrl,true)
      }
      if(r.mode==='shadow')assert.deepEqual(r.search,['abc','dabc'])
      if(process.env.PERF==='1'&&(local||r.mode==='native'))assert.equal(r.times.length,80)
    }
  } finally {
    clearTimeout(timer)
    if(chrome?.exitCode===null)chrome.kill()
    for(const s of servers){s.closeAllConnections();s.close()}
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
```

</details>

## 4. 让成功用例重新失败

在临时副本或内存中每次只改一处，再对照输出。预期断言会失败。下列三个 React 结果分别做过单变量验证。

| 只改变 Worker 中一处 | 哪个读数会变 | 原因 |
| --- | --- | --- |
| 去掉 document.oninput 的模拟 | React 的 echo 保持 start | 框架初始化时选择了别的输入分发路径 |
| 将 Input 的 type getter 改为返回 undefined | React 的 echo 保持 start | 无法被识别为受支持的文本输入框 |
| 把浏览器输入的 raw.set 改为 el.value 赋值 | React 的 echo 保持 start | React 包装的 setter 把新值记为框架已写入，事件检查发现没有变化 |

**有意缩小的边界**　此处的原生接收器只认识九种标签，只为这个夹具处理两种颜色、文本值和 SVG。真实取消策略为这个页面的复选框预先指定。没有推断业务代码的条件分支。Worker 端按树寻找事件目标，命名空间记录随一次性的 Worker 一起释放。生产实现需要常数时间的反查和逐次删除。演示把两种框架合在同一构建中方便对照，不应用来计算正式包体。

浏览器页面仅运行固定测试代码。两次拒绝测试覆盖未授权的标签和属性，不能证明可以安全承载不受信任的第三方输入。示例没有对完整批次做事务预检，没有长期内存、真实键盘、中文输入法、触摸、物理帧、真实用户激活或网络资源测试。

## 5. 留存一次原始观察

<details>
<summary>Chromium 153，六组各 80 个有效样本，按采集顺序，单位毫秒</summary>

每行前两项是框架与模式。按一位小数显示。计时与解释见[原生镜像的性能](06-native-dom.md)。样本取自加入帧内导航断言前的一轮。当前讲义在帧挂载前增加了一次父页导航与后退，计时仍仅覆盖随后的点击。数字只属于本次测量，不是断言门槛。

```text
vue,native,0.2,0.3,0.1,0.1,0.2,0.2,0.1,0.3,0.1,0.1,0.1,0.2,0.0,0.2,0.2,0.1,0.2,0.1,0.2,0.1,0.1,0.1,0.1,0.2,0.0,0.2,0.1,0.2,0.1,0.2,0.1,0.2,0.1,0.5,0.2,0.1,0.1,0.1,0.1,0.1,0.2,0.1,0.1,0.1,0.2,0.1,0.2,0.1,0.2,0.1,0.3,0.1,0.2,0.1,0.1,0.2,0.2,0.1,0.1,0.1,0.2,0.2,0.1,0.1,0.2,0.2,0.2,0.1,0.1,0.2,0.1,0.1,0.2,0.1,0.1,0.2,0.1,0.1,0.1,0.1
vue,shadow,0.0,0.0,0.1,0.1,0.0,0.0,0.1,0.0,0.0,0.0,0.0,0.1,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.1,0.0,0.0,0.0,0.1,0.1,0.0,0.0,0.0,0.0,0.1,0.0,0.0,0.0,0.0,0.1,0.0,0.1,0.0,0.0,0.0,0.1,0.0,0.0,0.0,0.1,0.0,0.0,0.0,0.0,0.0,0.1,0.0,0.0,0.0,0.0,0.0,0.1,0.1,0.0,0.0,0.0,0.0,0.1,0.0,0.0,0.1,0.0,0.0,0.0,0.0,0.1,0.0,0.0,0.0,0.1,0.0,0.0,0.1,0.0,0.0
vue,frame,0.1,0.0,0.1,0.0,0.0,0.2,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.1,0.1,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.1,0.1,0.0,0.0,0.0,0.0,0.0,0.0,0.1,0.0,0.0,0.0,0.1,0.0,0.0,0.0,0.0,0.1,0.0,0.1,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.1,0.0,0.0,0.1,0.0,0.0,0.1,0.0,0.0,0.0,0.0,0.0,0.0,0.1,0.1,0.0,0.0,0.1,0.0,0.0,0.0,0.0,0.1,0.0,0.0,0.0,0.0,0.0,0.0,0.0
react,native,0.3,0.2,0.2,0.1,0.2,0.1,0.2,0.1,0.1,0.2,0.3,0.3,0.2,0.3,0.3,0.1,0.2,0.1,0.2,0.2,0.0,0.2,0.1,0.1,0.1,0.2,0.2,0.1,0.2,0.2,0.2,0.1,0.2,0.1,0.2,0.5,0.2,0.2,0.2,0.1,0.3,0.1,0.1,0.2,0.0,0.7,0.2,0.2,0.1,0.1,0.1,0.2,0.1,0.1,0.1,0.1,0.2,0.0,0.2,0.2,0.0,0.2,0.0,0.0,0.2,0.1,0.0,0.1,0.2,0.0,0.1,0.1,0.2,0.1,0.2,0.1,0.2,0.1,0.2,0.2
react,shadow,0.1,0.2,0.1,0.1,0.2,0.1,0.1,0.0,0.2,0.1,0.2,0.2,0.1,0.0,0.1,0.0,0.0,0.1,0.1,0.1,0.1,0.0,0.1,0.1,0.1,0.1,0.0,0.1,0.1,0.1,0.1,0.1,0.1,0.0,0.1,0.0,0.1,0.1,0.1,0.1,0.0,0.0,0.2,0.0,0.1,0.0,0.1,0.1,0.0,0.0,0.0,0.1,0.0,0.1,0.1,0.0,0.1,0.0,0.1,0.1,0.0,0.0,0.1,0.0,0.1,0.0,0.1,0.0,0.0,0.1,0.0,0.0,0.0,0.1,0.0,0.1,0.1,0.0,0.1,0.0
react,frame,0.1,0.1,0.1,0.0,0.0,0.1,0.1,0.1,0.0,0.0,0.1,0.1,0.1,0.0,0.1,0.0,0.1,0.0,0.0,0.0,0.0,0.0,0.1,0.1,0.0,0.1,0.1,0.0,0.1,0.1,0.1,0.0,0.0,0.1,0.1,0.0,0.1,0.0,0.0,0.0,0.1,0.0,0.2,0.1,0.0,0.1,0.0,0.1,0.0,0.0,0.1,0.1,0.0,0.1,0.1,0.1,0.1,0.2,0.0,0.1,0.1,0.1,0.0,0.1,0.0,0.0,0.1,0.0,0.1,0.0,0.0,0.1,0.1,0.0,0.0,0.0,0.1,0.0,0.1,0.1
```

</details>
