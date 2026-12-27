<script setup>
/* 說明 of the item: text; pressed, the text box with its toolbar. 完成, Ctrl+Enter or leaving it saves, Esc puts it back. */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import RichBox from '../editor/RichBox.vue';
import Rich from '../parts/Rich.vue';
import { _t, Icon } from '../tt.js';
import { useBox, useNav } from './nav.js';
import Section from './Section.vue';

const props = defineProps({ c: Object });
const nav = useNav(), { kit, drafts, descEditing, descSaver } = nav;
const id = props.c.id, k = `desc:${id}`, box = useBox(k), section = ref(null);
const can = computed(() => !!props.c.can_edit_body && !nav.hist()), editing = computed(() => can.value && descEditing.value === id);
const text = computed(() => nav.descOf(props.c)), fail = computed(() => nav.failedDesc(props.c));
const ai = () => !!window.TTAI?.on;
const suggest = () => TTAI.suggest({ card_id: nav.id, comment_id: id, title: props.c.task.title }, v => nav.editDesc(props.c, v));
function key(e) {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); nav.commitDesc(); }
  else if (e.key === 'Escape' && !kit.ime(e)) { e.preventDefault(); e.stopPropagation(); nav.endDesc(true); }
}
// left: saved after the click that left it has landed, or what is being clicked would move away
let unwatch = null;
const stop = () => { unwatch?.(); unwatch = null; };
watch(editing, on => {
  stop();
  if (on) unwatch = kit.leaving(section.value.$el, nav.onTop, () => setTimeout(() => { if (descEditing.value === id) nav.commitDesc(false); }, 0));
}, { flush: 'post', immediate: true });
onBeforeUnmount(stop);
const theirs = computed(() => String(fail.value.err.detail?.current?.body ?? '').replace(/\s+/g, ' ').slice(0, 40) || _t('（空白）'));
function takeTheirs() { descSaver.drop(k); nav.refreshNow(); }
</script>

<template>
  <Section ref="section" class="kb-nav-descsec" :class="{ 'kb-nav-editing': editing }" :name="_t('說明')">
    <template v-if="editing">
      <RichBox ref="box" class="textarea kb-nav-desc-in" rows="5" :data-k="k" :text="drafts.get(k)" :aria-label="_t('說明')" :placeholder="nav.people ? _t('細節、步驟、注意事項…（@ 提到同事）') : _t('細節、步驟、注意事項…')" @type="v => drafts.set(k, v)" @keydown="key" />
      <div class="kb-nav-btns">
        <button v-if="ai()" class="btn btn-ghost btn-sm" type="button" :title="_t('AI 建議：這項工作的內容、執行流程與需要保留的截圖')" @click="suggest"><Icon name="sparkles" />{{ _t('AI 建議') }}</button>
        <button class="btn btn-sm" type="button" :data-k="'descdone:' + id" @click="nav.commitDesc()">{{ _t('完成') }}</button>
      </div>
    </template>
    <template v-else>
      <div v-if="can && text.trim()" class="kb-nav-descview" role="button" tabindex="0" :title="_t('點一下編輯')" :data-k="'descview:' + id" @click="$event.target.closest('a, button') || nav.editDesc(c)" @keydown.enter.self.prevent="nav.editDesc(c)"><Rich class="kb-nav-desc-text" :text="text" :names="nav.names.value" /></div>
      <button v-else-if="can" class="kb-nav-adddesc" type="button" :data-k="'descview:' + id" @click="nav.editDesc(c)">{{ _t('＋ 加說明') }}</button>
      <Rich v-else-if="text.trim()" class="kb-nav-desc-text" :text="text" :names="nav.names.value" />
      <p v-else class="kb-nav-muted">{{ _t('沒有說明') }}</p>
      <div v-if="fail?.kind === 'conflict'" class="kb-ed-conflict" role="alert">
        <span>{{ _t('「{0}」剛被別人改成 {1}', _t('說明'), theirs) }}</span><span class="spacer" />
        <button class="btn btn-sm" type="button" @click="descSaver.retry(k, true)">{{ _t('用我的') }}</button>
        <button class="btn btn-sm" type="button" @click="takeTheirs">{{ _t('用對方的') }}</button>
      </div>
      <div v-else-if="fail" class="kb-ed-err" role="alert">
        <span>{{ fail.kind === 'net' ? _t('⚠ 沒有存到（連不上伺服器），你的修改還在') : _t('{0}：{1}', _t('說明'), fail.err.message) }}</span>
        <button v-if="fail.kind === 'net'" class="kb-link-btn" type="button" @click="descSaver.retry(k)"><Icon name="refresh" /><span>{{ _t('重試') }}</span></button>
        <button class="kb-link-btn" type="button" @click="descSaver.drop(k)">{{ _t('放棄這次修改') }}</button>
      </div>
    </template>
  </Section>
</template>
