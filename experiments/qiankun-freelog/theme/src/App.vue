<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from 'vue'
import { openPanel } from '../../shared/native.ts'
import type { AppSDK, PackageReport } from '../../shared/contracts.ts'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { pages } from './router.ts'
import LyricPlugin from './LyricPlugin.vue'

const { sdk, message } = defineProps<{ sdk: AppSDK; message?: string }>()
const notice = ref(message)
async function setMessage(value?: string) {
  notice.value = value
  await nextTick()
}
const { self, plugins } = sdk
const route = useRoute()
const slots = new Map<number, HTMLElement>()
function setSlot(index: number, el: unknown) {
  if (el instanceof HTMLElement) slots.set(index, el)
  else slots.delete(index)
}

function slot(index: number) {
  const target = slots.get(index)
  if (!target) throw Error('未找到插件容器')
  return target
}
const cards = ref(plugins.slice())
const report = ref<PackageReport>()
const error = ref('')
const panel = ref<HTMLElement>()
const visible = ref(false)
let cleanup: (() => void) | undefined
function togglePanel() {
  if (visible.value) cleanup?.()
  else if (panel.value) cleanup = openPanel(panel.value, sdk)
  visible.value = !visible.value
}
onBeforeUnmount(() => { if (visible.value) cleanup?.() })
const adding = ref(false)
const waveform = Array.from({ length: 94 }, (_, i) =>
  (5 + 90 * Math.abs(Math.sin(i / 9) * Math.cos(i / 3.8))) * (0.5 + 0.5 * Math.sin(i * 1.84) ** 2)
)

async function open() {
  if (self.type === '插件') {
    report.value = await sdk.readPackage()
    return
  }
  await Promise.all([
    sdk.readPackage().then(result => { report.value = result }),
    ...plugins.map((plugin, i) => sdk.mountPlugin(plugin.nid, slot(i))),
  ])
}

async function duplicate() {
  adding.value = true
  const i = cards.value.push(plugins[0]) - 1
  await nextTick()
  try {
    await sdk.mountPlugin(plugins[0].nid, slot(i))
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    adding.value = false
  }
}
defineExpose({ open, setMessage })
</script>

<template>
  <LyricPlugin v-if="self.type === '插件'" :sdk="sdk" />
  <template v-else>
  <nav class="theme-nav" aria-label="主题路由">
    <strong>B · 主题路由</strong>
    <RouterLink v-for="page in pages" :key="page.path" :to="page.path">{{ page.label }}</RouterLink>
    <span>Vue Router · 当前路径 <code :data-theme-path="route.path">{{ route.fullPath }}</code></span>
  </nav>
  <section class="cover" :data-exhibit="self.exhibitId">
    <div>
      <div class="eyebrow">FREELOG　/　MUSIC　　 ·　　 VUE 3 主题</div>
      <RouterView :title="self.articleName" :version="self.version" />
      <div v-if="notice" data-notice>{{ notice }}</div>
      <div class="identity">展品 {{ self.exhibitId }}　 ·　 根 NID {{ self.nid }}</div>
      <details v-if="report" class="manifest" data-report="theme">
        <summary>已核对 {{ report.assets.length }} 个入口文件</summary>
        <div v-for="asset in report.assets" :key="asset.name">{{ asset.name }} · {{ asset.bytes }} B</div>
      </details>
      <p v-else>正在读取主题包…</p>
    </div>
    <svg aria-hidden="true" viewBox="0 0 380 112">
      <rect v-for="(h, i) in waveform" :key="i" :x="i * 4" :y="56 - h/2" :height="h" width="2.6" rx="1.3"/>
    </svg>
  </section>
  <button class="native-open" :aria-expanded="visible" @click="togglePanel">
    {{ visible ? '收起主题资源' : '验证主题资源 · 图像、字体、Worker 与音视频' }}
  </button>
  <div ref="panel" class="native-box" :hidden="!visible"></div>
  <div class="heading">
    <h3>直接插件 <span>{{ plugins.length }}</span></h3>
    <button v-if="plugins.length" id="duplicate" :disabled="adding || !report" @click="duplicate">
      ＋ 再挂载首个插件
    </button>
  </div>
  <div v-if="error" role="alert">{{ error }}</div>
  <div class="grid">
    <div v-for="(card, i) in cards" :key="i" :ref="el => setSlot(i, el)"
      class="slot" :data-slot="card.nid"></div>
  </div>
  </template>
</template>
