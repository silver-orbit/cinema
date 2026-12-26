import { BANKS } from '@repo/contracts';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircleIcon,
  ArrowLeftIcon,
  CheckIcon,
  CopyIcon,
  Loader2Icon,
  RefreshCwIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import {
  getGetAdminRefundQueryKey,
  getListAdminRefundsQueryKey,
  useCompleteRefund,
  useEnterRefundAccount,
  useFailRefund,
  useGetAdminRefund,
} from '@/api/generated/endpoints/refunds/refunds';
import { ErrorCode } from '@/api/generated/model';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDateMinute, formatDateTime } from '@/lib/format';
import { getBankName, REFUND_SOURCE_META, REFUND_STATUS_META } from './refunds.helpers';

function isUncertainNetworkError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  return (
    error.status === 0 ||
    error.status === 408 ||
    error.status === 504 ||
    error.code === 'NETWORK_ERROR' ||
    error.code === 'COMMON.TIMEOUT' ||
    error.code === 'COMMON.GATEWAY_TIMEOUT'
  );
}

export function StaffRefundDetailPage() {
  const { refundId = '' } = useParams();
  const qc = useQueryClient();

  const refundQuery = useGetAdminRefund(refundId, {
    query: {
      enabled: Boolean(refundId),
      staleTime: 0,
      refetchOnMount: 'always',
    },
  });

  const completeMutation = useCompleteRefund({
    mutation: {
      onSuccess: () => {
        void qc.invalidateQueries({ queryKey: getGetAdminRefundQueryKey(refundId) });
        void qc.invalidateQueries({ queryKey: getListAdminRefundsQueryKey() });
      },
    },
  });

  const failMutation = useFailRefund({
    mutation: {
      onSuccess: () => {
        void qc.invalidateQueries({ queryKey: getGetAdminRefundQueryKey(refundId) });
        void qc.invalidateQueries({ queryKey: getListAdminRefundsQueryKey() });
      },
    },
  });

  const enterAccountMutation = useEnterRefundAccount({
    mutation: {
      onSuccess: () => {
        void qc.invalidateQueries({ queryKey: getGetAdminRefundQueryKey(refundId) });
        void qc.invalidateQueries({ queryKey: getListAdminRefundsQueryKey() });
      },
    },
  });

  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    kind: 'warning' | 'error';
    title: string;
    text: string;
    needsRefresh?: boolean;
  } | null>(null);

  // Refund (complete transfer) dialog state
  const [completeOpen, setCompleteOpen] = useState(false);
  const [transactionRef, setTransactionRef] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const [completeValidationError, setCompleteValidationError] = useState<string | null>(null);

  // Report wrong account dialog state
  const [failOpen, setFailOpen] = useState(false);
  const [failReason, setFailReason] = useState('');
  const [failValidationError, setFailValidationError] = useState<string | null>(null);

  // Enter account on behalf of customer dialog state (for awaiting_account)
  const [enterAccountOpen, setEnterAccountOpen] = useState(false);
  const [transferNote, setTransferNote] = useState('');
  const [bankBin, setBankBin] = useState<string>(BANKS[0].bin);
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');
  const [enterAccountError, setEnterAccountError] = useState<string | null>(null);

  const refund = refundQuery.data?.data ?? null;

  const copyValue = async (field: string, value: string, label: string) => {
    try {
      await navigator.clipboard?.writeText(value);
      setCopiedField(field);
      toast.success(`${label} copied.`);
      setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 2000);
    } catch {
      toast.error(`Could not copy ${label.toLowerCase()}.`);
    }
  };

  const handleRefreshAfterTimeout = async () => {
    const res = await refundQuery.refetch();
    if (!res.isError) {
      setStatusNotice(null);
    }
  };

  const handleCompleteSubmit = async () => {
    if (!refund || !refund.account || completeMutation.isPending) return;
    const trimmedRef = transactionRef.trim();
    if (!trimmedRef) {
      setCompleteValidationError('Enter the bank transaction reference before confirming.');
      return;
    }
    if (trimmedRef.length > 100) {
      setCompleteValidationError('Transaction reference must be 100 characters or fewer.');
      return;
    }

    setCompleteValidationError(null);
    setStatusNotice(null);
    try {
      await completeMutation.mutateAsync({
        id: refund.refundId,
        data: {
          sentTo: {
            bankBin: refund.account.bankBin,
            accountNumberLast4: refund.account.accountNumber.slice(-4),
          },
          transactionRef: trimmedRef,
          ...(internalNote.trim() ? { note: internalNote.trim() } : {}),
        },
      });
      setCompleteOpen(false);
      setTransactionRef('');
      setInternalNote('');
      toast.success('Refund marked as completed.');
    } catch (error) {
      if (error instanceof ApiError && error.code === ErrorCode.REFUNDINVALID_STATUS) {
        setCompleteOpen(false);
        setStatusNotice({
          kind: 'warning',
          title: 'Refund already handled',
          text: 'This refund request was already processed or updated by someone else. The latest status has been loaded.',
        });
        void refundQuery.refetch();
        return;
      }
      if (error instanceof ApiError && error.code === ErrorCode.REFUNDACCOUNT_CHANGED) {
        setCompleteOpen(false);
        setStatusNotice({
          kind: 'warning',
          title: 'Receiving account changed',
          text: 'The customer updated their receiving account while this page was open. Reloaded the latest details; verify the transfer before acting again.',
        });
        void refundQuery.refetch();
        return;
      }
      if (isUncertainNetworkError(error)) {
        setCompleteOpen(false);
        setStatusNotice({
          kind: 'warning',
          title: 'No response from server',
          text: 'The request timed out or lost connection. Refresh the refund status before trying again to avoid transferring twice.',
          needsRefresh: true,
        });
        return;
      }
      setCompleteValidationError(getErrorMessage(error));
    }
  };

  const handleFailSubmit = async () => {
    if (!refund || failMutation.isPending) return;
    const trimmedReason = failReason.trim();
    if (!trimmedReason) {
      setFailValidationError('Enter a clear reason for the customer.');
      return;
    }
    if (trimmedReason.length > 300) {
      setFailValidationError('Reason must be 300 characters or fewer.');
      return;
    }

    setFailValidationError(null);
    setStatusNotice(null);
    try {
      await failMutation.mutateAsync({
        id: refund.refundId,
        data: { reason: trimmedReason },
      });
      setFailOpen(false);
      setFailReason('');
      toast.success('Wrong account reported. The customer will be notified to update it.');
    } catch (error) {
      if (error instanceof ApiError && error.code === ErrorCode.REFUNDINVALID_STATUS) {
        setFailOpen(false);
        setStatusNotice({
          kind: 'warning',
          title: 'Refund already handled',
          text: 'This refund request was already processed or updated by someone else. The latest status has been loaded.',
        });
        void refundQuery.refetch();
        return;
      }
      if (isUncertainNetworkError(error)) {
        setFailOpen(false);
        setStatusNotice({
          kind: 'warning',
          title: 'No response from server',
          text: 'The request timed out or lost connection. Refresh the refund status before trying again.',
          needsRefresh: true,
        });
        return;
      }
      setFailValidationError(getErrorMessage(error));
    }
  };

  const handleEnterAccountSubmit = async () => {
    if (!refund || enterAccountMutation.isPending) return;
    const trimmedNote = transferNote.trim();
    const trimmedNumber = accountNumber.trim();
    const trimmedName = accountName.trim();
    if (!trimmedNote || !trimmedNumber || !trimmedName) {
      setEnterAccountError('Fill in the transfer note, account number, and account holder name.');
      return;
    }

    setEnterAccountError(null);
    setStatusNotice(null);
    try {
      await enterAccountMutation.mutateAsync({
        id: refund.refundId,
        data: {
          transferNote: trimmedNote,
          bankBin,
          accountNumber: trimmedNumber,
          accountName: trimmedName,
        },
      });
      setEnterAccountOpen(false);
      setTransferNote('');
      setAccountNumber('');
      setAccountName('');
      toast.success('Customer receiving account saved.');
    } catch (error) {
      if (error instanceof ApiError && error.code === ErrorCode.REFUNDINVALID_STATUS) {
        setEnterAccountOpen(false);
        setStatusNotice({
          kind: 'warning',
          title: 'Refund status changed',
          text: 'This refund is no longer waiting for an account. Reloaded the latest status.',
        });
        void refundQuery.refetch();
        return;
      }
      setEnterAccountError(getErrorMessage(error));
    }
  };

  if (refundQuery.isPending) {
    return (
      <div className="max-w-3xl space-y-4" aria-label="Loading refund details">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    );
  }

  const isNotFound =
    refundQuery.error instanceof ApiError &&
    (refundQuery.error.status === 404 || refundQuery.error.code === ErrorCode.REFUNDNOT_FOUND);
  const isForbidden = refundQuery.error instanceof ApiError && refundQuery.error.status === 403;

  if (isNotFound) {
    return (
      <div className="max-w-xl space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link to="/staff/refunds">
            <ArrowLeftIcon className="mr-1.5 size-4" aria-hidden="true" />
            Back to refunds
          </Link>
        </Button>
        <Alert variant="info">
          <AlertCircleIcon aria-hidden="true" />
          <AlertTitle>Refund not found</AlertTitle>
          <AlertDescription>
            This refund request does not exist or belongs to another cinema.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (isForbidden) {
    return (
      <div className="max-w-xl space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link to="/staff/refunds">
            <ArrowLeftIcon className="mr-1.5 size-4" aria-hidden="true" />
            Back to refunds
          </Link>
        </Button>
        <Alert variant="error">
          <AlertCircleIcon aria-hidden="true" />
          <AlertTitle>Access denied</AlertTitle>
          <AlertDescription>
            You do not have permission to view or process this refund request.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (!refund || refundQuery.isError) {
    return (
      <div className="max-w-xl space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link to="/staff/refunds">
            <ArrowLeftIcon className="mr-1.5 size-4" aria-hidden="true" />
            Back to refunds
          </Link>
        </Button>
        <Alert variant="error">
          <AlertCircleIcon aria-hidden="true" />
          <AlertTitle>Could not load refund details</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>{getErrorMessage(refundQuery.error)}</span>
            <Button variant="outline" size="sm" onClick={() => void refundQuery.refetch()}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const statusMeta = REFUND_STATUS_META[refund.status];
  const sourceMeta = REFUND_SOURCE_META[refund.source];
  const actionsLocked = Boolean(statusNotice?.needsRefresh);

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="outline" size="sm">
          <Link to="/staff/refunds">
            <ArrowLeftIcon className="mr-1.5 size-4" aria-hidden="true" />
            Back to refunds
          </Link>
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void handleRefreshAfterTimeout()}
          disabled={refundQuery.isFetching}
        >
          <RefreshCwIcon
            className={cn('mr-1.5 size-4', refundQuery.isFetching && 'animate-spin')}
            aria-hidden="true"
          />
          Refresh
        </Button>
      </div>

      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium',
              statusMeta.badgeClass,
            )}
          >
            {statusMeta.label}
          </span>
          <span
            className={cn(
              'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium',
              sourceMeta.badgeClass,
            )}
          >
            {sourceMeta.shortLabel} ({refund.percent}%)
          </span>
        </div>
        <h1 className="text-2xl font-semibold">
          Refund for booking <span className="font-mono">{refund.order.bookingCode}</span>
        </h1>
        <p className="text-sm text-muted-foreground">{statusMeta.description}</p>
      </header>

      {statusNotice ? (
        <Alert variant={statusNotice.kind === 'error' ? 'error' : 'warning'}>
          <AlertCircleIcon aria-hidden="true" />
          <AlertTitle>{statusNotice.title}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>{statusNotice.text}</span>
            {statusNotice.needsRefresh ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleRefreshAfterTimeout()}
                disabled={refundQuery.isFetching}
              >
                Refresh status
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}

      <section
        aria-labelledby="refund-transfer-heading"
        className="space-y-4 rounded-xl border border-border bg-panel p-5"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-4">
          <div>
            <h2
              id="refund-transfer-heading"
              className="text-sm font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Transfer amount (locked)
            </h2>
            <p className="mt-1 text-2xl font-bold text-primary tabular-nums">
              {formatCurrency(refund.amount)}
            </p>
            <p className="text-xs text-muted-foreground">
              {refund.percent}% of {formatCurrency(refund.order.totalAmount)} (
              {sourceMeta.shortLabel})
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void copyValue('amount', String(refund.amount), 'Amount')}
          >
            {copiedField === 'amount' ? (
              <CheckIcon className="mr-1.5 size-3.5 text-emerald-400" aria-hidden="true" />
            ) : (
              <CopyIcon className="mr-1.5 size-3.5" aria-hidden="true" />
            )}
            Copy amount
          </Button>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Receiving bank account
          </h3>
          {refund.account ? (
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-lg border border-border bg-surface p-3">
                <dt className="text-xs text-muted-foreground">Bank</dt>
                <dd className="mt-1 font-medium">{getBankName(refund.account.bankBin)}</dd>
              </div>
              <div className="flex items-start justify-between gap-2 rounded-lg border border-border bg-surface p-3">
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">Account number</dt>
                  <dd className="mt-1 break-all font-mono font-semibold">
                    {refund.account.accountNumber}
                  </dd>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label="Copy account number"
                  onClick={() =>
                    void copyValue('accountNumber', refund.account!.accountNumber, 'Account number')
                  }
                >
                  {copiedField === 'accountNumber' ? (
                    <CheckIcon className="size-3.5 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <CopyIcon className="size-3.5" aria-hidden="true" />
                  )}
                </Button>
              </div>
              <div className="flex items-start justify-between gap-2 rounded-lg border border-border bg-surface p-3 sm:col-span-2">
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">Account holder</dt>
                  <dd className="mt-1 font-semibold">{refund.account.accountName}</dd>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label="Copy account holder"
                  onClick={() =>
                    void copyValue('accountName', refund.account!.accountName, 'Account holder')
                  }
                >
                  {copiedField === 'accountName' ? (
                    <CheckIcon className="size-3.5 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <CopyIcon className="size-3.5" aria-hidden="true" />
                  )}
                </Button>
              </div>
            </dl>
          ) : (
            <div className="space-y-3 rounded-lg border border-dashed border-border bg-surface/50 p-4 text-sm">
              <p className="text-muted-foreground">
                The customer has not provided a receiving bank account yet.
              </p>
              {refund.accountIssue ? (
                <p className="text-xs text-warning">Reported issue: {refund.accountIssue}</p>
              ) : null}
              {refund.status === 'awaiting_account' ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setEnterAccountError(null);
                    setEnterAccountOpen(true);
                  }}
                >
                  Enter account for customer
                </Button>
              ) : null}
            </div>
          )}
        </div>

        {refund.status === 'requested' && refund.account ? (
          <div className="flex flex-wrap gap-3 border-t border-border pt-4">
            <Button
              type="button"
              disabled={actionsLocked}
              onClick={() => {
                setCompleteValidationError(null);
                setCompleteOpen(true);
              }}
            >
              Refund
            </Button>
            <Button
              type="button"
              variant="outline"
              className="border-error/35 text-error hover:bg-destructive/15"
              disabled={actionsLocked}
              onClick={() => {
                setFailValidationError(null);
                setFailOpen(true);
              }}
            >
              Report wrong account
            </Button>
          </div>
        ) : null}
      </section>

      {refund.status === 'succeeded' ? (
        <section
          aria-labelledby="refund-result-heading"
          className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5"
        >
          <h2 id="refund-result-heading" className="text-sm font-semibold text-emerald-300">
            Transfer recorded
          </h2>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">Transaction reference</dt>
              <dd className="font-mono font-medium">{refund.transactionRef ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Processed by</dt>
              <dd>{refund.processedBy ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Completed at</dt>
              <dd>{refund.completedAt ? formatDateTime(refund.completedAt) : '—'}</dd>
            </div>
            {refund.note ? (
              <div className="sm:col-span-2">
                <dt className="text-xs text-muted-foreground">Internal note</dt>
                <dd>{refund.note}</dd>
              </div>
            ) : null}
          </dl>
        </section>
      ) : null}

      <section
        aria-labelledby="refund-order-heading"
        className="space-y-3 rounded-xl border border-border bg-panel p-5"
      >
        <h2
          id="refund-order-heading"
          className="text-sm font-semibold uppercase tracking-wide text-muted-foreground"
        >
          Order details
        </h2>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">Movie</dt>
            <dd className="font-medium">{refund.order.movieTitle}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Cinema</dt>
            <dd>{refund.order.cinemaName}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Showtime</dt>
            <dd>{formatDateMinute(refund.order.startAt)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Order status</dt>
            <dd className="capitalize">{refund.order.status.replace('_', ' ')}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Requested at</dt>
            <dd>{formatDateTime(refund.createdAt)}</dd>
          </div>
        </dl>
      </section>

      <Dialog open={completeOpen} onOpenChange={setCompleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm bank transfer completed</DialogTitle>
            <DialogDescription>
              Confirm that you transferred <strong>{formatCurrency(refund.amount)}</strong> to{' '}
              <strong>{refund.account?.accountName}</strong> ({refund.account?.accountNumber}).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid gap-1.5">
              <Label htmlFor="refund-tx-ref">Transaction reference</Label>
              <Input
                id="refund-tx-ref"
                value={transactionRef}
                onChange={(e) => setTransactionRef(e.target.value)}
                placeholder="e.g. FT26358123456"
                autoComplete="off"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="refund-note">Internal note (optional)</Label>
              <textarea
                id="refund-note"
                value={internalNote}
                onChange={(e) => setInternalNote(e.target.value)}
                placeholder="Visible to staff only"
                rows={2}
                className="w-full rounded-lg border border-input bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground"
              />
            </div>
            {completeValidationError ? (
              <p role="alert" className="text-sm text-error">
                {completeValidationError}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={completeMutation.isPending}
              onClick={() => setCompleteOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={completeMutation.isPending}
              onClick={() => void handleCompleteSubmit()}
            >
              {completeMutation.isPending ? (
                <Loader2Icon className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
              ) : null}
              Confirm refund
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={failOpen} onOpenChange={setFailOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Report wrong bank account</DialogTitle>
            <DialogDescription>
              The refund will return to Awaiting account and the customer will receive an email with
              your reason so they can enter another account.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid gap-1.5">
              <Label htmlFor="refund-fail-reason">Reason for customer</Label>
              <textarea
                id="refund-fail-reason"
                value={failReason}
                onChange={(e) => setFailReason(e.target.value)}
                placeholder="e.g. Account number does not exist"
                rows={3}
                className="w-full rounded-lg border border-input bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground"
              />
            </div>
            {failValidationError ? (
              <p role="alert" className="text-sm text-error">
                {failValidationError}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={failMutation.isPending}
              onClick={() => setFailOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={failMutation.isPending}
              onClick={() => void handleFailSubmit()}
            >
              {failMutation.isPending ? (
                <Loader2Icon className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
              ) : null}
              Confirm wrong account
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={enterAccountOpen} onOpenChange={setEnterAccountOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Enter receiving account for customer</DialogTitle>
            <DialogDescription>
              Ask the customer for the transfer note (DH and 7 digits) from their payment receipt to
              verify ownership.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid gap-1.5">
              <Label htmlFor="refund-transfer-note">Transfer note from receipt</Label>
              <Input
                id="refund-transfer-note"
                value={transferNote}
                onChange={(e) => setTransferNote(e.target.value)}
                placeholder="e.g. DH7890123"
                autoComplete="off"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="refund-bank-bin">Bank</Label>
              <Select value={bankBin} onValueChange={setBankBin}>
                <SelectTrigger id="refund-bank-bin">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BANKS.map((bank) => (
                    <SelectItem key={bank.bin} value={bank.bin}>
                      {bank.name} ({bank.bin})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="refund-account-number">Account number</Label>
              <Input
                id="refund-account-number"
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="6 to 19 letters or digits"
                autoComplete="off"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="refund-account-name">Account holder name</Label>
              <Input
                id="refund-account-name"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                placeholder="e.g. NGUYEN VAN AN"
                autoComplete="off"
              />
            </div>
            {enterAccountError ? (
              <p role="alert" className="text-sm text-error">
                {enterAccountError}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={enterAccountMutation.isPending}
              onClick={() => setEnterAccountOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={enterAccountMutation.isPending}
              onClick={() => void handleEnterAccountSubmit()}
            >
              {enterAccountMutation.isPending ? (
                <Loader2Icon className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
              ) : null}
              Save account
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
