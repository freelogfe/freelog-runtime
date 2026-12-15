// One browser history, two independent views. No routing library is involved.
const chapter = () => new URLSearchParams(location.search).get('chapter') || '1'
const vueValue = Vue.ref(chapter())
const current = document.getElementById('history-snapshot')
const root = ReactDOM.createRoot(document.getElementById('history-react'))
Vue.createApp({ render: () => Vue.h('span', 'Vue 章节 ' + vueValue.value) }).mount('#history-vue')
let pops = 0
let pushed = false
function show(reason) {
  current.textContent = JSON.stringify({ reason, chapter: chapter(), state: history.state, pops }, null, 2)
}
function sync(reason) {
  vueValue.value = chapter()
  root.render(React.createElement('span', null, 'React 章节 ' + chapter()))
  show(reason)
}
function move(next, method, notify) {
  const url = new URL(location.href)
  url.searchParams.set('chapter', next)
  history[method]({ ...history.state, chapter: next }, '', url)
  if (notify) sync(method + ' + 通知')
  else show(method + '，未通知')
}
document.getElementById('history-push').onclick = () => {
  move('2', 'pushState', false)
  pushed = true
}
document.getElementById('history-replace').onclick = () => {
  if (pushed) move('3', 'replaceState', true)
}
document.getElementById('history-back').onclick = () => {
  // On an untouched lab page, don't navigate back out of the lab.
  if (pushed && history.state?.chapter === '3') history.back()
}
window.addEventListener('popstate', () => { pushed = false; pops++; sync('popstate') })
sync('初始位置')
