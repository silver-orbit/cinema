import { BANKS, type OrderStatus } from '@repo/contracts';
import { ApiError } from '@/api/client';

export function parsePageParam(raw: string | null): number {
  if (!raw || !/^\d+$/.test(raw)) return 1;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : 1;
}

export function isOrderNotFoundError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.code === 'ORDER.NOT_FOUND');
}

export function getOrderStatusBadge(status: OrderStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'paid':
      return {
        label: 'Paid',
        className: 'border-success/35 bg-success/15 text-success',
      };
    case 'pending_payment':
      return {
        label: 'Awaiting payment',
        className: 'border-warning/35 bg-warning/15 text-warning',
      };
    case 'pending':
      return {
        label: 'Pending',
        className: 'border-white/15 bg-surface-2 text-soft-foreground',
      };
    case 'expired':
      return {
        label: 'Expired',
        className: 'border-white/15 bg-surface-2 text-muted-foreground',
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        className: 'border-error/35 bg-destructive/15 text-error',
      };
  }
}

export function getBankName(bankBin: string): string {
  return BANKS.find((b) => b.bin === bankBin)?.name ?? `Bank (${bankBin})`;
}
