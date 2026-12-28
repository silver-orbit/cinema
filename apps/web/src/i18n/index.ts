export {
  DEFAULT_LANGUAGE,
  DEFAULT_NAMESPACE,
  I18N_NAMESPACES,
  isSupportedLanguage,
  LANGUAGE_STORAGE_KEY,
  readStoredLanguage,
  SUPPORTED_LANGUAGES,
  tKey,
  writeStoredLanguage,
  type AppLanguage,
  type AppNamespace,
} from './config';
export {
  getAppLanguage,
  i18n,
  loadNamespace,
  resources,
  setAppLanguage,
  type LazyNamespace,
} from './i18n';
export { syncZodLocale } from './zod-locale';
