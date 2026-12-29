import {
  BILL_HOLD_MINUTES,
  CANCELLATION_TIERS,
  MAX_ORDER_PORTIONS,
  MAX_ORDER_SEATS,
  MAX_ORDER_TOTAL_VND,
  PAYMENT_WINDOW_MINUTES,
  type CancellationTier,
} from '@repo/contracts';
import { formatVietnamTime } from '@/tools/format-time';

/** The same as on the Support page of the web app. */
const SUPPORT_EMAIL = 'support@cinova.io.vn';
const SUPPORT_HOURS = '08:00 to 22:00';
const HOUR_MS = 60 * 60 * 1000;
/** Under this many hours before the show, a paid order can no longer be cancelled. */
const LAST_CANCEL_HOURS = Math.min(...CANCELLATION_TIERS.map(({ hours }) => hours));

/** The numbers come from the constants Core applies, so the assistant never quotes old ones. */
export function describeBookingPolicy(tiers: readonly CancellationTier[] = CANCELLATION_TIERS) {
  const lastHours = Math.min(...tiers.map(({ hours }) => hours));
  const refunds = tiers.map(
    ({ hours, percent }) => `${percent}% when cancelled at least ${hours} hours before the show`,
  );
  const percents = tiers.map(({ percent }) => `${percent}%`).join(' or ');

  return `Booking
- Steps: open a screening card, choose seats, add snacks if wanted, enter a name and email, review the bill, pay online by bank transfer or QR. The QR ticket arrives by email and opens the screening room directly.
- No account is needed. Seats are held ${BILL_HOLD_MINUTES} minutes to review the bill, then ${PAYMENT_WINDOW_MINUTES} minutes to pay, then released.
- One order is for one screening: up to ${MAX_ORDER_SEATS} seats and ${MAX_ORDER_PORTIONS} snack portions. Snacks are chosen after the seats; their prices show there, not here.
- One order totals at most ${MAX_ORDER_TOTAL_VND.toLocaleString('en-US')} VND. Online booking closes about 5 minutes after the show starts.
- The chosen seats may not leave one single seat empty between taken seats or at the end of a row. When the site refuses a choice for this, move it by one seat.
- Snacks are collected at the cinema counter, from 24 hours before the show until it ends.
- After paying, seats, screening and day cannot be changed. Cancel in time and book again.
- No email? Signed-in customers find the tickets in Tài khoản > Đơn hàng (Account > Bookings); guests look up their order by email and booking code.

Cancelling an order that is not paid yet
- Possible at any time, even just before the show or while paying: open its checkout page and press "Hủy đơn (Cancel order)". The seats are freed at once and there is nothing to refund. An order left alone expires by itself.
- If the money has already arrived, the order counts as paid and the tickets are issued.

Cancelling a paid order
- Refund: ${refunds.join(', ')}. The order page shows the exact deadline and amount.
- Not possible less than ${lastHours} hours before the show, after a ticket was scanned or after snacks were collected. The whole order only, never single seats.
- Where, always naming both: signed-in customers in Tài khoản > Đơn hàng (Account > Bookings); guests look up their order by email.

Refunds, two cases; name both when asked how refunds work
- A paid order that the customer cancels in time: ${percents}.
- Money that arrives but cannot be used, because the order had expired, was already cancelled or was paid twice: 100%.
- Both: cinema staff transfer it to the bank account or MoMo wallet the customer enters. No cash. How many days it takes is not known. If the account turns out to be wrong, an email asks for it again.

Not known here: discounts, student or child prices, opening hours of the cinemas, parking, directors, reviews, and what happens when the cinema itself cancels a screening.
Privacy, with more on the page Chính sách bảo mật (Privacy policy) at the bottom of the site
- CVA keeps the name and email, the bookings, and a bank account or MoMo number only for a refund. Payment happens on the page of a payment partner, so no card number or banking password is stored.
- Chats with you are saved to the customer's account. They can be read again, renamed or deleted for good in the chat history. An AI service processes the messages, so customers should not send passwords, codes or bank details here.
- You cannot see the customer's bookings or account.

Complaints or talking to a person: this chat has no such channel. Customers can write to ${SUPPORT_EMAIL}, answered ${SUPPORT_HOURS} every day, or ask staff at the ticket counter of the cinema. The page Hỗ trợ (Support) at the bottom of the site has common questions. All booking rules are on the page Điều khoản sử dụng (Terms of use) there.`;
}

/** Models subtract hours badly, so the line between yes and no is worked out here. */
export function describeCancellationNow(now: Date): string {
  const lines = CANCELLATION_TIERS.map(({ hours, percent }) => {
    const earliest = formatVietnamTime(new Date(now.getTime() + hours * HOUR_MS).toISOString());
    return `a paid order can be cancelled now for ${percent}% when its show starts at ${earliest} or later`;
  });
  const last = LAST_CANCEL_HOURS;
  const hoursLeft = (offsets: number[]) => offsets.map((offset) => last + offset).join(', ');
  return `Going by this clock, ${lines.join('; ')}. For an earlier show it is too late.
When the customer names the hours left before the show: ${hoursLeft([-1, -4, -12, -19])} and anything else under ${last} is too late, so the answer to "can I cancel or get money back" starts with no; ${hoursLeft([0, 1, 6, 24])} and anything above is in time, so it starts with yes.`;
}
