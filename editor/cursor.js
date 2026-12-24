import { reactive } from 'vue';
/** Where the cursor is, for the status bar. */
export const cursor = reactive({ line: 1, column: 1, selected: 0 });
