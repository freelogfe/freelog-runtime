import './chapter.css'

export function chapter(number) {
  return { number, title: ['海上的灯', '夜航', '归港'][(number - 1) % 3] }
}
