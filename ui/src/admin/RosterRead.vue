<script setup>
/* What was just read from AD, before anything is stored: how many people each department has, and which are left out. */
import { computed, reactive } from 'vue';
import { _t } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Dialog from '../parts/Dialog.vue';

const props = defineProps({ read: Object, busy: Boolean });
const emit = defineEmits(['save', 'close']);
const skip = reactive(new Set(props.read.departments.filter(d => d.skip).map(d => d.name)));
const set = (name, on) => (on ? skip.delete(name) : skip.add(name));
const kept = computed(() => props.read.departments.filter(d => !skip.has(d.name)));
const count = computed(() => kept.value.reduce((n, d) => n + d.count, 0));
const all = on => props.read.departments.forEach(d => set(d.name, on));
const notes = computed(() => [
  props.read.off && _t('已排除 {0} 個 AD 已停用的帳號。', props.read.off),
  props.read.odd && _t('有 {0} 個帳號的名稱含有不能用來登入的字元，沒有列入。', props.read.odd),
  props.read.more && _t('AD 的人員太多，這次只讀到前面 {0} 人。請到「AD 驗證」縮小 Base DN 或登入篩選。', props.read.count),
].filter(Boolean));
</script>

<template>
  <Dialog :title="_t('讀到 {0} 人，要放進名冊的部門', read.count)" stay @close="emit('close')">
    <p class="hint">{{ _t('取消勾選不需要的部門。放進名冊不會建立帳號，之後再從名冊挑人開通。下次讀取會記得這次的選擇，新的部門會自動放進來。') }}</p>
    <div class="roster-all">
      <button type="button" class="kb-link-btn" @click="all(true)">{{ _t('全選') }}</button>
      <button type="button" class="kb-link-btn" @click="all(false)">{{ _t('全不選') }}</button>
    </div>
    <div class="roster-depts">
      <label v-for="d in read.departments" :key="d.name">
        <input type="checkbox" :checked="!skip.has(d.name)" @change="set(d.name, $event.target.checked)">
        <span>{{ d.name || _t('（沒有部門）') }}<small v-if="!d.name">{{ _t('多半是服務帳號或共用信箱') }}</small></span>
        <span class="muted">{{ _t('{0} 人', d.count) }}<template v-if="!read.first && d.new">{{ _t('，新增 {0}', d.new) }}</template></span>
      </label>
    </div>
    <p v-for="t in notes" :key="t" class="hint">{{ t }}</p>
    <template #foot>
      <Btn kind="ghost" @click="emit('close')">{{ _t('取消') }}</Btn>
      <Btn kind="primary" :disabled="!count || busy" @click="emit('save', [...skip])">{{ busy ? _t('儲存中…') : _t('儲存名冊（{0} 人）', count) }}</Btn>
    </template>
  </Dialog>
</template>
