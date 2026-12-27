<script setup>
/* 說明: text; pressed, the text box with its toolbar, 完成 and AI 建議. Leaving it, 完成 or Ctrl+Enter saves; Esc puts it back. */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { _t, Icon } from '../tt.js';
import Rich from '../parts/Rich.vue';
import { useEditor } from './card.js';
import FieldError from './FieldError.vue';
import RichBox from './RichBox.vue';

const ed = useEditor(), { kit, task, t, shown, canEdit, isHist, saver, commit } = ed;
const section = ref(null), box = ref(null), editing = ref(false);
let base = '', first = '', forced = false, unwatch = null;              // forced: opened by a refused save, closes when that is gone

const text = computed(() => shown('description') || '');
const names = computed(() => [t.value.owner, ...(t.value.assignees || []), ...(t.value.mentions || [])].filter(Boolean));
const ai = () => !!task.value && !!window.TTAI?.on;
const suggest = () => TTAI.suggest({ card_id: task.value.id, title: t.value.title }, v => box.value?.append(v));

function start(value, byFailure) {
  base = text.value;
  first = value ?? base;
  forced = byFailure;
  editing.value = true;
  unwatch = ed.leaving(section.value, save);
}
function end() { editing.value = false; forced = false; unwatch?.(); unwatch = null; }
/** add: AI 建議, after what is there */
async function edit(add) {
  if (!canEdit()) return;
  if (!editing.value) start(null, false);
  await nextTick();
  if (typeof add === 'string') box.value?.append(add);
  box.value?.focus();
}
function save() {
  if (!editing.value || !box.value) return;
  const v = box.value.text().trim(), was = base;
  end();
  if (v === was.trim()) saver.drop('description');
  else commit('description', { description: v || null }, { match: () => ({ description: was }), view: { description: v } });
}
function key(e) {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); save(); }
  else if (e.key === 'Escape' && !kit.ime(e)) { e.preventDefault(); e.stopPropagation(); saver.drop('description'); end(); }
}
watch(() => ed.failOf('description'), f => {
  if (f && f.kind !== 'conflict') { if (!editing.value && canEdit()) start(f.job?.view?.description, true); }
  else if (forced) end();
});
ed.reverts.push([['description'], end]);
ed.desc = { save, edit };
onBeforeUnmount(() => unwatch?.());
</script>

<template>
  <section ref="section" class="kb-ed-sec kb-ed-errable" :class="{ 'is-invalid': ed.invalid(['description']) }">
    <h2 class="kb-ed-h">{{ _t('說明') }}</h2>
    <template v-if="editing">
      <RichBox ref="box" class="textarea kb-ed-desc-in" rows="5" :text="first" :aria-label="_t('說明')"
        :placeholder="kit.meInfo.people ? _t('細節、連結、注意事項（選填）。輸入 @ 可以找同事一起協作') : _t('細節、連結、注意事項（選填）')" @keydown="key" />
      <div class="kb-ed-desc-btns">
        <button v-if="ai()" class="btn btn-ghost btn-sm" type="button" :title="_t('AI 建議：這項工作的內容、執行流程與需要保留的截圖')" @click="suggest"><Icon name="sparkles" />{{ _t('AI 建議') }}</button>
        <button class="btn btn-sm" type="button" @click="save">{{ _t('完成') }}</button>
      </div>
    </template>
    <template v-else>
      <div v-if="canEdit()" class="kb-ed-desc-view" role="button" tabindex="0" :title="_t('點一下編輯')" @click="$event.target.closest('a') || edit()" @keydown.enter.self.prevent="edit()">
        <Rich v-if="text.trim()" class="kb-ed-desc-text" :text="text" :names="names" />
        <p v-else class="kb-ed-desc-empty">{{ _t('點一下加上說明') }}</p>
      </div>
      <Rich v-else-if="text.trim()" class="kb-ed-desc-text" :text="text" :names="names" />
      <p v-else class="kb-ed-desc-empty">{{ _t('沒有說明') }}</p>
      <span class="kb-ed-hint">{{ canEdit() ? _t('點一下文字編輯，工具列只在編輯時出現') : isHist() ? _t('歷史案件') : _t('唯讀') }}</span>
    </template>
    <FieldError :keys="['description']" />
  </section>
</template>
