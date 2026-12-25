<script setup lang="ts">
import { ref, onBeforeUnmount } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import type { AppSDK } from '../../shared/contracts.ts'

const { sdk } = defineProps<{ sdk: AppSDK }>()
const depth = sdk.depth ?? 3
const layer = (index: number) => index < 26 ? String.fromCharCode(65 + index) : '第 ' + index + ' 层'
const router = useRouter()
const route = useRoute()
const locked = ref(false)
const blocked = ref(false)
const stopGuard = router.beforeEach(() => {
  blocked.value = locked.value
  return !locked.value
})
onBeforeUnmount(stopGuard)

const child = sdk.plugins[0]
const slot = ref<HTMLElement>()
const busy = ref(false)
const mounted = ref(false)
const error = ref('')
let dispose: (() => Promise<void>) | undefined
async function toggle() {
  if (busy.value || !slot.value || !child) return
  busy.value = true
  error.value = ''
  try {
    if (dispose) {
      await dispose()
      dispose = undefined
    } else {
      dispose = await sdk.mountPlugin(child.nid, slot.value)
    }
    mounted.value = Boolean(dispose)
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : String(reason)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <article class="lyrics" data-report="plugin" :data-instance="sdk.self.instance" :data-nid="sdk.self.nid">
    <strong>{{ layer(depth) }} · Vue Router　{{ sdk.self.articleName }}</strong>
    <div class="lyric-path">
      <code :data-local-path="route.path">{{ route.fullPath }}</code>
      <button aria-label="插件后退" @click="router.back()">←</button>
      <button aria-label="插件前进" @click="router.forward()">→</button>
    </div>
    <nav aria-label="歌词页面">
      <RouterLink to="/">原文</RouterLink>
      <RouterLink to="/lines/2?lang=zh#verse">逐行</RouterLink>
      <RouterLink to="/credits">署名</RouterLink>
    </nav>
    <div class="lyric-text"><RouterView /></div>
    <label><input v-model="locked" type="checkbox" @change="blocked = false"> 导航守卫禁止离开</label>
    <div v-if="blocked" role="status" data-guard>守卫拦截了导航</div>
    <button v-if="child" :disabled="busy" :data-load="!mounted ? child.nid : undefined"
      :data-unload="mounted ? child.nid : undefined" @click="toggle">
      {{ mounted ? '卸载' : '加载' }} {{ layer(depth + 1) }} · {{ child.title }}
    </button>
    <div ref="slot" class="child-container" :data-child="child?.nid"></div>
    <div v-if="error" role="alert">{{ error }}</div>
  </article>
</template>
