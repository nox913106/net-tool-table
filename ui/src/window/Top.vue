<script setup>
/* The top of the window: 位置 (the card and what the item is below, as buttons), 搜尋, whether everything is saved, 完整編輯 and ×. */
import { computed } from 'vue';
import { _t, Icon } from '../tt.js';
import { useNav } from './nav.js';
import Search from './Search.vue';

const nav = useNav(), { kit, t, cur, saver, descSaver, turn } = nav;
const path = computed(() => [{ id: null, code: '', title: t.value.title }, ...nav.chain(cur.value).map(c => ({ id: c.id, code: nav.codeOf(c), title: nav.titleOf(c) }))]);
const bad = computed(() => nav.failed().map(x => x[1])), offline = computed(() => bad.value.length > 0 && bad.value.every(f => f.kind === 'net'));
const status = computed(() => {
  turn.value;                                                       // the savers have changed
  const n = bad.value.length, at = [saver.savedAt(), descSaver.savedAt()].filter(Boolean).sort((a, b) => b - a)[0];
  if (nav.hist()) return _t('歷史案件・只能檢視');
  if (n) return n === 1 ? _t('⚠ 1 個欄位沒存：{0}', bad.value[0].err.message) : _t('⚠ {0} 個欄位沒存', n);
  if (saver.pending() || descSaver.pending()) return _t('儲存中…');
  if (at) return _t('已儲存 {0}', kit.hm(at));
  return nav.readOnly.value && !t.value.can_plan ? _t('唯讀') : _t('自動儲存');
});
function again() { saver.retryNet(); descSaver.retryNet(); }
</script>

<template>
  <div class="kb-nav-top">
    <span class="kb-nav-label">{{ _t('任務視窗') }}</span>
    <nav class="kb-nav-crumbs" :class="{ 'is-long': path.length > 2 }" :aria-label="_t('位置')">
      <span v-for="(x, i) in path" :key="x.id ?? 'card'" class="kb-nav-crumbi"><span v-if="i" class="kb-nav-sep" aria-hidden="true">›</span>
        <button class="kb-nav-crumb" :class="{ 'is-last': i === path.length - 1 }" type="button" :aria-current="i === path.length - 1 ? 'location' : null" :title="x.title" :data-k="'crumb:' + (x.id ?? 'card')" @click="nav.go(x.id)">
          <span v-if="x.code" class="kb-nav-code">{{ x.code }}</span><span class="kb-nav-crumb-t">{{ x.title }}</span></button></span>
    </nav>
    <Search />
    <span class="kb-nav-saved" :class="{ 'is-bad': bad.length }" role="status" aria-live="polite">
      <template v-if="offline && !nav.hist()"><span>{{ _t('⚠ 儲存失敗・') }}</span><button class="kb-link-btn" type="button" @click="again">{{ _t('重試') }}</button></template><template v-else>{{ status }}</template>
    </span>
    <span class="kb-nav-hact">
      <button class="kb-nav-hbtn kb-copylink" type="button" data-k="link" :aria-label="_t('複製連結')" :title="cur == null ? _t('複製這張卡片的連結：貼給同事，點開就是這張卡片（對方要有權限看到它）') : _t('複製這個子任務的連結：貼給同事，點開就是這個子任務（對方要有權限看到這張卡片）')" @click="nav.copyLink()"><Icon name="link" /><span>{{ _t('複製連結') }}</span></button>
      <button class="kb-nav-hbtn is-strong" type="button" :title="_t('開啟卡片編輯視窗')" @click="nav.openCard()">{{ nav.hist() || t.can_edit === false ? _t('檢視卡片') : _t('完整編輯') }}</button>
      <button class="kb-nav-hbtn kb-nav-x" type="button" :aria-label="_t('關閉視窗')" :title="_t('關閉視窗')" @click="nav.requestClose()"><Icon name="x" /></button>
    </span>
  </div>
</template>
