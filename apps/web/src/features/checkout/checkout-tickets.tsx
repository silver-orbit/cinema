import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import QRCode from 'qrcode';
import {
  useGetOrderTickets,
  getGetOrderTicketsQueryKey,
} from '@/api/generated/endpoints/orders/orders';
import { Button } from '@/components/ui/button';

function TicketCode({ code, seat }: { code: string; seat: string }) {
  const { t } = useTranslation('booking');
  const [url, setUrl] = useState('');
  useEffect(() => {
    let current = true;
    void QRCode.toDataURL(code, { width: 224, margin: 2 })
      .then((value) => {
        if (current) setUrl(value);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [code]);
  return (
    <div className="flex flex-col items-center gap-3">
      {url && (
        <img width={224} height={224} src={url} alt={t('Ticket QR for seat {{seat}}', { seat })} />
      )}
      <code className="font-mono text-lg tracking-wider">{code}</code>
    </div>
  );
}

export function CheckoutTickets({ orderId, viewer }: { orderId: string; viewer: string }) {
  const { t } = useTranslation('booking');
  const query = useGetOrderTickets(orderId, {
    query: {
      queryKey: [...getGetOrderTicketsQueryKey(orderId), viewer],
      retry: false,
      gcTime: 0,
      staleTime: 0,
      refetchOnMount: 'always',
      refetchOnWindowFocus: 'always',
      refetchInterval: 30000,
    },
  });
  if (query.isError)
    return (
      <div role="alert">
        {t('Tickets are unavailable. Check your session.')}{' '}
        <Button onClick={() => void query.refetch()}>{t('Try again')}</Button>
      </div>
    );
  if (!query.data || !query.isFetchedAfterMount)
    return <p role="status">{t('Loading tickets…')}</p>;
  const { tickets, screening } = query.data.data;
  return (
    <section id="tickets" aria-label={t('Your tickets')} className="my-6 grid gap-4 sm:grid-cols-2">
      {tickets.map((ticket) => (
        <article
          className="flex flex-col items-center gap-3 rounded-xl border border-white/10 bg-surface p-5"
          key={ticket.ticketId}
        >
          <h2 className="text-xl font-bold">{t('Seat {{seat}}', { seat: ticket.seatLabel })}</h2>
          <p>
            {screening.movieTitle}, {screening.roomName}
          </p>
          {ticket.status === 'issued' &&
          ticket.ticketCode &&
          ticket.ticketCode === ticket.qrPayload ? (
            <TicketCode code={ticket.ticketCode} seat={ticket.seatLabel} />
          ) : (
            <p>{t('Ticket unavailable')}</p>
          )}
        </article>
      ))}
    </section>
  );
}
