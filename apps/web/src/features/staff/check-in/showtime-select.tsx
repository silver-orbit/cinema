import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAllShowtimes } from '@/features/pricing/pricing.queries';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';
import { formatTime } from '@/lib/format';

const ANY_SHOWTIME = 'any';

type ShowtimeSelectProps = {
  cinemaId: string;
  value: string | undefined;
  onChange: (showtimeId: string | undefined) => void;
};

export function ShowtimeSelect({ cinemaId, value, onChange }: ShowtimeSelectProps) {
  const { t } = useTranslation('staff');
  const today = businessToday();
  const query = useAllShowtimes({ from: today, to: today, cinemaId });
  const showtimes = (query.data ?? []).filter((showtime) => showtime.status === 'published');

  return (
    <div className="grid gap-1.5">
      <Label htmlFor="checkin-showtime">{t('Showtime')}</Label>
      <Select
        value={value ?? ANY_SHOWTIME}
        onValueChange={(next) => onChange(next === ANY_SHOWTIME ? undefined : next)}
        disabled={query.isPending}
      >
        <SelectTrigger id="checkin-showtime" className="w-full max-w-md">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY_SHOWTIME}>{t('Any showtime today')}</SelectItem>
          {showtimes.map((showtime) => (
            <SelectItem key={showtime.id} value={showtime.id}>
              {formatTime(showtime.startAt)} {showtime.movie.title}, {showtime.room.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {query.isError && (
        <p role="alert" className="flex items-center gap-2 text-sm text-error">
          {t("Could not load today's showtimes.")}
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            {t('Try again')}
          </Button>
        </p>
      )}
    </div>
  );
}
