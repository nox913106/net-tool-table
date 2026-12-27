<script setup>
/* An answer: a tab for every service that was asked, which one it was, and the text. */
import { computed } from 'vue';
import { _t, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import { shown } from './answer.js';
import Md from './Md.vue';

const props = defineProps({ r: Object, use: Function });              // use(text): put it into the description
const cur = defineModel('cur', { type: Number, default: 0 });
const all = computed(() => shown(props.r)), a = computed(() => all.value[cur.value]);
const failed = props.r?.results && props.r.mode !== 'parallel' ? props.r.results.filter(x => !x.ok) : [];
const facts = x => `${x.model || ''} · ${(x.latency_ms / 1000).toFixed(1)}s` + (x.ok ? ` · ${x.input_tokens}+${x.output_tokens} token` : '');
async function copy() { try { await navigator.clipboard.writeText(a.value.text); toast(_t('已複製')); } catch { /* not allowed */ } }
</script>

<template>
  <div class="ai-view">
    <div class="ai-tabs" :hidden="all.length < 2"><button v-for="(x, i) in all" :key="i" type="button" class="ai-tab" :class="{ fail: !x.ok }" :aria-pressed="i === cur" @click="cur = i">{{ x.name }}</button></div>
    <div v-if="a" class="ai-pane">
      <div class="ai-meta">
        <span class="ai-loc" :class="'ai-loc-' + (a.location || 'onprem')">{{ a.location === 'cloud' ? _t('雲端') : _t('地端') }}</span><b>{{ a.name }}</b><span class="hint">{{ facts(a) }}</span><span class="spacer" />
        <template v-if="a.ok"><Btn v-if="use" class="btn-sm" icon="plus" @click="use(a.text)">{{ _t('加到說明') }}</Btn><Btn class="btn-sm" kind="ghost" icon="copy" @click="copy">{{ _t('複製') }}</Btn></template>
      </div>
      <Md v-if="a.ok" :text="a.text" /><p v-else class="ai-err">{{ a.error }}</p>
    </div>
    <p v-if="failed.length" class="hint">{{ _t('已略過無法回覆的服務：{0}', failed.map(x => _t('{0}（{1}）', x.name, x.error)).join(_t('；'))) }}</p>
  </div>
</template>
