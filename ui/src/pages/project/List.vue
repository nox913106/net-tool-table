<script setup>
/* The work of the project as a list: every level under the one above it, then its everyday cards.
   編號 runs 1, 2, 3 … down the list (the project itself is 0); before each title the level prefix the project has chosen. */
import { computed, ref } from 'vue';
import { _t, nameOf, wbs } from '../../tt.js';
import keepFocus from '../../focus.js';

const props = defineProps({ data: Object, kit: Object, openRow: Function, openCard: Function });
const { day, md, st, closed, me } = props.kit;
const HEAD = [_t('編號'), _t('項目'), _t('負責'), _t('開始'), _t('到期'), _t('預估'), _t('狀態')];

const lines = computed(() => {
  const { card, cards, rows, today } = props.data, style = wbs.styleOf(card), mine = me(), out = [];
  const add = (key, r, depth, prefix, who, open) => {
    const late = r.due_at && day(r.due_at) < today && !closed(r.status);
    out.push({ key, r, depth, prefix, who: nameOf(who), mine: !!who && who.id === mine, open, everyday: key[0] === 't', state: late ? _t('逾期') : st(r.status).zh, color: late ? 'var(--danger)' : st(r.status).color });
  };
  const walk = (parent, above) => rows.filter(r => r.card === card.id && (r.parent || null) === parent).forEach((r, i) => {
    const at = [...above, i + 1];
    add('s' + r.id, r, at.length, wbs.label(style, at), r.assignee, () => props.openRow(r));
    walk(r.id, at);
  });
  walk(null, []);
  cards.forEach(t => add('t' + t.id, { ...t, estimate: null }, 1, '', t.assignees?.[0], () => props.openCard(t)));
  return out;
});
const box = ref(null);
keepFocus(box);
</script>

<template>
  <div ref="box" class="pj-tw">
    <table class="pj-table">
      <thead><tr><th v-for="h in HEAD" :key="h">{{ h }}</th></tr></thead>
      <tbody>
        <tr v-for="(x, i) in lines" :key="x.key" class="pj-row" :class="{ mine: x.mine }" tabindex="0" :data-key="x.key" @click="x.open()">
          <td class="n">{{ i + 1 }}</td>
          <td><span :style="{ paddingLeft: `${(x.depth - 1) * 16}px` }"><span v-if="x.prefix" class="g-pfx">{{ x.prefix }}</span><template v-if="x.r.milestone">{{ '◆ ' }}</template><b v-if="x.depth === 1">{{ x.r.title }}</b><template v-else>{{ x.r.title }}</template><span v-if="x.everyday" class="hint">{{ _t('（一般卡）') }}</span></span></td>
          <td>{{ x.who || '—' }}</td>
          <td class="n">{{ x.r.milestone ? '' : md(x.r.start_at) }}</td>
          <td class="n">{{ md(x.r.due_at) }}</td>
          <td class="n">{{ x.r.estimate ? `${+(x.r.estimate / 60).toFixed(1)}h` : '—' }}</td>
          <td><span class="pj-st" :style="{ '--c': x.color }">{{ x.state }}</span></td>
        </tr>
      </tbody>
    </table>
  </div>
  <p class="hint">{{ _t('底色標出指派給你的項目。編號：專案本身是 0，往下依序 1、2、3…；標題前的階層前綴可在專案卡的「階層前綴」選擇。') }}</p>
</template>
