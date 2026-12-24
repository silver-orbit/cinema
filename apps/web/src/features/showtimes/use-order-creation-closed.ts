import { useEffect, useState } from 'react';
import type { ShowtimePublic } from '@/api/generated/model';
import { localDeadline } from '@/lib/server-time';

export function useOrderCreationClosed(query: {
  data?: { data: ShowtimePublic; timestamp: string };
  dataUpdatedAt: number;
}) {
  const deadline = query.data?.data.orderCreationDeadline;
  const cutoff = deadline ? localDeadline(query, Date.parse(deadline)) : Infinity;
  const [now, setNow] = useState(() => Date.now());
  const closed = Math.max(now, query.dataUpdatedAt) >= cutoff;

  useEffect(() => {
    if (!Number.isFinite(cutoff) || closed) return;
    const refresh = () => setNow(Date.now());
    const delay = Math.min(Math.max(0, cutoff - Date.now()), 86_400_000);
    const timer = setTimeout(refresh, delay);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [cutoff, closed, now]);

  return closed;
}
