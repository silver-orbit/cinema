export const SUPPORTED_LANGUAGES = ['vi', 'en'] as const;
export type AppLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export const DEFAULT_LANGUAGE: AppLanguage = 'vi';
export const LANGUAGE_STORAGE_KEY = 'cva-locale';

export const I18N_NAMESPACES = [
  'common',
  'public',
  'account',
  'admin',
  'staff',
  'booking',
] as const;
export type AppNamespace = (typeof I18N_NAMESPACES)[number];
export const DEFAULT_NAMESPACE: AppNamespace = 'common';
