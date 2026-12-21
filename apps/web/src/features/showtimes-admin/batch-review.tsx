import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import {
  getListShowtimesQueryKey,
  getGetShowtimeQueryKey,
  getPreviewShowtimePricesQueryKey,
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
import { formatScreeningVersion } from '@/lib/format';
import { formatScreeningDateTime } from './format';
import { LIMIT, requestFor, rowErrors, validateBatch, type Action, type Changes } from './schedule';
import { scenarios, submitFixture } from './schedule.fixture';

const labels = {
  create: 'Create drafts',
  publish: 'Publish',
  delete: 'Delete',
  cancel: 'Cancel screenings',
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
  if (!rows.length && !selected.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Button variant="outline" size="sm" disabled={!rows.length} onClick={() => toggle(rows)}>
        {rows.length > 0 && rows.every((s) => selected.some((r) => r.id === s.id))
          ? 'Deselect page'
          : 'Select page'}
      </Button>
      <span className="mr-auto text-muted-foreground">
        {selected.length} selected / {LIMIT}
      </span>
      {selected.length > 0 && (
        <>
          <Button size="sm" variant="ghost" onClick={() => toggle(selected)}>
            Clear selection
          </Button>
          {(['publish', 'cancel', 'delete'] as const).map((a) => (
            <Button key={a} size="sm" variant="outline" onClick={() => review(a)}>
              {labels[a]}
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
}: {
  action: Action;
  incomplete?: boolean;
  rows: Show[];
  saved: Show[];
  close: () => void;
  complete: (changes: Changes) => void;
  reload: () => Promise<Show[]>;
  remove: (row: Show) => void;
}) {
  const client = useQueryClient();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [scenario, setScenario] = useState<keyof typeof scenarios>('success');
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
  if (incomplete && rows.length) issues.set(rows[0].id, 'Waiting for a complete schedule.');
  if (reloaded && action !== 'create') {
    for (const row of rows) {
      const latest = reloaded.find((s) => s.id === row.id);
      if (!latest || latest.status !== row.status || latest.updatedAt !== row.updatedAt)
        issues.set(row.id, 'Screening changed or no longer available. Remove and select again.');
    }
  }

  async function send() {
    if (
      !import.meta.env.DEV ||
      lock.current ||
      (!uncertain && issues.size) ||
      !rows.length ||
      rows.length > LIMIT
    )
      return;
    if (!uncertain && validateBatch(action, rows, reloaded ?? saved).size) {
      setMessage('No screenings changed. Check the start times again.');
      return;
    }
    lock.current = true;
    setBusy(true);
    const submitted = [...ordered];
    try {
      if (uncertain) {
        setReloaded(await reload());
        setUncertain(false);
        setScenario('success');
        setMessage('Schedule reloaded. Check each screening before retrying.');
        return;
      }
      setErrors(new Map());
      const request = requestFor(action, submitted, reason, note);
      const { data, timestamp } = await submitFixture(request, scenario);
      const changes: Changes = new Map();
      submitted.forEach((row, i) => {
        const id = data.ids[i];
        const updated = { ...row, id, updatedAt: timestamp };
        if (request.action === 'delete') changes.set(id, null);
        else if (request.action === 'publish')
          changes.set(id, {
            ...updated,
            status: 'published',
            phase: 'scheduled',
            publishedAt: timestamp,
          });
        else if (request.action === 'cancel')
          changes.set(id, {
            ...updated,
            status: 'cancelled',
            phase: 'cancelled',
            isOnSale: false,
            cancelledAt: timestamp,
            cancelReason: request.body.reason,
            cancelNote: request.body.note,
          });
        else changes.set(id, updated);
        void client.invalidateQueries({ queryKey: getGetShowtimeQueryKey(id) });
        void client.invalidateQueries({ queryKey: getPreviewShowtimePricesQueryKey(id) });
      });
      complete(changes);
      void client.invalidateQueries({ queryKey: getListShowtimesQueryKey() });
      void client.invalidateQueries({
        predicate: (q) => String(q.queryKey[0]).includes('/catalog/'),
      });
      toast.success(`${labels[action]}: ${data.ids.length} updated in preview only.`);
    } catch (e) {
      if (e instanceof ApiError && [400, 404, 409, 422].includes(e.status)) {
        setErrors(rowErrors(e.errors, submitted));
        setMessage(`No screenings changed. ${e.message}`);
      } else if (e instanceof TypeError || e instanceof ApiError || uncertain) {
        setUncertain(true);
        setMessage('Result unknown. Reload the schedule before trying again.');
      } else setMessage('No screenings changed. Choose 1 to 100 unique screenings.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  if (!import.meta.env.DEV) return null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy && !uncertain) close();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {labels[action]} ({rows.length})
          </DialogTitle>
          <DialogDescription>
            Review the entire batch. Preview only, no server changes.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap justify-between gap-2">
          <select
            className={selectStyle}
            aria-label="Sort review"
            value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)}
          >
            <option value="time">Date and time</option>
            <option value="movie">Movie</option>
            <option value="room">Room</option>
          </select>
          <select
            className={selectStyle}
            aria-label="Simulated response"
            disabled={busy || uncertain}
            value={scenario}
            onChange={(e) => setScenario(e.target.value as typeof scenario)}
          >
            {Object.entries(scenarios).map(([k, v]) => (
              <option key={k} value={k}>
                Demo: {v}
              </option>
            ))}
          </select>
        </div>
        <ul className="max-h-[38vh] divide-y divide-border overflow-auto">
          {ordered.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2 py-3 text-sm">
              <div>
                <strong>{s.movie.title}</strong> · {s.room.name} ·{' '}
                {action === 'create' ? 'Unsaved' : s.status}
                <p>
                  {formatScreeningDateTime(s.startAt)} · {formatScreeningVersion(s.version)}
                </p>
                {(issues.get(s.id) || errors.get(s.id)) && (
                  <p className="text-red-400">{issues.get(s.id) ?? errors.get(s.id)}</p>
                )}
              </div>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy || uncertain}
                onClick={() => {
                  remove(s);
                  if (rows.length === 1) close();
                }}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
        {action === 'cancel' && (
          <>
            <Input
              aria-label="Reason"
              placeholder="Reason for all screenings"
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <Input
              aria-label="Internal note"
              placeholder="Internal note (optional)"
              maxLength={2000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </>
        )}
        {(message || issues.size > 0) && (
          <p role="alert" className="text-sm text-amber-300">
            {message || 'No screenings changed. Resolve every highlighted row first.'}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={busy || uncertain} onClick={close}>
            Back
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
              ? 'Working…'
              : uncertain
                ? 'Reload schedule'
                : `Confirm ${labels[action].toLowerCase()}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
