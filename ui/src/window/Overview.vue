<script setup>
/* The detail pane when no subtask is chosen: the card. Its fields are text here (they are changed in the card editor), with its subtasks and its comments. */
import { computed, watch } from 'vue';
import MenuButton from '../editor/MenuButton.vue';
import SubField from '../editor/SubField.vue';
import Thumbs from '../editor/Thumbs.vue';
import Made from '../parts/Made.vue';
import Rich from '../parts/Rich.vue';
import { _t, Avatar, esc, nameOf, store, svg } from '../tt.js';
import Cmt from './Cmt.vue';
import Composer from './Composer.vue';
import Kids from './Kids.vue';
import { useNav } from './nav.js';
import Section from './Section.vue';
import SideBox from './SideBox.vue';
import TimeBar from './TimeBar.vue';

const nav = useNav(), { kit, t, all, replyOpen, schedOpen: open } = nav;
const st = computed(() => kit.STATUS[t.value.status] || kit.STATUS.new), due = computed(() => kit.timing(t.value));
const spent = computed(() => t.value.subtasks?.spent || 0), planned = computed(() => t.value.subtasks?.estimate || 0), time = computed(() => `${kit.fmtMin(spent.value)} / ${planned.value ? kit.fmtMin(planned.value) : '—'}`);
const text = computed(() => (t.value.description || '').trim()), comments = computed(() => all.value.filter(c => !c.task)), files = computed(() => [...(t.value.images || []), ...(t.value.files || [])]);
const plan = computed(() => kit.scheduleText({ ...t.value, deps: t.value.deps || [] }, { onDep: nav.goDep }).el);
watch(open, v => store.set('kb-nav-sched-open', v));
const more = () => [
  { html: svg('link') + esc(_t('複製連結')), run: () => nav.copyLink(`${location.origin}/#/card/${nav.id}`) },
  window.TTAI?.on && window.TTAIPM && !nav.hist() ? { html: svg('sparkles') + esc(_t('賈維斯')), run: () => TTAIPM.open(nav.id, { target: { card: nav.id, sub: null } }) } : null,
];
</script>

<template>
  <div class="kb-nav-dhead">
    <div class="kb-nav-dtop">
      <span class="kb-nav-kicker">{{ kit.isProject(t) ? _t('主卡・專案') : _t('主卡・維運') }}</span>
      <span class="kb-nav-st is-static" :style="{ '--c': st.color }"><span class="kb-nav-st-dot" aria-hidden="true" /><span>{{ nav.statusText(st) }}</span></span>
      <span v-if="due.due === 'overdue'" class="kb-nav-late">{{ due.dueText }}</span><span class="spacer" />
      <MenuButton class="kb-nav-hbtn" data-k="more" :items="more" :name="_t('更多')">{{ _t('更多 ⋯') }}</MenuButton>
    </div>
    <h1 class="kb-nav-title" tabindex="-1" data-k="h1">{{ t.title }}</h1>
    <div class="kb-sf is-facts">
      <div class="kb-sf-grid" :style="{ '--cols': nav.people ? 5 : 4 }">
        <SubField v-if="nav.people" :name="_t('負責人')"><span v-if="t.assignees?.length" class="kb-sf-ro"><span v-for="p in t.assignees" :key="p.username" class="kb-sf-person"><Avatar :of="p" :size="18" /><span>{{ nameOf(p) }}</span></span></span><span v-else class="kb-sf-ro is-muted">{{ _t('未指派') }}</span></SubField>
        <SubField :name="_t('開始')"><span class="kb-sf-ro is-mono">{{ t.start_at ? kit.fmt(t.start_at, true) : '—' }}</span></SubField>
        <SubField :name="_t('到期')"><span class="kb-sf-ro is-mono" :class="{ 'is-over': due.due === 'overdue' }">{{ t.due_at ? kit.fmt(t.due_at, true) : '—' }}</span></SubField>
        <SubField :name="_t('優先')"><span class="kb-sf-ro">{{ (kit.PRIORITIES.find(p => p[0] === (t.priority || 'normal')) || kit.PRIORITIES[1])[1] }}</span></SubField>
        <SubField :name="_t('工時 / 預估')"><span class="kb-sf-ro is-mono">{{ time }}</span></SubField>
      </div>
    </div>
    <p class="kb-nav-hint">{{ _t('卡片的欄位在「完整編輯」修改；這裡可以新增子任務和留言。') }}</p>
  </div>
  <div class="kb-nav-dbody">
    <div class="kb-nav-dmain">
      <Kids :name="_t('子任務')" />
      <Section class="kb-nav-desc" :name="_t('說明')">
        <Rich v-if="text" class="kb-nav-desc-text" :text="text" :names="nav.names.value" /><p v-else class="kb-nav-muted">{{ _t('沒有說明') }}</p>
        <div class="kb-nav-btns is-start"><button class="kb-link-btn" type="button" data-k="full2" @click="nav.openCard()">{{ nav.hist() || t.can_edit === false ? _t('檢視卡片 →') : _t('完整編輯 →') }}</button></div>
      </Section>
      <Section class="kb-nav-cmts" :name="_t('卡片留言')" :count="comments.length">
        <template v-for="c in comments" :key="c.id">
          <Cmt :r="c" answer />
          <div v-if="c.replies?.length || replyOpen === c.id" class="kb-nav-replies"><Cmt v-for="r in c.replies || []" :key="r.id" :r="r" /><Composer v-if="replyOpen === c.id && !nav.hist()" :k="'reply:' + c.id" :parent="c.id" :hint="_t('回覆 {0}…', nameOf(c.author))" /></div>
        </template>
        <p v-if="!comments.length" class="kb-nav-muted">{{ _t('還沒有留言') }}</p>
        <Composer v-if="!nav.hist()" k="cmt:card" :hint="_t('在卡片留言…')" />
        <p class="kb-nav-hint">{{ _t('子任務的留言留在各子任務裡，這裡只放整張卡片的討論。') }}</p>
      </Section>
    </div>
    <div class="kb-nav-dside">
      <section class="kb-nav-sbox kb-nav-time">
        <div class="kb-nav-time-head"><h2 class="kb-nav-h2">{{ _t('工時') }}</h2><span class="kb-nav-mono" :class="{ 'is-over': planned && spent > planned }">{{ time }}</span></div>
        <TimeBar :spent="spent" :planned="planned" /><p class="kb-nav-hint">{{ _t('含所有下層；計時與明細在各子任務') }}</p>
      </section>
      <SideBox id="kb-nav-sched" v-model:open="open" :name="_t('排程（甘特）')" :state="kit.baselineText(t)" :tip="kit.TIPS.sched"><Made :el="plan" /></SideBox>
      <section v-if="files.length" class="kb-nav-sbox"><div class="kb-nav-time-head"><h2 class="kb-nav-h2">{{ _t('附件') }}</h2><span class="kb-nav-n">{{ files.length }}</span></div><Thumbs :list="files" /></section>
    </div>
  </div>
</template>
