import { existsSync, rmSync } from 'node:fs';
import { ApiError, AdminApi } from './api';
import { e2eEnv } from './env';
import { readRunState, statePath } from './run-state';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function cancelOrders(
  apiUrl: string,
  baseUrl: string,
  orders: ReturnType<typeof readRunState>['orders'],
) {
  for (const order of orders) {
    // Guests can only cancel `pending`; pending_payment/expired orders return 409 and lapse on their own.
    await fetch(`${apiUrl}/orders/${order.orderId}?version=${order.version}`, {
      method: 'DELETE',
      headers: {
        Origin: baseUrl,
        Cookie: `${order.cookieName}=${order.cookieValue}`,
      },
    }).catch(() => undefined);
  }
}

export default async function globalTeardown() {
  if (!existsSync(statePath())) return;
  const env = e2eEnv();
  const state = readRunState();
  let api = state.adminToken
    ? AdminApi.withToken(env.apiUrl, state.adminToken)
    : await AdminApi.login(env.apiUrl, env.adminEmail, env.adminPassword);
  try {
    await api.list('/cinemas?limit=1');
  } catch {
    api = await AdminApi.login(env.apiUrl, env.adminEmail, env.adminPassword);
  }

  await cancelOrders(env.apiUrl, env.baseUrl, state.orders);

  // A screening cannot be cancelled while a live order claims its seats; wait out
  // any pending_payment order's deadline (at most ~5 minutes), then retry.
  const deadline = Math.max(
    ...state.orders.map((o) => Date.parse(o.expiresAt) + 15_000),
    Date.now(),
  );
  for (;;) {
    try {
      if (state.showtimeStatus === 'published') {
        await api.post(`/showtimes/${state.showtimeId}/cancel`, {
          reason: `E2E ${state.runId} finished`,
        });
      } else {
        await api.delete(`/showtimes/${state.showtimeId}`);
      }
      break;
    } catch (error) {
      // HAS_BOOKINGS resolves on its own once orders lapse; a failed fetch is a
      // transient transport error — retry both until the deadline.
      const blocking = error instanceof ApiError && error.code === 'SHOWTIME.HAS_BOOKINGS';
      const transient = error instanceof TypeError;
      if ((!blocking && !transient) || Date.now() >= deadline) throw error;
      await sleep(10_000);
    }
  }

  // E2E_FRESH_FIXTURES runs retire their run-tagged fixtures via the same admin API.
  const fx = state.createdFixtures;
  if (fx) {
    if (fx.roomId)
      await api.patch(`/rooms/${fx.roomId}`, { status: 'inactive' }).catch(() => undefined);
    if (fx.cinemaId)
      await api.patch(`/cinemas/${fx.cinemaId}`, { status: 'inactive' }).catch(() => undefined);
    if (fx.movieId) await api.post(`/movies/${fx.movieId}/archive`, {}).catch(() => undefined);
    if (fx.concessionId)
      await api
        .patch(`/concessions/${fx.concessionId}`, { status: 'inactive' })
        .catch(() => undefined);
    if (fx.priceListId)
      await api.patch(`/price-lists/${fx.priceListId}`, { active: false }).catch(() => undefined);
  }

  rmSync(statePath());
  console.log(`[e2e teardown] run ${state.runId}: showtime ${state.showtimeId} cancelled`);
}
