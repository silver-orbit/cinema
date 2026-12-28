import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getErrorMessage } from '@/api/errors';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Label } from '@/components/ui/label';
import { textareaClass } from './refunds.helpers';

type ReportAccountDialogProps = {
  onSubmit: (reason: string) => Promise<void>;
  onClose: () => void;
};

export function ReportAccountDialog({ onSubmit, onClose }: ReportAccountDialogProps) {
  const { t } = useTranslation('staff');
  const [reason, setReason] = useState('');
  const [issue, setIssue] = useState('');

  const confirm = async () => {
    // The API takes one line, so a pasted line break becomes a space.
    const line = reason.replace(/\s+/g, ' ').trim();
    if (!line) {
      setIssue(t('Enter a clear reason for the customer.'));
      throw new Error('Missing reason');
    }
    setIssue('');
    try {
      await onSubmit(line);
    } catch (error) {
      setIssue(getErrorMessage(error));
      throw error;
    }
  };

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('Report wrong bank account')}
      description={t(
        'The refund returns to Awaiting account and the customer gets an email with your reason, so they can enter another account.',
      )}
      confirmLabel={t('Confirm wrong account')}
      variant="destructive"
      onConfirm={confirm}
    >
      <div className="space-y-3">
        <div className="grid gap-1.5">
          <Label htmlFor="refund-fail-reason">{t('Reason for customer')}</Label>
          <textarea
            id="refund-fail-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={300}
            placeholder={t('e.g. Account number does not exist')}
            rows={3}
            className={textareaClass}
            aria-invalid={issue !== '' || undefined}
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
