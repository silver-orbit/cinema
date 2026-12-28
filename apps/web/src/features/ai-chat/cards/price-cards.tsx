import type { ChatPrices } from '@repo/contracts';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatTime } from '@/lib/format';
import { cardSurface } from './card-surface';
import { saleState } from './sale-state';

export function PriceCards({ prices }: { prices: ChatPrices[] }) {
  return (
    <ul className="grid gap-2 @xl:grid-cols-2">
      {prices.map((item) => (
        <PriceCard key={item.showtimeId} {...item} />
      ))}
    </ul>
  );
}

function PriceCard({ showtime, prices }: ChatPrices) {
  const { t } = useTranslation('public');

  const formatSeatType = (seatTypeCode: string) => {
    const normalized = seatTypeCode.toLowerCase();
    if (normalized === 'standard') return t('Standard seat');
    if (normalized === 'vip') return t('VIP seat');
    if (normalized === 'couple') return t('Couple seat');
    return t('{{seatType}} seat', { seatType: normalized });
  };

  return (
    <li className={cn(cardSurface, 'overflow-hidden')}>
      <div className="border-b border-white/5 px-4 py-3">
        <p className="truncate text-sm font-semibold">{showtime.movie.title}</p>
        <p className="truncate text-xs text-faint-foreground">
          {formatTime(showtime.startAt)}, {formatDate(showtime.startAt)}, {showtime.cinema.name}
        </p>
      </div>
      <dl className="px-4 py-1">
        {prices.map(({ seatTypeCode, amount }) => (
          <div key={seatTypeCode} className="flex justify-between py-1.5 text-sm">
            <dt className="text-body-foreground first-letter:uppercase">
              {formatSeatType(seatTypeCode)}
            </dt>
            <dd className="font-bold text-primary">{formatCurrency(amount)}</dd>
          </div>
        ))}
      </dl>
      {saleState(showtime) === 'open' && (
        <Link
          to={`/showtimes/${showtime.id}/seats`}
          className="flex items-center justify-center gap-1.5 bg-primary/10 py-2.5 text-sm font-bold text-primary transition-colors hover:bg-primary hover:text-primary-foreground"
        >
          {t('Choose seats')} <ArrowRight className="size-4" />
        </Link>
      )}
    </li>
  );
}
