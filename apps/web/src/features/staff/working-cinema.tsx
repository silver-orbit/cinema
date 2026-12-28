import { useTranslation } from 'react-i18next';
import { useWorkingCinema } from '@/features/staff/use-working-cinema';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

/** Cinema picker shown to admins; staff/managers never see a selector. */
export function WorkingCinemaSelect() {
  const { t } = useTranslation('staff');
  const { working, cinemas, cinemasQuery, select } = useWorkingCinema();
  if (working.mode !== 'select') return null;

  return (
    <div className="w-full max-w-xs">
      <Select
        value={working.cinemaId ?? ''}
        onValueChange={select}
        disabled={cinemasQuery.isLoading}
      >
        <SelectTrigger aria-label={t('Working cinema')}>
          <SelectValue placeholder={t('Choose a cinema')} />
        </SelectTrigger>
        <SelectContent>
          {cinemas.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function NoCinemaAssigned() {
  const { t } = useTranslation('staff');
  return (
    <div className="max-w-lg rounded-2xl border border-border bg-card p-6">
      <h1 className="text-lg font-semibold">{t('No cinema assigned')}</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {t(
          'Your account is not linked to a cinema. Ask an admin to assign one before using this page.',
        )}
      </p>
    </div>
  );
}
