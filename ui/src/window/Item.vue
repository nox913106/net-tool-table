<script setup>
/* The detail pane: one subtask. Made anew for each item (its key), so what must outlive it is in nav.js. */
import { computed } from 'vue';
import MenuButton from '../editor/MenuButton.vue';
import { _t, esc, svg } from '../tt.js';
import Cmt from './Cmt.vue';
import Composer from './Composer.vue';
import Desc from './Desc.vue';
import Facts from './Facts.vue';
import Kids from './Kids.vue';
import { useNav } from './nav.js';
import Remind from './Remind.vue';
import Sched from './Sched.vue';
import Section from './Section.vue';
import Time from './Time.vue';
import Title from './Title.vue';

const props = defineProps({ c: Object });
const nav = useNav(), { kit, kidsOf } = nav;
const code = computed(() => nav.codeOf(props.c)), key = computed(() => nav.statusOf(props.c)), st = computed(() => kit.STATUS[key.value] || kit.STATUS.new);
const due = computed(() => kit.timing({ status: key.value, due_at: nav.view(props.c, 'due_at') }));
const states = () => [kidsOf(props.c.id).length ? { hint: kit.TIPS.derived } : null,
  ...kit.SUB_STATUSES.map(x => ({ text: nav.statusText(x), c: x.color, on: x.key === key.value, run: () => nav.setStatus(props.c, x.key) }))];
function more(button) {
  const c = props.c, free = !nav.hist(), ai = !!window.TTAI?.on, icon = (name, text) => svg(name) + esc(text);
  return [
    { html: icon('link', _t('複製連結')), run: () => nav.copyLink(`${location.origin}/#/card/${nav.id}/s/${c.id}`) },
    free && c.can_make_task ? { text: _t('轉成卡片'), run: () => kit.toCard(c, nav.converter) } : null,
    free && kit.canMoveSub(c, nav.mover) ? { text: _t('移到其他主項…'), run: () => kit.movePicker(button, c, nav.mover) } : null,
    ai ? { html: icon('sparkles', _t('AI 建議')), run: () => TTAI.suggest({ card_id: nav.id, comment_id: c.id, title: c.task.title }, c.can_edit_body && free ? text => nav.editDesc(c, text) : null) } : null,
    ai && window.TTAIPM && free ? { html: icon('sparkles', _t('賈維斯')), run: () => TTAIPM.open(nav.id, { target: { card: nav.id, sub: c.id } }) } : null,
    !c.task_parent_id && c.can_make_task && !kidsOf(c.id).length && free ? { text: _t('改回一般留言'), run: () => nav.backToComment(c) } : null,
    c.can_delete && free ? { sep: true } : null,
    c.can_delete && free ? { html: icon('trash', _t('刪除')), danger: true, run: () => nav.remove(c) } : null,
  ];
}
</script>

<template>
  <div class="kb-nav-dhead">
    <div class="kb-nav-dtop">
      <button class="kb-nav-hbtn kb-nav-up" type="button" data-k="up" @click="nav.go(c.task_parent_id || null)">{{ _t('‹ 上一層') }}</button><span v-if="code" class="kb-nav-dcode">{{ code }}</span>
      <MenuButton v-if="c.task.can_update && !nav.hist()" class="kb-nav-st" :style="{ '--c': st.color }" data-k="st" :title="_t('狀態（點一下修改）')" :items="states" :name="_t('狀態')"><span class="kb-nav-st-dot" aria-hidden="true" /><span>{{ nav.statusText(st) }}</span><span class="kb-nav-caret" aria-hidden="true">▾</span></MenuButton>
      <span v-else class="kb-nav-st is-static" :style="{ '--c': st.color }"><span class="kb-nav-st-dot" aria-hidden="true" /><span>{{ nav.statusText(st) }}</span></span>
      <span v-if="due.due === 'overdue'" class="kb-nav-late">{{ due.dueText }}</span><span class="spacer" />
      <MenuButton class="kb-nav-hbtn" data-k="more" :items="more" :name="_t('更多')">{{ _t('更多 ⋯') }}</MenuButton>
    </div>
    <Title :c="c" />
    <Facts :c="c" />
  </div>
  <div class="kb-nav-dbody">
    <div class="kb-nav-dmain">
      <Kids :of="c.id" :name="_t('下層子任務')" />
      <Desc :c="c" />
      <Section class="kb-nav-cmts" :name="_t('留言')" :count="c.replies?.length || 0"><Cmt v-for="r in c.replies || []" :key="r.id" :r="r" /><Composer v-if="!nav.hist()" :k="'cmt:' + c.id" :parent="c.id" :hint="_t('留言…')" /></Section>
    </div>
    <div class="kb-nav-dside"><Time :c="c" /><Sched :c="c" /><Remind :c="c" /></div>
  </div>
</template>
