import { z } from 'zod';
import zodEn from 'zod/v4/locales/en.js';
import zodVi from 'zod/v4/locales/vi.js';
import type { AppLanguage } from './config';

/** Keeps Zod's built-in validation messages aligned with the active UI language. */
export function syncZodLocale(language: AppLanguage): void {
  z.config(language === 'vi' ? zodVi() : zodEn());
}
