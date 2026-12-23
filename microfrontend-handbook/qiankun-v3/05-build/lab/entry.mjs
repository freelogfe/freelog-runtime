// E3 受控教学格式。仅解析一个独立模板、若干静态样式和唯一入口。
export async function text(url, signal) {
  const response = await fetch(url, { signal })
  if (!response.ok) throw Error('HTTP ' + response.status + ' ' + url)
  const stream = response.body.pipeThrough(new TextDecoderStream())
  let body = ''
  for await (const chunk of stream) body += chunk
  return { body, url: response.url }
}

export async function entry(url, signal) {
  const source = await text(url, signal)
  const doc = new DOMParser().parseFromString(source.body, 'text/html')
  const scripts = doc.querySelectorAll('script')
  const template = doc.querySelector('template')
  if (scripts.length !== 1 || !scripts[0].matches('script[entry][src]') || !template)
    throw Error('需要一个 template 和唯一的外部 entry 脚本')
  const script = scripts[0]
  if (!['', 'module'].includes(script.type) || script.async || script.defer)
    throw Error('本例只演示普通脚本和 module 入口，不接受多脚本队列')
  const base = new URL(doc.querySelector('base[href]')?.getAttribute('href') || '', source.url)
  const styles = Array.from(doc.querySelectorAll('style,link[rel=stylesheet]'), node =>
    node.localName === 'style' ? node.textContent :
      text(new URL(node.getAttribute('href'), base), signal).then(x => x.body))
  return {
    template: template.content,
    styles: await Promise.all(styles),
    url: new URL(script.getAttribute('src'), base).href,
    format: script.type || 'classic'
  }
}
