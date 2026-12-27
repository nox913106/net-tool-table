<script setup>
/* 匯入報告: a report that was exported comes back, changed in Excel: choose the file → what each row would do → take it. */
import { computed, ref, shallowRef } from 'vue';
import { _t, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Dialog from '../parts/Dialog.vue';
import PickFile from '../parts/PickFile.vue';

const props = defineProps({ send: Function, load: Function, SEP: String, end: Function });      // send(file, apply) → the answer of the server
const KIND = { card: _t('主任務'), sub: _t('子任務'), collab: _t('協作') };
const ACT = { create: [_t('新增'), 'create'], update: [_t('更新'), 'update'], unchanged: [_t('不變'), 'same'], error: [_t('錯誤'), 'error'], skip: [_t('略過'), 'skip'] };
const HEADS = [_t('列'), _t('類型'), _t('項目'), _t('動作'), _t('內容')];
const act = o => ACT[o.action] || [o.action, 'same'];

const picker = ref(null), file = shallowRef(null), r = shallowRef(null), error = ref(''), reading = ref(false), taking = ref(false);       // r: the answer about this file
let asked = 0;
async function read([f]) {
  const turn = ++asked;                          // an answer about a file chosen before this one is not shown
  file.value = f;
  r.value = null; error.value = ''; reading.value = true;
  try { const a = await props.send(f, false); if (turn === asked) r.value = a; } catch (e) { if (turn === asked) error.value = e.message; }
  if (turn === asked) reading.value = false;
}
async function take() {
  taking.value = true;
  try {
    const a = await props.send(file.value, true);
    r.value = a;
    await props.load().catch(() => {});          // the rows are in, whatever the board says
    toast(_t('已匯入 {0} 筆', a.rows.filter(o => o.done).length) + (a.counts.error ? _t('，{0} 筆有錯誤', a.counts.error) : ''), !!a.counts.error);
  } catch (e) { toast(_t('匯入失敗：') + e.message, true); }
  taking.value = false;
}

const counts = computed(() => r.value.counts || {}), people = computed(() => r.value.people || { rows: [], create: 0, departments: [] });
const todo = computed(() => (r.value ? (counts.value.create || 0) + (counts.value.update || 0) + (r.value.applied ? 0 : people.value.create || 0) : 0));
const there = computed(() => people.value.rows.filter(p => p.action === 'exists').length);
</script>

<template>
  <Dialog :title="_t('匯入工作進度報告')" :label="_t('匯入報告')" icon="upload" card="kb-imp" stay refocus @close="end">
    <div class="kb-imp-pick">
      <Btn icon="upload" :disabled="taking" @click="picker.pick()">{{ _t('選擇 Excel 檔…') }}</Btn>
      <span class="hint">{{ file ? file.name : _t('用「匯出報告」產生的檔案；可在 Excel 修改狀態、日期、負責人，或新增列（系統ID 留空＝新增）') }}</span>
      <PickFile ref="picker" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" @files="read" />
    </div>
    <div class="kb-imp-body">
      <p v-if="reading" class="hint">{{ _t('讀取中…') }}</p>
      <p v-else-if="error" class="kb-imp-error">{{ error }}</p>
      <template v-else-if="r">
        <div class="kb-imp-sum">
          <strong>{{ r.applied ? _t('已套用：') : _t('預覽：') }}</strong>
          <div class="kb-imp-counts"><template v-for="([text, look], k) in ACT" :key="k"><span v-if="counts[k]" class="kb-imp-badge" :class="'is-' + look">{{ text }} {{ counts[k] }}</span></template></div>
          <span class="hint">{{ r.applied ? '' : counts.error ? _t('有錯誤的列不會匯入（底下的子任務一併略過），可以修正後重新選檔') : _t('確認無誤後按「套用」') }}</span>
        </div>
        <div v-if="people.rows.length" class="kb-imp-people">
          <strong>{{ _t('人員（{0} 個部門）', people.departments.length) }}</strong>
          <span>{{ _t('{0}：{1}', (r.applied ? _t('已建立 {0} 位', people.rows.filter(p => p.done).length) : _t('新增 {0} 位', people.create)) + (there ? _t('，{0} 位已存在', there) : ''), people.departments.join(SEP)) }}</span>
          <template v-for="p in people.rows" :key="p.username"><div v-if="p.errors.length" class="err">✕ {{ _t('{0}：{1}', p.username, p.errors.join(_t('；'))) }}</div></template>
          <span class="hint">{{ _t('示範人員只存在這個系統，不能登入，也不會寫入 AD；可在後台「備份與匯入 → 示範資料」一鍵移除') }}</span>
        </div>
        <div class="kb-imp-table"><table>
          <thead><tr><th v-for="h in HEADS" :key="h">{{ h }}</th></tr></thead>
          <tbody>
            <tr v-for="o in r.rows" :key="o.row" :class="['k-' + o.kind, { 'is-done': o.done }]">
              <td class="num">{{ o.row }}</td><td>{{ KIND[o.kind] || o.kind }}</td><td class="title">{{ (o.kind === 'card' ? '' : '└ ') + (o.title || '') }}</td>
              <td><span class="kb-imp-badge" :class="'is-' + act(o)[1]">{{ (o.done ? '✓ ' : '') + act(o)[0] }}</span></td>
              <td class="notes"><div v-for="(t, i) in o.changes" :key="'c' + i">{{ t }}</div><div v-for="(t, i) in o.warnings" :key="'w' + i" class="warn">⚠ {{ t }}</div><div v-for="(t, i) in o.errors" :key="'e' + i" class="err">✕ {{ t }}</div></td>
            </tr>
          </tbody>
        </table></div>
      </template>
    </div>
    <template #foot>
      <Btn kind="ghost" @click="end">{{ _t('關閉視窗') }}</Btn>
      <Btn kind="primary" icon="check" :disabled="!r || r.applied || !todo || taking" @click="take">{{ !r ? _t('套用') : r.applied ? _t('已套用') : _t('套用 {0} 筆', todo) }}</Btn>
    </template>
  </Dialog>
</template>
