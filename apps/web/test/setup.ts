import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import { i18n } from '@/i18n';

// The first test of a file also waits for its lazy pages to load, which is slow on a busy CI runner.
configure({ asyncUtilTimeout: 10_000 });

// Existing unit and component tests match English labels; reset to English before every test.
void i18n.changeLanguage('en');

beforeEach(() => {
  if (i18n.language !== 'en') {
    void i18n.changeLanguage('en');
  }
});

afterEach(cleanup);

// jsdom lacks APIs that Radix primitives rely on.
if (typeof window !== 'undefined') {
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
  window.HTMLElement.prototype.scrollTo ??= () => {};
  window.HTMLElement.prototype.hasPointerCapture ??= () => false;
  window.HTMLElement.prototype.setPointerCapture ??= () => {};
  window.HTMLElement.prototype.releasePointerCapture ??= () => {};
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
