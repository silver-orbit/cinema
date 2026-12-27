import { LANGUAGE_STORAGE_KEY } from '../../src/i18n/constants';

/** Seeds Playwright browser contexts in English so E2E selectors match the English labels. */
export function e2eLocaleStorageState(baseUrl: string) {
  const origin = new URL(baseUrl).origin;
  return {
    cookies: [],
    origins: [
      {
        origin,
        localStorage: [{ name: LANGUAGE_STORAGE_KEY, value: 'en' }],
      },
    ],
  };
}
