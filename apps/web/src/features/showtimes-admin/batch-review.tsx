import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import {
  getListShowtimesQueryKey,
  getGetShowtimeQueryKey,
  getPreviewShowtimePricesQueryKey,
  useCancelShowtimes,
  useCreateShowtimes,
  useDeleteShowtimes,
  usePublishShowtimes,
} from '@/api/generated/endpoints/showtimes/showtimes';
import type { ShowtimeSchedule as Show } from '@/api/generated/model';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { tKey } from '@/i18n';
import { formatScreeningVersion } from '@/lib/format';
import { formatScreeningDateTime } from './format';
import { STATE_NAMES } from './showtime-actions';
import { alreadySaved, LIMIT, requestFor, rowErrors, validateBatch, type Action } from './schedule';

const labels = {
  create: tKey('Create drafts', 'admin'),
  publish: tKey('Publish', 'admin'),
  delete: tKey('Delete', 'admin'),
  cancel: tKey('Cancel screenings', 'admin'),
};
export const selectStyle =
  'h-10 max-w-full rounded-lg border border-border bg-panel px-3 text-sm text-foreground disabled:opacity-50';

export function SelectionBar({
  rows,
  selected,
  toggle,
  review,
}: {
  rows: Show[];
  selected: Show[];
  toggle: (rows: Show[]) => void;
  review: (action: Action) => void;
}) {
  const { t } = useTranslation('admin');
  if (!rows.length && !selected.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Button variant="outline" size="sm" disabled={!rows.length} onClick={() => toggle(rows)}>
        {rows.length > 0 && rows.every((s) => selected.some((r) => r.id === s.id))
          ? t('Deselect page')
          : t('Select page')}
      </Button>
      {selected.length > 0 && (
        <>
          <span className="mr-auto text-muted-foreground">
            {t('{{selected}} selected / {{limit}}', { selected: selected.length, limit: LIMIT })}
          </span>
          <Button size="sm" variant="ghost" onClick={() => toggle(selected)}>
            {t('Clear selection')}
          </Button>
          {(['publish', 'cancel', 'delete'] as const).map((a) => (
            <Button key={a} size="sm" variant="outline" onClick={() => review(a)}>
              {t(labels[a])}
            </Button>
          ))}
        </>
      )}
    </div>
  );
}

export function BatchReview({
  action,
  incomplete = false,
  rows,
  saved,
  close,
  complete,
  reload,
  remove,
  onRejected,
}: {
  action: Action;
  incomplete?: boolean;
  rows: Show[];
  saved: Show[];
  close: () => void;
  complete: () => void;
  reload: () => Promise<Show[]>;
  remove: (rows: Show[]) => void;
  /** Receives the reason for each row the server refused, so it outlives this dialog. */
  onRejected?: (errors: Map<string, string>) => void;
}) {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const createMutation = useCreateShowtimes();
  const publishMutation = usePublishShowtimes();
  const cancelMutation = useCancelShowtimes();
  const deleteMutation = useDeleteShowtimes();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [errors, setErrors] = useState(new Map<string, string>());
  const [message, setMessage] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [sort, setSort] = useState<'time' | 'movie' | 'room'>('time');
  const key = (s: Show) => (sort === 'movie' ? s.movie.title : sort === 'room' ? s.room.name : '');
  const ordered = [...rows].sort(
    (a, b) => key(a).localeCompare(key(b)) || Date.parse(a.startAt) - Date.parse(b.startAt),
  );
  const [reloaded, setReloaded] = useState<Show[] | null>(null);
  const issues = validateBatch(action, rows, reloaded ?? saved);
  if (incomplete && rows.length) issues.set(rows[0].id, t('Waiting for a complete schedule.'));
  const existing =
    action === 'create' ? rows.filter((row) => alreadySaved(row, reloaded ?? saved)) : [];
  if (reloaded && action !== 'create') {
    for (const row of rows) {
      const latest = reloaded.find((s) => s.id === row.id);
      if (!latest || latest.status !== row.status || latest.updatedAt !== row.updatedAt)
        issues.set(row.id, t('Screening changed or no longer available. Remove and select again.'));
    }
  }

  const refreshList = () => void client.invalidateQueries({ queryKey: getListShowtimesQueryKey() });

  function removeRows(removed: Show[]) {
    remove(removed);
    if (removed.length === rows.length) close();
  }

  function leave() {
    // Without a fresh schedule, the next review could repeat a request that already worked.
    if (uncertain) refreshList();
    close();
  }

  async function send() {
    if (lock.current || (!uncertain && issues.size) || !rows.length || rows.length > LIMIT) return;
    if (!uncertain && validateBatch(action, rows, reloaded ?? saved).size) {
      setMessage(t('No screenings changed. Check the start times again.'));
      return;
    }
    lock.current = true;
    setBusy(true);
    const submitted = [...ordered];
    try {
      if (uncertain) {
        setReloaded(await reload());
        setUncertain(false);
        setMessage(t('Schedule reloaded. Check each screening before retrying.'));
        return;
      }
      setErrors(new Map());
      const request = requestFor(action, submitted, reason, note);
      const result =
        request.action === 'create'
          ? await createMutation.mutateAsync({ data: request.body })
          : request.action === 'publish'
            ? await publishMutation.mutateAsync({ data: request.body })
            : request.action === 'cancel'
              ? await cancelMutation.mutateAsync({ data: request.body })
              : await deleteMutation.mutateAsync({ data: request.body });
      for (const id of result.data.ids) {
        void client.invalidateQueries({ queryKey: getGetShowtimeQueryKey(id) });
        void client.invalidateQueries({ queryKey: getPreviewShowtimePricesQueryKey(id) });
      }
      complete();
      refreshList();
      void client.invalidateQueries({
        predicate: (q) => String(q.queryKey[0]).includes('/catalog/'),
      });
      toast.success(
        t('{{action}}: {{total}} updated.', {
          action: t(labels[action]),
          total: result.data.ids.length,
        }),
      );
    } catch (e) {
      const refused =
        e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408;
      if (refused && !uncertain) {
        const rejected = rowErrors(e.errors, submitted);
        setErrors(rejected);
        onRejected?.(rejected);
        setMessage(t('No screenings changed. {{message}}', { message: getErrorMessage(e) }));
        refreshList();
      } else if (e instanceof TypeError || e instanceof ApiError || uncertain) {
        setUncertain(true);
        setMessage(t('Result unknown. Reload the schedule before trying again.'));
      } else setMessage(t('No screenings changed. Choose 1 to 100 unique screenings.'));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) leave();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {t(labels[action])} ({rows.length})
          </DialogTitle>
          <DialogDescription>
            {t('Review the entire batch before sending. All rows succeed or fail together.')}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap justify-between gap-2">
          <select
            className={selectStyle}
            aria-label={t('Sort review')}
            value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)}
          >
            <option value="time">{t('Date and time')}</option>
            <option value="movie">{t('Movie')}</option>
            <option value="room">{t('Room')}</option>
          </select>
          {existing.length > 0 && !busy && !uncertain && (
            <Button variant="outline" size="sm" onClick={() => removeRows(existing)}>
              {t('Remove {{existing}} existing', { existing: existing.length })}
            </Button>
          )}
        </div>
        <ul className="max-h-[38vh] divide-y divide-border overflow-auto">
          {ordered.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2 py-3 text-sm">
              <div>
                <strong>{s.movie.title}</strong>, {s.room.name},{' '}
                {t(STATE_NAMES[action === 'create' ? 'unsaved' : s.status])}
                <p>
                  {formatScreeningDateTime(s.startAt)}, {formatScreeningVersion(s.version)}
                </p>
                {(issues.get(s.id) || errors.get(s.id)) && (
                  <p className="text-error">{issues.get(s.id) ?? errors.get(s.id)}</p>
                )}
              </div>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy || uncertain}
                onClick={() => removeRows([s])}
              >
                {t('Remove')}
              </Button>
            </li>
          ))}
        </ul>
        {action === 'cancel' && (
          <>
            <Input
              aria-label={t('Reason')}
              placeholder={t('Reason for all screenings')}
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <Input
              aria-label={t('Internal note')}
              placeholder={t('Internal note (optional)')}
              maxLength={2000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </>
        )}
        {(message || issues.size > 0) && (
          <p role="alert" className="text-sm text-warning">
            {message || t('No screenings changed. Resolve every highlighted row first.')}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={leave}>
            {t('Back')}
          </Button>
          <Button
            disabled={
              busy ||
              (!uncertain &&
                (!!issues.size ||
                  !rows.length ||
                  rows.length > LIMIT ||
                  (action === 'cancel' && !reason.trim())))
            }
            onClick={() => void send()}
          >
            {busy
              ? t('Working…')
              : uncertain
                ? t('Reload schedule')
                : t('Confirm {{action}}', { action: t(labels[action]).toLowerCase() })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
