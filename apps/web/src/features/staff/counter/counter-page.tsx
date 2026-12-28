import { useMutation } from '@tanstack/react-query';
import { SearchIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useWorkingCinema } from '@/features/staff/use-working-cinema';
import { NoCinemaAssigned } from '@/features/staff/working-cinema';
import { counterErrorMessage, findOrder } from './counter.api';
import { CounterOrderCard } from './counter-order-card';

export function CounterPage() {
  const { t } = useTranslation('staff');
  const { working, cinemaName } = useWorkingCinema();
  const [code, setCode] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  // A new search drops the previous result at once, and ignores its answer if that comes late.
  const lookup = useMutation({ mutationFn: findOrder });

  if (working.mode === 'missing') return <NoCinemaAssigned />;

  const lookUpAnother = () => {
    setCode('');
    lookup.reset();
    inputRef.current?.focus();
  };

  return (
    <div className="grid max-w-2xl gap-4 print:max-w-none">
      <div className="print:hidden">
        <h1 className="text-lg font-semibold">{t('Counter')}</h1>
        {cinemaName && <p className="text-sm text-muted-foreground">{cinemaName}</p>}
      </div>

      <form
        className="flex max-w-md items-end gap-2 print:hidden"
        onSubmit={(event) => {
          event.preventDefault();
          lookup.mutate(code);
        }}
      >
        <div className="grid flex-1 gap-1.5">
          <Label htmlFor="counter-code">{t('Booking code')}</Label>
          <Input
            id="counter-code"
            ref={inputRef}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder={t('e.g. K7M2P9XQ4T')}
            autoComplete="off"
          />
        </div>
        <Button type="submit" disabled={!code.trim()}>
          <SearchIcon className="size-4" aria-hidden="true" />
          {t('Search')}
        </Button>
      </form>

      <div aria-live="polite">
        {lookup.isPending && (
          <Skeleton className="h-40 w-full" aria-label={t('Looking up order')} />
        )}
        {lookup.isError && (
          <Alert variant="error">
            <AlertTitle>{t('Could not open this order')}</AlertTitle>
            <AlertDescription>{counterErrorMessage(lookup.error)}</AlertDescription>
          </Alert>
        )}
        {lookup.isSuccess && (
          <CounterOrderCard
            key={lookup.submittedAt}
            found={lookup.data}
            onLookUpAnother={lookUpAnother}
          />
        )}
      </div>
    </div>
  );
}
