import type { InjectionKey } from 'vue';

import { inject, onBeforeUnmount, onMounted } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';

import { useConfirm } from './confirm';

export type LeaveCheck = () => boolean | Promise<boolean>;
export const scopeLeaveChecks: InjectionKey<Set<LeaveCheck>> = Symbol('scope leave checks');

/**
 * Ask before leaving a page with unsaved input or a write whose outcome is not
 * yet known. `message` returns the question, or '' when leaving is safe.
 */
export function useLeaveGuard(message: () => string, { guardSchool = false } = {}) {
  const confirm = useConfirm();
  const allow = () => {
    const question = message();
    return !question || confirm(question);
  };
  const scopeChecks = inject(scopeLeaveChecks, undefined);
  scopeChecks?.add(allow);
  onBeforeUnmount(() => scopeChecks?.delete(allow));
  onBeforeRouteLeave(allow);
  onBeforeRouteUpdate((to, from) => {
    if (to.path !== from.path || (guardSchool && to.query.school !== from.query.school)) return allow();
    return true;
  });
  const beforeUnload = (event: BeforeUnloadEvent) => {
    if (message()) event.preventDefault();
  };
  onMounted(() => window.addEventListener('beforeunload', beforeUnload));
  onBeforeUnmount(() =>
    window.removeEventListener('beforeunload', beforeUnload),
  );
  return allow;
}
