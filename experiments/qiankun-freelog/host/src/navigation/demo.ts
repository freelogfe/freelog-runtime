// 只有本地样本带这块面板。原生链接和表单没有绑定路由器，脚本用沙盒实际提供的窗口。
export function showNavigationLab(slot: HTMLElement, view: WindowProxy, vue: boolean, name: string) {
  const panel = document.createElement('details')
  panel.className = 'navigation-lab'
  panel.dataset.lab = name
  const link = vue ? '/lines/2?lang=zh#verse' : 'version'
  const target = vue ? '/credits' : '/parent'
  panel.innerHTML = `
    <summary>原生导航实验</summary>
    <div class="nav-tools">
      <a data-plain href="${link}">普通链接</a>
      <a data-doc href="/api.html">独立 HTML</a>
      <a data-external href="https://outside.invalid/">跨站链接</a>
    </div>
    <form action="${target}" method="get">
      <input name="q" value="夜航" required aria-label="导航测试关键词">
      <button name="by" value="button">GET</button>
      <button formmethod="post">POST</button>
    </form>
    <div class="nav-tools">
      <button data-direct>form.submit()</button>
      <button data-reload>仅刷新此插件</button>
    </div>
    <div class="nav-tools" data-api>
      <button data-navigate>navigate()</button>
      <button data-back>back()</button>
      <button data-forward>forward()</button>
    </div>
    <output aria-live="polite"></output>`
  const output = panel.querySelector('output')!
  const notice = (message: string) => { output.textContent = message }
  const form = panel.querySelector('form')!
  const button = (selector: string, run: () => void) => {
    panel.querySelector<HTMLButtonElement>(selector)!.onclick = run
  }
  button('[data-direct]', () => form.submit())
  button('[data-reload]', () => view.location.reload())
  const api = view.navigation
  function show() {
    const { pathname, search, hash } = view.location
    notice(name + ' · ' + pathname + search + hash + ' · ' + view.history.length + ' 条')
  }
  if (api) {
    const observe = (result: NavigationResult) => {
      void result.finished?.catch(error => notice(error.message))
    }
    button('[data-navigate]', () => observe(api.navigate(target + '?via=api')))
    button('[data-back]', () => observe(api.back()))
    button('[data-forward]', () => observe(api.forward()))
    api.addEventListener('currententrychange', show)
  } else panel.querySelector('[data-api]')?.remove()
  view.addEventListener('popstate', show)
  show()
  slot.append(panel)
  return {
    notice,
    remove() {
      api?.removeEventListener('currententrychange', show)
      view.removeEventListener('popstate', show)
      panel.remove()
    },
  }
}
