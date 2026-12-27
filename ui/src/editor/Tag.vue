<script setup>
import { computed } from 'vue';
import { _t, Icon, tagHue } from '../tt.js';
import { useEditor } from './card.js';

const props = defineProps({ name: String, removable: Boolean, offer: Boolean });       // offer: one more that can be added
const emit = defineEmits(['remove']);
const { kit } = useEditor();
const color = computed(() => kit.tagColor(props.name));
</script>

<!-- A tag of the card. -->
<template>
  <component :is="offer ? 'button' : 'span'" class="kb-tag" :class="{ on: kit.tagFilter?.toLowerCase() === name.toLowerCase(), custom: color, 'kb-tag-sug': offer }" :type="offer ? 'button' : null"
    :style="color ? { '--tag-c': color } : { '--tag-h': tagHue(name) }" :title="offer ? _t('加上 #{0}', name) : '#' + name">
    <span class="kb-tag-hash">#</span><span>{{ name }}</span><button v-if="removable" class="kb-tag-x" type="button" :aria-label="_t('移除標籤 {0}', name)" @click.prevent.stop="emit('remove')"><Icon name="x" /></button>
  </component>
</template>
