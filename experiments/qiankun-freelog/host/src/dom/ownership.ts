// 节点本身始终是浏览器对象。只在插件存活期覆盖一次 Node 的读取和监听入口。
type Callback = EventListenerOrEventListenerObject
export type Listen = (type: string, callback: Callback, options?: boolean | AddEventListenerOptions) => void
type Methods = { addEventListener: Listen; removeEventListener: Listen }
type Owner = { view?: Document; lifetime: AbortController }
const roots = new WeakMap<Node, Owner>()
const created = new WeakMap<Node, Owner>()

function ownerOf(node: Node) {
  let origin: Owner | undefined
  for (let cur: Node | null = node; cur; cur = cur instanceof ShadowRoot ? cur.host : cur.parentNode) {
    const mounted = roots.get(cur)
    if (mounted) return mounted
    origin ??= created.get(cur)
  }
  // 插入另一应用后以当前物理位置为准。未挂载的工厂产物仍有创建者。
  return !node.isConnected && origin?.view ? origin : undefined
}

function accepts(event: Event, owner: Owner) {
  // 派发过程中回调可能已移除节点。优先使用浏览器在派发开始时确定的路径。
  for (const target of event.composedPath()) {
    if (!(target instanceof Node)) continue
    const found = roots.get(target)
    if (found) return found === owner
  }
  const target = event.target
  if (target === document && event.type === 'selectionchange') {
    const focus = document.getSelection()?.focusNode ?? document.activeElement
    return !!focus && ownerOf(focus) === owner
  }
  // resize、visibilitychange、直接发给 window / document 的自定义事件没有节点来源。
  return !(target instanceof Node) || target === document || ownerOf(target) === owner
}

// 同一原始函数可在不同插件、目标、事件阶段重复使用。弱键避免账本长期持有已删除的节点。
type Registration = { listener: EventListener; signal: AbortSignal }
const records = new WeakMap<EventTarget, WeakMap<Callback, Map<string, Registration>>>()

function listen(owner: Owner, target: EventTarget, methods: Methods, key: keyof Methods,
  type: string, callback: Callback, options?: boolean | AddEventListenerOptions) {
  if (!callback) return
  const opts = typeof options === 'boolean' ? { capture: options } : options
  const capture = !!opts?.capture
  const id = (capture ? '+' : '-') + type
  const callbacks = records.get(target) ?? new WeakMap<Callback, Map<string, Registration>>()
  const registrations = callbacks.get(callback) ?? new Map<string, Registration>()
  const previous = registrations.get(id)
  if (key === 'removeEventListener') {
    registrations.delete(id)
    methods.removeEventListener(type, previous?.listener ?? callback, capture)
    return
  }
  const lifetime = owner.lifetime.signal
  if (lifetime.aborted || opts?.signal?.aborted || (previous && !previous.signal.aborted)) return
  const signal = opts?.signal ? AbortSignal.any([lifetime, opts.signal]) : lifetime
  const once = opts?.once
  const listener = (event: Event) => {
    if (!accepts(event, owner)) return
    // 不能把 once 直接交给原生目标，兄弟实例的事件会提前消耗它。
    if (once) {
      registrations.delete(id)
      methods.removeEventListener(type, listener, capture)
    }
    if (typeof callback === 'function') callback.call(target, event)
    else callback.handleEvent(event)
  }
  methods.addEventListener(type, listener, { capture, passive: opts?.passive, signal })
  registrations.set(id, { listener, signal })
  callbacks.set(callback, registrations)
  records.set(target, callbacks)
}

let users = 0
let restore: (() => void) | undefined
function install() {
  const proto = Node.prototype
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'ownerDocument')!
  const rawAdd = proto.addEventListener
  const rawRemove = proto.removeEventListener
  const rawClone = proto.cloneNode
  const read = function(this: Node) {
    const real = descriptor.get!.call(this)
    return real === document ? ownerOf(this)?.view ?? real : real
  }
  const clone = function(this: Node, deep?: boolean) {
    const copy = rawClone.call(this, deep)
    const owner = ownerOf(this)
    if (owner) created.set(copy, owner)
    return copy
  }
  // 不改 EventTarget，保留 Window、Document、Worker 和普通 EventTarget 各自的行为。
  function intercept(key: keyof Methods) {
    const original = Object.getOwnPropertyDescriptor(proto, key)
    const handler = function(this: Node, type: string, callback: Callback, options?: boolean | AddEventListenerOptions) {
      const owner = ownerOf(this)
      const methods = { addEventListener: rawAdd.bind(this), removeEventListener: rawRemove.bind(this) }
      if (!owner) return methods[key](type, callback, options)
      listen(owner, this, methods, key, type, callback, options)
    }
    Object.defineProperty(proto, key, { configurable: true, writable: true, value: handler })
    return () => {
      if (proto[key] !== handler) return
      if (original) Object.defineProperty(proto, key, original)
      else Reflect.deleteProperty(proto, key)
    }
  }
  const removeAdd = intercept('addEventListener')
  const removeRemove = intercept('removeEventListener')
  Object.defineProperty(proto, 'ownerDocument', { ...descriptor, get: read })
  proto.cloneNode = clone
  return () => {
    removeAdd()
    removeRemove()
    if (proto.cloneNode === clone) proto.cloneNode = rawClone
    if (Object.getOwnPropertyDescriptor(proto, 'ownerDocument')?.get === read) {
      Object.defineProperty(proto, 'ownerDocument', descriptor)
    }
  }
}

const factories = new Set(['createElement', 'createElementNS', 'createTextNode', 'createComment',
  'createDocumentFragment', 'importNode', 'createProcessingInstruction'])

export function createOwnership() {
  const owner: Owner = { lifetime: new AbortController() }
  const wrappers = new Map<string, { raw: Function; wrapper: Function }>()
  let container: HTMLElement | undefined
  let layer: HTMLElement | undefined
  if (++users === 1) restore = install()

  function register(root: HTMLElement) {
    if (container && container !== root) roots.delete(container)
    container = root
    roots.set(root, owner)
  }

  function globals(target: EventTarget, methods: Methods): Methods {
    return {
      addEventListener: (...args) => listen(owner, target, methods, 'addEventListener', ...args),
      removeEventListener: (...args) => listen(owner, target, methods, 'removeEventListener', ...args),
    }
  }
  function detach() {
    owner.lifetime.abort()
    if (container) roots.delete(container)
    if (layer) {
      roots.delete(layer)
      layer.remove()
      if (!stack?.childElementCount) {
        stack?.remove()
        stack = undefined
      }
    }
    layer = container = undefined
  }
  return {
    globals,
    register,
    document(view: Document) { owner.view = view },
    // 保留 qiankun 自己的工厂、body、head 与动态资源处理；只登记它实际返回的节点。
    get(target: Document, key: PropertyKey) {
      const raw = Reflect.get(target, key, target)
      if (typeof key !== 'string' || typeof raw !== 'function' ||
        (!factories.has(key) && key !== 'querySelector' && key !== 'getElementById')) return raw
      const cached = wrappers.get(key)
      if (cached && cached.raw === raw) return cached.wrapper
      const wrapper = (...args: unknown[]) => {
        if (key === 'querySelector' || key === 'getElementById') {
          if (key === 'getElementById' && args[0] === '') return null
          const selector = key === 'querySelector' ? args[0] : '#' + CSS.escape(String(args[0]))
          if (container && typeof selector === 'string' && selector !== 'body' && selector !== 'head') {
            for (const root of [container, layer]) {
              if (!root) continue
              for (const match of Array.from(root.querySelectorAll(selector))) {
                if (ownerOf(match) === owner) return match
              }
            }
            if (selector === '#overlay-root') return layer
            return null
          }
          return Reflect.apply(raw, target, args)
        }
        const node = Reflect.apply(raw, target, args) as Node
        created.set(node, owner)
        return node
      }
      wrappers.set(key, { raw, wrapper })
      return wrapper
    },
    attach(root: HTMLElement, name: string) {
      if (owner.lifetime.signal.aborted) owner.lifetime = new AbortController()
      register(root)
      // 单独的命名浮层出口。普通 body 继续指向 qiankun 容器。
      if (!stack) {
        stack = document.createElement('div')
        stack.className = 'fl-layers'
        document.body.append(stack)
      }
      layer = document.createElement('div')
      layer.dataset.name = name
      layer.dataset.domLayer = name
      roots.set(layer, owner)
      stack.append(layer)
      return layer
    },
    detach,
    dispose() {
      detach()
      owner.view = undefined
      wrappers.clear()
      if (--users === 0) {
        restore?.()
        restore = undefined
      }
    },
  }
}

let stack: HTMLElement | undefined
