import { useQueryClient } from '@tanstack/react-query';
import { Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { getErrorMessage } from '@/api/errors';
import {
  getGetPriceListQueryKey,
  getListPriceListsQueryKey,
  useDeletePriceList,
} from '@/api/generated/endpoints/pricing/pricing';
import type { PriceList } from '@/api/generated/model';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { invalidatePreviews } from '@/features/pricing/pricing.queries';

export function PriceListDeleteDialog({
  open,
  onOpenChange,
  priceList,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  priceList: PriceList;
  onDeleted?: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <Content priceList={priceList} onOpenChange={onOpenChange} onDeleted={onDeleted} />
      ) : null}
    </Dialog>
  );
}

function Content({
  priceList,
  onOpenChange,
  onDeleted,
}: {
  priceList: PriceList;
  onOpenChange: (open: boolean) => void;
  onDeleted?: () => void;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const mutation = useDeletePriceList({
    mutation: {
      onSuccess: () => {
        toast.success(t('Price list "{{name}}" deleted', { name: priceList.name }));
        void queryClient.invalidateQueries({ queryKey: getListPriceListsQueryKey() });
        void queryClient.invalidateQueries({
          queryKey: getGetPriceListQueryKey(priceList.id),
        });
        invalidatePreviews(queryClient);
        onOpenChange(false);
        onDeleted?.();
      },
    },
  });
  const pending = mutation.isPending;

  const submit = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null);
    try {
      await mutation.mutateAsync({ id: priceList.id });
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      inFlight.current = false;
    }
  };

  return (
    <DialogContent
      className="sm:max-w-md"
      showCloseButton={!pending}
      onEscapeKeyDown={(e) => pending && e.preventDefault()}
      onInteractOutside={(e) => pending && e.preventDefault()}
    >
      <DialogHeader>
        <DialogTitle>{t('Delete price list "{{name}}"?', { name: priceList.name })}</DialogTitle>
        <DialogDescription>
          {t('This cannot be undone. To keep history, deactivate the list instead.')}
        </DialogDescription>
      </DialogHeader>
      {error && (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="text-error">{error}</AlertDescription>
        </Alert>
      )}
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="ghost" disabled={pending}>
            {t('Keep list')}
          </Button>
        </DialogClose>
        <Button
          type="button"
          variant="destructive"
          disabled={pending}
          onClick={() => void submit()}
        >
          {pending && <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />}
          {t('Delete')}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
