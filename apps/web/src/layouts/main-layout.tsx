import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';
import { ChatWidget } from '@/features/ai-chat/chat-widget';
import { SiteFooter } from '@/layouts/site-footer';
import { SiteHeader } from '@/layouts/site-header';

export function MainLayout() {
  const { t } = useTranslation();

  return (
    <div className="relative flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        {t('Skip to content')}
      </a>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        <Outlet />
      </main>
      <SiteFooter />
      <ChatWidget />
    </div>
  );
}
