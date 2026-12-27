import { useTranslation } from 'react-i18next';
import { ErrorPage } from '@/features/public/error-page';

export function NotFound() {
  const { t } = useTranslation('common');

  return (
    <ErrorPage
      code="404"
      title={t('Page Not Found')}
      description={t('The page you are looking for does not exist or has been moved.')}
    />
  );
}
