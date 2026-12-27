import { beforeEach } from 'vitest';
import { i18n } from '@/i18n';

// Existing unit and component tests match English labels; reset to English before every test.
void i18n.changeLanguage('en');

beforeEach(() => {
  if (i18n.language !== 'en') {
    void i18n.changeLanguage('en');
  }
});
