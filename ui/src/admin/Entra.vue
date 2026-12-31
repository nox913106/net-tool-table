<script setup>
/* Microsoft Entra ID 登入. The client secret never comes back from the server: only whether there is one. */
import { reactive, ref, shallowRef, watch } from 'vue';
import { _t, api, toast } from '../tt.js';
import { follow } from '../draft.js';
import Btn from '../parts/Btn.vue';
import Field from '../parts/Field.vue';
import TextArea from '../parts/TextArea.vue';
import TextBox from '../parts/TextBox.vue';
import Toggle from '../parts/Toggle.vue';
import Steps from './parts/Steps.vue';
import SysCard from './parts/SysCard.vue';
import { useTest } from './steps.js';

const props = defineProps({ now: Object });
const E = shallowRef(props.now), TEXTS = ['tenant_id', 'client_id', 'redirect_uri', 'allowed_groups', 'button_label'];
const shown = e => ({ ...Object.fromEntries(TEXTS.map(k => [k, e[k] || ''])), enabled: !!e.enabled, sync_profile: e.sync_profile !== false, directory: !!e.directory });
const f = reactive(shown(props.now)), draft = follow(f, shown(props.now));
watch(() => props.now, e => { E.value = e; draft.take(shown(e)); });
const secret = ref(''), address = ref(null);
const values = () => ({ ...f, ...Object.fromEntries(TEXTS.map(k => [k, f[k].trim()])), client_secret: secret.value || null });       // null: as it is
async function save() {
  const sent = secret.value, form = { ...f };
  try {
    E.value = await api('/api/system/entra', { method: 'PUT', body: values() });
    draft.saved(form, shown(E.value));
    if (secret.value === sent) secret.value = '';
    toast(E.value.enabled ? _t('Microsoft 登入已儲存並啟用') : _t('Microsoft 登入設定已儲存（未啟用）'));
  } catch (e) { toast(e.message, true); }
}
async function copy() {
  try { await navigator.clipboard.writeText(f.redirect_uri.trim() || E.value.default_redirect_uri); toast(_t('已複製')); } catch { address.value.$el.select(); }
}
const { steps, busy, test } = useTest();
const intro = _t('使用者按登入頁的「以 Microsoft 帳號登入」，用公司的 Microsoft 帳號（含多重要素驗證）登入；和 AD 登入可以同時使用。混合式環境中，內部部署帳號名稱相同的人會登入成同一個帳號。只讀取 Entra 的資料，不會寫回。') +
  '<br>' + _t('在 Entra 系統管理中心 →「應用程式註冊」新增應用程式：重新導向 URI 選「Web」並填下方的網址，建立一組用戶端密碼，API 權限保留 Microsoft Graph 的 User.Read（委派）。');
</script>

<template>
  <SysCard icon="globe" :title="_t('Microsoft Entra ID 登入')" :intro="intro">
    <Toggle v-model="f.enabled" :label="_t('啟用 Microsoft 帳號登入')" />
    <div class="sys-form">
      <Field :label="_t('租用戶（Tenant）ID')" :hint="_t('目錄（租用戶）識別碼，或網域，例如 contoso.onmicrosoft.com')"><TextBox v-model="f.tenant_id" placeholder="00000000-0000-0000-0000-000000000000" /></Field>
      <Field :label="_t('應用程式（Client）ID')"><TextBox v-model="f.client_id" placeholder="00000000-0000-0000-0000-000000000000" /></Field>
      <Field :label="_t('用戶端密碼（Client secret）')" :hint="_t('加密保存，不會再顯示；密碼到期前記得換新')"><TextBox v-model="secret" type="password" autocomplete="new-password" :placeholder="E.client_secret_set ? _t('••••••••（已設定；留空 = 不變）') : _t('用戶端密碼的「值」')" /></Field>
      <div class="field span-all">
        <span class="field-label">{{ _t('重新導向 URI') }}</span>
        <div class="sys-test-row"><TextBox ref="address" v-model="f.redirect_uri" :placeholder="E.default_redirect_uri" /><Btn class="btn-sm" kind="ghost" icon="copy" @click="copy">{{ _t('複製') }}</Btn></div>
        <span class="hint">{{ _t('留空 = 使用這個網站的網址；在應用程式註冊填一模一樣的值') }}</span>
      </div>
      <div class="span-all"><Field :label="_t('只允許這些群組登入（選填）')" :hint="_t('需要在應用程式註冊的「權杖設定」加上 groups 宣告，或授與 GroupMember.Read.All')"><TextArea v-model="f.allowed_groups" class="mono" rows="2" :placeholder="_t('群組物件 ID，一行一個（留空 = 租用戶內的人都能登入）')" /></Field></div>
      <div class="field span-all"><Toggle v-model="f.sync_profile" :label="_t('登入時從 Entra 更新姓名、部門、信箱與上級（只讀取，不會寫回）')" /><Toggle v-model="f.directory" :label="_t('看板 @ 與指派可以搜尋 Entra 目錄（需要應用程式權限 User.Read.All）')" /></div>
      <Field :label="_t('登入按鈕文字（選填）')"><TextBox v-model="f.button_label" maxlength="40" :placeholder="_t('以 Microsoft 帳號登入')" /></Field>
    </div>
    <div class="sys-test">
      <span class="field-label">{{ _t('測試（用目前表單的內容，不必先儲存）') }}</span>
      <div class="sys-test-row"><Btn icon="zap" :disabled="busy" @click="test('/api/system/entra/test', values())">{{ _t('測試') }}</Btn></div>
    </div>
    <Steps :steps="steps" />
    <div class="sys-actions"><Btn kind="primary" icon="check" @click="save">{{ _t('儲存 Microsoft 登入設定') }}</Btn></div>
  </SysCard>
</template>
