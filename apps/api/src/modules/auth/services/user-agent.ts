const UNKNOWN_DEVICE = 'Unknown device';

const BROWSER_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/Edg(?:e|A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera\//, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];

const OS_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Macintosh|Mac OS X/, 'macOS'],
  [/CrOS/, 'ChromeOS'],
  [/Linux/, 'Linux'],
];

/** Extracts a short human-readable device label from a User-Agent header. */
export function parseDeviceName(userAgent: string | null): string {
  if (!userAgent) return UNKNOWN_DEVICE;
  const trimmed = userAgent.trim();
  if (!trimmed) return UNKNOWN_DEVICE;

  const browser = BROWSER_RULES.find(([pattern]) => pattern.test(trimmed))?.[1];
  if (!browser) return UNKNOWN_DEVICE;

  const os = OS_RULES.find(([pattern]) => pattern.test(trimmed))?.[1];
  return os ? `${browser} on ${os}` : browser;
}
