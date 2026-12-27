import { useTranslation } from 'react-i18next';
import { ErrorPage } from '@/features/public/error-page';

export function Forbidden() {
  const { t } = useTranslation('common');

  return (
    <ErrorPage
      code="403"
      title={t('Access Denied')}
      description={t('You do not have permission to view this page.')}
    />
  );
}
