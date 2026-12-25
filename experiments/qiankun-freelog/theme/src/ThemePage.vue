<script setup lang="ts">
import { RouterLink, useRoute } from 'vue-router'
defineProps<{ title: string; version: string }>()
const route = useRoute()
</script>

<template>
  <template v-if="route.name === 'album'">
    <h2>夜航 <small>专辑 #{{ route.params.id }}</small></h2>
    <div class="tracklist">01　港口的风　 ·　 02　晚潮　 ·　 03　灯塔</div>
  </template>
  <template v-else-if="route.name === 'favorites'">
    <h2>我的收藏 <small>1 张专辑</small></h2>
    <RouterLink class="tracklist" to="/albums/42">夜航　·　3 首歌曲 →</RouterLink>
  </template>
  <h2 v-else-if="route.name === 'home'">{{ title }} <small>v{{ version }}</small></h2>
  <h2 v-else>未找到这个页面</h2>
</template>
