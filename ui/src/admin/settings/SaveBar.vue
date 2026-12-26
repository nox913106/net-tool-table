<script setup>
import { _t, Icon } from '../../tt.js';
import Btn from '../../parts/Btn.vue';

defineProps({ dirty: Boolean, busy: Boolean });
defineEmits(['save', 'revert']);
</script>

<!-- At the foot of a page that is saved as a whole; it comes up when something has been changed. -->
<template>
  <div class="savebar" :class="{ show: dirty }">
    <span class="savebar-text"><Icon name="edit" /><span>{{ _t('有尚未儲存的變更') }}</span></span>
    <Btn kind="ghost" @click="$emit('revert')">{{ _t('還原') }}</Btn><Btn kind="primary" icon="check" :disabled="busy" @click="$emit('save')">{{ _t('儲存變更') }}</Btn>
  </div>
</template>
