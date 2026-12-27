<script setup>
import { computed, reactive } from 'vue';
import { _t, wbs } from '../tt.js';
import HelpTip from '../parts/HelpTip.vue';
import { useEditor } from './card.js';

const props = defineProps({ row: Object }), { row } = props;
const { kit, task, commit, tasks } = useEditor();
const d = row.draft();
const form = reactive({ kind: d.kind || 'ops', project_id: d.project_id || null, outline_style: d.outline_style || null });
const program = computed(() => form.kind === 'project');
const projects = computed(() => tasks().filter(x => kit.isProject(x) && x.id !== task.value?.id));
const project = computed(() => (!program.value && form.project_id && tasks().find(x => x.id === form.project_id)) || null);
const named = k => { const ex = wbs.STYLES.find(s => s[0] === k)?.[1]; return ex ? _t('{0}：{1}', kit.STYLE_NAMES[k], ex) : kit.STYLE_NAMES[k]; };
const styleKnown = computed(() => wbs.STYLES.some(s => s[0] === form.outline_style));
const style = computed(() => (styleKnown.value ? form.outline_style : project.value ? '' : 'alpha'));

function setKind(v) {
  if (v === form.kind) return;
  if (task.value && (row.base().kind || 'ops') === 'project' && v === 'ops') {
    const n = kit.tasks.filter(x => x.project_id === task.value.id).length;
    if (!confirm(_t('改成一般卡片後，這個專案就不再有專案頁') + (n ? '\n' + _t('歸屬這個專案的 {0} 張卡片會不再屬於任何專案。', n) : '') + '\n\n' + _t('確定要改嗎？'))) return;
  }
  form.kind = v;
  if (v === 'project') form.project_id = null;
  commit('kind', { kind: v }, { view: v === 'project' ? { kind: v, project_id: null } : { kind: v }, match: row.match(['kind']), onOk: row.ok });
}
function setProject(e) {
  const v = Number(e.target.value) || null;
  form.project_id = v;
  commit('project_id', { project_id: v || 0 }, { view: { project_id: v }, match: row.match(['project_id']), onOk: row.ok });
}
function setStyle(e) {
  form.outline_style = e.target.value;
  commit('outline_style', { outline_style: form.outline_style }, { match: row.match(['outline_style']), onOk: row.ok });
}
const styleHint = computed(() => (program.value ? _t('選一次，整個專案（含歸屬的卡片）的每一層都套用這個前綴')
  : project.value ? _t('預設跟隨專案；也可以只讓這張卡片用別的前綴') : _t('這張卡片底下每一層顯示的前綴')));
</script>

<template>
  <div class="segmented" role="group" :aria-label="_t('卡片類型')">
    <button v-for="[v, name] in [['ops', _t('一般（維運）')], ['project', _t('專案')]]" :key="v" type="button" :aria-pressed="v === form.kind" @click="setKind(v)">{{ name }}</button>
  </div>
  <span v-if="program" class="kb-ed-hint">{{ _t('專案有自己的專案頁（甘特圖、專案看板、清單），在待辦看板上以一張專案卡出現') }}</span>
  <label v-else class="kb-ed-sub">
    <span class="kb-ed-sub-l"><span>{{ _t('歸屬專案') }}</span><HelpTip :text="kit.TIPS.project" /></span>
    <select class="select input-sm" :aria-label="_t('歸屬專案')" :value="form.project_id || ''" @change="setProject">
      <option value="">{{ _t('不歸屬任何專案') }}</option>
      <option v-for="x in projects" :key="x.id" :value="x.id">{{ x.title }}</option>
    </select>
    <span class="kb-ed-hint">{{ _t('這張卡片也會出現在該專案的甘特圖與專案看板') }}</span>
  </label>
  <label class="kb-ed-sub">
    <span class="kb-ed-sub-l"><span>{{ _t('階層前綴') }}</span><HelpTip :text="kit.TIPS.style" /></span>
    <select class="select input-sm" :aria-label="_t('階層前綴')" :value="style" @change="setStyle">
      <option v-if="project" value="">{{ _t('跟隨專案（{0}）', _t('{0}：{1}', kit.STYLE_NAMES[wbs.styleOf(project)], wbs.STYLES.find(s => s[0] === wbs.styleOf(project))?.[1] || '—')) }}</option>
      <option v-for="[k] in wbs.STYLES" :key="k" :value="k">{{ named(k) }}</option>
    </select>
    <span class="kb-ed-hint">{{ styleHint }}</span>
  </label>
</template>
