import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  useGetOrderTickets,
  getGetOrderTicketsQueryKey,
} from '@/api/generated/endpoints/orders/orders';
import { Button } from '@/components/ui/button';

function TicketCode({ code, seat }: { code: string; seat: string }) {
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
      {url && <img width={224} height={224} src={url} alt={`Ticket QR for seat ${seat}`} />}
      <code className="font-mono text-lg tracking-wider">{code}</code>
    </div>
  );
}

export function CheckoutTickets({ orderId, viewer }: { orderId: string; viewer: string }) {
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
        Tickets are unavailable. Check your session.{' '}
        <Button onClick={() => void query.refetch()}>Try again</Button>
      </div>
    );
  if (!query.data || !query.isFetchedAfterMount) return <p role="status">Loading tickets…</p>;
  const { tickets, screening } = query.data.data;
  return (
    <section id="tickets" aria-label="Your tickets" className="my-6 grid gap-4 sm:grid-cols-2">
      {tickets.map((t) => (
        <article
          className="flex flex-col items-center gap-3 rounded-xl border border-white/10 bg-surface p-5"
          key={t.ticketId}
        >
          <h2 className="text-xl font-bold">Seat {t.seatLabel}</h2>
          <p>
            {screening.movieTitle} · {screening.roomName}
          </p>
          {t.status === 'issued' && t.ticketCode && t.ticketCode === t.qrPayload ? (
            <TicketCode code={t.ticketCode} seat={t.seatLabel} />
          ) : (
            <p>Ticket unavailable</p>
          )}
        </article>
      ))}
    </section>
  );
}
