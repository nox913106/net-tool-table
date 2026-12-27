<script setup>
/* One card. x: what it shows (model.js). act: what can be done with it (Kanban.vue). */
import { _t, Avatar, Icon } from '../../tt.js';
import Rich from '../../parts/Rich.vue';
import TagChip from './TagChip.vue';

const props = defineProps({ x: Object, act: Object, selecting: Boolean, picked: Boolean, held: Boolean, flash: Boolean });

function click(e) {
  if (props.selecting) {
    if (!e.target.closest('.kb-select')) { e.preventDefault(); props.act.pick(props.x.id); }        // the box itself ticks by its own
  } else if (e.ctrlKey || e.metaKey) props.act.begin(props.x.id);
  else props.act.open(props.x);
}
function key(e) {
  if (e.target !== e.currentTarget) return;        // on something in the card
  if (e.key === 'Enter') props.act.open(props.x);
  else if (e.key === ' ' && props.selecting) { e.preventDefault(); props.act.pick(props.x.id); }
}
</script>

<template>
  <article class="kb-card" :class="[...x.cls, { 'is-selected': picked, dragging: held, 'kb-flash': flash }]" :draggable="x.movable && !selecting" tabindex="0" :data-id="x.id" :data-key="x.id"
    :title="x.movable ? null : _t('唯讀：你可以檢視與留言')" @click="click" @keydown="key" @dragstart="act.take($event, x)" @dragend="act.end()">
    <div v-if="x.part" class="kb-part-head"><span class="kb-part-badge">{{ _t('協作') }}</span><span>{{ x.part.lead }}</span></div>
    <label v-if="selecting" class="kb-select" :title="_t('選取')"><input type="checkbox" tabindex="-1" :checked="picked" @change="act.pick(x.id, $event.target.checked)"></label>
    <div v-if="x.cover" class="kb-cover"><img :src="x.cover" alt="" loading="lazy" draggable="false"></div>
    <div class="kb-card-title">
      <span v-if="x.high" class="kb-flag" :title="_t('高優先')"><Icon name="flag" /></span>
      <span>{{ x.title }}</span>
      <span v-if="x.team" class="kb-team-tag" :title="x.team">{{ _t('下級') }}</span>
    </div>
    <div v-if="x.tags.length" class="kb-tags"><TagChip v-for="tag in x.tags" :key="tag.name" :tag="tag" @click.prevent.stop="act.tag(tag.name)" /></div>
    <div v-if="x.project" class="kb-proj">
      <div class="kb-proj-row">
        <span class="kb-proj-badge">{{ _t('◇ 專案') }}</span>
        <span v-if="x.project.rank" class="kb-proj-rank" :title="_t('主管排序')">#{{ x.project.rank }}</span>
        <span v-if="x.project.slip" class="kb-chip" :class="x.project.late ? 'due-overdue' : 'kb-chip-ok'">{{ x.project.slip }}</span>
        <span v-if="x.project.problems" class="kb-chip due-overdue" :title="x.project.which">{{ x.project.problems }}</span>
      </div>
      <div v-if="x.project.next" class="kb-proj-next">{{ x.project.next }}</div>
      <div class="kb-proj-row"><span class="kb-proj-bar"><i :style="{ width: x.project.pct + '%' }" /></span><span class="kb-proj-pct">{{ x.project.pct }}%</span></div>
      <div v-if="x.project.mine" class="kb-proj-mine">{{ x.project.mine }}</div>
    </div>
    <a v-if="x.belongs" class="kb-belongs" :href="x.belongs.href" :title="_t('歸屬的專案：點一下開啟專案頁')" @click.stop>{{ x.belongs.text }}</a>
    <div v-if="x.blocked" class="kb-blocked-bar" :title="x.blocked.title">{{ x.blocked.text }}</div>
    <Rich v-if="x.text" class="kb-card-desc" :text="x.text" :names="x.names" inline />
    <div v-if="x.chips.length" class="kb-chips">
      <span v-for="c in x.chips" :key="c.key" class="kb-chip" :class="c.cls" :title="c.title" :style="c.style"><Icon :name="c.icon" /><span v-if="c.text">{{ c.text }}</span></span>
    </div>
    <div v-if="x.progress" class="kb-progress" :class="{ full: x.progress.pct === 100 }" :title="x.progress.title">
      <span class="kb-progress-bar"><span :style="{ width: x.progress.pct + '%' }" /></span><span class="kb-progress-text">{{ x.progress.pct }}%</span>
    </div>
    <div v-if="x.crew" class="kb-people">
      <span v-if="x.crew.comments" class="kb-meta" :title="_t('{0} 則留言', x.crew.comments)"><Icon name="message" />{{ x.crew.comments }}</span>
      <span v-if="x.crew.all" class="kb-meta kb-who" :title="x.crew.all"><span v-if="x.crew.lead" class="mention-bubble">{{ x.crew.lead }}</span><template v-if="!x.crew.lead">{{ x.crew.rest }}</template><span v-else-if="x.crew.rest">{{ x.crew.rest }}</span></span>
      <span class="spacer" />
      <span class="avatars" :class="{ 'is-owner': !x.crew.own }" :title="x.crew.names"><Avatar v-for="p in x.crew.faces" :key="p.id" :of="p" :size="22" /></span>
    </div>
    <template v-if="x.below">
      <div v-if="x.part" class="kb-part-note">{{ x.part.what }}</div>
      <div class="kb-tree-bar">
        <button type="button" class="kb-tree-toggle" :title="_t('開啟任務視窗：整張卡片的子任務、工時與留言')" @click.stop="act.window(x)"><span>{{ x.below }}</span><span class="kb-tree-caret">⧉</span></button>
      </div>
    </template>
  </article>
</template>
