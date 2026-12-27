import { beforeEach } from 'vitest';
import { i18n, loadNamespace } from '@/i18n';

// Existing unit and component tests match English labels; reset to English before every test.
void i18n.changeLanguage('en');
// Component tests render pages without the routes that load these.
await Promise.all([
  loadNamespace('account'),
  loadNamespace('admin'),
  loadNamespace('staff'),
  loadNamespace('booking'),
]);

beforeEach(() => {
  if (i18n.language !== 'en') {
    void i18n.changeLanguage('en');
  }
});
