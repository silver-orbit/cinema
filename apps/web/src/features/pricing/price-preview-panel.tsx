import type { TFunction } from 'i18next';
import { useMemo, useState } from 'react';
import { OctagonXIcon, TriangleAlertIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { usePreviewShowtimePrices } from '@/api/generated/endpoints/showtimes/showtimes';
import { useAllCinemas, useAllShowtimes } from '@/features/pricing/pricing.queries';
import { ErrorCode, type PriceListDetail, type ShowtimeSchedule } from '@/api/generated/model';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';
import { STATE_NAMES } from '@/features/showtimes-admin/showtime-actions';
import { formatCurrency, formatTime } from '@/lib/format';

const clampDate = (d: string, from: string, to: string | null) =>
  d < from ? from : to && d > to ? to : d;

const screeningLabel = (t: TFunction<'admin'>, s: ShowtimeSchedule) =>
  `${formatTime(s.startAt)} · ${s.movie.title} · ${s.room.name} · ${/* i18n-dynamic */ t(STATE_NAMES[s.status])}`;

export function PricePreviewPanel({ detail, dirty }: { detail: PriceListDetail; dirty: boolean }) {
  const { t } = useTranslation('admin');
  const isChain = detail.cinemaId === null;
  const defaultDate = clampDate(businessToday(), detail.validFrom, detail.validTo);
  const [date, setDate] = useState(defaultDate);
  const [cinemaId, setCinemaId] = useState<string>(detail.cinemaId ?? '');
  const [picked, setPicked] = useState<{ date: string; id: string } | null>(null);

  // Saved validity can move after a save; the picked date is clamped into it.
  const effectiveDate = clampDate(date, detail.validFrom, detail.validTo);

  const cinemasQuery = useAllCinemas({}, isChain);
  const cinemas = cinemasQuery.data ?? [];
  const effectiveCinema = isChain ? cinemaId : detail.cinemaId;

  const showtimesQuery = useAllShowtimes(
    { from: effectiveDate, to: effectiveDate, cinemaId: effectiveCinema ?? undefined },
    !!effectiveDate && !!effectiveCinema,
  );
  const screenings = showtimesQuery.data ?? [];
  const selectedId =
    picked && picked.date === effectiveDate && screenings.some((s) => s.id === picked.id)
      ? picked.id
      : '';
  const selected = screenings.find((s) => s.id === selectedId);

  const pricesQuery = usePreviewShowtimePrices(selected?.id ?? '', {
    query: { enabled: !!selected },
  });

  const missingCodes = useMemo(() => {
    if (
      !(pricesQuery.error instanceof ApiError) ||
      pricesQuery.error.code !== ErrorCode.PRICINGNO_MATCH
    ) {
      return [];
    }
    return pricesQuery.error.errors.filter((d) => d.field === 'seatTypeCode').map((d) => d.message);
  }, [pricesQuery.error]);

  return (
    <section className="space-y-3 rounded-xl border border-border bg-panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">{t('Price preview')}</h2>
          <p className="text-xs text-muted-foreground">
            {t('Effective prices combine the chain list and the cinema list.')}
          </p>
        </div>
        {dirty && (
          <p className="text-xs text-amber-400">
            {t('Preview shows saved prices. Save to update it.')}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="preview-date" className="text-xs">
            {t('Business date')}
          </Label>
          <Input
            id="preview-date"
            type="date"
            className="w-40"
            value={effectiveDate}
            min={detail.validFrom}
            max={detail.validTo ?? undefined}
            onChange={(e) => {
              setDate(e.target.value);
              setPicked(null);
            }}
          />
        </div>
        {isChain && (
          <div className="grid gap-1.5">
            <Label htmlFor="preview-cinema" className="text-xs">
              {t('Cinema')}
            </Label>
            <Select
              value={cinemaId}
              onValueChange={(v) => {
                setCinemaId(v);
                setPicked(null);
              }}
            >
              <SelectTrigger id="preview-cinema" className="w-48">
                <SelectValue placeholder={t('Select a cinema')} />
              </SelectTrigger>
              <SelectContent>
                {cinemas.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        {!!effectiveCinema && (
          <div className="grid min-w-56 gap-1.5">
            <Label htmlFor="preview-showtime" className="text-xs">
              {t('Screening')}
            </Label>
            {showtimesQuery.isPending ? (
              <Skeleton className="h-9 w-56" />
            ) : (
              <Select
                value={selectedId}
                onValueChange={(id) => setPicked({ date: effectiveDate, id })}
                disabled={showtimesQuery.isError || screenings.length === 0}
              >
                <SelectTrigger id="preview-showtime" className="w-64">
                  <SelectValue
                    placeholder={
                      showtimesQuery.isError
                        ? t('Could not load screenings')
                        : screenings.length === 0
                          ? t('No screenings on this date')
                          : t('Select a screening')
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {screenings.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {screeningLabel(t, s)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        )}
      </div>

      {!effectiveCinema ? (
        <p className="text-sm text-muted-foreground">
          {t('Select a cinema to preview its screenings.')}
        </p>
      ) : !selected ? null : pricesQuery.isPending ? (
        <Skeleton className="h-24 w-full rounded-xl" />
      ) : missingCodes.length > 0 ? (
        <Alert variant="warning">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertDescription>
            {t(
              'No base price for {{seatTypes}}. These seat types have no effective price for this screening.',
              { seatTypes: missingCodes.join(', ') },
            )}
          </AlertDescription>
        </Alert>
      ) : pricesQuery.isError ? (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-error">
            <span>{getErrorMessage(pricesQuery.error)}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pricesQuery.isFetching}
              onClick={() => void pricesQuery.refetch()}
            >
              {t('Try again')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Seat type')}</TableHead>
                <TableHead className="text-right">{t('Covers')}</TableHead>
                <TableHead className="text-right">{t('Base')}</TableHead>
                <TableHead className="text-right">{t('Format')}</TableHead>
                <TableHead className="text-right">{t('Experience')}</TableHead>
                <TableHead className="text-right">{t('Weekday')}</TableHead>
                <TableHead className="text-right">{t('Total')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(pricesQuery.data?.data.prices ?? []).map((p) => (
                <TableRow key={p.seatTypeCode}>
                  <TableCell className="font-medium">{p.seatTypeCode}</TableCell>
                  <TableCell className="text-right">{p.maxOccupancy}</TableCell>
                  <TableCell className="text-right">{formatCurrency(p.breakdown.base)}</TableCell>
                  <TableCell className="text-right">
                    {formatCurrency(p.breakdown.dimensionAmount)}
                  </TableCell>
                  <TableCell className="text-right">
                    {formatCurrency(p.breakdown.experienceAmount)}
                  </TableCell>
                  <TableCell className="text-right">
                    {formatCurrency(p.breakdown.weekdayAmount)}
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    {formatCurrency(p.amount)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}
