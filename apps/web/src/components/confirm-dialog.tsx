import { Loader2Icon } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';

type ConfirmDialogProps = {
  title: ReactNode;
  description?: ReactNode;
  /** Extra content between the description and the buttons. */
  children?: ReactNode;
  confirmLabel?: string;
  pendingLabel?: string;
  cancelLabel?: string;
  /** `destructive` paints the confirm button red, for actions that cannot be undone. */
  variant?: 'default' | 'destructive';
  /**
   * Runs when the user confirms. If it returns a promise, both buttons stay disabled until it
   * settles; the dialog closes when it resolves and stays open when it rejects, so the caller
   * can show the error (for example with a toast).
   */
  onConfirm: () => unknown;
  /** Element that opens the dialog, usually a `Button`. Focus returns to it on close. */
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

export function ConfirmDialog({
  title,
  description,
  children,
  confirmLabel,
  pendingLabel,
  cancelLabel,
  variant = 'default',
  onConfirm,
  trigger,
  open: openProp,
  onOpenChange,
}: ConfirmDialogProps) {
  const { t } = useTranslation();
  const resolvedConfirmLabel = confirmLabel ?? t('Confirm');
  const resolvedCancelLabel = cancelLabel ?? t('Cancel');
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const returnFocusTo = useRef<HTMLElement | null>(null);
  const open = openProp ?? uncontrolledOpen;

  const setOpen = (next: boolean) => {
    if (openProp === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  const handleOpenChange = (next: boolean) => {
    // Esc, the close button and the overlay are ignored while the action is running.
    if (!next && pending) return;
    setOpen(next);
  };

  const handleConfirm = async () => {
    let result: unknown;
    try {
      result = onConfirm();
    } catch {
      // The caller reports the error; keep the dialog open so the user can retry.
      return;
    }

    if (!(result instanceof Promise)) {
      setOpen(false);
      return;
    }

    setPending(true);
    try {
      await result;
      setOpen(false);
    } catch {
      // The caller reports the error; keep the dialog open so the user can retry.
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent
        showCloseButton={!pending}
        onOpenAutoFocus={() => {
          if (trigger) return;
          // For controlled dialogs without a trigger, capture the element that had focus.
          returnFocusTo.current =
            document.activeElement instanceof HTMLElement &&
            document.activeElement !== document.body
              ? document.activeElement
              : null;
        }}
        onCloseAutoFocus={(event) => {
          if (trigger || !returnFocusTo.current) return;
          event.preventDefault();
          returnFocusTo.current.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? (
            <DialogDescription>{description}</DialogDescription>
          ) : (
            <DialogDescription className="sr-only">{title}</DialogDescription>
          )}
        </DialogHeader>
        {children}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" disabled={pending}>
              {resolvedCancelLabel}
            </Button>
          </DialogClose>
          <Button
            variant={variant === 'destructive' ? 'destructive' : 'default'}
            disabled={pending}
            aria-busy={pending || undefined}
            onClick={handleConfirm}
          >
            {pending && <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />}
            {pending && pendingLabel ? pendingLabel : resolvedConfirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
