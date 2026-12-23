// E6 插件内部位置，刻意不读写 window.history。
export function pages(start, display) {
  let sequence = 0, at = 0
  const entries = [start]
  return {
    read: () => entries[at],
    async push(next, guard = () => true) {
      const mine = ++sequence
      if (!await guard(next) || mine !== sequence) return false
      entries.splice(at + 1)
      entries.push(next)
      display(entries[++at])
      return true
    },
    go(offset) {
      ++sequence
      if (!Number.isInteger(offset) || !offset || !(at + offset in entries)) return
      at += offset
      display(entries[at])
    },
    stop() { ++sequence }
  }
}
