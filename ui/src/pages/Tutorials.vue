<script setup>
/* 教學影片 (#/tutorials, #/tutorials/<id>): the list and which video is chosen. The player: TutorialStage.vue. */
import { computed, nextTick, onBeforeUnmount, reactive, ref } from 'vue';
import { _t } from '../tt.js';
import Btn from '../parts/Btn.vue';
import PageHead from '../parts/PageHead.vue';
import SearchBox from '../parts/SearchBox.vue';
import TutorialStage from './TutorialStage.vue';

const props = defineProps({ want: String, fetchList: Function });   // fetchList: also tells the menu whether there are videos

const list = ref(null);                          // null: not here yet
const error = ref('');
const now = reactive({ i: -1, play: false, turn: 0 });   // turn: choosing the same video again starts it again
const stage = ref(null);
const items = computed(() => list.value?.items || []);
const none = computed(() => {                    // what is said instead of the list
  if (error.value) return error.value;
  if (!list.value || items.value.length) return '';
  return !list.value.linked ? _t('連線到伺服器後，這裡會顯示伺服器的教學影片。')
    : list.value.manage ? _t('還沒有影片：請到後台「教學影片」上傳。') : _t('還沒有教學影片。');
});

const q = ref('');
const fold = s => (s || '').normalize('NFKC').toLowerCase();
const words = computed(() => fold(q.value).trim().split(/\s+/).filter(Boolean));
const hit = it => { const text = fold(it.title + ' ' + (it.desc || '')); return words.value.every(w => text.includes(w)); };

const no = i => String(i + 1).padStart(2, '0');
const time = s => (s || s === 0 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '');

async function show(i, play) {
  Object.assign(now, { i, play, turn: now.turn + 1 });
  history.replaceState(null, '', '#/tutorials/' + items.value[i].id);
  if (!play || !matchMedia('(max-width: 1000px)').matches) return;
  await nextTick();
  stage.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

let here = true;
onBeforeUnmount(() => { here = false; });
props.fetchList().then(got => {
  if (!here) return;
  list.value = got;
  if (!got.items.length) return;
  const i = got.items.findIndex(x => x.id === props.want);
  show(Math.max(0, i), false);
  if (i < 0) history.replaceState(null, '', '#/tutorials');
}, e => { error.value = e.message; });
</script>

<template>
  <PageHead icon="play" :title="_t('教學影片')" :desc="_t('每個功能一支短片。要看步驟說明，請打開播放器的字幕。')">
    <Btn icon="settings" href="/admin#tutorials" :hidden="!list?.manage">{{ _t('管理影片') }}</Btn>
  </PageHead>
  <p class="hint tut-note" :hidden="!list?.offline">{{ list?.offline ? _t('目前連不到伺服器：已下載過的影片仍可以看。') : '' }}</p>
  <div class="tut-wrap">
    <p v-if="none" class="hint">{{ none }}</p>
    <template v-else>
      <div ref="stage" class="tut-stage">
        <TutorialStage v-if="now.i >= 0" :key="now.turn" :item="items[now.i]" :play="now.play" :first="!now.i" :last="now.i === items.length - 1"
          @go="show(now.i + $event, true)" @here="items[now.i].here = true" />
      </div>
      <div class="tut-side">
        <SearchBox v-model="q" :label="_t('搜尋影片')" :placeholder="_t('搜尋影片…')" />
        <p class="hint" :hidden="!items.length || items.some(hit)">{{ _t('找不到符合的影片。') }}</p>
        <ol class="tut-list">
          <li v-for="(it, i) in items" :key="it.id" :hidden="!hit(it)">
            <button type="button" class="tut-item" :class="{ on: i === now.i }" :aria-current="i === now.i ? 'true' : null" @click="show(i, true)">
              <span class="tut-no">{{ no(i) }}</span><span class="tut-name">{{ it.title }}</span><span class="tut-time">{{ time(it.seconds) }}</span>
            </button>
          </li>
        </ol>
      </div>
    </template>
  </div>
</template>
