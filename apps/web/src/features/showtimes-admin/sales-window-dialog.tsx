import { useQueryClient } from '@tanstack/react-query';
import { Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import {
  getGetShowtimeQueryKey,
  getListShowtimesQueryKey,
  getPreviewShowtimePricesQueryKey,
  useUpdateShowtimeSalesWindow,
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
  isCalendarDate,
  toVnDate,
  toVnTime,
  vnLocalToIso,
} from '@/features/showtimes-admin/showtime.schema';
import { formatScreeningDateTime } from '@/features/showtimes-admin/format';

export function SalesWindowDialog({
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
  const [useDefault, setUseDefault] = useState(showtime.salesOpenAt === null);
  const [value, setValue] = useState(
    showtime.salesOpenAt
      ? `${toVnDate(showtime.salesOpenAt)}T${toVnTime(showtime.salesOpenAt)}`
      : '',
  );
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const mutation = useUpdateShowtimeSalesWindow({
    mutation: {
      onSuccess: (res) => {
        toast.success(
          res.data.salesOpenAt
            ? t('Sales open at {{salesOpenAt}}', {
                salesOpenAt: formatScreeningDateTime(res.data.salesOpenAt),
              })
            : t('Sales opening restored to the default'),
        );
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
    if (inFlight.current) return;
    setError(null);
    setFieldError(null);
    let salesOpenAt: string | null = null;
    if (!useDefault) {
      const match = /^(\d{4}-\d{2}-\d{2})T(([01]\d|2[0-3]):[0-5]\d)$/.exec(value);
      if (!match || !isCalendarDate(match[1])) {
        setFieldError(t('Pick a date and time'));
        return;
      }
      salesOpenAt = vnLocalToIso(match[1], match[2]);
      if (new Date(salesOpenAt) >= new Date(showtime.startAt)) {
        setFieldError(t('Sales must open before the screening starts'));
        return;
      }
    }
    inFlight.current = true;
    try {
      await mutation.mutateAsync({ id: showtime.id, data: { salesOpenAt } });
    } catch (e) {
      setError(getErrorMessage(e));
      // SALES_LOCKED/INVALID_STATUS mean the screening moved on, so show fresh data.
      if (e instanceof ApiError) {
        void queryClient.invalidateQueries({
          queryKey: getGetShowtimeQueryKey(showtime.id),
        });
      }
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
        <DialogTitle>{t('Change sales opening')}</DialogTitle>
        <DialogDescription>
          {t('The opening time can only be changed before sales begin.')}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        {error && (
          <Alert variant="error">
            <OctagonXIcon aria-hidden="true" />
            <AlertDescription className="text-error">{error}</AlertDescription>
          </Alert>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="sales-open-mode"
            checked={useDefault}
            onChange={() => setUseDefault(true)}
            disabled={pending}
            className="accent-primary"
          />
          {t('Use the server default (05:00 three days before the business date)')}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="sales-open-mode"
            checked={!useDefault}
            onChange={() => setUseDefault(false)}
            disabled={pending}
            className="accent-primary"
          />
          {t('Open at a specific time')}
        </label>
        {!useDefault && (
          <div className="grid gap-1.5">
            <Label htmlFor="sales-open-at">{t('Opens at')}</Label>
            <Input
              id="sales-open-at"
              type="datetime-local"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              disabled={pending}
            />
            {fieldError && <p className="text-xs text-error">{fieldError}</p>}
          </div>
        )}
      </div>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="ghost" disabled={pending}>
            {t('Close')}
          </Button>
        </DialogClose>
        <Button type="button" disabled={pending} onClick={() => void submit()}>
          {pending && <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />}
          {t('Save')}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
