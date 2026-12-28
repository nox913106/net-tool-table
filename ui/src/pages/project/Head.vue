<script setup>
/* Which project it is, how it stands, and what can be done with it. */
import { computed } from 'vue';
import { _t, Icon, nameOf, utcLocalDay } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import People from './People.vue';
import Watch from './Watch.vue';

// a: the analysis of all projects (null: it could not be read); tools: what is set up here (kit.tools)
const props = defineProps({ card: Object, a: Object, archived: Boolean, tools: Object, board: Object, kit: Object, go: Function });
const { md, historyStats, openBaseline } = props.kit;

const p = computed(() => (props.archived ? historyStats(props.card) : props.a?.projects.find(x => x.id === props.card.id)));
const kicker = computed(() => (props.archived ? _t('專案 · 歷史') : _t('專案{0}', p.value?.rank ? _t(' · 排序 #{0}', p.value.rank) : '')));
const desc = computed(() => {
  const c = props.card;
  return [c.owner && _t('負責 {0}', nameOf(c.owner)), (c.start_at || c.due_at) && `${md(c.start_at)} – ${md(c.due_at)}`, c.base_due ? _t('基準線結案 {0}', md(c.base_due)) : _t('尚未設定基準線')].filter(Boolean).join(' · ');
});
const slip = computed(() => p.value?.slip ?? null);

// ------------------------------------------------------------------ to another project
const others = computed(() => { const ps = props.a?.projects || []; return ps.length > 1 && ps.some(x => x.id === props.card.id) ? ps : null; });
const beside = d => others.value[others.value.findIndex(x => x.id === props.card.id) + d];

// ------------------------------------------------------------------ the buttons: the card as it is now
const now = () => props.board.find(props.card.id) || props.card;
const report = () => props.board.exportReport([props.card.id, ...props.kit.attached(props.card.id).map(t => t.id)]);
const ask = () => { location.hash = `#/ai/project/${props.card.id}`; };
</script>

<template>
  <div v-if="archived" class="kb-readonly is-history pj-history">
    <Icon name="archive" /><span>{{ _t('歷史案件：{0} 結案，超過 {1}，只能檢視，不能修改。', utcLocalDay(card.closed_at), board.historyText()) }}</span><a href="#/history">{{ _t('回歷史區') }}</a>
  </div>
  <div class="pj-title">
    <div class="pj-kick-row">
      <span class="pj-kicker">{{ kicker }}</span>
      <span v-if="others" class="pj-sw">
        <button class="pj-sw-step" type="button" :aria-label="_t('上一個專案')" :title="_t('上一個專案')" :disabled="!beside(-1)" @click="go(beside(-1).id)">‹</button>
        <select class="select select-sm pj-switch" :aria-label="_t('切換專案')" :title="_t('切換到其他專案（停留在同一個分頁）')" :value="card.id" @change="go($event.target.value)">
          <option v-for="x in others" :key="x.id" :value="x.id">{{ `${x.rank ? `#${x.rank} ` : ''}${x.title}` }}</option>
        </select>
        <button class="pj-sw-step" type="button" :aria-label="_t('下一個專案')" :title="_t('下一個專案')" :disabled="!beside(1)" @click="go(beside(1).id)">›</button>
      </span>
    </div>
    <h1>{{ card.title }}</h1>
    <p class="page-desc">{{ desc }}</p>
    <People v-if="!archived && board.meInfo.people" :card="card" :board="board" />
  </div>
  <div class="pj-stats">
    <div class="pj-stat"><b>{{ `${p?.pct ?? 0}%` }}</b><span>{{ _t('完成度') }}</span></div>
    <div class="pj-stat" :class="{ bad: slip > 0 }">
      <b>{{ slip === null ? '—' : _t('{0}{1} 天', slip > 0 ? '+' : '', slip) }}</b><span>{{ _t('相對基準線') }}</span>
      <button v-if="!archived && card.can_edit !== false" class="pj-base-btn is-text" type="button" @click="openBaseline(now(), () => {})"><Icon name="flag" />{{ _t('調整基準線') }}</button>
    </div>
    <div class="pj-stat"><b>{{ p?.next ? md(p.next.due) : '—' }}</b><span>{{ p?.next ? `◆ ${p.next.title}` : _t('下個里程碑') }}</span></div>
    <div class="pj-stat" :class="{ bad: p?.problem_items }"><b>{{ p?.problem_items ?? 0 }}</b><span>{{ _t('有問題的項目') }}</span></div>
  </div>
  <div class="pj-actions">
    <Watch v-if="!archived" :id="card.id" />
    <Btn v-if="!archived && tools.jarvis" icon="sparkles" kind="primary" :title="_t('賈維斯：AI 專案經理（截圖、對話、預估、補齊專案內容）')" @click="kit.openJarvis(card.id)">{{ _t('賈維斯') }}</Btn>
    <Btn v-if="!archived && tools.ai" icon="sparkles" @click="ask">{{ _t('AI 助理') }}</Btn>
    <Btn v-if="!archived" icon="plus" :title="_t('新增一張屬於這個專案的卡片')" @click="board.openEditor(null, { project_id: card.id })">{{ _t('新增卡片') }}</Btn>
    <Btn v-if="!archived" icon="folder" :title="_t('把看板上已經有的卡片放進這個專案')" @click="board.putMine(card.id)">{{ _t('放入我的卡片…') }}</Btn>
    <Btn icon="layout" @click="board.openNavigator(now())">{{ _t('任務視窗') }}</Btn>
    <Btn :icon="archived ? 'layout' : 'edit'" @click="board.openEditor(now())">{{ archived ? _t('檢視專案卡') : _t('編輯專案卡') }}</Btn>
    <Btn icon="download" @click="report">{{ _t('Excel 報告') }}</Btn>
    <Btn v-if="tools.daily" icon="file" :title="_t('用公司日報範本產出 Excel（整個專案或選一張卡片）')" @click="kit.openDaily(card.id)">{{ _t('日報') }}</Btn>
    <Btn v-if="!archived && card.can_delete" class="pj-del" icon="trash" kind="ghost" :title="_t('刪除這個專案（含所有子任務）')" @click="board.deleteCard(now())">{{ _t('刪除專案') }}</Btn>
  </div>
</template>
