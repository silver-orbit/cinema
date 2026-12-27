import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { getErrorMessage } from '@/api/errors';
import type { AdminRefundDto, CompleteRefundRequest } from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrency } from '@/lib/format';
import { textareaClass, type RefundAccount } from './refunds.helpers';

type CompleteRefundDialogProps = {
  refund: AdminRefundDto;
  account: RefundAccount;
  onSubmit: (body: CompleteRefundRequest) => Promise<void>;
  onClose: () => void;
};

export function CompleteRefundDialog({
  refund,
  account,
  onSubmit,
  onClose,
}: CompleteRefundDialogProps) {
  const { t } = useTranslation('staff');
  const [transactionRef, setTransactionRef] = useState('');
  const [note, setNote] = useState('');
  const [issue, setIssue] = useState('');

  const confirm = async () => {
    const reference = transactionRef.trim();
    if (!reference) {
      setIssue(t('Enter the bank transaction reference before confirming.'));
      throw new Error('Missing reference');
    }
    setIssue('');
    try {
      await onSubmit({
        sentTo: {
          bankBin: account.bankBin,
          accountNumberLast4: account.accountNumber.slice(-4),
        },
        transactionRef: reference,
        note: note.trim() || undefined,
      });
    } catch (error) {
      setIssue(getErrorMessage(error));
      throw error;
    }
  };

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('Confirm bank transfer completed')}
      description={
        <Trans
          ns="staff"
          i18nKey="Confirm that you transferred <strong>{{amount}}</strong> to <strong>{{name}}</strong> ({{number}})."
          values={{
            amount: formatCurrency(refund.amount),
            name: account.accountName,
            number: account.accountNumber,
          }}
          components={{ strong: <strong /> }}
        />
      }
      confirmLabel={t('Confirm refund')}
      onConfirm={confirm}
    >
      <div className="space-y-4">
        <div className="grid gap-1.5">
          <Label htmlFor="refund-tx-ref">{t('Transaction reference')}</Label>
          <Input
            id="refund-tx-ref"
            value={transactionRef}
            onChange={(event) => setTransactionRef(event.target.value)}
            maxLength={100}
            placeholder={t('e.g. FT26358123456')}
            autoComplete="off"
            aria-invalid={issue !== '' || undefined}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="refund-note">{t('Internal note (optional)')}</Label>
          <textarea
            id="refund-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={500}
            placeholder={t('Visible to staff only')}
            rows={2}
            className={textareaClass}
          />
        </div>
        {issue && (
          <p role="alert" className="text-sm text-error">
            {issue}
          </p>
        )}
      </div>
    </ConfirmDialog>
  );
}
