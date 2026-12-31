<script setup>
/* AD 登入（LDAP）. The password of the service account never comes back from the server: only whether there is one. */
import { reactive, ref, shallowRef, watch } from 'vue';
import { _t, api, toast } from '../tt.js';
import { follow } from '../draft.js';
import Btn from '../parts/Btn.vue';
import Choice from '../parts/Choice.vue';
import Field from '../parts/Field.vue';
import TextArea from '../parts/TextArea.vue';
import TextBox from '../parts/TextBox.vue';
import Toggle from '../parts/Toggle.vue';
import Steps from './parts/Steps.vue';
import SysCard from './parts/SysCard.vue';
import { useTest } from './steps.js';

const props = defineProps({ now: Object });
const L = shallowRef(props.now), TEXTS = ['url', 'base_dn', 'bind_dn', 'domain', 'user_filter', 'login_attr', 'name_attr', 'dept_attr', 'mail_attr', 'manager_attr'];
const shown = l => ({
  ...Object.fromEntries(TEXTS.map(k => [k, l[k] || ''])), manager_attr: l.manager_attr || 'manager',
  enabled: !!l.enabled, sync_manager: l.sync_manager !== false, starttls: !!l.starttls, tls_verify: !!l.tls_verify,
  dept_source: l.dept_source || 'attr', refresh_minutes: Number(l.refresh_minutes ?? 60), ca_pem: l.ca_pem || '', timeout: l.timeout,
});
const f = reactive(shown(props.now)), draft = follow(f, shown(props.now));
watch(() => props.now, l => { L.value = l; draft.take(shown(l)); });
const password = ref(''), forget = ref(false);    // forget: the stored password goes when this is saved
const SOURCES = [['attr', _t('部門屬性（department）')], ['ou', _t('所在的 OU（組織單位）')], ['attr_ou', _t('部門屬性；沒有時用 OU')]];
const EVERY = [[15, _t('每 15 分鐘')], [60, _t('每小時')], [360, _t('每 6 小時')], [1440, _t('每天')], [0, _t('關閉')]];

const values = () => ({
  ...f, ...Object.fromEntries(TEXTS.map(k => [k, f[k].trim()])), manager_attr: f.manager_attr.trim() || 'manager', timeout: Number(f.timeout) || 6,
  bind_password: password.value || (forget.value ? '' : null),        // null: as it is
});
async function save() {
  const sent = password.value, form = { ...f };
  try {
    L.value = await api('/api/system/ldap', { method: 'PUT', body: values() });
    draft.saved(form, shown(L.value));
    if (password.value === sent) password.value = '';
    forget.value = false;
    toast(L.value.enabled ? _t('AD 設定已儲存並啟用') : _t('AD 設定已儲存（未啟用）'));
  } catch (e) { toast(e.message, true); }
}
function clear() {
  forget.value = true;
  toast(_t('儲存後會清除服務帳號密碼'));
}

const t = reactive({ username: '', password: '', search: '' });
const { steps, busy, test } = useTest();
const run = () => test('/api/system/ldap/test', { ...values(), username: t.username.trim(), password: t.password, search: t.search.trim() });
</script>

<template>
  <SysCard icon="users" :title="_t('AD 登入（LDAP）')" :intro="_t('使用者用 Windows / AD 帳號密碼登入；第一次登入自動建立為「使用者」。服務帳號密碼加密保存，不會再顯示。<br>建議使用 <b>ldaps://</b>（636）；用 <b>ldap://</b>（389）時請開 StartTLS，否則密碼以明文傳送。')">
    <Toggle v-model="f.enabled" :label="_t('啟用 AD 登入')" />
    <div class="sys-form">
      <Field :label="_t('伺服器')" :hint="_t('可填多台中的一台；IP 或主機名稱皆可')"><TextBox v-model="f.url" placeholder="ldaps://dc1.corp.local" /></Field>
      <Field :label="_t('Base DN（搜尋起點）')"><TextBox v-model="f.base_dn" placeholder="DC=corp,DC=local" /></Field>
      <Field :label="_t('服務帳號 DN（建議）')" :hint="_t('唯讀帳號即可。有它才能在看板 @ 還沒登入過的同事、在「帳號管理」預先加入帳號')"><TextBox v-model="f.bind_dn" placeholder="CN=svc-tooltable,OU=Service Accounts,DC=corp,DC=local" /></Field>
      <div class="field">
        <span class="field-label">{{ _t('服務帳號密碼') }}</span>
        <TextBox v-model="password" type="password" autocomplete="new-password" :placeholder="forget ? _t('（儲存後清除）') : L.bind_password_set ? _t('••••••••（已設定；留空 = 不變）') : _t('服務帳號密碼')" />
        <Btn v-if="L.bind_password_set" class="btn-sm" kind="ghost" @click="clear">{{ _t('清除已存的密碼') }}</Btn>
      </div>
      <Field :label="_t('網域（UPN 後綴）')" :hint="_t('登入頁會在帳號後面自動帶入「@網域」，例如 ad.corp.local；不用服務帳號時也用它登入 AD。本機帳號不會加上後綴')"><TextBox v-model="f.domain" placeholder="corp.local" /></Field>
      <Field :label="_t('只允許這些帳號登入（選填）')" :hint="_t('LDAP 篩選，例如某個群組的成員')"><TextBox v-model="f.user_filter" placeholder="(memberOf=CN=ToolTable-Users,OU=Groups,DC=corp,DC=local)" /></Field>
      <Field :label="_t('部門來源')" :hint="_t('公司用 OU 區分部門（帳號搬到別的 OU 就是調部門）時選「所在的 OU」：取帳號所在的那一層 OU 名稱，例如 OU=ETD - SCADA')"><Choice v-model="f.dept_source" :options="SOURCES" /></Field>
      <Field :label="_t('自動從 AD 更新')" :hint="_t('需要服務帳號：定期重新讀取所有帳號的姓名、信箱、部門與上級；打開「帳號管理」「組織架構」時若超過 15 分鐘也會先更新。沒有服務帳號時只在登入時，或按「立即從 AD 更新」輸入自己的帳密')"><Choice v-model="f.refresh_minutes" :options="EVERY" /></Field>
      <details class="sys-advanced">
        <summary>{{ _t('進階：屬性名稱、TLS、逾時') }}</summary>
        <div class="sys-form">
          <Field :label="_t('帳號屬性')"><TextBox v-model="f.login_attr" /></Field>
          <Field :label="_t('姓名屬性')"><TextBox v-model="f.name_attr" /></Field>
          <Field :label="_t('部門屬性（公開看板分組）')"><TextBox v-model="f.dept_attr" /></Field>
          <Field :label="_t('信箱屬性')"><TextBox v-model="f.mail_attr" /></Field>
          <Field :label="_t('上級屬性')"><TextBox v-model="f.manager_attr" /></Field>
          <div class="field span-all"><Toggle v-model="f.sync_manager" :label="_t('從 AD 同步上級（manager 屬性；登入時更新，在「帳號管理」手動設定的不受影響）')" /></div>
          <div class="field span-all"><Toggle v-model="f.starttls" :label="_t('ldap:// 時使用 StartTLS 加密')" /><Toggle v-model="f.tls_verify" :label="_t('驗證網域控制站憑證（建議）')" /></div>
          <div class="span-all">
            <Field :label="_t('內部 CA 憑證（PEM）')" :hint="L.ca_subjects?.length ? _t('目前信任：') + L.ca_subjects.join(_t('；')) : _t('網域控制站的憑證由內部 CA 簽發時才需要')">
              <TextArea v-model="f.ca_pem" class="mono" rows="4" :placeholder="_t('-----BEGIN CERTIFICATE-----\n（內部 CA 簽發時貼上，可多張）')" />
            </Field>
          </div>
          <Field :label="_t('逾時（秒）')"><TextBox v-model="f.timeout" type="number" min="2" max="30" /></Field>
        </div>
      </details>
    </div>
    <div class="sys-test">
      <span class="field-label">{{ _t('測試（用目前表單的內容，不必先儲存）') }}</span>
      <div class="sys-test-row">
        <TextBox v-model="t.username" autocomplete="off" :placeholder="_t('測試帳號（選填）')" />
        <TextBox v-model="t.password" type="password" autocomplete="new-password" :placeholder="_t('密碼')" />
        <TextBox v-model="t.search" :placeholder="_t('搜尋目錄（選填，例如 王）')" />
        <Btn icon="zap" :disabled="busy" @click="run">{{ _t('測試') }}</Btn>
      </div>
    </div>
    <Steps :steps="steps" />
    <div class="sys-actions"><Btn kind="primary" icon="check" @click="save">{{ _t('儲存 AD 設定') }}</Btn></div>
  </SysCard>
</template>
