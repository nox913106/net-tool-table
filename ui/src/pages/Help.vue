<script setup>
/* 使用說明 (#/help, #/help/<section>). The texts are in frontend/assets/js/help-zh.js and help-en.js. */
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { _t, Icon } from '../tt.js';
import Btn from '../parts/Btn.vue';
import PageHead from '../parts/PageHead.vue';
import SearchBox from '../parts/SearchBox.vue';

const props = defineProps({ anchor: String, sections: Array, jarvis: Boolean, videos: Boolean });

// 賈維斯 is not part of a standalone copy: nor is what is written about it — sections and items with jarvis: true, and
// <span data-jarvis> inside a text
const here = x => !x.jarvis || props.jarvis;
const box = document.createElement('template');
function item({ h, b }) {
  box.innerHTML = b;
  if (!props.jarvis) box.content.querySelectorAll('[data-jarvis]').forEach(x => x.remove());
  return { h, html: box.innerHTML, text: (h + box.content.textContent).toLowerCase(), open: true };
}
const secs = reactive(props.sections.filter(here).map(s => ({
  id: s.id, icon: s.icon, title: s.title, intro: s.intro, text: (s.title + ' ' + (s.intro || '')).toLowerCase(), items: s.items.filter(here).map(item),
})));

const q = ref('');
const words = computed(() => q.value.trim().toLowerCase().split(/\s+/).filter(Boolean));
const has = text => words.value.every(w => text.includes(w));
const hit = (s, it) => has(it.text) || has(s.text);            // every item of a section whose title fits; without words: all
const any = s => s.items.some(it => hit(s, it));
watch(words, list => { if (list.length) for (const s of secs) for (const it of s.items) if (hit(s, it)) it.open = true; });

const setAll = open => { for (const s of secs) for (const it of s.items) it.open = open; };
const at = id => document.getElementById('help-' + id);
async function jump(s) {
  history.replaceState(null, '', '#/help/' + s.id);
  s.items.forEach(it => { it.open = true; });
  await nextTick();
  at(s.id).scrollIntoView({ behavior: 'smooth', block: 'start' });
}
onMounted(() => {
  if (secs.some(s => s.id === props.anchor)) requestAnimationFrame(() => at(props.anchor)?.scrollIntoView({ block: 'start' }));   // after route() went to the top
});
</script>

<template>
  <PageHead icon="help" :title="_t('使用說明')"
    :desc="_t('依功能分類說明每一個頁面；卡片的每個標示、欄位、按鈕與選項在「看板上的卡片」「卡片編輯視窗」「子任務」「任務視窗」「留言」各節，編號規則在「卡片編號規則」。')" />
  <div class="help-tools">
    <SearchBox v-model="q" :label="_t('搜尋說明')" :placeholder="_t('搜尋說明…')" />
    <Btn @click="setAll(true)">{{ _t('全部展開') }}</Btn>
    <Btn @click="setAll(false)">{{ _t('全部收合') }}</Btn>
    <Btn v-if="videos" icon="play" href="#/tutorials">{{ _t('教學影片') }}</Btn>
  </div>
  <div class="help-wrap">
    <nav class="help-toc" :aria-label="_t('目錄')">
      <a v-for="s in secs" :key="s.id" class="help-toc-item" :href="'#/help/' + s.id" :hidden="!any(s)" @click.prevent="jump(s)"><span><Icon :name="s.icon" /></span>{{ s.title }}</a>
    </nav>
    <div class="help-body">
      <section v-for="s in secs" :id="'help-' + s.id" :key="s.id" class="help-sec" :hidden="!any(s)">
        <h2><span class="help-ico"><Icon :name="s.icon" /></span>{{ s.title }}</h2>
        <p v-if="s.intro" class="help-intro">{{ s.intro }}</p>
        <!-- @toggle: opened or closed by hand -->
        <details v-for="(it, i) in s.items" :key="i" class="help-item" :open="it.open" :hidden="!hit(s, it)" @toggle="it.open = $event.target.open">
          <summary>{{ it.h }}</summary>
          <div class="help-text" v-html="it.html" />
        </details>
      </section>
      <p class="hint" :hidden="secs.some(any)">{{ _t('找不到符合的說明。') }}</p>
    </div>
  </div>
</template>
