import { BANKS, bankAccountSchema, type BankAccount } from '@repo/contracts';
import { ArrowLeftIcon, CheckCircle2Icon, Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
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
import { tKey } from '@/i18n';
import { formatCurrency } from '@/lib/format';
import { getBankName } from './booking.helpers';

const MOMO_BIN = '971025';
// Registered so i18n:check verifies the contract error string from @repo/contracts bankAccountSchema.
const ACCOUNT_NUMBER_FORMAT_ERROR = tKey('Use 6 to 19 letters or digits', 'account');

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
  submitLabel,
  isSubmitting = false,
  serverError,
  onSubmit,
  onCancel,
}: BankAccountFormProps) {
  const { t } = useTranslation(['account', 'common']);
  const resolvedSubmitLabel = submitLabel ?? t('Confirm and submit');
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
      const rawNumberError = issues.accountNumber?.[0];
      setFieldErrors({
        bankBin: issues.bankBin && t('Select a bank or MoMo wallet.'),
        accountNumber:
          rawNumberError === ACCOUNT_NUMBER_FORMAT_ERROR
            ? t(ACCOUNT_NUMBER_FORMAT_ERROR)
            : rawNumberError,
        accountName: issues.accountName && t('Enter the name as shown on the account.'),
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
            {t('Review receiving account')}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t(
              'Double-check your details before submitting. Once submitted, you cannot edit the account unless the cinema reports an issue.',
            )}
          </p>
        </div>

        <dl className="space-y-2 rounded-lg border border-white/10 bg-surface p-3.5 text-sm">
          {refundAmount !== undefined ? (
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-muted-foreground">{t('Refund amount')}</dt>
              <dd className="font-semibold text-foreground">{formatCurrency(refundAmount)}</dd>
            </div>
          ) : null}
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-muted-foreground">{t('Bank / Wallet')}</dt>
            <dd className="font-medium text-foreground">{getBankName(reviewAccount.bankBin)}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-muted-foreground">
              {reviewAccount.bankBin === MOMO_BIN ? t('MoMo phone number') : t('Account number')}
            </dt>
            <dd className="font-mono font-medium text-foreground">{reviewAccount.accountNumber}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-muted-foreground">{t('Account holder')}</dt>
            <dd className="font-medium text-foreground">{reviewAccount.accountName}</dd>
          </div>
        </dl>

        {serverError ? (
          <Alert variant="error">
            <OctagonXIcon aria-hidden="true" />
            <AlertTitle>{t('Could not submit receiving account')}</AlertTitle>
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
            {resolvedSubmitLabel}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting}
            onClick={() => setReviewAccount(null)}
          >
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            {t('Edit details')}
          </Button>
          {onCancel ? (
            <Button type="button" variant="ghost" disabled={isSubmitting} onClick={onCancel}>
              {t('Cancel')}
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
          <Label htmlFor={`${idPrefix}-bank`}>{t('Bank or wallet')}</Label>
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
              aria-describedby={fieldErrors.bankBin ? `${idPrefix}-bank-note` : undefined}
              className="w-full"
            >
              <SelectValue placeholder={t('Select a bank or MoMo wallet')} />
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
            <p id={`${idPrefix}-bank-note`} className="text-xs text-error" role="alert">
              {fieldErrors.bankBin}
            </p>
          ) : null}
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor={`${idPrefix}-number`}>
            {bankBin === MOMO_BIN ? t('MoMo phone number') : t('Account number')}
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
            placeholder={
              bankBin === MOMO_BIN ? t('e.g. 0901234567') : t('6 to 19 letters or digits')
            }
            aria-invalid={Boolean(fieldErrors.accountNumber) || undefined}
            aria-describedby={`${idPrefix}-number-note`}
          />
          {fieldErrors.accountNumber ? (
            <p id={`${idPrefix}-number-note`} className="text-xs text-error" role="alert">
              {fieldErrors.accountNumber}
            </p>
          ) : (
            <p id={`${idPrefix}-number-note`} className="text-xs text-muted-foreground">
              {bankBin === MOMO_BIN
                ? t('Enter the phone number registered to your MoMo wallet.')
                : t('Spaces are ignored automatically.')}
            </p>
          )}
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor={`${idPrefix}-name`}>{t('Account holder name')}</Label>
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
            placeholder={t('e.g. NGUYEN VAN AN')}
            aria-invalid={Boolean(fieldErrors.accountName) || undefined}
            aria-describedby={`${idPrefix}-name-note`}
          />
          {fieldErrors.accountName ? (
            <p id={`${idPrefix}-name-note`} className="text-xs text-error" role="alert">
              {fieldErrors.accountName}
            </p>
          ) : (
            <p id={`${idPrefix}-name-note`} className="text-xs text-muted-foreground">
              {t('Saved in uppercase to match bank transfer records.')}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <Button type="submit">{t('Review details')}</Button>
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t('Cancel')}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
