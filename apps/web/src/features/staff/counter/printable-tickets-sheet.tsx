import { PrinterIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PrintableTicketsDto } from '@/api/generated/model';
import { Button } from '@/components/ui/button';
import { formatTicketCode, TicketQrCode } from '@/features/tickets';
import { formatDateMinute } from '@/lib/format';

type PrintableTicketsSheetProps = {
  sheet: PrintableTicketsDto;
  onClose: () => void;
};

export function PrintableTicketsSheet({ sheet, onClose }: PrintableTicketsSheetProps) {
  const { t } = useTranslation('staff');
  const { bookingCode, screening } = sheet;
  const printable = sheet.tickets.filter((ticket) => ticket.ticketCode !== null);
  const usedCount = sheet.tickets.length - printable.length;

  return (
    <section
      aria-label={t('Paper tickets')}
      className="grid gap-4 rounded-xl border border-border bg-panel p-4 sm:p-6 print:border-0 print:bg-white print:p-0 print:text-black"
    >
      <div className="grid gap-3 print:hidden">
        <h2 className="font-semibold">{t('Paper tickets')}</h2>
        {usedCount > 0 && (
          <p className="text-sm text-muted-foreground">
            {t('{{count}} used ticket is left out.', { count: usedCount })}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={!printable.length} onClick={() => window.print()}>
            <PrinterIcon className="size-4" aria-hidden="true" />
            {t('Print')}
          </Button>
          <Button size="sm" variant="outline" onClick={onClose}>
            {t('Close preview')}
          </Button>
        </div>
      </div>

      {printable.map((ticket) => (
        <article
          key={ticket.ticketId}
          className="grid min-w-0 break-inside-avoid justify-items-center gap-3 rounded-lg border border-border p-4 text-center print:border-neutral-400"
        >
          <div className="grid gap-1">
            <p className="text-sm">{screening.cinemaName}</p>
            <h3 className="text-lg font-bold">{screening.movieTitle}</h3>
            <p className="text-sm">{formatDateMinute(screening.startAt)}</p>
            <p className="text-lg font-bold">
              {t('{{room}}, seat {{seat}}', { room: screening.roomName, seat: ticket.seatLabel })}
            </p>
            <p className="text-sm">
              {/* i18n-dynamic */}
              {t(ticket.seatTypeCode)}
              {ticket.maxOccupancy > 1 &&
                `, ${t('admits {{guests}}', { guests: ticket.maxOccupancy })}`}
            </p>
          </div>
          <TicketQrCode
            payload={ticket.qrPayload}
            seatLabel={ticket.seatLabel}
            status={ticket.status}
          />
          <p className="font-mono font-semibold">{formatTicketCode(ticket.ticketCode!)}</p>
          <p className="text-xs">{t('Booking {{code}}', { code: bookingCode })}</p>
        </article>
      ))}
    </section>
  );
}
