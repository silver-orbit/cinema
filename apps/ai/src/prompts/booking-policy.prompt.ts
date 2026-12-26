import {
  BILL_HOLD_MINUTES,
  CANCELLATION_TIERS,
  PAYMENT_WINDOW_MINUTES,
  type CancellationTier,
} from '@repo/contracts';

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

Cancelling an order that is not paid yet
- Possible at any time, even just before the show or while paying: open its checkout page and press "Cancel order". The seats are freed at once and there is nothing to refund. An order left alone expires by itself.
- If the money has already arrived, the order counts as paid and the tickets are issued.

Cancelling a paid order
- Refund: ${refunds.join(', ')}. The order page shows the exact deadline and amount.
- Not possible less than ${lastHours} hours before the show, after a ticket was scanned or after snacks were collected. The whole order only, never single seats.
- Where: signed-in customers in Account > Bookings; guests look up their order by email.

Refunds, two cases
- A paid order that the customer cancels in time: ${percents}.
- Money that arrives but cannot be used, because the order had expired, was already cancelled or was paid twice: 100%.
- Both: cinema staff transfer it to the bank account or MoMo wallet the customer enters. No cash. How many days it takes is not known.`;
}
