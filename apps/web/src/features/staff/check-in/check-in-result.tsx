import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  VerifyTicketDtoResult as Outcome,
  type ScannedTicketDto,
  type VerifyTicketDto,
} from '@/api/generated/model';
import { Button } from '@/components/ui/button';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';
import { formatDateMinute } from '@/lib/format';

export type ScannedTicket = NonNullable<ScannedTicketDto>;

const TONES = {
  good: 'border-success/30 bg-success/10 text-success',
  warn: 'border-warning/30 bg-warning/10 text-warning',
  bad: 'border-error/30 bg-destructive/10 text-error',
} as const;
type Tone = keyof typeof TONES;

const OUTCOMES: Record<Outcome, { tone: Tone; title: string; description?: string }> = {
  valid: { tone: 'good', title: tKey('Valid ticket', 'staff') },
  already_used: {
    tone: 'warn',
    title: tKey('Already checked in', 'staff'),
    description: tKey('This ticket has been used. Do not admit the guest again.', 'staff'),
  },
  cancelled: {
    tone: 'bad',
    title: tKey('Ticket cancelled', 'staff'),
    description: tKey('This ticket was cancelled and cannot be used.', 'staff'),
  },
  wrong_showtime: {
    tone: 'warn',
    title: tKey('Wrong showtime', 'staff'),
    description: tKey('This ticket is for the showtime below, not the one you selected.', 'staff'),
  },
  too_early: {
    tone: 'warn',
    title: tKey('Too early', 'staff'),
    description: tKey('Check-in opens 60 minutes before the screening starts.', 'staff'),
  },
  ended: {
    tone: 'bad',
    title: tKey('Screening ended', 'staff'),
    description: tKey('This screening has already ended.', 'staff'),
  },
  not_a_ticket: {
    tone: 'warn',
    title: tKey('Booking code, not a ticket', 'staff'),
    description: tKey(
      'Ask the guest for their ticket QR code, or print paper tickets for them at the counter.',
      'staff',
    ),
  },
  not_found: {
    tone: 'bad',
    title: tKey('Ticket not found', 'staff'),
    description: tKey(
      'No ticket at this cinema matches this code. Check the code and try again.',
      'staff',
    ),
  },
};

type ResultCardProps = {
  tone: Tone;
  title: string;
  description?: string;
  ticket?: ScannedTicket | null;
  checkedInAt?: string | null;
  children: ReactNode;
};

export function ResultCard({
  tone,
  title,
  description,
  ticket,
  checkedInAt,
  children,
}: ResultCardProps) {
  return (
    <section className={cn('grid gap-3 rounded-xl border p-4', TONES[tone])}>
      <h2 className="text-2xl font-bold">{title}</h2>
      {description && <p className="text-sm text-body-foreground">{description}</p>}
      {ticket && <TicketDetails ticket={ticket} checkedInAt={checkedInAt} />}
      <div className="flex flex-wrap gap-2 text-foreground">{children}</div>
    </section>
  );
}

type VerifyResultProps = {
  verified: VerifyTicketDto;
  onCheckIn: () => void;
  onNext: () => void;
};

export function VerifyResult({ verified, onCheckIn, onNext }: VerifyResultProps) {
  const { t } = useTranslation('staff');
  const outcome = OUTCOMES[verified.result];
  const isValid = verified.result === Outcome.valid;
  return (
    <ResultCard
      {...verified}
      tone={outcome.tone}
      title={t(outcome.title)}
      description={outcome.description && t(outcome.description)}
    >
      {isValid && <Button onClick={onCheckIn}>{t('Check in')}</Button>}
      <Button variant="outline" onClick={onNext}>
        {t('Scan next ticket')}
      </Button>
    </ResultCard>
  );
}

type TicketDetailsProps = { ticket: ScannedTicket; checkedInAt?: string | null };

function TicketDetails({ ticket, checkedInAt }: TicketDetailsProps) {
  const { t } = useTranslation('staff');
  const { screening } = ticket;
  const rows = [
    [t('Seat'), `${ticket.seatLabel} (${t(ticket.seatTypeCode)})`],
    [t('Admits'), t('{{count}} person', { count: ticket.maxOccupancy })],
    [t('Movie'), screening.movieTitle],
    [t('Showtime'), formatDateMinute(screening.startAt)],
    [t('Room'), `${screening.roomName}, ${screening.cinemaName}`],
    [t('Ticket'), t('ends in {{suffix}}', { suffix: ticket.ticketCodeSuffix })],
    ...(checkedInAt ? [[t('Checked in'), formatDateMinute(checkedInAt)]] : []),
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm text-foreground">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 font-medium break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
