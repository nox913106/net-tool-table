<script setup>
import { _t } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import IconBtn from '../../parts/IconBtn.vue';
import TextBox from '../../parts/TextBox.vue';
import ValueBox from '../../parts/ValueBox.vue';

const list = defineModel({ type: Array });
const KINDS = [['outage', _t('停電')], ['maintenance', _t('維護窗口')], ['freeze', _t('變更凍結期')]];
const room = v => Math.max(0, Math.min(20, parseInt(v, 10) || 0));
const change = (w, now) => { list.value = list.value.map(x => (x === w ? { ...w, ...now } : x)); };
/** A new one, today. Its id is made here: the work planned in it refers to that, so it must be the same in every save. */
function add() {
  const day = new Date().toLocaleDateString('sv');
  list.value = [...list.value, { id: Math.random().toString(36).slice(2, 10), title: '', kind: 'outage', from: day, to: day, capacity: 1 }];
}
</script>

<!-- The windows that several projects share: name, kind, from – to, how many projects may use it at once. -->
<template>
  <div class="win-ed">
    <div v-for="w in list" :key="w.id" class="win-row">
      <div class="win-top">
        <TextBox :model-value="w.title" :placeholder="_t('名稱，例如 機房停電施工（週六）')" maxlength="60" @update:model-value="title => change(w, { title })" />
        <select class="select" :value="w.kind" @change="change(w, { kind: $event.target.value, ...($event.target.value === 'freeze' ? { capacity: 0 } : {}) })"><option v-for="[k, text] in KINDS" :key="k" :value="k">{{ text }}</option></select>
        <IconBtn icon="trash" :aria-label="_t('刪除這個時段')" @click="list = list.filter(x => x !== w)" />
      </div>
      <div class="win-bot">
        <input class="input" type="date" :value="w.from" @change="change(w, { from: $event.target.value, ...(!w.to || w.to < $event.target.value ? { to: $event.target.value } : {}) })">
        <span>{{ _t('至') }}</span>
        <input class="input" type="date" :value="w.to || w.from" @change="change(w, { to: $event.target.value })">
        <label class="win-cap"><span>{{ _t('可容納') }}</span><ValueBox :model-value="w.capacity" type="number" min="0" max="20" :title="_t('同時可容納幾個專案')" :disabled="w.kind === 'freeze'" :read="room" @update:model-value="capacity => change(w, { capacity })" /><span>{{ _t('個專案') }}</span></label>
      </div>
    </div>
    <Btn class="btn-sm" icon="plus" @click="add">{{ _t('新增時段') }}</Btn>
  </div>
</template>
