import { BANKS, bankAccountSchema, type BankAccount } from '@repo/contracts';
import { ArrowLeftIcon, CheckCircle2Icon, Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { getErrorMessage } from '@/api/errors';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatCurrency } from '@/lib/format';
import { getBankName } from './booking.helpers';

const MOMO_BIN = '971025';

type FieldErrors = Partial<Record<keyof BankAccount, string>>;

type BankAccountFormProps = {
  idPrefix: string;
  refundAmount?: number;
  submitLabel?: string;
  isSubmitting?: boolean;
  serverError?: unknown;
  onSubmit: (account: BankAccount) => Promise<void> | void;
  onCancel?: () => void;
};

/** Asks for the account that receives a refund, then shows it once more before sending. */
export function BankAccountForm({
  idPrefix,
  refundAmount,
  submitLabel = 'Confirm and submit',
  isSubmitting = false,
  serverError,
  onSubmit,
  onCancel,
}: BankAccountFormProps) {
  const [bankBin, setBankBin] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [reviewAccount, setReviewAccount] = useState<BankAccount | null>(null);
  const reviewHeadingRef = useRef<HTMLHeadingElement>(null);

  // The button that had focus is gone once the review replaces the form.
  useEffect(() => {
    if (reviewAccount) reviewHeadingRef.current?.focus();
  }, [reviewAccount]);

  const handleReview = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = bankAccountSchema.safeParse({
      bankBin,
      accountNumber,
      accountName,
    });
    if (!parsed.success) {
      const { fieldErrors: issues } = z.flattenError(parsed.error);
      setFieldErrors({
        bankBin: issues.bankBin && 'Select a bank or MoMo wallet.',
        accountNumber: issues.accountNumber?.[0],
        accountName: issues.accountName && 'Enter the name as shown on the account.',
      });
      return;
    }
    setFieldErrors({});
    setReviewAccount(parsed.data);
  };

  if (reviewAccount) {
    return (
      <div className="space-y-4 rounded-xl border border-white/10 bg-surface-2/60 p-4">
        <div className="space-y-1">
          <h3
            ref={reviewHeadingRef}
            tabIndex={-1}
            className="flex items-center gap-2 text-sm font-semibold text-foreground outline-none"
          >
            <CheckCircle2Icon className="size-4 text-primary" aria-hidden="true" />
            Review receiving account
          </h3>
          <p className="text-xs text-muted-foreground">
            Double-check your details before submitting. Once submitted, you cannot edit the account
            unless the cinema reports an issue.
          </p>
        </div>

        <dl className="space-y-2 rounded-lg border border-white/10 bg-surface p-3.5 text-sm">
          {refundAmount !== undefined ? (
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-muted-foreground">Refund amount</dt>
              <dd className="font-semibold text-foreground">{formatCurrency(refundAmount)}</dd>
            </div>
          ) : null}
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-muted-foreground">Bank / Wallet</dt>
            <dd className="font-medium text-foreground">{getBankName(reviewAccount.bankBin)}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-muted-foreground">
              {reviewAccount.bankBin === MOMO_BIN ? 'MoMo phone number' : 'Account number'}
            </dt>
            <dd className="font-mono font-medium text-foreground">{reviewAccount.accountNumber}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-muted-foreground">Account holder</dt>
            <dd className="font-medium text-foreground">{reviewAccount.accountName}</dd>
          </div>
        </dl>

        {serverError ? (
          <Alert variant="error">
            <OctagonXIcon aria-hidden="true" />
            <AlertTitle>Could not submit receiving account</AlertTitle>
            <AlertDescription className="text-error">
              {getErrorMessage(serverError)}
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            disabled={isSubmitting}
            aria-busy={isSubmitting || undefined}
            onClick={() => void onSubmit(reviewAccount)}
          >
            {isSubmitting ? (
              <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
            ) : null}
            {submitLabel}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting}
            onClick={() => setReviewAccount(null)}
          >
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            Edit details
          </Button>
          {onCancel ? (
            <Button type="button" variant="ghost" disabled={isSubmitting} onClick={onCancel}>
              Cancel
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleReview}
      noValidate
      className="space-y-4 rounded-xl border border-white/10 bg-surface-2/60 p-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={`${idPrefix}-bank`}>Bank or wallet</Label>
          <Select
            value={bankBin}
            onValueChange={(value) => {
              setBankBin(value);
              setFieldErrors((prev) => ({ ...prev, bankBin: undefined }));
            }}
          >
            <SelectTrigger
              id={`${idPrefix}-bank`}
              autoFocus
              aria-invalid={Boolean(fieldErrors.bankBin) || undefined}
              className="w-full"
            >
              <SelectValue placeholder="Select a bank or MoMo wallet" />
            </SelectTrigger>
            <SelectContent>
              {BANKS.map((bank) => (
                <SelectItem key={bank.bin} value={bank.bin}>
                  {bank.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {fieldErrors.bankBin ? (
            <p className="text-xs text-error" role="alert">
              {fieldErrors.bankBin}
            </p>
          ) : null}
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor={`${idPrefix}-number`}>
            {bankBin === MOMO_BIN ? 'MoMo phone number' : 'Account number'}
          </Label>
          <Input
            id={`${idPrefix}-number`}
            type="text"
            inputMode="text"
            autoComplete="off"
            maxLength={40}
            value={accountNumber}
            onChange={(e) => {
              setAccountNumber(e.target.value);
              setFieldErrors((prev) => ({ ...prev, accountNumber: undefined }));
            }}
            placeholder={bankBin === MOMO_BIN ? 'e.g. 0901234567' : '6 to 19 letters or digits'}
            aria-invalid={Boolean(fieldErrors.accountNumber) || undefined}
          />
          {fieldErrors.accountNumber ? (
            <p className="text-xs text-error" role="alert">
              {fieldErrors.accountNumber}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              {bankBin === MOMO_BIN
                ? 'Enter the phone number registered to your MoMo wallet.'
                : 'Spaces are ignored automatically.'}
            </p>
          )}
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor={`${idPrefix}-name`}>Account holder name</Label>
          <Input
            id={`${idPrefix}-name`}
            type="text"
            autoComplete="off"
            maxLength={100}
            value={accountName}
            onChange={(e) => {
              setAccountName(e.target.value);
              setFieldErrors((prev) => ({ ...prev, accountName: undefined }));
            }}
            placeholder="e.g. NGUYEN VAN AN"
            aria-invalid={Boolean(fieldErrors.accountName) || undefined}
          />
          {fieldErrors.accountName ? (
            <p className="text-xs text-error" role="alert">
              {fieldErrors.accountName}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Saved in uppercase to match bank transfer records.
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <Button type="submit">Review details</Button>
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
