<script setup>
/* Everyone who takes part in what the board shows. Pressed, the board shows what that person leads and is part of. */
import { computed } from 'vue';
import { _t, Avatar, Icon, nameOf } from '../../tt.js';

const props = defineProps({ people: Array, focus: Number, statuses: Array, shown: Array, sep: String });      // shown: the statuses that have a column
defineEmits(['focus']);
const below = computed(() => props.people.filter(x => x.team).length);
const counts = x => props.statuses.filter(s => x.n[s.key]);
</script>

<template>
  <div class="kb-people-bar">
    <span class="kb-pp-label">{{ focus != null ? _t('專注：') : below ? _t('點人員專注（下級 {0} 人）：', below) : _t('點人員專注：') }}</span>
    <button v-for="x in people" :key="x.id" type="button" class="kb-person-pill" :class="{ on: focus === x.id, off: focus != null && focus !== x.id }"
      :title="_t('{0}：{1}', nameOf(x.p), counts(x).map(s => `${s.zh} ${x.n[s.key]}`).join(sep)) + _t('（主責、子任務、協作都算）')" @click="$emit('focus', focus === x.id ? null : x.id)">
      <Avatar :of="x.p" :size="26" /><span class="kb-pp-name">{{ nameOf(x.p) + (x.me ? _t('（我）') : '') }}</span>
      <span v-if="x.team && !Object.keys(x.n).length" class="kb-pp-zero">0</span>
      <span class="kb-pp-counts">
        <span v-for="s in counts(x)" :key="s.key" class="kb-pp-sq" :style="{ '--c': s.color }">{{ x.n[s.key] }}</span>
        <span v-if="x.blocked" class="kb-pp-blocked" :title="_t('{0} 張主責卡片卡住', x.blocked)">⛔{{ x.blocked }}</span>
      </span>
    </button>
    <span class="spacer" />
    <button v-if="focus != null" type="button" class="btn btn-sm" @click="$emit('focus', null)"><Icon name="x" />{{ _t('取消專注（Esc）') }}</button>
    <span v-else class="kb-pp-legend"><span v-for="s in shown" :key="s.key"><i :style="{ '--c': s.color }" />{{ s.zh }}</span></span>
  </div>
</template>
