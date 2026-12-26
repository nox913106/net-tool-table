<script setup>
/* 寄出我的週報: the lists of one week as a mail. Ready to send as a file for the mail program, or copied to be pasted. */
import { computed, onMounted, reactive, ref } from 'vue';
import { _t, _tc, lang, store, toast } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import Dialog from '../../parts/Dialog.vue';
import Field from '../../parts/Field.vue';
import TextBox from '../../parts/TextBox.vue';
import MailTo from './MailTo.vue';
import { useRecipients } from './recipients.js';
import { theWeek } from './week.js';

const props = defineProps({ d: Object, g: Object });                  // the week as it was when this was opened: the mail does not change under one's hands
const emit = defineEmits(['close']);
const { kit } = theWeek();

const saved = store.get('weekly-mail', {}) || {}, { week, manager } = props.d;
const to = useRecipients(kit, saved.to || '');
const cc = useRecipients(kit, saved.cc ?? (manager?.email ? `${manager.name.replace(kit.SPLIT, ' ')} <${manager.email}>` : ''));
const f = reactive({ hi: saved.hi || '', subject: _t('Weekly Output W{0} - {1} 工作進度', week.no, props.g.name), note: '', notes: saved.notes === true });
const html = computed(() => kit.mailHtml(props.d, props.g, { hi: f.hi.trim(), note: f.note, notes: f.notes }));

const mail = ref(null), toBox = ref(null), ccBox = ref(null), busy = ref(false);
const phone = matchMedia('(hover: none) and (pointer: coarse)').matches;   // phones open an .eml only to read it
onMounted(() => toBox.value.focus());

/** Whom it went to is there the next time. */
function keep() {
  to.flush();
  cc.flush();
  store.set('weekly-mail', { to: to.text(), cc: cc.text(), hi: f.hi.trim(), notes: f.notes });
}
function close() {
  keep();
  emit('close');
}
/** Everything typed is an address: else say which text is not, and stay. */
function allSet() {
  const rest = [...to.flush(), ...cc.flush()];
  if (rest.length) {
    toast(_t('「{0}」不是完整的信箱：請從清單選，或改成完整的信箱', rest[0]), true);
    (to.typed ? toBox : ccBox).value.focus();
  }
  return !rest.length;
}

const excel = () => kit.excel(props.d, props.g, false, 'people');
async function ready() {
  if (!allSet()) return;
  keep();
  const m = { to: to.people(), cc: cc.people(), subject: f.subject, html: mail.value.innerHTML };   // now: the dialog may be closed before the file comes
  busy.value = true;
  try {
    const file = await kit.fetchFile('/api/weekly/export.xlsx', kit.excelBody(props.d, props.g, false, 'people'), 'weekly.xlsx');
    kit.saveFile(new Blob([await kit.mailFile({ ...m, file })], { type: 'message/rfc822' }), file.name.replace(/\.xlsx$/i, '') + '.eml');
    toast(_t('信已備妥並下載：打開它，按「傳送」就寄出'));
  } catch (e) { toast(e.message, true); }
  busy.value = false;
}
/** A mailto link carries no tables: the content is pasted. All of it within the click, or the browser refuses to copy. */
function open() {
  if (!allSet()) return;
  keep();
  const join = r => r.list.map(p => encodeURIComponent(p.email)).join(',').replace(/%40/g, '@');
  const ok = copy(), c = join(cc), a = document.createElement('a');
  a.href = `mailto:${join(to)}?${c ? `cc=${c}&` : ''}subject=${encodeURIComponent(f.subject)}`;
  document.body.append(a);
  a.click();
  a.remove();
  toast(ok ? _t('新信已開啟，內容已複製：在信裡按 Ctrl+V 貼上') : _t('瀏覽器不允許複製：內容已選取，請按 Ctrl+C，再到信裡貼上'), !ok);
}
function copy() {
  const box = mail.value, put = e => {
    e.preventDefault();
    e.stopPropagation();
    e.clipboardData.setData('text/html', box.innerHTML);
    e.clipboardData.setData('text/plain', box.innerText);
  };
  const sel = getSelection(), r = document.createRange();
  r.selectNodeContents(box);                                           // Safari copies nothing without a selection
  sel.removeAllRanges();
  sel.addRange(r);
  document.addEventListener('copy', put, true);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* refused */ }
  document.removeEventListener('copy', put, true);
  if (ok) sel.removeAllRanges();
  return ok;
}
</script>

<template>
  <Dialog :title="_t('寄出我的週報')" icon="send" box="wk-modal" card="wk-mail-card" refocus @close="emit('close')">
    <p class="wk-p">{{ _t('按「備妥整封信」，再打開下載的檔案：收件人、副本、主旨、內容與 Excel 附件都已放好，在 Outlook 按「傳送」就用你自己的帳號寄出。打不開或不能編輯時（例如手機），改按「開新信自己貼上」。') }}</p>
    <div class="wk-mail-grid">
      <div class="wk-mail-form">
        <MailTo id="wk-to" ref="toBox" :of="to" :label="_t('收件人')" />
        <MailTo id="wk-cc" ref="ccBox" :of="cc" :label="_t('副本')" />
        <Field :label="_t('稱呼')"><TextBox v-model="f.hi" type="text" :placeholder="_t('例如：小明')" autocomplete="off" /></Field>
        <Field :label="_t('主旨')"><TextBox v-model="f.subject" type="text" placeholder="" autocomplete="off" /></Field>
        <Field :label="_t('補充說明')"><textarea class="input wk-note" rows="4" :placeholder="_t('看板上沒有的工作，空白就不會出現在信裡')" :value="f.note" @input="f.note = $event.target.value" /></Field>
        <label class="check wk-check"><input v-model="f.notes" type="checkbox"><span>{{ _t('附上每個異動項目的最新留言') }}</span></label>
      </div>
      <!-- eslint-disable-next-line vue/no-v-html -- weekly.js makes it, and every text in it goes through esc() -->
      <div class="wk-mail-view"><div ref="mail" class="wk-mail" :lang="lang" v-html="html" /></div>
    </div>
    <template #foot>
      <Btn kind="ghost" @click="close">{{ _tc('close', '關閉') }}</Btn>
      <span class="spacer" />
      <Btn icon="download" @click="excel">{{ _t('下載附件 Excel') }}</Btn>
      <Btn v-if="!phone" icon="external" :title="_t('用這台電腦預設的郵件程式開一封新信，填好收件人、副本與主旨；信件內容同時複製好')" @click="open">{{ _t('開新信自己貼上') }}</Btn>
      <Btn :kind="phone ? undefined : 'primary'" icon="send" :title="_t('下載一封完整的信：收件人、副本、主旨、內容與 Excel 附件都已放好，打開後按「傳送」')" :disabled="busy" @click="ready">{{ _t('備妥整封信') }}</Btn>
      <Btn v-if="phone" kind="primary" icon="external" :title="_t('用這台電腦預設的郵件程式開一封新信，填好收件人、副本與主旨；信件內容同時複製好')" @click="open">{{ _t('開新信自己貼上') }}</Btn>
    </template>
  </Dialog>
</template>
