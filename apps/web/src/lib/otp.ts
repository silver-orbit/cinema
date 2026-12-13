/** Keep only digits and cap at `length`. */
export function sanitizeOtp(raw: string, length = 6): string {
  return raw.replace(/\D/g, '').slice(0, length);
}
