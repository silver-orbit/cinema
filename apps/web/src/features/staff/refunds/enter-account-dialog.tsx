import type { BankAccount } from '@repo/contracts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { BankAccountForm } from '@/features/bookings/bank-account-form';

type EnterAccountDialogProps = {
  refundAmount: number;
  onSubmit: (body: BankAccount & { transferNote: string }) => Promise<void>;
  onClose: () => void;
};

export function EnterAccountDialog({ refundAmount, onSubmit, onClose }: EnterAccountDialogProps) {
  const { t } = useTranslation('staff');
  const [transferNote, setTransferNote] = useState('');
  const [noteIssue, setNoteIssue] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [serverError, setServerError] = useState<unknown>();

  const submit = async (account: BankAccount) => {
    const note = transferNote.trim();
    if (!note) {
      setNoteIssue(t('Enter the transfer note from the receipt.'));
      return;
    }
    setServerError(undefined);
    setIsSubmitting(true);
    try {
      await onSubmit({ transferNote: note, ...account });
      onClose();
    } catch (error) {
      setServerError(error);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !isSubmitting && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto" showCloseButton={!isSubmitting}>
        <DialogHeader>
          <DialogTitle>{t('Enter receiving account for customer')}</DialogTitle>
          <DialogDescription>
            {t(
              'Ask the customer for the transfer note (DH and 7 digits) on their bank receipt to verify the payment is theirs.',
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="refund-transfer-note">{t('Transfer note from receipt')}</Label>
          <Input
            id="refund-transfer-note"
            value={transferNote}
            onChange={(event) => {
              setTransferNote(event.target.value);
              setNoteIssue('');
            }}
            maxLength={100}
            placeholder={t('e.g. DH7890123')}
            autoComplete="off"
            disabled={isSubmitting}
            aria-invalid={noteIssue !== '' || undefined}
          />
          {noteIssue && (
            <p role="alert" className="text-xs text-error">
              {noteIssue}
            </p>
          )}
        </div>
        <BankAccountForm
          idPrefix="staff-refund"
          refundAmount={refundAmount}
          submitLabel={t('Save account')}
          isSubmitting={isSubmitting}
          serverError={serverError}
          onSubmit={submit}
          onCancel={onClose}
        />
      </DialogContent>
    </Dialog>
  );
}
