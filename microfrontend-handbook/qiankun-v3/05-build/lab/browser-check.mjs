import { server } from './serve.mjs'
import { deepStrictEqual as eq } from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
// CDP launch and shutdown adapted from microfrontend-handbook/scripts/check-lab-browser.mjs.
const candidates = [
  process.env.HANDBOOK_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean)
const browserPath = candidates.find(existsSync)
if (!browserPath) throw new Error('未找到本地 Chromium 浏览器，可用 HANDBOOK_BROWSER 指向浏览器可执行文件。')

await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })

const baseUrl = `http://127.0.0.1:${server.address().port}/`
const tempRoot = path.resolve(os.tmpdir())
const profile = mkdtempSync(path.join(tempRoot, 'qiankun-entry-lab-'))
const browser = spawn(browserPath, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', 'about:blank',
], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
let launchError
browser.on('error', error => { launchError = error })
let stderr = ''
browser.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000) })
let socket
let sessionId
let nextId = 0
const requests = new Map()
const errors = []

let evaluate

async function until(predicate, label, timeout = 12000) {
  const limit = Date.now() + timeout
  while (Date.now() < limit) {
    const result = await predicate()
    if (result) return result
    if (launchError) throw launchError
    await delay(60)
  }
  throw new Error(`${label} 超时`)
}
function cdp(method, params = {}, scoped = true) {
  return new Promise((resolve, reject) => {
    const id = ++nextId
    const timer = setTimeout(() => { requests.delete(id); reject(new Error(`${method} 超时`)) }, 12000)
    requests.set(id, { resolve, reject, timer })
    socket.send(JSON.stringify({ id, method, params, ...(scoped && sessionId ? { sessionId } : {}) }))
  })
}

try {
  const activeFile = path.join(profile, 'DevToolsActivePort')
  await until(() => existsSync(activeFile), '浏览器调试端点', 15000)
  const [port, endpoint] = readFileSync(activeFile, 'utf8').trim().split(/\r?\n/)
  socket = new WebSocket(`ws://127.0.0.1:${port}${endpoint}`)
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }) })
  socket.addEventListener('message', event => {
    const message = JSON.parse(String(event.data))
    if (message.method === 'Runtime.exceptionThrown') {
      const detail = message.params.exceptionDetails
      errors.push(detail.exception?.description || detail.text)
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push(message.params.args.map(argument => argument.description || argument.value || argument.type).join(' '))
    }
    if (!message.id) return
    const request = requests.get(message.id)
    if (!request) return
    clearTimeout(request.timer)
    requests.delete(message.id)
    if (message.error) request.reject(new Error(message.error.message))
    else request.resolve(message.result)
  })
  const version = await cdp('Browser.getVersion', {}, false)
  const target = await cdp('Target.createTarget', { url: 'about:blank' }, false)
  sessionId = (await cdp('Target.attachToTarget', { targetId: target.targetId, flatten: true }, false)).sessionId
  await cdp('Runtime.enable')
  await cdp('Page.enable')
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1080, deviceScaleFactor: 1, mobile: false })
  evaluate = async expression => {
    const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
    return result.result.value
  }

  console.log(version.product)
  const go=async (p,ready)=>{await cdp('Page.navigate',{url:baseUrl+p});await until(async()=>{try{return await evaluate(ready)}catch{return false}},p)}
  const ev=evaluate
  const read=()=>ev(`[window.page,...[...document.querySelectorAll('[data-action=page]')].map(n=>+n.dataset.value)]`)
  const click=async sel=>ev(`document.querySelector(${JSON.stringify(sel)}).click()`)
  const expect=async expr=>until(()=>ev(expr),expr,4500)
  const open=async mode=>go('?mode='+mode,"document.body?.dataset.ready==='yes'")
  for (const mode of ['source','esm','classic']) {
    await open(mode)
    eq(await read(),[90,7,42])
    let logs=await ev(`[...document.querySelectorAll('.reader-value')].map(n=>getComputedStyle(n).color)`)
    eq(logs[1],'rgb(0, 100, 92)');eq(logs[1],logs[2])
    eq(logs[0]!==logs[1],true)
    eq(await ev(`[...document.querySelectorAll('[data-action=page]')].every(n=>n.dataset.same==='true')`),true)
    const before=await ev("history.length")
    await click('#A [data-action=next]')
    eq(await read(),[90,8,42])
    for(const [id,page] of [['A',8],['B',42],['A',8]]){
      await click('#'+id+' [data-action=note]')
      await expect(`document.querySelector('#${id} [data-action=text]').textContent==='批注 · ${page}'`)
      eq(await ev(`document.querySelector('#${id} [data-action=text]').dataset.evaluations`),'1')
    }
    await click('#A [data-action=back]'); eq(await read(),[90,7,42])
    await click('#A [data-action=forward]'); eq(await read(),[90,8,42])
    eq(await ev("history.length"),before)
    await click('#A [data-action=late]');await click('#A .close')
    await expect("!document.querySelector('#A [data-action=page]')")
    eq(await read(),[90,42])
    await click('#A .open');await expect("document.querySelector('#A [data-action=page]')?.dataset.value==='7'")
    await click('#release');eq(await read(),[90,7,42])
    await click('#A [data-action=late]');await click('#release')
    await expect("document.querySelector('#A [data-action=page]').dataset.value==='99'")
    eq(await read(),[90,99,42])
    console.log(mode,'OK',logs)
  }
  eq(errors,[])
  const hasElement = !!(await ev("fetch('/versions.json').then(r=>r.json())")).element
  if (!hasElement) console.log('未设置 Element Plus，跳过 Vue 组件测试')
  const modes = hasElement ? ['esm&ui=both','classic&ui=both','esm&ui=vue','esm&ui=react'] : ['esm&ui=react','classic&ui=react']
  for (const mode of modes) {
    await open(mode)
    await expect("document.querySelectorAll('[data-ui=page]').length===2")
    const layers=await ev("[...document.querySelectorAll('.content section')].map(n=>n.id+'-layer')")
    for (const [num,id] of ['A','B'].entries()){
      const prefix='#'+id+' '
      const sel='#'+layers[num]+' '
      const has=s=>expect("!!document.querySelector('"+s+"')")
      const vue=await ev("!!document.querySelector('#"+id+" .el-select__wrapper')")
      await ev(`{let e=document.querySelector('#${id} ${vue?'.el-select__wrapper':'.ant-select-selector'}');e.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));e.click();true}`)
      const options=sel+(vue?'.el-select-dropdown__item':'.ant-select-item-option')
      await has(options)
      await ev(`[...document.querySelectorAll('${options}')].find(x=>x.textContent.trim()==='第 8 页').click()`)
      await expect(`document.querySelector('#${id} [data-ui=page]').textContent==='8'`)
      await click(prefix+'[data-ui=dialog]')
      await has(sel+'[data-ui=note]')
      await expect("document.activeElement.dataset.ui==='note'")
      await click(sel+'[data-ui=done]')
      await expect("!document.querySelector('[data-ui=note]')")
      await click(prefix+'[data-ui=drawer]')
      await has(sel+'[data-ui=catalog]')
      await expect("document.activeElement.dataset.ui==='catalog'")
      await click(sel+'[data-ui=catalog]')
      await expect("!document.querySelector('[data-ui=catalog]')")
    }
    await click('#A [data-ui=dialog]')
    await expect("document.activeElement.dataset.ui==='note'")
    await click('#A .close')
    await expect("document.querySelectorAll('[data-ui=page]').length===1")
    eq(await ev("!!document.getElementById('"+layers[0]+"')"),false)
    eq(await ev("document.querySelector('#B [data-ui=page]').textContent"),'8')
    await click('#A .open')
    await expect("document.querySelector('#A [data-ui=page]')?.textContent==='7'")
    console.log('verified',mode)
  }
  eq(errors,[])
  await open(hasElement ? "esm&ui=both" : "esm&ui=react")
  const stats=await ev(`(async()=>{
    const untilFrame=async predicate=>{
      for(let i=0; i<400; i++){
        if(predicate()) return
        await new Promise(r=>requestAnimationFrame(r))
      }
      throw Error('stress timeout')
    }
    const laps=[]
    const slot=document.querySelector('#A')
    const q=s=>slot.querySelector(s)
    const start=history.length
    for(let i=0;i<20;i++){
      const begin=performance.now()
      q('[data-action=late]').click()
      q('.close').click()
      await untilFrame(()=>!q('[data-action=page]'))
      q('.open').click()
      await untilFrame(()=>q('[data-action=page]')?.dataset.value==='7' && q('[data-ui=page]'))
      document.querySelector('#release').click()
      await new Promise(r=>requestAnimationFrame(r))
      if(q('[data-action=page]').dataset.value!=='7') throw Error('late response leaked')
      laps.push(Math.round(performance.now()-begin))
    }
    return [laps.length,document.querySelectorAll('[id$="-layer"]').length, document.querySelectorAll('.content section').length,history.length-start,Object.keys(window).filter(k=>k.startsWith('__reader_')).length]
  })()`)
  console.log(stats)
  eq(stats,[20,2,2,0,2])
  eq(errors,[])
} catch (error) {
  console.error(error,errors); try{console.error(await evaluate("document.body.innerText.slice(-570)"))}catch{}
  process.exitCode=1
} finally {
  if (socket?.readyState === WebSocket.OPEN) {
    try { await cdp('Browser.close', {}, false) } catch {}
    socket.close()
  }
  if (browser.exitCode === null) {
    await Promise.race([new Promise(resolve => browser.once('exit', resolve)), delay(2000)])
    if (browser.exitCode === null) browser.kill()
  }
  for (const request of requests.values()) clearTimeout(request.timer)


  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
  // Delete only the fresh profile allocated above, after checking its resolved temp boundary.
  const resolved = path.resolve(profile)
  if (path.dirname(resolved) === tempRoot && path.basename(resolved).startsWith('qiankun-entry-lab-')) {
    try { rmSync(resolved, { recursive: true, force: true, maxRetries: 12, retryDelay: 210 }) }
    catch { console.error('临时浏览器配置仍被占用，保留于：' + resolved) }
  }
}
