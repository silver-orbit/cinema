import { useState } from 'react';
import { getErrorMessage } from '@/api/errors';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Label } from '@/components/ui/label';
import { textareaClass } from './refunds.helpers';

type ReportAccountDialogProps = {
  onSubmit: (reason: string) => Promise<void>;
  onClose: () => void;
};

export function ReportAccountDialog({ onSubmit, onClose }: ReportAccountDialogProps) {
  const [reason, setReason] = useState('');
  const [issue, setIssue] = useState('');

  const confirm = async () => {
    // The API takes one line, so a pasted line break becomes a space.
    const line = reason.replace(/\s+/g, ' ').trim();
    if (!line) {
      setIssue('Enter a clear reason for the customer.');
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
      title="Report wrong bank account"
      description="The refund returns to Awaiting account and the customer gets an email with your reason, so they can enter another account."
      confirmLabel="Confirm wrong account"
      variant="destructive"
      onConfirm={confirm}
    >
      <div className="space-y-3">
        <div className="grid gap-1.5">
          <Label htmlFor="refund-fail-reason">Reason for customer</Label>
          <textarea
            id="refund-fail-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={300}
            placeholder="e.g. Account number does not exist"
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
