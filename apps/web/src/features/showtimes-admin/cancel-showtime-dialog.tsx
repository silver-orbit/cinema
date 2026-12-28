import { useQueryClient } from '@tanstack/react-query';
import { Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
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
import { tKey } from '@/i18n';

const REASONS = [
  tKey('Projector failure', 'admin'),
  tKey('Room maintenance', 'admin'),
  tKey('Film delivery issue', 'admin'),
  tKey('Low demand', 'admin'),
  tKey('Other', 'admin'),
] as const;
const OTHER = tKey('Other', 'admin');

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
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [preset, setPreset] = useState<(typeof REASONS)[number]>(REASONS[0]);
  const [customReason, setCustomReason] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const reason = preset === OTHER ? customReason.trim() : preset;
  const reasonError =
    preset === OTHER && customReason.trim() === '' ? t('Describe the reason') : undefined;

  const mutation = useCancelShowtime({
    mutation: {
      onSuccess: () => {
        toast.success(t('Screening cancelled'));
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
    if (!reason || reasonError || inFlight.current) return;
    inFlight.current = true;
    setError(null);
    try {
      await mutation.mutateAsync({
        id: showtime.id,
        data: { reason, note: note.trim() ? note.trim() : null },
      });
    } catch (e) {
      setError(getErrorMessage(e));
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
        <DialogTitle>{t('Cancel this screening?')}</DialogTitle>
        <DialogDescription>
          {t(
            'The screening is kept in history and the room slot is freed. Screenings with sold or held seats cannot be cancelled.',
          )}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        {error && (
          <Alert variant="error">
            <OctagonXIcon aria-hidden="true" />
            <AlertDescription className="text-error">{error}</AlertDescription>
          </Alert>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor="cancel-reason">{t('Reason')}</Label>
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
                  {t(r)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {preset === OTHER && (
          <div className="grid gap-1.5">
            <Label htmlFor="cancel-reason-other">{t('Describe the reason')}</Label>
            <Input
              id="cancel-reason-other"
              aria-invalid={!!reasonError}
              aria-describedby={reasonError ? 'cancel-reason-other-error' : undefined}
              maxLength={200}
              value={customReason}
              onChange={(e) => setCustomReason(e.target.value)}
              disabled={pending}
            />
            {reasonError && (
              <p id="cancel-reason-other-error" className="text-xs text-error">
                {reasonError}
              </p>
            )}
          </div>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor="cancel-note">{t('Note (optional)')}</Label>
          <Input
            id="cancel-note"
            maxLength={2000}
            placeholder={t('Internal detail, kept with the screening')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={pending}
          />
        </div>
      </div>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="ghost" disabled={pending}>
            {t('Keep screening')}
          </Button>
        </DialogClose>
        <Button
          type="button"
          variant="destructive"
          disabled={pending || !!reasonError}
          onClick={() => void submit()}
        >
          {pending && <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />}
          {t('Cancel screening')}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
