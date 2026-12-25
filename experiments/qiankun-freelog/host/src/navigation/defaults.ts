import type { createSessionHistory } from './session.ts'

type Session = ReturnType<typeof createSessionHistory>
type Owner = { direct: (form: HTMLFormElement) => void; follow: (href: string) => void; block: (reason: string) => void }
const owners = new WeakMap<Node, Owner>()
let mounted = 0
let restore: (() => void) | undefined

function ownerOf(node: Node | null) {
  for (let cursor = node; cursor; cursor = cursor instanceof ShadowRoot ? cursor.host : cursor.parentNode) {
    const owner = owners.get(cursor)
    if (owner) return owner
  }
}

// 二次兜底。停止冒泡的链接和 form.submit() 可以跳过容器的 click / submit 监听。
function onNavigate(event: NavigateEvent) {
  const source = event.sourceElement
  if (!source || event.defaultPrevented || event.downloadRequest != null || event.navigationType === 'traverse') return
  const owner = ownerOf(source)
  if (!owner) return
  if (!event.cancelable) return owner.block('浏览器不允许取消这次导航')
  event.preventDefault()
  if (source instanceof HTMLAnchorElement || source instanceof HTMLAreaElement) {
    owner.follow(source.getAttribute('href') ?? '')
    return
  }
  // 直接提交没有 submitter。浏览器已构造表单数据，不能再构造一次、重复触发 formdata。
  if (source instanceof HTMLFormElement && !event.formData && source.method === 'get') {
    const action = source.getAttribute('action') ?? ''
    const destination = new URL(event.destination.url)
    owner.follow(action.split(/[?#]/)[0] + destination.search + destination.hash)
    return
  }
  owner.block('未执行跨文档提交')
}

function submit(owner: Owner, form: HTMLFormElement, button: HTMLElement | null, current: string) {
  const method = (button?.getAttribute('formmethod') ?? form.method).toLowerCase()
  if (method !== 'get') return owner.block('仅接管 GET，未发送请求正文')
  const action = button?.getAttribute('formaction') ?? form.getAttribute('action')
  const url = new URL(action || current, current)
  const params = new URLSearchParams()
  for (const [name, value] of new FormData(form, button)) {
    if (typeof value !== 'string') return owner.block('文件提交需要独立处理')
    params.append(name, value)
  }
  url.search = params.toString()
  owner.follow(url.href)
}

function installFallback() {
  if (window.navigation && typeof NavigateEvent !== 'undefined' && 'sourceElement' in NavigateEvent.prototype) {
    window.navigation.addEventListener('navigate', onNavigate)
    return () => window.navigation.removeEventListener('navigate', onNavigate)
  }
  // 缺少 sourceElement 时，仅补齐直接 submit()，普通页面的表单走原方法。
  const prototype = HTMLFormElement.prototype
  const original = prototype.submit
  function direct(this: HTMLFormElement) {
    const owner = ownerOf(this)
    if (!owner) return original.call(this)
    owner.direct(this)
  }
  prototype.submit = direct
  return () => { if (prototype.submit === direct) prototype.submit = original }
}

export function bindDefaults(container: HTMLElement, session: Session, report: (reason: string) => void) {
  const owner: Owner = {
    follow(href) {
      try {
        session.location.assign(href)
      } catch (error) {
        report(error instanceof Error ? error.message : '无法处理链接')
      }
    },
    block: report,
    direct(form) { submit(owner, form, null, session.location.href) },
  }
  owners.set(container, owner)
  if (++mounted === 1) restore = installFallback()

  function onClick(event: MouseEvent) {
    if (event.defaultPrevented || !event.cancelable || event.button !== 0 ||
      event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    const path = event.composedPath()
    const link = path.find(node => node instanceof HTMLAnchorElement || node instanceof HTMLAreaElement)
    if (!link || !link.hasAttribute('href') || link.hasAttribute('download') || ownerOf(link) !== owner) return
    if (link.target.toLowerCase() === '_blank') return
    event.preventDefault()
    owner.follow(link.getAttribute('href')!)
  }

  function onSubmit(event: SubmitEvent) {
    const form = event.target
    if (event.defaultPrevented || !event.cancelable || !(form instanceof HTMLFormElement) || ownerOf(form) !== owner) return
    if ((event.submitter?.getAttribute('formmethod') ?? form.method).toLowerCase() === 'dialog') return
    event.preventDefault()
    try {
      submit(owner, form, event.submitter, session.location.href)
    } catch {
      report('表单地址或参数无效')
    }
  }

  // 冒泡阶段尊重 Vue Router、React Router 和业务已执行的 preventDefault。
  container.addEventListener('click', onClick)
  container.addEventListener('submit', onSubmit)
  return () => {
    container.removeEventListener('click', onClick)
    container.removeEventListener('submit', onSubmit)
    owners.delete(container)
    if (--mounted === 0) {
      restore?.()
      restore = undefined
    }
  }
}
