import { useQueryClient } from '@tanstack/react-query';
import { Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import {
  getGetShowtimeQueryKey,
  getListShowtimesQueryKey,
  getPreviewShowtimePricesQueryKey,
  useCancelShowtime,
} from '@/api/generated/endpoints/showtimes/showtimes';
import type { ShowtimeAdmin } from '@/api/generated/model';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { formatCurrency, formatDateTime } from '@/lib/format';

import { hasBookings, type CancellationImpact } from './cancellation-impact.fixture';
import { useCancellationImpact } from './cancellation-impact.queries';

const REASONS = [
  'Projector failure',
  'Room maintenance',
  'Film delivery issue',
  'Low demand',
  'Other',
] as const;
const OTHER = 'Other';
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

export function CancelShowtimeDialog({
  open,
  onOpenChange,
  showtime,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  showtime: ShowtimeAdmin;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? <Content showtime={showtime} onOpenChange={onOpenChange} /> : null}
    </Dialog>
  );
}

function Content({
  showtime,
  onOpenChange,
}: {
  showtime: ShowtimeAdmin;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [preset, setPreset] = useState<(typeof REASONS)[number]>(REASONS[0]);
  const [customReason, setCustomReason] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const inFlight = useRef(false);

  const impactQuery = useCancellationImpact(showtime.id);
  const impact: CancellationImpact | null = impactQuery.data ?? null;
  const booked = impact ? hasBookings(impact) : false;

  const reason = preset === OTHER ? customReason.trim() : preset;
  const reasonError =
    preset === OTHER && customReason.trim() === '' ? 'Describe the reason' : undefined;

  const mutation = useCancelShowtime({
    mutation: {
      onSuccess: () => {
        toast.success('Screening cancelled');
        void queryClient.invalidateQueries({ queryKey: getListShowtimesQueryKey() });
        void queryClient.invalidateQueries({
          queryKey: getGetShowtimeQueryKey(showtime.id),
        });
        void queryClient.invalidateQueries({
          queryKey: getPreviewShowtimePricesQueryKey(showtime.id),
        });
        onOpenChange(false);
      },
    },
  });
  const pending = mutation.isPending;

  const submit = async () => {
    if (booked) {
      // Cancelling a booked screening is not supported by the API yet (#214).
      setUnavailable(true);
      return;
    }
    if (!reason || reasonError || inFlight.current) return;
    inFlight.current = true;
    setError(null);
    try {
      await mutation.mutateAsync({
        id: showtime.id,
        data: { reason, note: note.trim() ? note.trim() : null },
      });
    } catch (e) {
      setError(e instanceof ApiError ? getErrorMessage(e) : getErrorMessage(e));
    } finally {
      inFlight.current = false;
    }
  };

  return (
    <DialogContent
      className="sm:max-w-md"
      showCloseButton={!pending}
      onEscapeKeyDown={(e) => pending && e.preventDefault()}
      onInteractOutside={(e) => pending && e.preventDefault()}
    >
      <DialogHeader>
        <DialogTitle>
          {booked ? 'Cancel a screening with bookings?' : 'Cancel this screening?'}
        </DialogTitle>
        <DialogDescription>
          {booked
            ? 'This screening already has customer bookings.'
            : 'The screening is kept in history and the room slot is freed. Sold or held seats are refunded by the booking flow, not here.'}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        {impactQuery.isPending && (
          <div className="space-y-2" role="status" aria-label="Checking bookings">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-16 w-full" />
          </div>
        )}
        {impactQuery.isError && (
          <Alert variant="error">
            <OctagonXIcon aria-hidden="true" />
            <AlertDescription className="flex items-center justify-between gap-3 text-error">
              Could not load the affected bookings.
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void impactQuery.refetch()}
              >
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {booked && impact && (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <p className="font-medium text-amber-900">
                Screening starts {formatDateTime(showtime.startAt)}
              </p>
              <span className="rounded-full border border-amber-300 px-2 py-0.5 text-xs text-amber-800">
                Sample data
              </span>
            </div>
            <ul className="mt-2 space-y-1 text-amber-900">
              <li>{count(impact.paidOrders, 'paid order')}</li>
              <li>{count(impact.pendingOrders, 'order')} awaiting payment</li>
              <li>{count(impact.ticketsSold, 'ticket')} sold</li>
              <li>{count(impact.seatsHeld, 'seat')} held</li>
              <li>{count(impact.concessionItems, 'concession item')}</li>
              <li>{formatCurrency(impact.paidAmount)} paid</li>
            </ul>
            <p className="mt-2 text-amber-800">
              Customers would need refunds and notifications, which the booking flow handles.
            </p>
          </div>
        )}
        {unavailable && (
          <Alert>
            <AlertDescription>
              Cancelling screenings with bookings is not available yet. Nothing was changed.
            </AlertDescription>
          </Alert>
        )}
        {error && (
          <Alert variant="error">
            <OctagonXIcon aria-hidden="true" />
            <AlertDescription className="text-error">{error}</AlertDescription>
          </Alert>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor="cancel-reason">Reason</Label>
          <Select
            value={preset}
            onValueChange={(v) => setPreset(v as (typeof REASONS)[number])}
            disabled={pending}
          >
            <SelectTrigger id="cancel-reason">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {REASONS.map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {preset === OTHER && (
          <div className="grid gap-1.5">
            <Label htmlFor="cancel-reason-other">Describe the reason</Label>
            <Input
              id="cancel-reason-other"
              maxLength={200}
              value={customReason}
              onChange={(e) => setCustomReason(e.target.value)}
              disabled={pending}
            />
            {reasonError && <p className="text-xs text-error">{reasonError}</p>}
          </div>
        )}
        {booked && (
          <div className="flex items-start gap-2">
            <Checkbox
              id="cancel-reviewed"
              checked={reviewed}
              onCheckedChange={(c) => setReviewed(c === true)}
            />
            <Label htmlFor="cancel-reviewed" className="font-normal">
              I have reviewed the affected bookings
            </Label>
          </div>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor="cancel-note">Note (optional)</Label>
          <Input
            id="cancel-note"
            maxLength={2000}
            placeholder="Internal detail, kept with the screening"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={pending}
          />
        </div>
      </div>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="ghost" disabled={pending}>
            Keep screening
          </Button>
        </DialogClose>
        <Button
          type="button"
          variant="destructive"
          disabled={
            pending ||
            !!reasonError ||
            impactQuery.isPending ||
            impactQuery.isError ||
            (booked && !reviewed)
          }
          onClick={() => void submit()}
        >
          {pending && <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />}
          Cancel screening
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
