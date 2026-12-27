import {
  DEFAULT_LANGUAGE,
  LANGUAGE_STORAGE_KEY,
  SUPPORTED_LANGUAGES,
  type AppLanguage,
  type AppNamespace,
} from './constants';

export {
  DEFAULT_LANGUAGE,
  DEFAULT_NAMESPACE,
  I18N_NAMESPACES,
  LANGUAGE_STORAGE_KEY,
  SUPPORTED_LANGUAGES,
  type AppLanguage,
  type AppNamespace,
} from './constants';

export function isSupportedLanguage(value: unknown): value is AppLanguage {
  return typeof value === 'string' && (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}

/** Reads the saved language from localStorage; falls back to Vietnamese when unset or blocked. */
export function readStoredLanguage(): AppLanguage {
  if (typeof window === 'undefined') return DEFAULT_LANGUAGE;
  try {
    const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return isSupportedLanguage(stored) ? stored : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

/** Persists the chosen language to localStorage; ignores storage failures in restricted contexts. */
export function writeStoredLanguage(language: AppLanguage): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    // Private browsing or blocked storage: language stays active in memory for this session.
  }
}

/**
 * Identity marker for English UI strings declared outside components (status labels, menu items,
 * table headers). Components still call `t(label)` at render time so switching languages updates
 * the UI immediately, while `npm run i18n:check` extracts and validates every marked key.
 */
export function tKey<T extends string>(key: T, _namespace?: AppNamespace): T {
  return key;
}
