import { useTranslation } from 'react-i18next';

/** Shown while the first lazy page of a visit is loading. */
export function PageLoading() {
  const { t } = useTranslation();

  return (
    <p role="status" className="p-6 text-sm text-subtle-foreground">
      {t('Loading…')}
    </p>
  );
}
