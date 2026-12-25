import type { ReactNode } from 'react';
import {
  VerifyTicketDtoResult as Outcome,
  type ScannedTicketDto,
  type VerifyTicketDto,
} from '@/api/generated/model';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { formatDate, formatTime } from '@/lib/format';

export type ScannedTicket = NonNullable<ScannedTicketDto>;

const TONES = {
  good: 'border-success/30 bg-success/10 text-success',
  warn: 'border-warning/30 bg-warning/10 text-warning',
  bad: 'border-error/30 bg-destructive/10 text-error',
} as const;
type Tone = keyof typeof TONES;

const OUTCOMES: Record<Outcome, { tone: Tone; title: string; description?: string }> = {
  valid: { tone: 'good', title: 'Valid ticket' },
  already_used: {
    tone: 'warn',
    title: 'Already checked in',
    description: 'This ticket has been used. Do not admit the guest again.',
  },
  cancelled: {
    tone: 'bad',
    title: 'Ticket cancelled',
    description: 'This ticket was cancelled and cannot be used.',
  },
  wrong_showtime: {
    tone: 'warn',
    title: 'Wrong showtime',
    description: 'This ticket is for the showtime below, not the one you selected.',
  },
  too_early: {
    tone: 'warn',
    title: 'Too early',
    description: 'Check-in opens 60 minutes before the screening starts.',
  },
  ended: {
    tone: 'bad',
    title: 'Screening ended',
    description: 'This screening has already ended.',
  },
  not_a_ticket: {
    tone: 'warn',
    title: 'Booking code, not a ticket',
    description:
      'Ask the guest for their ticket QR code, or print paper tickets for them at the counter.',
  },
  not_found: {
    tone: 'bad',
    title: 'Ticket not found',
    description: 'No ticket at this cinema matches this code. Check the code and try again.',
  },
};

const formatMinute = (iso: string) => `${formatTime(iso)}, ${formatDate(iso)}`;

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
  const isValid = verified.result === Outcome.valid;
  return (
    <ResultCard {...OUTCOMES[verified.result]} {...verified}>
      {isValid && <Button onClick={onCheckIn}>Check in</Button>}
      <Button variant="outline" onClick={onNext}>
        Scan next ticket
      </Button>
    </ResultCard>
  );
}

type TicketDetailsProps = { ticket: ScannedTicket; checkedInAt?: string | null };

function TicketDetails({ ticket, checkedInAt }: TicketDetailsProps) {
  const { screening } = ticket;
  const rows = [
    ['Seat', `${ticket.seatLabel} (${ticket.seatTypeCode})`],
    ['Admits', ticket.maxOccupancy === 1 ? '1 person' : `${ticket.maxOccupancy} people`],
    ['Movie', screening.movieTitle],
    ['Showtime', formatMinute(screening.startAt)],
    ['Room', `${screening.roomName}, ${screening.cinemaName}`],
    ['Ticket', `ends in ${ticket.ticketCodeSuffix}`],
    ...(checkedInAt ? [['Checked in', formatMinute(checkedInAt)]] : []),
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
