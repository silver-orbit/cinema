import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditLog } from '@/api/generated/model';
import { AuditLogsPage } from '@/features/audit-logs/audit-logs-page';

const ACTOR_A = '11111111-1111-4111-8111-111111111111';
const ACTOR_B = '33333333-3333-4333-8333-333333333333';
const TARGET_USER = '22222222-2222-4222-8222-222222222222';
const CINEMA_ID = '44444444-4444-4444-8444-444444444444';

const sampleLogs: AuditLog[] = [
  {
    id: 'aaaa1111-1111-4111-8111-111111111111',
    actor: { id: ACTOR_A, email: 'admin@cinema.vn', fullName: 'Minh Admin' },
    action: 'seat_type.update',
    targetType: 'seat_type',
    targetId: null,
    targetKey: 'VIP',
    cinemaId: null,
    changes: {
      name: ['VIP Seat', 'VIP Luxe'],
      description: [null, '<script>alert("xss")</script>'],
    },
    reason: '<b>Updated</b> <img src=x onerror=alert(1)>',
    ipAddress: '203.0.113.10',
    requestId: 'req-vip-001',
    // 18:05:09 UTC on Dec 19 = 01:05:09 on Dec 20 in Vietnam time (UTC+7).
    createdAt: '2026-12-19T18:05:09.000Z',
  },
  {
    id: 'bbbb2222-2222-4222-8222-222222222222',
    actor: { id: ACTOR_B, email: 'ops@cinema.vn', fullName: 'Lan Ops' },
    action: 'cinema_combo.update',
    targetType: 'cinema_combo',
    targetId: null,
    targetKey: 'landmark-81:combo-large',
    cinemaId: CINEMA_ID,
    changes: {
      price: [85000, 95000],
      note: ['<svg onload=alert(1)>', null],
    },
    reason: null,
    ipAddress: '203.0.113.20',
    requestId: 'req-combo-002',
    createdAt: '2026-12-19T10:30:00.000Z',
  },
  {
    id: 'cccc3333-3333-4333-8333-333333333333',
    actor: { id: ACTOR_A, email: 'admin@cinema.vn', fullName: 'Minh Admin' },
    action: 'user.role_change',
    targetType: 'user',
    targetId: TARGET_USER,
    targetKey: null,
    cinemaId: CINEMA_ID,
    changes: null,
    reason: 'Promoted to manager',
    ipAddress: null,
    requestId: null,
    createdAt: '2026-12-18T09:15:00.000Z',
  },
];

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function pageResponse(data: AuditLog[] = sampleLogs, page = 1, total = data.length) {
  const totalPages = Math.max(1, Math.ceil(total / 20));
  return jsonResponse({
    success: true,
    data,
    meta: {
      total,
      page,
      limit: 20,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
    message: 'OK',
    timestamp: '2026-12-20T00:00:00.000Z',
  });
}

function mockApi(
  handler?: (url: string, init?: RequestInit) => Response | Promise<Response> | undefined,
) {
  const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
    const custom = handler?.(input, init);
    if (custom) return Promise.resolve(custom);
    return Promise.resolve(pageResponse());
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderAt(path = '/admin/audit-logs') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: '*', element: <AuditLogsPage /> }], {
    initialEntries: [path],
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AuditLogsPage', () => {
  it('renders audit logs in Vietnam time, displays targetKey for seat_type and cinema_combo, and stays read-only', async () => {
    mockApi();
    renderAt('/admin/audit-logs');

    // Vietnam time (UTC+7): 2026-12-19T18:05:09Z -> 20/12/2026 01:05:09
    expect(await screen.findByText('20/12/2026 01:05:09')).toBeInTheDocument();
    expect(screen.getByText('VIP')).toBeInTheDocument();
    expect(screen.getByText('landmark-81:combo-large')).toBeInTheDocument();
    expect(screen.getByText(TARGET_USER)).toBeInTheDocument();

    // Read-only: no create, edit or delete buttons exist on the page.
    expect(
      screen.queryByRole('button', { name: /create|new|edit|delete/i }),
    ).not.toBeInTheDocument();
  });

  it('blocks inverted date ranges in the filter form without issuing an API call', async () => {
    const fetchMock = mockApi();
    const { router } = renderAt('/admin/audit-logs');

    await screen.findByText('VIP');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const fromInput = screen.getByLabelText('From date (UTC+7)');
    const toInput = screen.getByLabelText('To date (UTC+7)');
    fireEvent.change(fromInput, { target: { value: '2026-12-20' } });
    fireEvent.change(toInput, { target: { value: '2026-12-10' } });

    expect(screen.getByRole('alert')).toHaveTextContent('Start date cannot be after end date.');
    expect(fromInput).toHaveAttribute('aria-invalid', 'true');
    expect(toInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Apply filters' })).toBeDisabled();

    // Forced form submit (e.g. pressing Enter) is also blocked.
    fireEvent.submit(screen.getByRole('form', { name: 'Filter audit logs' }));
    expect(router.state.location.search).toBe('');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('blocks API calls when the URL itself contains an inverted date range', async () => {
    const fetchMock = mockApi();
    renderAt('/admin/audit-logs?from=2026-12-20&to=2026-12-10');

    expect(await screen.findByText(/The date range in the URL is invalid/i)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects non-UUID targetId and never sends it to the API', async () => {
    const fetchMock = mockApi();
    renderAt('/admin/audit-logs');

    await screen.findByText('VIP');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const targetInput = screen.getByLabelText('Target ID (UUID)');
    fireEvent.change(targetInput, { target: { value: 'VIP' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));

    expect(screen.getByRole('alert')).toHaveTextContent(/Target ID must be a valid UUID/);
    expect(targetInput).toHaveAttribute('aria-invalid', 'true');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('preserves active filters when moving to the next page', async () => {
    const fetchMock = mockApi((url) => {
      const parsed = new URL(url, 'http://localhost');
      const page = Number(parsed.searchParams.get('page') ?? '1');
      return pageResponse(sampleLogs, page, 45);
    });

    const { router } = renderAt('/admin/audit-logs?targetType=user&action=user.role_change');
    await screen.findByText('VIP');

    fireEvent.change(screen.getByLabelText('Actor ID (UUID)'), { target: { value: ACTOR_A } });
    fireEvent.change(screen.getByLabelText('Target ID (UUID)'), { target: { value: TARGET_USER } });
    fireEvent.change(screen.getByLabelText('From date (UTC+7)'), {
      target: { value: '2026-12-01' },
    });
    fireEvent.change(screen.getByLabelText('To date (UTC+7)'), { target: { value: '2026-12-20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));

    await waitFor(() => {
      const lastUrl = String(fetchMock.mock.calls.at(-1)?.[0] ?? '');
      expect(lastUrl).toContain(`actorId=${ACTOR_A}`);
      expect(lastUrl).toContain('targetType=user');
      expect(lastUrl).toContain('action=user.role_change');
      expect(lastUrl).toContain(`targetId=${TARGET_USER}`);
      expect(lastUrl).toContain('from=2026-12-01T00%3A00%3A00.000%2B07%3A00');
      expect(lastUrl).toContain('to=2026-12-20T23%3A59%3A59.999%2B07%3A00');
      expect(lastUrl).toContain('page=1');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));

    await waitFor(() => {
      const lastUrl = String(fetchMock.mock.calls.at(-1)?.[0] ?? '');
      expect(lastUrl).toContain('page=2');
      expect(lastUrl).toContain(`actorId=${ACTOR_A}`);
      expect(lastUrl).toContain('targetType=user');
      expect(lastUrl).toContain('action=user.role_change');
      expect(lastUrl).toContain(`targetId=${TARGET_USER}`);
      expect(lastUrl).toContain('from=2026-12-01T00%3A00%3A00.000%2B07%3A00');
      expect(lastUrl).toContain('to=2026-12-20T23%3A59%3A59.999%2B07%3A00');
    });

    expect(router.state.location.search).toContain('page=2');
    expect(router.state.location.search).toContain(`actorId=${ACTOR_A}`);
    expect(router.state.location.search).toContain('targetType=user');
  });

  it('opens the detail drawer from row data without extra requests and safely renders null and HTML-like content', async () => {
    const fetchMock = mockApi();
    renderAt('/admin/audit-logs');

    await screen.findByText('VIP');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(
      screen.getByRole('button', {
        name: 'View details for seat_type.update at 20/12/2026 01:05:09',
      }),
    );

    const drawer = await screen.findByRole('dialog');
    // Uses row data already returned by list endpoint — no second network request.
    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(within(drawer).getByText('req-vip-001')).toBeInTheDocument();
    expect(within(drawer).getByText('Target key')).toBeInTheDocument();
    expect(within(drawer).getByText('VIP')).toBeInTheDocument();
    expect(within(drawer).getByText('VIP Seat')).toBeInTheDocument();
    expect(within(drawer).getByText('VIP Luxe')).toBeInTheDocument();

    // Null value is visibly shown as plain text "null".
    expect(within(drawer).getByText('null')).toBeInTheDocument();

    // HTML-like strings render literally as text without creating DOM elements.
    expect(within(drawer).getByText('<script>alert("xss")</script>')).toBeInTheDocument();
    expect(
      within(drawer).getByText('<b>Updated</b> <img src=x onerror=alert(1)>'),
    ).toBeInTheDocument();
    expect(drawer.querySelector('script')).toBeNull();
    expect(drawer.querySelector('img')).toBeNull();
    expect(drawer.querySelector('b')).toBeNull();

    // Read-only drawer: no edit/delete controls.
    expect(
      within(drawer).queryByRole('button', { name: /edit|delete|save/i }),
    ).not.toBeInTheDocument();

    // Quick-filter by actor works and closes the drawer.
    fireEvent.click(within(drawer).getByRole('button', { name: 'Filter actor' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => {
      const lastUrl = String(fetchMock.mock.calls.at(-1)?.[0] ?? '');
      expect(lastUrl).toContain(`actorId=${ACTOR_A}`);
    });
  });

  it('shows cinemaId and handles null changes in the detail drawer', async () => {
    mockApi();
    renderAt('/admin/audit-logs');

    await screen.findByText('VIP');
    fireEvent.click(
      screen.getByRole('button', {
        name: 'View details for user.role_change at 18/12/2026 16:15:00',
      }),
    );

    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('Target ID')).toBeInTheDocument();
    expect(within(drawer).getByText(TARGET_USER)).toBeInTheDocument();
    expect(within(drawer).getByText(CINEMA_ID)).toBeInTheDocument();
    expect(within(drawer).getByText('Promoted to manager')).toBeInTheDocument();
    expect(
      within(drawer).getByText('No field changes recorded for this action.'),
    ).toBeInTheDocument();
  });

  it('displays targetKey in the detail drawer for cinema_concession.update and shows key hint in filter form', async () => {
    const cinemaConcessionLog: AuditLog = {
      id: 'dddd4444-4444-4444-8444-444444444444',
      actor: { id: ACTOR_B, email: 'ops@cinema.vn', fullName: 'Lan Ops' },
      action: 'cinema_concession.update',
      targetType: 'cinema_concession',
      targetId: null,
      targetKey: 'landmark-81:popcorn-large',
      cinemaId: CINEMA_ID,
      changes: {
        price: [65000, 75000],
      },
      reason: 'Adjusted concession price',
      ipAddress: '203.0.113.30',
      requestId: 'req-concession-003',
      createdAt: '2026-12-19T12:00:00.000Z',
    };

    mockApi(() => pageResponse([cinemaConcessionLog]));
    renderAt('/admin/audit-logs');

    expect(await screen.findByText('landmark-81:popcorn-large')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', {
        name: 'View details for cinema_concession.update at 19/12/2026 19:00:00',
      }),
    );

    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('Cinema concession')).toBeInTheDocument();
    expect(within(drawer).getByText('(cinema_concession)')).toBeInTheDocument();
    expect(within(drawer).getByText('Target key')).toBeInTheDocument();
    expect(within(drawer).getByText('landmark-81:popcorn-large')).toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: 'Filter target' })).not.toBeInTheDocument();

    fireEvent.click(within(drawer).getByRole('button', { name: 'Close details' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Selecting Cinema concession in Resource type shows the target-key hint via KEY_TARGET_TYPES.
    fireEvent.keyDown(screen.getByLabelText('Resource type'), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'Cinema concession' }));
    expect(screen.getByText(/cinema concessions use target keys/i)).toBeInTheDocument();
  });

  it('lists only concession.* actions when filtering Resource type by Concession', async () => {
    mockApi();
    renderAt('/admin/audit-logs');
    await screen.findByText('VIP');

    fireEvent.keyDown(screen.getByLabelText('Resource type'), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'Concession' }));

    // Open Action select and inspect options.
    fireEvent.keyDown(screen.getByLabelText('Action'), { key: 'ArrowDown' });
    const options = (await screen.findAllByRole('option')).map((el) => el.textContent?.trim());

    expect(options).toEqual([
      'All actions',
      'concession.create',
      'concession.update',
      'concession.delete',
      'concession.status_change',
    ]);
    expect(options.some((opt) => opt?.startsWith('cinema_concession.'))).toBe(false);
  });

  it('shows mapped error message and retries when the API fails', async () => {
    let attempt = 0;
    mockApi(() => {
      attempt += 1;
      if (attempt === 1) {
        return jsonResponse(
          {
            success: false,
            code: 'SERVICE_UNAVAILABLE',
            message: 'raw database error detail',
          },
          503,
        );
      }
      return pageResponse();
    });

    renderAt('/admin/audit-logs');

    expect(
      await screen.findByText('The service is temporarily unavailable. Please try again later.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('raw database error detail')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('VIP')).toBeInTheDocument();
  });

  it('shows empty state when no logs exist', async () => {
    mockApi(() => pageResponse([], 1, 0));
    renderAt('/admin/audit-logs');

    expect(await screen.findByText('No audit logs recorded yet.')).toBeInTheDocument();
  });
});
