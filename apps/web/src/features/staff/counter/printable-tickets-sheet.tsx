import { PrinterIcon, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TicketQrCode, formatTicketCode } from '@/features/tickets';
import { formatDateTime } from '@/lib/format';
import type { PrintableTicket, PrintableTickets } from './counter.api';

export type PrintableTicketsSheetProps = {
  data: PrintableTickets;
  onPrint: () => void;
  onClose: () => void;
};

function isPrintable(ticket: PrintableTicket): boolean {
  return ticket.status === 'issued' && ticket.ticketCode !== null && ticket.qrPayload !== null;
}

export function PrintableTicketsSheet({ data, onPrint, onClose }: PrintableTicketsSheetProps) {
  const printableCount = data.tickets.filter(isPrintable).length;
  const skippedCount = data.tickets.length - printableCount;

  return (
    <section
      aria-label="Printable tickets preview"
      className="space-y-4 rounded-xl border border-border bg-panel p-4 sm:p-6 print:border-0 print:bg-white print:p-0 print:text-black"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div>
          <h2 className="text-base font-semibold">
            Paper tickets ({printableCount} ready to print)
          </h2>
          {skippedCount > 0 && (
            <p className="text-xs text-muted-foreground">
              {skippedCount}{' '}
              {skippedCount === 1
                ? 'ticket is already checked in or cancelled and will not be printed.'
                : 'tickets are already checked in or cancelled and will not be printed.'}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={onPrint} disabled={printableCount === 0}>
            <PrinterIcon className="mr-1.5 size-4" aria-hidden="true" />
            Print paper tickets
          </Button>
          <Button size="sm" variant="outline" onClick={onClose}>
            <XIcon className="mr-1.5 size-4" aria-hidden="true" />
            Close preview
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 print:grid-cols-1 print:gap-6">
        {data.tickets.map((ticket) => {
          const printable = isPrintable(ticket);
          return (
            <article
              key={ticket.ticketId}
              className={
                printable
                  ? 'break-inside-avoid rounded-xl border border-border bg-surface p-4 print:rounded-none print:border print:border-neutral-400 print:bg-white print:text-black'
                  : 'rounded-xl border border-dashed border-border bg-surface/50 p-4 opacity-75 print:hidden'
              }
            >
              <div className="flex items-start justify-between gap-2 border-b border-border pb-3 print:border-neutral-300">
                <div className="min-w-0">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground print:text-neutral-600">
                    {data.screening.cinemaName}
                  </p>
                  <h3 className="truncate text-base font-semibold">{data.screening.movieTitle}</h3>
                  <p className="text-xs text-muted-foreground print:text-neutral-700">
                    {formatDateTime(data.screening.startAt)} · {data.screening.roomName}
                  </p>
                </div>
                <span className="shrink-0 rounded-md border border-border px-2 py-1 text-xs font-semibold print:border-neutral-400">
                  Seat {ticket.seatLabel}
                </span>
              </div>

              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                <dt className="text-muted-foreground print:text-neutral-600">Booking</dt>
                <dd className="font-mono font-medium">{data.bookingCode}</dd>
                <dt className="text-muted-foreground print:text-neutral-600">Seat type</dt>
                <dd>
                  {ticket.seatTypeCode}
                  {ticket.maxOccupancy > 1 ? ` (admits ${ticket.maxOccupancy})` : ''}
                </dd>
              </dl>

              {printable && ticket.ticketCode ? (
                <div className="mt-4 flex flex-col items-center gap-2">
                  <TicketQrCode
                    payload={ticket.qrPayload}
                    seatLabel={ticket.seatLabel}
                    status={ticket.status}
                  />
                  <p className="font-mono text-sm font-semibold tracking-wider">
                    {formatTicketCode(ticket.ticketCode)}
                  </p>
                </div>
              ) : (
                <p className="mt-4 rounded-lg border border-border bg-panel/60 px-3 py-2 text-xs text-muted-foreground">
                  {ticket.status === 'checked_in'
                    ? 'Already checked in. This ticket cannot be reprinted.'
                    : 'Ticket cancelled. Cannot be printed.'}
                </p>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
