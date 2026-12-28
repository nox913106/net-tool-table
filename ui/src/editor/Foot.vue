<script setup>
/* 刪除・匯出 Excel・日報 … whether everything is saved … 關閉. A new card: 取消 … 建立. */
import { computed } from 'vue';
import { _t, Icon } from '../tt.js';
import { useEditor } from './card.js';

defineProps({ making: Boolean });
const ed = useEditor(), { kit, task, t, turn, saver, shown, isHist, canPlan } = ed;

const daily = computed(() => !!task.value && !!window.TTDaily && !!t.value && TTDaily.applies(task.value));
function openDaily() {
  const x = task.value, project = kit.isProject(x), pid = project ? x.id : x.project_id;
  TTDaily.open({ scope: project ? 'project' : 'card', ids: [x.id], scopes: [...(project ? [] : [['card', _t('這張卡片')]]), ...(pid ? [['project', _t('整個專案（含歸屬的卡片）'), [pid]]] : [])] });
}
async function remove() { if (await kit.deleteCard(task.value, ed.title.typed() || shown('title'))) ed.close(); }

const state = computed(() => {
  void turn.value;
  const th = ed.threads.value, failed = [...saver.failed(), ...(th?.failed() || [])], n = failed.length;
  if (!task.value) return { bad: n > 0, text: n ? _t('⚠ {0} 個欄位要修正', n) : _t('按「建立」後，每個欄位改了就存') };
  if (isHist()) return { bad: n > 0, text: _t('歷史案件・只能檢視') };
  if (n && failed.every(([, f]) => f.kind === 'net')) return { bad: true, retry: true, text: _t('⚠ 儲存失敗・') };
  if (n) return { bad: true, text: n === 1 ? _t('⚠ 1 個欄位沒存：{0}', failed[0][1].err.message) : _t('⚠ {0} 個欄位沒存', n) };
  if (saver.pending() || th?.pending()) return { text: _t('儲存中…') };
  const at = [saver.savedAt(), th?.savedAt()].filter(Boolean).sort((a, b) => b - a)[0];
  // a subtask of theirs still saves on a card they may only look at
  return { text: at ? _t('所有修改都已自動儲存・{0}', kit.hm(at)) : !canPlan() ? _t('唯讀') : _t('每個欄位改了就存，不用按儲存') };
});
function retry() { saver.retryNet(); ed.threads.value?.retryNet(); }
</script>

<template>
  <div class="kb-ed-foot">
    <template v-if="task">
      <button v-if="t.can_delete !== false && !isHist()" class="btn kb-ed-del" type="button" @click="remove"><Icon name="trash" />{{ _t('刪除') }}</button>
      <button class="btn kb-ed-fbtn" type="button" :title="_t('把這張卡片（含子任務、留言、工時）匯出成 Excel')" @click="kit.exportReport([task.id])"><Icon name="download" />{{ _t('匯出 Excel') }}</button>
      <button v-if="daily" class="btn kb-ed-fbtn" type="button" :title="_t('用公司日報範本產出 Excel（這張卡片或整個專案）')" @click="openDaily"><Icon name="file" />{{ _t('日報') }}</button>
    </template>
    <button v-else class="btn kb-ed-cancel" type="button" @click="ed.requestClose()">{{ _t('取消') }}</button>
    <span class="spacer" />
    <span class="kb-ed-status" :class="{ 'is-bad': state.bad }" role="status" aria-live="polite"><template v-if="state.retry"><span>{{ state.text }}</span><button class="kb-link-btn kb-ed-retry" type="button" @click="retry">{{ _t('重試') }}</button></template><template v-else>{{ state.text }}</template></span>
    <button v-if="task" class="btn kb-ed-close" type="button" @click="ed.requestClose()">{{ _t('關閉視窗') }}</button>
    <button v-else class="btn btn-primary kb-ed-create" type="button" :disabled="making" @click="ed.create()"><Icon name="check" />{{ _t('建立') }}</button>
  </div>
</template>
