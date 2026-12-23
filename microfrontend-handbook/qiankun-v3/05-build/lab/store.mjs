import { caption } from './label.mjs'
export let page = window.page
export const title = () => caption()
export function set(n) { window.page = page = n }
