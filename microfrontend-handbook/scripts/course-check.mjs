import path from 'node:path'

const lessons = Array.from({ length: 23 }, (_, i) => {
  const part = i < 8 ? 'foundations' : i < 12 ? 'architecture' : i < 18 ? 'microapp' : 'freelog'
  return part + '/' + String(i + 1).padStart(2, '0') + '.md'
})

export function checkCourse(pages) {
  const errors = []
  const home = pages.get('README.md') ?? ''
  for (const [i, file] of lessons.entries()) {
    const body = pages.get(file)
    if (!body) { errors.push('缺课 ' + file); continue }
    if (!home.includes('](' + file + ')')) errors.push('首页缺少 ' + file)
    if (!body.startsWith('# ' + path.posix.basename(file, '.md') + ' ')) errors.push('标题编号不符 ' + file)
    for (const [label, target] of [['上一课', lessons[i - 1]], ['下一课', lessons[i + 1]]]) {
      const links = [...body.matchAll(/\[(上一课|下一课)[^\]\n]*\]\(([^)\n]+)\)/g)]
        .filter(m => m[1] === label)
        .map(m => path.posix.join(path.posix.dirname(file), m[2]))
      if (links.length !== (target ? 1 : 0) || links[0] !== target) errors.push(file + ' 的' + label + '链接不唯一或不连续')
    }
  }
  return errors
}
