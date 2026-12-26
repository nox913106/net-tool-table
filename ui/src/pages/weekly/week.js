/* What the parts of 每週回顧 have in common. */
import { inject, provide, reactive } from 'vue';
import { store } from '../../tt.js';

/** Kept while the app is open: coming back to the page shows the same week and person. */
export const S = reactive({
  week: null,                                      // chosen with the arrows; null: the one the server opens with
  by: store.get('weekly-by', 'people') === 'projects' ? 'projects' : 'people',
  cur: undefined, dept: '', hot: false, meet: false,
  open: null,                                      // the item whose comment and conclusion are shown
  folds: new Set(),                                // the lines for many that are unfolded
});

const KEY = Symbol('week');
/** For the page: { data (a ref), kit (weekly.js), board (TTBoard), reload(), typing (a ref) } */
export const useWeek = w => { provide(KEY, w); return w; };
export const theWeek = () => inject(KEY);
