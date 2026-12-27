<script setup>
/* 負責: who it is, a box to look somebody else up, and 取消指派. save(user name, or '' for nobody) */
import { ref } from 'vue';
import { _t, nameOf } from '../tt.js';
import Btn from '../parts/Btn.vue';
import PersonBox from '../editor/PersonBox.vue';

const props = defineProps({ people: Array, save: Function });
const box = ref(null);
function nobody() { box.value.focus(); props.save(''); }       // the button goes with the person
</script>

<template>
  <div class="gs-who">
    <b v-if="people.length">{{ people.map(nameOf).join(_t('、')) }}</b>
    <PersonBox ref="box" class="input gs-in" :placeholder="people.length ? _t('改派給…') : _t('輸入姓名或帳號指派…')" @choose="save($event.username)" />
    <Btn v-if="people.length" class="btn-sm" kind="ghost" @click="nobody">{{ _t('取消指派') }}</Btn>
  </div>
</template>
