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
import enAccount from './locales/en/account.json';
import enAdmin from './locales/en/admin.json';
import enBooking from './locales/en/booking.json';
import enCommon from './locales/en/common.json';
import enPublic from './locales/en/public.json';
import enStaff from './locales/en/staff.json';
import viCommon from './locales/vi/common.json';
import viPublic from './locales/vi/public.json';
import { syncZodLocale } from './zod-locale';

export const resources = {
  vi: {
    common: viCommon,
    public: viPublic,
  },
  en: {
    common: enCommon,
    public: enPublic,
    account: enAccount,
    admin: enAdmin,
    staff: enStaff,
    booking: enBooking,
  },
} as const;

// Fetched with the area that needs them, so the first download stays small.
const lazyNamespaces = {
  account: () => import('./locales/vi/account.json'),
  admin: () => import('./locales/vi/admin.json'),
  staff: () => import('./locales/vi/staff.json'),
  booking: () => import('./locales/vi/booking.json'),
} as const;
export type LazyNamespace = keyof typeof lazyNamespaces;

/** Adds the Vietnamese text of one area. If it cannot load, the area still opens in English. */
export async function loadNamespace(namespace: LazyNamespace): Promise<void> {
  if (i18n.hasResourceBundle('vi', namespace)) return;
  try {
    const { default: messages } = await lazyNamespaces[namespace]();
    i18n.addResourceBundle('vi', namespace, messages);
  } catch {
    // The English keys stay readable.
  }
}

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
