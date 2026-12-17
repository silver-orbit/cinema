const TIME_ZONE = 'Asia/Ho_Chi_Minh';

const currency = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });
const date = new Intl.DateTimeFormat('vi-VN', {
  timeZone: TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const time = new Intl.DateTimeFormat('vi-VN', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const timeWithSeconds = new Intl.DateTimeFormat('vi-VN', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/** 95000 → "95.000 ₫" */
export const formatCurrency = (amount: number) => currency.format(amount);

/** ISO string or Date → "20/12/2026" in Vietnam time. */
export const formatDate = (value: string | Date) => date.format(new Date(value));

/** ISO string or Date → "19:30" in Vietnam time. */
export const formatTime = (value: string | Date) => time.format(new Date(value));

/** ISO string or Date → "20/12/2026 19:30:45" in Vietnam time. */
export const formatDateTime = (value: string | Date) => {
  const parsed = new Date(value);
  return `${date.format(parsed)} ${timeWithSeconds.format(parsed)}`;
};

/** (145, 2026) → "145 min · 2026" */
export const formatMovieMeta = (durationMinutes: number, releaseYear: number) =>
  `${durationMinutes} min · ${releaseYear}`;
