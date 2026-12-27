<script setup>
/* 依人員匯出: people or whole departments, the statuses and the kind of work → one report of what they take part in. */
import { computed, onMounted, reactive, ref } from 'vue';
import { _t, Avatar, nameOf } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Dialog from '../parts/Dialog.vue';
import SearchBox from '../parts/SearchBox.vue';
import Segmented from '../parts/Segmented.vue';
import Formats from './Formats.vue';

const props = defineProps({ groups: Array, preset: Array, send: Function, STATUSES: Array, FORMATS: Array, SCALES: Array, end: Function });      // groups: [[department, people], …]
const chosen = reactive(new Set(props.preset)), statuses = reactive(new Set()), kind = ref('all'), only = ref(true), q = ref(''), busy = ref(false), formats = ref(null), search = ref(null);
const KINDS = [['all', _t('全部')], ['ops', _t('一般')], ['project', _t('專案')]], SHOWN = props.STATUSES.filter(x => x.key !== 'recurring');
const found = computed(() => {
  const v = q.value.trim().toLowerCase(), fits = p => !v || nameOf(p).toLowerCase().includes(v) || (p.username || '').toLowerCase().includes(v);
  return props.groups.map(([name, people]) => ({ name, people: people.filter(fits) })).filter(g => g.people.length);
});
const put = (set, on, ...ids) => ids.forEach(id => (on ? set.add(id) : set.delete(id)));
onMounted(() => search.value.$el.focus());
async function make() {
  busy.value = true;
  if (await props.send({ people: [...chosen], statuses: [...statuses], kind: kind.value, only_people: only.value, ...formats.value.value() })) props.end();
  else busy.value = false;                       // what was chosen is still there
}
</script>

<template>
  <Dialog :title="_t('依人員匯出工作進度報告')" :label="_t('依人員匯出')" icon="download" card="kb-exp" stay refocus @close="end">
    <div class="field">
      <span class="field-label">{{ _t('人員（勾部門＝整個部門）') }}</span>
      <SearchBox ref="search" v-model="q" :placeholder="_t('搜尋姓名或帳號…')" />
      <div class="kb-exp-people">
        <div v-for="g in found" :key="g.name" class="kb-exp-group">
          <label class="kb-exp-dept"><input type="checkbox" :checked="g.people.every(p => chosen.has(p.id))" @change="put(chosen, $event.target.checked, ...g.people.map(p => p.id))"><strong>{{ g.name }}</strong><span class="hint">{{ _t('{0} 人', g.people.length) }}</span></label>
          <div class="kb-exp-names">
            <label v-for="p in g.people" :key="p.id" class="kb-exp-name"><input type="checkbox" :checked="chosen.has(p.id)" @change="put(chosen, $event.target.checked, p.id)"><Avatar :of="p" :size="20" /><span>{{ nameOf(p) }}</span></label>
          </div>
        </div>
      </div>
    </div>
    <div class="field">
      <span class="field-label">{{ _t('狀態（不勾＝全部）') }}</span>
      <div class="kb-exp-status"><label v-for="x in SHOWN" :key="x.key" class="kb-exp-st" :style="{ '--c': x.color }"><input type="checkbox" :checked="statuses.has(x.key)" @change="put(statuses, $event.target.checked, x.key)"><i /><span>{{ x.zh }}</span></label></div>
    </div>
    <div class="field"><span class="field-label">{{ _t('類型') }}</span><Segmented v-model="kind" :options="KINDS" /></div>
    <label class="switch"><input type="checkbox" :checked="only" @change="only = $event.target.checked"><span class="track" /><span>{{ _t('只列這些人負責的子任務（他們主責或共同負責的卡片列出全部）') }}</span></label>
    <div class="field"><span class="field-label">{{ _t('格式') }}</span><Formats ref="formats" :formats="FORMATS" :scales="SCALES" /></div>
    <template #foot>
      <Btn kind="ghost" @click="end">{{ _t('取消') }}</Btn>
      <Btn kind="primary" icon="download" :disabled="busy || !chosen.size" @click="make">{{ _t('匯出 {0} 人的報告', chosen.size) }}</Btn>
    </template>
  </Dialog>
</template>
