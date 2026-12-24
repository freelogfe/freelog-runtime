<script setup>
import { nextTick, ref } from 'vue'

const { sdk } = defineProps({ sdk: Object })
const { self, plugins } = sdk
const slots = new Map()
const cards = ref(plugins.slice())
const report = ref()
const error = ref('')
const adding = ref(false)
const waveform = Array.from({ length: 94 }, (_, i) =>
  (5 + 90 * Math.abs(Math.sin(i / 9) * Math.cos(i / 3.8))) * (0.5 + 0.5 * Math.sin(i * 1.84) ** 2)
)

async function open() {
  await Promise.all([
    sdk.readPackage().then(result => { report.value = result }),
    ...plugins.map((plugin, i) => sdk.mountPlugin(plugin.nid, slots.get(i))),
  ])
}

async function duplicate() {
  adding.value = true
  const i = cards.value.push(plugins[0]) - 1
  await nextTick()
  try {
    await sdk.mountPlugin(plugins[0].nid, slots.get(i))
  } catch (e) {
    error.value = e.message
  } finally {
    adding.value = false
  }
}
defineExpose({ open })
</script>

<template>
  <section class="cover" :data-exhibit="self.exhibitId">
    <div>
      <div class="eyebrow">FREELOG　/　MUSIC　　 ·　　 VUE 3 主题</div>
      <h2>{{ self.articleName }} <small>v{{ self.version }}</small></h2>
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
  <div class="heading">
    <h3>直接插件依赖 <span>{{ plugins.length }}</span></h3>
    <button v-if="plugins.length" id="duplicate" :disabled="adding || !report" @click="duplicate">
      ＋ 再挂载首个插件
    </button>
  </div>
  <div v-if="error" role="alert">{{ error }}</div>
  <div class="grid">
    <div v-for="(card, i) in cards" :key="i" :ref="el => el ? slots.set(i, el) : slots.delete(i)"
      class="slot" :data-slot="card.nid"></div>
  </div>
</template>
