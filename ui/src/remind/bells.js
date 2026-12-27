/* The reminders look again when the board has changed, and every half minute: a number to read in a computed(). kit: remindKit in frontend/assets/js/board-alerts.js */
import { onBeforeUnmount, ref } from 'vue';

export default function useBells(kit) {
  const turn = ref(0), look = () => { turn.value++; };
  kit.bells.add(look);
  onBeforeUnmount(() => kit.bells.delete(look));
  return turn;
}
