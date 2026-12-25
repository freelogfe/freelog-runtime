import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import ThemePage from './ThemePage.vue'

export const pages = [
  { path: '/', label: '音乐首页' },
  { path: '/albums/42', label: '专辑详情' },
  { path: '/favorites', label: '我的收藏' },
]

// B 和 D 都按普通网站创建 HTML5 路由。两份 Vue 实例只在业务页面上有区别。
export function createAppRouter(lyrics: boolean) {
  const routes: RouteRecordRaw[] = lyrics ? [
    { path: '/', name: '原文', component: { render: () => '沿着潮汐，听风入港。' } },
    { path: '/lines/:id', name: '逐行', component: { render: () => '第 2 行 · 远处有一座灯塔。' } },
    { path: '/credits', name: '署名', component: { render: () => '词作 · 声音档案馆' } },
  ] : [
    { path: '/', name: 'home', component: ThemePage },
    { path: '/albums/:id', name: 'album', component: ThemePage },
    { path: '/favorites', name: 'favorites', component: ThemePage },
    { path: '/:pathMatch(.*)*', name: 'missing', component: ThemePage },
  ]
  return createRouter({ history: createWebHistory(), routes })
}
