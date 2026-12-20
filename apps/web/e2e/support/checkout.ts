import { expect, type Page } from '@playwright/test';
import { orderPaymentSchema } from '@repo/contracts';

/** Capture the API body before a checkout navigation can discard it. */
export async function confirmViaUi(
  page: Page,
  orderId: string,
  options: { retry?: boolean; doubleClick?: boolean } = {},
) {
  const path = '/api/v1/orders/' + orderId + '/payment';
  const mockCheckout = '**/api/v1/mock/payments/*';
  const button = page.getByRole('button', {
    name: options.retry ? 'Continue to PayOS' : 'Confirm & pay with PayOS',
  });
  const result = page
    .waitForResponse((r) => new URL(r.url()).pathname === path && r.request().method() === 'POST')
    .then(async (response) => {
      expect(response.status()).toBe(200);
      const body = (await response.json()) as { data: unknown };
      return orderPaymentSchema.parse(body.data);
    });
  await page.route(mockCheckout, (route) => route.abort());
  try {
    const [payment, request] = await Promise.all([
      result,
      page.waitForRequest(mockCheckout),
      options.doubleClick ? button.dblclick() : button.click(),
    ]);
    expect(request.isNavigationRequest()).toBe(true);
    expect(request.url()).toBe(payment.checkoutUrl);
    expect(new URL(payment.checkoutUrl).pathname).toBe(
      '/api/v1/mock/payments/' + payment.paymentId,
    );
    return payment;
  } finally {
    await page.unroute(mockCheckout);
  }
}
