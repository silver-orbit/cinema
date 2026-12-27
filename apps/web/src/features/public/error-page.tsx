import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Container, headerOffset } from '@/components/layout/container';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';

type ErrorPageProps = {
  code: string;
  title: string;
  description: string;
  children?: ReactNode;
};

export function ErrorPage({ code, title, description, children }: ErrorPageProps) {
  const { t } = useTranslation('common');

  return (
    <Container
      className={cn(
        headerOffset,
        'flex min-h-[60vh] flex-col items-center justify-center py-16 text-center',
      )}
    >
      <p className="text-6xl font-extrabold text-primary">{code}</p>
      <h1 className="mt-4 text-2xl font-bold">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{description}</p>
      <div className="mt-6">
        {children ?? (
          <Button asChild>
            <Link to="/">{t('Back to Home')}</Link>
          </Button>
        )}
      </div>
    </Container>
  );
}
