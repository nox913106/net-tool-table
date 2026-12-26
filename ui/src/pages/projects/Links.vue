<script setup>
/* Shared windows, and what waits for another project: where projects get in each other's way. */
import { computed } from 'vue';
import { _t } from '../../tt.js';

const props = defineProps({ a: Object, cards: Array, kit: Object, chosen: Set });
const emit = defineEmits(['card']);
const { md } = props.kit;
const KIND = { outage: _t('停電'), maintenance: _t('維護窗口'), freeze: _t('變更凍結期') };

const mine = x => !props.chosen || props.chosen.has(x.project);
const titleOf = id => props.cards.find(c => c.id === id)?.title || '';
const windows = computed(() => props.a.windows.map(w => ({ ...w, users: w.users.filter(mine) })).filter(w => !props.chosen || w.users.length));
const waiting = computed(() => props.a.problems.filter(p => p.type === 'xdep' && mine(p)));
const about = w => `${KIND[w.kind] || w.kind} · ${md(w.from)}${w.to !== w.from ? '–' + md(w.to) : ''} · ${w.kind === 'freeze' ? _t('不可排變更') : _t('可容納 {0} 個專案', w.capacity)}`;
const verdict = w => !w.clash ? _t('正常') : w.kind === 'freeze' ? _t('衝突：排進凍結期') : _t('衝突：{0} 個專案搶用', w.projects);
function open(p) {
  const card = props.cards.find(c => c.id === p.card);
  if (card) emit('card', card);
}
</script>

<template>
  <h3 class="pj-h3">{{ _t('共用時段') }}</h3>
  <div v-for="w in windows" :key="w.id" class="pj-win" :class="{ clash: w.clash }">
    <div><b>{{ w.title }}</b><div class="hint">{{ about(w) }}</div></div>
    <div class="pj-win-users">
      <span v-for="u in w.users" :key="u.key"><span class="pj-kind proj">{{ titleOf(u.project || u.card) }}</span>{{ ' ' + (u.who ? _t('{0}（{1}）', u.title, u.who) : u.title) }}</span>
      <span v-if="!w.users.length" class="hint">{{ _t('沒有工作使用') }}</span>
      <span class="pj-flag" :class="{ ok: !w.clash }">{{ verdict(w) }}</span>
    </div>
  </div>
  <p v-if="!windows.length" class="hint">{{ _t('還沒有設定共用時段：在後台「設定 → 待辦看板 → 共用時段」新增停電、維護窗口或凍結期。') }}</p>
  <h3 class="pj-h3">{{ _t('跨專案前置延誤（{0}）', waiting.length) }}</h3>
  <button v-for="(p, i) in waiting" :key="i" type="button" class="pj-chain" @click="open(p)"><span class="pj-kind proj">{{ p.card_title }}</span><b>{{ p.title }}</b><span>{{ p.text }}</span></button>
  <p v-if="!waiting.length" class="hint">{{ _t('目前沒有：前置任務在別的專案而且延誤時，會列在這裡並通知後續的負責人。') }}</p>
</template>
