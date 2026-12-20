const dateInVietnam = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
export function todayInVietnam(now = new Date()): string {
  return dateInVietnam.format(now);
}
