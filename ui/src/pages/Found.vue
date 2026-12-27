<script setup>
/* What was looked for (#/search/<words>): links and folders, and above them the cards of the board. */
import { computed, onMounted, shallowRef } from 'vue';
import { _t, Icon } from '../tt.js';
import Made from '../parts/Made.vue';
import Cards from './links/Cards.vue';
import Empty from './links/Empty.vue';
import Part from './links/Part.vue';
import { useSite } from './links/site.js';
import Top from './links/Top.vue';
import ViewToggle from './links/ViewToggle.vue';

const props = defineProps({ site: Object, q: String });
const { site } = props, { turn } = useSite(site);
const nodes = computed(() => { void turn.value; return site.search(props.q); });
const cards = shallowRef([]);                      // [{ id, el }]
onMounted(async () => {
  if (site.boardOn) cards.value = (await site.board.searchCards(props.q, 50).catch(() => [])).map(hit);
});
/** A row is drawn by the script of the board, as in the search over the page. */
function hit(r) {
  const el = site.board.cardHit(r), open = () => site.board.openTask(r.id);
  el.tabIndex = 0;
  el.addEventListener('click', open);
  el.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
  return { id: r.id, el };
}
const meta = computed(() => (cards.value.length ? _t('{0} 個連結 · {1} 張卡片', nodes.value.length, cards.value.length) : _t('{0} 筆結果', nodes.value.length)));
</script>

<template>
  <Top :crumbs="[{ name: _t('搜尋') }]" icon="search" :title="_t('「{0}」', q)" :meta="meta"><template v-if="nodes.length" #default><ViewToggle /></template></Top>
  <div>
    <Part v-if="cards.length" icon="kanban" :title="_t('看板卡片（{0}）', cards.length)">
      <div class="kb-hits"><Made v-for="c in cards" :key="c.id" :el="c.el" /></div>
    </Part>
  </div>
  <template v-if="nodes.length">
    <h3 v-if="cards.length" class="kb-hits-links"><Icon name="link" />{{ _t('連結（{0}）', nodes.length) }}</h3>
    <Cards :nodes="nodes" path />
  </template>
  <Empty v-else-if="!cards.length" icon="🔍" :title="_t('找不到符合的項目')" :text="_t('換個關鍵字試試，或搜尋網址、卡片說明、留言的一部分。')" />
</template>
