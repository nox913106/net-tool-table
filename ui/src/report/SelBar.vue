<script setup>
/* The bar at the bottom while cards are being selected: how many, and what can be done with them. */
import { computed, onBeforeUnmount, ref } from 'vue';
import { _t } from '../tt.js';
import Btn from '../parts/Btn.vue';
import IconBtn from '../parts/IconBtn.vue';

// bar: barKit in frontend/assets/js/board-export.js, which ends it: it takes end() with hold()
const props = defineProps({ bar: Object, hold: Function, end: Function });
props.hold(props.end);
const { bar } = props;

const turn = ref(0), look = () => { turn.value++; };
const count = computed(() => { void turn.value; return bar.selection.size; });
const period = computed(() => { void turn.value; return bar.periodHere() && { mode: bar.mode }; });
const setMode = v => { bar.mode = v; };

// On a narrow screen it is one row that moves sideways: Tab to a button that is half hidden brings it into view. Only Tab: a press must not move the row from under the mouse.
let tabbing = false;
const tab = e => { if (e.key === 'Tab') { tabbing = true; setTimeout(() => { tabbing = false; }); } };
const into = e => { if (tabbing) e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' }); };

document.addEventListener('tt:selection', look);
document.addEventListener('tt:range', look);
document.addEventListener('keydown', tab, true);
onBeforeUnmount(() => { document.removeEventListener('tt:selection', look); document.removeEventListener('tt:range', look); document.removeEventListener('keydown', tab, true); });
</script>

<template>
  <div class="kb-selbar" role="toolbar" :aria-label="_t('已選取的卡片')" @focusin="into">
    <span class="kb-selbar-text"><strong class="kb-selbar-count">{{ _t('已選 {0} 張', count) }}</strong><span class="hint">{{ _t('點卡片或欄位標題的方框勾選') }}</span></span>
    <Btn class="btn-sm" kind="ghost" icon="check" @click="bar.selectShown()">{{ _t('全選目前顯示的') }}</Btn>
    <Btn class="btn-sm" kind="ghost" @click="bar.selectNone()">{{ _t('清除選取') }}</Btn>
    <span class="spacer" />
    <label v-if="period" class="kb-selbar-rg" :title="_t('時段工作報告（「時段內的工作」的匯出報表，和這裡「匯出報告」勾「只含時段」時）要用勾選的卡片做什麼')"><span>{{ _t('時段報表') }}</span><!--
   --><select class="input input-sm" :aria-label="_t('時段工作報告：勾選的卡片')" :value="period.mode" @change="setMode($event.target.value)"><option value="only">{{ _t('只匯出勾選的') }}</option><option value="exclude">{{ _t('排除勾選的') }}</option></select></label>
    <Btn class="btn-sm" icon="edit" :title="_t('把選取的卡片一次改成同一個狀態')" @click="bar.putStatus()">{{ _t('改狀態…') }}</Btn>
    <Btn class="btn-sm" icon="folder" :title="_t('把選取的卡片一次放進專案，或移出專案')" @click="bar.intoProject()">{{ _t('歸到專案…') }}</Btn>
    <Btn class="btn-sm" kind="danger" icon="trash" :title="_t('刪除選取的卡片（有刪除權限的）')" @click="bar.deleteSelected()">{{ _t('刪除') }}</Btn>
    <Btn class="btn-sm" kind="ghost" icon="upload" :title="_t('把匯出的報告（可在 Excel 修改、新增列）匯回看板，先預覽再套用')" @click="bar.importXlsx()">{{ _t('匯入報告…') }}</Btn>
    <Btn class="btn-sm" icon="users" :title="_t('選人員或部門，匯出他們參與的所有卡片')" @click="bar.exportByPeople()">{{ _t('依人員匯出…') }}</Btn>
    <Btn v-if="bar.daily" class="btn-sm" icon="file" :title="_t('用公司日報範本，把選取的卡片產出一份日報（Excel）')" @click="bar.dailyOfSelected()">{{ _t('日報') }}</Btn>
    <Btn class="btn-sm" kind="primary" icon="download" :title="_t('工作進度報告：一個分頁，主任務 > 子任務／協作（可在 Excel 左側 +／− 折疊），可直接列印')" @click="bar.report()">{{ _t('匯出報告') }}</Btn>
    <IconBtn icon="x" :title="_t('結束選取（Esc）')" :aria-label="_t('結束選取')" @click="bar.setSelecting(false)" />
  </div>
</template>
