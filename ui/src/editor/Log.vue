<script setup>
/* The tab 活動紀錄: who changed what and when, the newest first, by day. The sentences are made by the kit (board-editor-text.js). */
import { computed, nextTick, onBeforeUnmount, reactive } from 'vue';
import { _t, api, nameOf } from '../tt.js';
import { useEditor } from './card.js';

const ed = useEditor(), { kit, task } = ed;
const log = reactive({ items: [], more: false, created: null, since: null, loaded: false, busy: false, err: null });
let again = false, further = false, gone = false;
onBeforeUnmount(() => { gone = true; });

/** the newest page, or the next older one; a refresh keeps the older pages already shown */
async function load(older = false) {
  if (log.busy) { if (older) further = true; else again = true; return; }              // one at a time: what is asked for meanwhile runs after it
  const last = older ? log.items.at(-1) : null;
  log.busy = true;
  try {
    const r = await api(`/api/tasks/${task.value.id}/activity?limit=50${last ? `&before=${last.id}` : ''}`);
    if (gone) return;
    const seen = new Set(log.items.map(x => x.id));
    if (older) { log.items = [...log.items, ...r.items.filter(x => !seen.has(x.id))]; log.more = r.more; }
    else if (log.loaded && r.more && r.items.some(x => seen.has(x.id))) {
      // the newest page again: it replaces the part it covers (in the server's order), older pages shown stay
      const got = new Set(r.items.map(x => x.id)), edge = r.items.at(-1).at;
      log.items = [...r.items, ...log.items.filter(x => !got.has(x.id) && x.at <= edge)];
    } else { log.items = r.items; log.more = r.more; }
    Object.assign(log, { created: r.created, since: r.since, loaded: true, err: null });
  } catch (e) { log.err = e.message; }
  log.busy = false;
  if (again) { again = false; await load(); }
  if (further && !log.busy) { further = false; if (log.more) await load(true); }
}
async function older(e) {
  const had = document.activeElement === e.currentTarget;
  await load(true);
  await nextTick();
  if (had && !log.more && document.activeElement === document.body) ed.focusTab('log');
}
ed.log = { load };

const rows = computed(() => {
  const out = log.items.map(x => { const [a, b] = kit.logText(x, ed.threads.value?.code).split(kit.LOG_REF); return { key: x.id, at: x.at, a, b, ref: b == null ? null : x.card, auto: !!x.auto }; });
  if (!log.more && log.created?.at) {                     // the start of the card (and, for an older card, where the log begins)
    const at = String(log.created.at).replace('T', ' ');
    if (log.since && at < String(log.since).replace('T', ' ')) out.push({ key: 'since', note: _t('紀錄從 v26.5.0 開始') });
    out.push({ key: 'made', at, a: log.created.actor ? _t('{0} 建立卡片', nameOf(log.created.actor)) : _t('卡片建立'), made: true });
  }
  const today = kit.now(), names = { [kit.isoDay(today)]: _t('今天'), [kit.isoDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1))]: _t('昨天') };
  let day = null;
  for (const r of out) {
    if (r.note) continue;
    r.d = kit.logDate(r.at);
    const k = r.d ? kit.isoDay(r.d) : '';
    if (k !== day) { day = k; r.day = !k ? '' : names[k] || kit.fmt(k, true); }
  }
  return out;
});
</script>

<template>
  <div class="kb-ed-log">
    <template v-if="!log.loaded">
      <p class="kb-ed-muted">{{ log.err ? _t('活動紀錄載入失敗：{0}', log.err) : _t('載入中…') }}</p>
      <button v-if="log.err" class="btn btn-sm" type="button" @click="load()">{{ _t('重試') }}</button>
    </template>
    <template v-else>
      <div class="kb-log" role="list">
        <template v-for="r in rows" :key="r.key">
          <p v-if="r.note" class="kb-log-note" role="listitem">{{ r.note }}</p>
          <template v-else>
            <h3 v-if="r.day != null" class="kb-log-day">{{ r.day }}</h3>
            <div class="kb-log-row" :class="{ 'is-auto': r.auto, 'is-made': r.made }" role="listitem">
              <span class="kb-log-at" :title="r.d ? `${kit.isoDay(r.d)} ${kit.hm(r.d)}` : ''">{{ r.d ? kit.hm(r.d) : '' }}</span>
              <span class="kb-log-text">{{ r.a }}<template v-if="r.ref"><button v-if="r.ref.title != null" class="kb-log-link" type="button" :title="_t('開啟卡片：{0}', r.ref.title)" @click="ed.requestClose(() => kit.openTask(r.ref.id))">#{{ r.ref.id }}</button><span v-else class="kb-log-ref" :title="_t('你看不到這張卡片')">#{{ r.ref.id }}</span></template>{{ r.b }}</span>
            </div>
          </template>
        </template>
      </div>
      <button v-if="log.more" class="btn btn-sm kb-log-more" type="button" :aria-disabled="log.busy" @click="older">{{ log.busy ? _t('載入中…') : _t('載入更早的') }}</button>
      <p v-if="log.err" class="kb-ed-muted">{{ _t('活動紀錄載入失敗：{0}', log.err) }}</p>
    </template>
  </div>
</template>
