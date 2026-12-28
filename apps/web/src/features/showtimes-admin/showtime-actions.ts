import type { ShowtimeAdmin } from '@/api/generated/model';
import { tKey } from '@/i18n';

export type ShowtimeActionKind = 'edit' | 'publish' | 'delete' | 'salesWindow' | 'cancel';

/** Lowercase names used inside sentences and in the timeline legend. */
export const STATE_NAMES = {
  draft: tKey('draft', 'admin'),
  published: tKey('published', 'admin'),
  unsaved: tKey('unsaved', 'admin'),
  cancelled: tKey('cancelled', 'admin'),
} as const;

export const ACTION_LABELS: Record<ShowtimeActionKind, string> = {
  edit: tKey('Edit', 'admin'),
  publish: tKey('Publish', 'admin'),
  delete: tKey('Delete', 'admin'),
  salesWindow: tKey('Change sales opening', 'admin'),
  cancel: tKey('Cancel screening', 'admin'),
};

/** Which lifecycle actions make sense for this screening right now. */
export function availableActions(st: ShowtimeAdmin, now = Date.now()): ShowtimeActionKind[] {
  const startInFuture = new Date(st.startAt).getTime() > now;
  const salesOpened =
    st.isOnSale || (st.salesOpenAt !== null && new Date(st.salesOpenAt).getTime() <= now);
  const started = st.phase !== 'scheduled' && st.phase !== 'draft';
  const actions: ShowtimeActionKind[] = [];
  if (st.status === 'draft') {
    actions.push('edit');
    if (startInFuture) actions.push('publish');
    actions.push('delete');
    if (startInFuture) actions.push('salesWindow');
    return actions;
  }
  if (st.status === 'published') {
    if (!salesOpened && startInFuture) actions.push('salesWindow');
    if (!started && startInFuture) actions.push('cancel');
  }
  return actions;
}
