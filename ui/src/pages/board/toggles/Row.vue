<script setup>
/* A card or a subtask: one line. r: what it says (lines.js); act: what can be done with it (Toggles.vue). */
import { computed } from 'vue';
import { _t, Avatar, Icon } from '../../../tt.js';
import MenuButton from '../../../editor/MenuButton.vue';
import TagChip from '../TagChip.vue';
import { statusName } from './lines.js';

const props = defineProps({ r: Object, act: Object, kit: Object, people: Boolean, selecting: Boolean, picked: Boolean });
const { STATUS, CLOSED } = props.kit;
const st = computed(() => STATUS[props.r.status] || STATUS.new);
const dates = computed(() => props.r.dates.text + (props.r.dates.late ? _t(' 逾期') : ''));
</script>

<template>
  <div class="tg-row" :class="{ 'tg-card': !r.sub, 'tg-done': CLOSED.has(r.status), 'is-selected': picked }" :style="{ '--d': r.depth }" :data-row="r.key">
    <div class="tg-t">
      <label v-if="selecting && !r.sub" class="tg-pick" :title="_t('選取')"><input type="checkbox" :checked.prop="picked" :aria-label="_t('選取 {0}', r.title)" @change="act.pick(r.id, $event.target.checked)"></label>
      <button type="button" class="tg-chev" :class="{ 'is-none': !r.folds, 'is-empty': !r.any }" :disabled="!r.folds" :aria-expanded="r.open" :aria-label="r.open ? _t('收合 {0}', r.title) : _t('展開 {0}', r.title)" :data-key="'fold:' + r.key" @click="act.flip(r)" />
      <span v-if="r.code" class="tg-code">{{ r.code }}</span>
      <span v-if="r.high" class="tg-flag" :title="_t('高優先')"><Icon name="flag" /></span>
      <button type="button" class="tg-name" :title="r.title" :data-key="'name:' + r.key" @click="act.open(r, $event)">{{ r.title }}</button>
      <span v-if="r.isProject" class="tg-tag is-project">{{ _t('◇ 專案') }}</span>
      <a v-if="r.belongs" class="tg-tag is-project" :href="r.belongs.href" :title="_t('歸屬的專案：點一下開啟專案頁')">{{ r.belongs.text }}</a>
      <span v-if="r.blocked" class="tg-tag is-stuck" :title="r.blocked.title">{{ _t('卡住') }}</span>
      <span v-if="r.team" class="kb-team-tag" :title="r.team">{{ _t('下級') }}</span>
      <TagChip v-for="tag in r.tags" :key="tag.name" :tag="tag" @click="act.tag(tag.name)" />
    </div>
    <MenuButton v-if="r.can.status" class="tg-st" :kit="kit" :name="_t('狀態')" :items="() => act.statuses(r)" :style="{ '--c': st.color }" :title="_t('狀態：{0}（點一下修改）', statusName(st))" :data-key="'status:' + r.key">{{ statusName(st) }}</MenuButton>
    <span v-else class="tg-st is-ro" :style="{ '--c': st.color }">{{ statusName(st) }}</span>
    <component :is="r.can.assign ? 'button' : 'span'" v-if="people" class="tg-who" :class="{ 'is-owner': !r.people.own, 'is-empty': !r.people.text }" :type="r.can.assign ? 'button' : null" :aria-haspopup="r.can.assign ? 'dialog' : null"
      :title="r.people.title ? (r.people.own ? _t('負責：') : _t('建立：')) + r.people.title : _t('未指派')" :data-key="'who:' + r.key" @click="r.can.assign && act.who(r)">
      <span class="tg-faces"><Avatar v-for="p in r.people.faces" :key="p.id ?? p.username" :of="p" :size="22" /></span><span class="tg-nm">{{ r.people.text || (r.can.assign ? _t('指派') : '—') }}</span>
    </component>
    <component :is="r.can.plan && !r.derived ? 'button' : 'span'" class="tg-due" :class="{ 'is-late': r.dates.late, 'is-empty': !r.dates.text }" :type="r.can.plan && !r.derived ? 'button' : null" :aria-haspopup="r.can.plan && !r.derived ? 'dialog' : null"
      :title="[r.dates.title, r.derived ? _t('由下層推算') : ''].filter(Boolean).join('\n') || null" :data-key="'when:' + r.key" @click="r.can.plan && !r.derived && act.when(r)">{{ dates || (r.can.plan && !r.derived ? _t('設定日期') : '—') }}</component>
    <span class="tg-bar" :title="r.barTitle"><template v-if="r.bar"><i :style="{ '--p': r.bar.pct + '%' }" /><span>{{ r.bar.n }}/{{ r.bar.of }}</span></template></span>
    <MenuButton class="tg-more" :kit="kit" :name="_t('更多')" :items="() => act.more(r)" :title="_t('更多')" :aria-label="_t('{0} 的更多動作', r.title)" :data-key="'more:' + r.key">⋯</MenuButton>
  </div>
</template>
