import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import {
  DEFAULT_LANGUAGE,
  DEFAULT_NAMESPACE,
  I18N_NAMESPACES,
  isSupportedLanguage,
  readStoredLanguage,
  SUPPORTED_LANGUAGES,
  writeStoredLanguage,
  type AppLanguage,
} from './config';
import enAdmin from './locales/en/admin.json';
import enBooking from './locales/en/booking.json';
import enCommon from './locales/en/common.json';
import enPublic from './locales/en/public.json';
import enStaff from './locales/en/staff.json';
import viAdmin from './locales/vi/admin.json';
import viBooking from './locales/vi/booking.json';
import viCommon from './locales/vi/common.json';
import viPublic from './locales/vi/public.json';
import viStaff from './locales/vi/staff.json';
import { syncZodLocale } from './zod-locale';

export const resources = {
  vi: {
    common: viCommon,
    public: viPublic,
    admin: viAdmin,
    staff: viStaff,
    booking: viBooking,
  },
  en: {
    common: enCommon,
    public: enPublic,
    admin: enAdmin,
    staff: enStaff,
    booking: enBooking,
  },
} as const;

function resolveLanguage(value: string | undefined): AppLanguage {
  return isSupportedLanguage(value) ? value : DEFAULT_LANGUAGE;
}

function applyLanguageSideEffects(language: AppLanguage): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = language;
  }
  syncZodLocale(language);
}

const initialLanguage = readStoredLanguage();

if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
    resources,
    lng: initialLanguage,
    fallbackLng: 'en',
    supportedLngs: [...SUPPORTED_LANGUAGES],
    ns: [...I18N_NAMESPACES],
    defaultNS: DEFAULT_NAMESPACE,
    fallbackNS: DEFAULT_NAMESPACE,
    keySeparator: false,
    nsSeparator: false,
    interpolation: {
      escapeValue: false,
    },
    react: {
      useSuspense: false,
    },
    initAsync: false,
  });

  applyLanguageSideEffects(initialLanguage);

  i18n.on('languageChanged', (next) => {
    applyLanguageSideEffects(resolveLanguage(next));
  });
}

export function getAppLanguage(): AppLanguage {
  return resolveLanguage(i18n.resolvedLanguage ?? i18n.language);
}

export function setAppLanguage(language: AppLanguage): Promise<unknown> {
  writeStoredLanguage(language);
  return i18n.changeLanguage(language);
}

export { i18n };
