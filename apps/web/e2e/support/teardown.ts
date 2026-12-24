import { existsSync, rmSync } from 'node:fs';
import { ApiError, AdminApi } from './api';
import { expireTrackedHolds } from './db';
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
    await api.list('/admin/cinemas?limit=1');
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    api = await AdminApi.login(env.apiUrl, env.adminEmail, env.adminPassword);
  }

  await cancelOrders(env.apiUrl, env.baseUrl, state.orders);

  // A screening cannot be cancelled while a live order claims its seats; wait out
  // any pending_payment order's deadline (up to six minutes from confirmation), then retry.
  const deadline = Math.max(
    // Confirm moves expiresAt past the tracked value; leave slack for that plus the expire job.
    ...state.orders.map((o) => Date.parse(o.expiresAt) + 150_000),
    Date.now() + 20_000,
  );
  const showtimes: { id: string; status: string }[] = [
    { id: state.showtimeId, status: state.showtimeStatus },
  ];
  if (state.capShowtimeId) {
    showtimes.push({ id: state.capShowtimeId, status: state.capShowtimeStatus ?? 'published' });
  }
  await expireTrackedHolds(
    state.orders.map((o) => o.orderId),
    showtimes.map((s) => s.id),
  );
  let firstError: unknown = null;
  for (const showtime of showtimes) {
    // Always attempt every showtime; a leftover one blocks the next run's seed.
    try {
      for (;;) {
        try {
          if (showtime.status === 'published') {
            await api.post(`/admin/showtimes/${showtime.id}/cancel`, {
              reason: `E2E ${state.runId} finished`,
            });
          } else {
            await api.delete(`/admin/showtimes/${showtime.id}`);
          }
          break;
        } catch (error) {
          // A showtime we believe is published but is already cancelled is done.
          if (error instanceof ApiError && error.code === 'SHOWTIME.INVALID_STATUS') break;
          // HAS_BOOKINGS resolves on its own once orders lapse; a failed fetch is a
          // transient transport error — retry both until the deadline.
          const blocking = error instanceof ApiError && error.code === 'SHOWTIME.HAS_BOOKINGS';
          const transient = error instanceof TypeError;
          if ((!blocking && !transient) || Date.now() >= deadline) throw error;
          await sleep(10_000);
        }
      }
    } catch (error) {
      firstError ??= error;
    }
  }
  if (firstError) throw firstError;

  // E2E_FRESH_FIXTURES runs retire their run-tagged fixtures via the same admin API.
  const fx = state.createdFixtures;
  if (fx) {
    const recordFailure = (error: unknown) => {
      firstError ??= error;
    };
    if (fx.roomId)
      await api.patch(`/admin/rooms/${fx.roomId}`, { status: 'inactive' }).catch(recordFailure);
    if (fx.cinemaId)
      await api.patch(`/admin/cinemas/${fx.cinemaId}`, { status: 'inactive' }).catch(recordFailure);
    if (fx.movieId) await api.post(`/admin/movies/${fx.movieId}/archive`, {}).catch(recordFailure);
    if (fx.concessionId)
      await api
        .patch(`/admin/concessions/${fx.concessionId}`, { status: 'inactive' })
        .catch(recordFailure);
    for (const id of fx.priceListIds ?? [])
      await api.patch(`/admin/price-lists/${id}`, { active: false }).catch(recordFailure);
  }

  if (firstError) throw firstError;
  rmSync(statePath());
  console.log(`[e2e teardown] run ${state.runId}: showtime ${state.showtimeId} cancelled`);
}
