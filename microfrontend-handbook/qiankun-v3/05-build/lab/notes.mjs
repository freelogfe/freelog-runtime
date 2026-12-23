import { page } from './store.mjs'
window.notesEvaluated = (window.notesEvaluated || 0) + 1
export function note() { return '批注 · ' + page }
