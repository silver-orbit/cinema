import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me, UserAdmin } from '@/api/generated/model';
import { UserDetailPage } from '@/features/users/user-detail-page';
import { userQueryKeys } from '@/features/users/users.queries';

const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const CINEMA_ID = '44444444-4444-4444-8444-444444444444';
const CINEMA_2_ID = '66666666-6666-4666-8666-666666666666';
const CLOSED_CINEMA_ID = '55555555-5555-4555-8555-555555555555';

const adminSessionUser: Me = {
  id: ADMIN_ID,
  email: 'admin@cinema.local',
  fullName: 'System Admin',
  phone: null,
  dateOfBirth: null,
  role: 'admin',
  cinemaId: null,
  emailVerified: true,
  createdAt: '2026-12-01T00:00:00.000Z',
};

const { mockSession, mockUpdateSessionUser } = vi.hoisted(() => ({
  mockSession: {
    status: 'authenticated' as 'loading' | 'authenticated' | 'unauthenticated',
    user: null as Me | null,
  },
  mockUpdateSessionUser: vi.fn(),
}));

vi.mock('@/features/auth/session', () => ({
  useSession: () => mockSession,
  updateSessionUser: mockUpdateSessionUser,
}));

const staffUser: UserAdmin = {
  id: USER_ID,
  email: 'linh.manager@ctscinema.vn',
  fullName: 'Linh Nguyen',
  phone: '0901234567',
  dateOfBirth: '1995-08-20',
  role: 'manager',
  cinemaId: CINEMA_ID,
  status: 'active',
  emailVerified: true,
  hasPassword: true,
  providers: ['password', 'google'],
  createdAt: '2026-12-10T08:30:00.000Z',
  updatedAt: '2026-12-16T11:45:00.000Z',
};

const customerUser: UserAdmin = {
  ...staffUser,
  email: 'customer@ctscinema.vn',
  fullName: 'Minh Customer',
  role: 'customer',
  cinemaId: null,
};

const openCinema = {
  id: CINEMA_ID,
  name: 'CTS Landmark 81',
  slug: 'cts-landmark-81',
  streetAddress: '720A Dien Bien Phu',
  ward: 'Ward 22',
  province: 'Ho Chi Minh City',
  phone: null,
  status: 'active',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const openCinema2 = {
  ...openCinema,
  id: CINEMA_2_ID,
  name: 'CTS Riverside Ha Noi',
  slug: 'cts-riverside-ha-noi',
  province: 'Ha Noi',
};

const closedCinema = {
  ...openCinema,
  id: CLOSED_CINEMA_ID,
  name: 'CTS Closed Branch',
  slug: 'cts-closed-branch',
  status: 'closed',
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function renderAt(path: string, seedQueryClient?: (qc: QueryClient) => void) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  seedQueryClient?.(queryClient);
  const router = createMemoryRouter(
    [
      { path: '/admin/users/:id', element: <UserDetailPage /> },
      { path: '/admin/users', element: <h1>Users list</h1> },
    ],
    { initialEntries: [path] },
  );
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...utils, queryClient, router };
}

function selectOption(trigger: HTMLElement, optionPattern: RegExp) {
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  const option = screen.getByRole('option', { name: optionPattern });
  fireEvent.click(option);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockSession.status = 'authenticated';
  mockSession.user = adminSessionUser;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('UserDetailPage', () => {
  it('loads directly on refresh, shows profile/role/status/cinema, omits auth info/tokens, and hides write actions without permissions', async () => {
    mockSession.user = { ...adminSessionUser, role: 'staff', cinemaId: CINEMA_ID };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes(`/api/v1/admin/cinemas/${CINEMA_ID}`)) {
          return Promise.resolve(jsonResponse({ success: true, data: openCinema }));
        }
        return Promise.resolve(jsonResponse({ success: true, data: staffUser }));
      }),
    );

    renderAt(`/admin/users/${USER_ID}`);

    expect(await screen.findByRole('heading', { name: 'Linh Nguyen' })).toBeInTheDocument();
    expect(screen.getByText('0901234567')).toBeInTheDocument();
    expect(screen.getByText('20/08/1995')).toBeInTheDocument();
    expect(screen.getAllByText('Manager').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Active').length).toBeGreaterThanOrEqual(1);
    expect(await screen.findByText(/CTS Landmark 81/)).toBeInTheDocument();
    expect(screen.getByText(CINEMA_ID)).toBeInTheDocument();
    expect(screen.getByText('10/12/2026 15:30 (UTC+7)')).toBeInTheDocument();

    // Must not expose authentication providers, password flags, or tokens.
    expect(
      screen.queryByText(/hasPassword|password|google|provider|token/i),
    ).not.toBeInTheDocument();

    // Non-admin without users:update / users:update-role / users:ban sees no write buttons.
    expect(
      screen.queryByRole('button', { name: /edit|save|delete|ban|unban|reset|assign|change/i }),
    ).not.toBeInTheDocument();

    // Direct refresh falls back to /admin/users on Back link.
    expect(screen.getByRole('link', { name: 'Back to users' })).toHaveAttribute(
      'href',
      '/admin/users',
    );
  });

  it('shows Not assigned when user has no cinemaId, hides Reset password for customers, and does not fetch /admin/cinemas', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        success: true,
        data: { ...customerUser, phone: null, dateOfBirth: null },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderAt(`/admin/users/${USER_ID}`);

    expect(await screen.findByText('Not assigned')).toBeInTheDocument();
    expect(screen.getAllByText('Not provided')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Edit profile' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change role' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ban user' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reassign cinema' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset password' })).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows a not-found alert when the user does not exist (404 USER.NOT_FOUND)', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { success: false, code: 'USER.NOT_FOUND', message: 'User does not exist' },
            404,
          ),
        ),
    );

    renderAt(`/admin/users/${USER_ID}`);

    expect(await screen.findByText('User not found')).toBeInTheDocument();
    expect(screen.getByText(/This user could not be found/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('treats a non-UUID route id as not found without calling the API', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/admin/users/not-a-valid-uuid');

    expect(screen.getByText('User not found')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows loading skeleton while fetching and allows retrying transient errors', async () => {
    let attempt = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('/api/v1/admin/cinemas/')) {
          return Promise.resolve(jsonResponse({ success: false, code: 'CINEMA.NOT_FOUND' }, 404));
        }
        attempt += 1;
        if (attempt === 1) {
          return Promise.resolve(
            jsonResponse(
              { success: false, code: 'SERVICE_UNAVAILABLE', message: 'raw upstream error' },
              503,
            ),
          );
        }
        return Promise.resolve(jsonResponse({ success: true, data: staffUser }));
      }),
    );

    renderAt(`/admin/users/${USER_ID}`);

    expect(screen.getByRole('status', { name: 'Loading user details' })).toBeInTheDocument();
    expect(
      await screen.findByText('The service is temporarily unavailable. Please try again later.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Linh Nguyen' })).toBeInTheDocument();
    expect(screen.getByText(CINEMA_ID)).toBeInTheDocument();
  });

  it('updates profile via PATCH /admin/users/:id (changed fields only, clearing phone sends null), updates detail and invalidates list cache', async () => {
    const patchBodies: unknown[] = [];
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes(`/api/v1/admin/cinemas/${CINEMA_ID}`)) {
        return Promise.resolve(jsonResponse({ success: true, data: openCinema }));
      }
      if (init?.method === 'PATCH' && url.endsWith(`/api/v1/admin/users/${USER_ID}`)) {
        patchBodies.push(JSON.parse(String(init.body)));
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              ...staffUser,
              fullName: 'Linh Updated',
              phone: null,
              updatedAt: '2026-12-18T10:00:00.000Z',
            },
          }),
        );
      }
      return Promise.resolve(jsonResponse({ success: true, data: staffUser }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const { queryClient } = renderAt(`/admin/users/${USER_ID}`, (qc) => {
      qc.setQueryData(userQueryKeys.list({ page: 1, limit: 20 }), {
        success: true,
        data: [staffUser],
        meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
      });
    });
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    expect(await screen.findByRole('heading', { name: 'Linh Nguyen' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit profile' }));

    const dialog = await screen.findByRole('dialog', { name: 'Edit user profile' });
    const nameInput = within(dialog).getByLabelText(/Full name/);
    const phoneInput = within(dialog).getByLabelText(/^Phone$/);
    const saveButton = within(dialog).getByRole('button', { name: 'Save changes' });

    // No changes yet -> submit disabled.
    expect(saveButton).toBeDisabled();

    fireEvent.change(nameInput, { target: { value: 'Linh Updated' } });
    fireEvent.change(phoneInput, { target: { value: '' } });

    // Background refetch while dialog is open must not wipe unsaved edits.
    queryClient.setQueryData(userQueryKeys.detail(USER_ID), {
      success: true,
      data: { ...staffUser, updatedAt: '2026-12-18T09:59:00.000Z' },
    });
    expect(nameInput).toHaveValue('Linh Updated');

    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Edit user profile' })).not.toBeInTheDocument();
    });

    expect(patchBodies).toEqual([{ fullName: 'Linh Updated', phone: null }]);
    expect(screen.getByRole('heading', { name: 'Linh Updated' })).toBeInTheDocument();
    expect(screen.getByText('Not provided')).toBeInTheDocument();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: userQueryKeys.lists() });
  });

  it('displays USER.EMAIL_TAKEN inline next to the email field and keeps inputs', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (url.includes(`/api/v1/admin/cinemas/${CINEMA_ID}`)) {
          return Promise.resolve(jsonResponse({ success: true, data: openCinema }));
        }
        if (init?.method === 'PATCH' && url.endsWith(`/api/v1/admin/users/${USER_ID}`)) {
          return Promise.resolve(
            jsonResponse(
              { success: false, code: 'USER.EMAIL_TAKEN', message: 'Email already exists' },
              409,
            ),
          );
        }
        return Promise.resolve(jsonResponse({ success: true, data: staffUser }));
      }),
    );

    renderAt(`/admin/users/${USER_ID}`);
    expect(await screen.findByRole('heading', { name: 'Linh Nguyen' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit profile' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit user profile' });
    const emailInput = within(dialog).getByLabelText(/Email/);
    const nameInput = within(dialog).getByLabelText(/Full name/);

    fireEvent.change(nameInput, { target: { value: 'Keep This Name' } });
    fireEvent.change(emailInput, { target: { value: 'taken@cinema.local' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    expect(
      await within(dialog).findByText('This email address is already in use by another account.'),
    ).toBeInTheDocument();
    expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    expect(emailInput).toHaveValue('taken@cinema.local');
    expect(nameInput).toHaveValue('Keep This Name');
  });

  it('enforces #105 cinemaId rules when changing roles (entering cinema role, switching staff/manager, leaving to customer)', async () => {
    let currentUserRecord: UserAdmin = { ...customerUser };
    const roleBodies: unknown[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (url.includes(`/api/v1/admin/cinemas/${CINEMA_ID}`)) {
          return Promise.resolve(jsonResponse({ success: true, data: openCinema }));
        }
        if (url.includes('/api/v1/admin/cinemas?')) {
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: [openCinema, closedCinema],
              meta: { page: 1, limit: 100, total: 2, totalPages: 1 },
            }),
          );
        }
        if (init?.method === 'PATCH' && url.endsWith(`/api/v1/admin/users/${USER_ID}/role`)) {
          const parsed = JSON.parse(String(init.body)) as {
            role: UserAdmin['role'];
            cinemaId?: string;
          };
          roleBodies.push(parsed);
          currentUserRecord = {
            ...currentUserRecord,
            role: parsed.role,
            cinemaId:
              parsed.role === 'staff' || parsed.role === 'manager'
                ? (parsed.cinemaId ?? currentUserRecord.cinemaId)
                : null,
          };
          return Promise.resolve(jsonResponse({ success: true, data: currentUserRecord }));
        }
        return Promise.resolve(jsonResponse({ success: true, data: currentUserRecord }));
      }),
    );

    const { queryClient } = renderAt(`/admin/users/${USER_ID}`);
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    expect(await screen.findByRole('heading', { name: 'Minh Customer' })).toBeInTheDocument();

    // 1. Customer -> Staff requires selecting an open cinema (closed cinemas filtered out).
    fireEvent.click(screen.getByRole('button', { name: 'Change role' }));
    let dialog = await screen.findByRole('dialog', { name: 'Change user role' });
    selectOption(within(dialog).getByRole('combobox', { name: 'Role' }), /^Staff$/);

    const cinemaTrigger = await within(dialog).findByRole('combobox', { name: 'Assigned cinema' });
    // Submitting without selecting a cinema shows inline validation error.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change role' }));
    expect(
      await within(dialog).findByText('Select a cinema for staff and manager roles'),
    ).toBeInTheDocument();

    // Open cinemas dropdown must exclude closed cinemas.
    fireEvent.keyDown(cinemaTrigger, { key: 'ArrowDown' });
    expect(screen.queryByRole('option', { name: /CTS Closed Branch/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: /CTS Landmark 81/ }));

    fireEvent.click(within(dialog).getByRole('button', { name: 'Change role' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Change user role' })).not.toBeInTheDocument();
    });
    expect(roleBodies[0]).toEqual({ role: 'staff', cinemaId: CINEMA_ID });
    expect(await screen.findByText(/CTS Landmark 81/)).toBeInTheDocument();
    // Now that the user is an employee, Reset password appears.
    expect(screen.getByRole('button', { name: 'Reset password' })).toBeInTheDocument();

    // 2. Staff -> Manager keeps existing cinema and omits cinemaId.
    fireEvent.click(screen.getByRole('button', { name: 'Change role' }));
    dialog = await screen.findByRole('dialog', { name: 'Change user role' });
    selectOption(within(dialog).getByRole('combobox', { name: 'Role' }), /^Manager$/);
    expect(within(dialog).getByText(/current cinema assignment will be kept/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change role' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Change user role' })).not.toBeInTheDocument();
    });
    expect(roleBodies[1]).toEqual({ role: 'manager' });

    // 3. Manager -> Customer clears cinema and omits cinemaId.
    fireEvent.click(screen.getByRole('button', { name: 'Change role' }));
    dialog = await screen.findByRole('dialog', { name: 'Change user role' });
    selectOption(within(dialog).getByRole('combobox', { name: 'Role' }), /^Customer$/);
    expect(
      within(dialog).getByText(/will clear their current cinema assignment/i),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change role' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Change user role' })).not.toBeInTheDocument();
    });
    expect(roleBodies[2]).toEqual({ role: 'customer' });
    expect(await screen.findByText('Not assigned')).toBeInTheDocument();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: userQueryKeys.lists() });
  });

  it('displays USER.LAST_ADMIN and USER.CANNOT_CHANGE_OWN_ROLE errors when role change is rejected', async () => {
    const adminTarget: UserAdmin = {
      ...staffUser,
      id: ADMIN_ID,
      email: 'admin@cinema.local',
      fullName: 'System Admin',
      role: 'admin',
      cinemaId: null,
    };
    let rejectCode = 'USER.LAST_ADMIN';

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (init?.method === 'PATCH' && url.endsWith(`/api/v1/admin/users/${ADMIN_ID}/role`)) {
          return Promise.resolve(
            jsonResponse({ success: false, code: rejectCode, message: 'raw error' }, 422),
          );
        }
        return Promise.resolve(jsonResponse({ success: true, data: adminTarget }));
      }),
    );

    renderAt(`/admin/users/${ADMIN_ID}`);
    expect(await screen.findByRole('heading', { name: 'System Admin' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Change role' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change user role' });
    selectOption(within(dialog).getByRole('combobox', { name: 'Role' }), /^Customer$/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change role' }));

    expect(
      await within(dialog).findByText('At least one active admin account must remain.'),
    ).toBeInTheDocument();

    rejectCode = 'USER.CANNOT_CHANGE_OWN_ROLE';
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change role' }));
    expect(await within(dialog).findByText('You cannot change your own role.')).toBeInTheDocument();
  });

  it('bans a user with confirmation & reason, updates status immediately, then unbans back to Active', async () => {
    let currentUserRecord: UserAdmin = { ...staffUser };
    const banBodies: unknown[] = [];
    let unbanCalls = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (url.includes(`/api/v1/admin/cinemas/${CINEMA_ID}`)) {
          return Promise.resolve(jsonResponse({ success: true, data: openCinema }));
        }
        if (init?.method === 'POST' && url.endsWith(`/api/v1/admin/users/${USER_ID}/ban`)) {
          banBodies.push(JSON.parse(String(init.body)));
          currentUserRecord = { ...currentUserRecord, status: 'banned' };
          return Promise.resolve(jsonResponse({ success: true, data: currentUserRecord }));
        }
        if (init?.method === 'POST' && url.endsWith(`/api/v1/admin/users/${USER_ID}/unban`)) {
          unbanCalls += 1;
          expect(init.body).toBeUndefined();
          currentUserRecord = { ...currentUserRecord, status: 'active' };
          return Promise.resolve(jsonResponse({ success: true, data: currentUserRecord }));
        }
        return Promise.resolve(jsonResponse({ success: true, data: currentUserRecord }));
      }),
    );

    const { queryClient } = renderAt(`/admin/users/${USER_ID}`);
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    expect(await screen.findByRole('heading', { name: 'Linh Nguyen' })).toBeInTheDocument();

    // Ban with reason.
    fireEvent.click(screen.getByRole('button', { name: 'Ban user' }));
    const banDialog = await screen.findByRole('dialog', { name: 'Ban Linh Nguyen?' });
    fireEvent.change(within(banDialog).getByLabelText(/Reason/), {
      target: { value: '  Repeated policy violations  ' },
    });
    fireEvent.click(within(banDialog).getByRole('button', { name: 'Confirm ban' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Ban Linh Nguyen?' })).not.toBeInTheDocument();
    });
    expect(banBodies).toEqual([{ reason: 'Repeated policy violations' }]);
    expect(screen.getAllByText('Banned').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'Unban user' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ban user' })).not.toBeInTheDocument();

    // Unban with confirmation.
    fireEvent.click(screen.getByRole('button', { name: 'Unban user' }));
    const unbanDialog = await screen.findByRole('dialog', { name: 'Unban Linh Nguyen?' });
    fireEvent.click(within(unbanDialog).getByRole('button', { name: 'Confirm unban' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Unban Linh Nguyen?' })).not.toBeInTheDocument();
    });
    expect(unbanCalls).toBe(1);
    expect(screen.getAllByText('Active').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'Ban user' })).toBeInTheDocument();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: userQueryKeys.lists() });
  });

  it('displays USER.CANNOT_BAN_SELF and USER.LAST_ADMIN errors and preserves typed ban reason', async () => {
    let rejectCode = 'USER.CANNOT_BAN_SELF';

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (url.includes(`/api/v1/admin/cinemas/${CINEMA_ID}`)) {
          return Promise.resolve(jsonResponse({ success: true, data: openCinema }));
        }
        if (init?.method === 'POST' && url.endsWith(`/api/v1/admin/users/${USER_ID}/ban`)) {
          return Promise.resolve(
            jsonResponse({ success: false, code: rejectCode, message: 'raw error' }, 422),
          );
        }
        return Promise.resolve(jsonResponse({ success: true, data: staffUser }));
      }),
    );

    renderAt(`/admin/users/${USER_ID}`);
    expect(await screen.findByRole('heading', { name: 'Linh Nguyen' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ban user' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ban Linh Nguyen?' });
    const reasonInput = within(dialog).getByLabelText(/Reason/);
    fireEvent.change(reasonInput, { target: { value: 'Audit reason kept' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm ban' }));

    expect(await within(dialog).findByText('You cannot ban your own account.')).toBeInTheDocument();
    expect(reasonInput).toHaveValue('Audit reason kept');

    rejectCode = 'USER.LAST_ADMIN';
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm ban' }));
    expect(
      await within(dialog).findByText('At least one active admin account must remain.'),
    ).toBeInTheDocument();
    expect(reasonInput).toHaveValue('Audit reason kept');
  });

  it('requires confirmation to reset an employee password, handles 204, closes dialog, clears password state, and keeps it out of URL and cache', async () => {
    const resetBodies: unknown[] = [];
    let resolveReset!: (value: Response) => void;

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (url.includes(`/api/v1/admin/cinemas/${CINEMA_ID}`)) {
          return Promise.resolve(jsonResponse({ success: true, data: openCinema }));
        }
        if (init?.method === 'POST' && url.endsWith(`/api/v1/admin/users/${USER_ID}/password`)) {
          resetBodies.push(JSON.parse(String(init.body)));
          return new Promise<Response>((resolve) => {
            resolveReset = resolve;
          });
        }
        return Promise.resolve(jsonResponse({ success: true, data: staffUser }));
      }),
    );

    const { queryClient, router } = renderAt(`/admin/users/${USER_ID}`);
    expect(await screen.findByRole('heading', { name: 'Linh Nguyen' })).toBeInTheDocument();

    // Typing a password then cancelling must clear state on reopen.
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
    let dialog = await screen.findByRole('dialog', { name: 'Reset employee password' });
    fireEvent.change(within(dialog).getByLabelText(/^New password/), {
      target: { value: 'DraftSecret#1' },
    });
    fireEvent.change(within(dialog).getByLabelText(/^Confirm new password/), {
      target: { value: 'DraftSecret#1' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Reset employee password' }),
      ).not.toBeInTheDocument();
    });

    // Reopen -> inputs must be completely empty.
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
    dialog = await screen.findByRole('dialog', { name: 'Reset employee password' });
    const newPasswordInput = within(dialog).getByLabelText(/^New password/);
    const confirmPasswordInput = within(dialog).getByLabelText(/^Confirm new password/);
    expect(newPasswordInput).toHaveValue('');
    expect(confirmPasswordInput).toHaveValue('');

    const secret = 'FreshEmployee#2026';
    fireEvent.change(newPasswordInput, { target: { value: secret } });
    fireEvent.change(confirmPasswordInput, { target: { value: secret } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset password' }));

    // Confirmation dialog opens before calling API.
    const confirmDialog = await screen.findByRole('dialog', {
      name: 'Reset password for Linh Nguyen?',
    });
    expect(resetBodies).toHaveLength(0);

    // Cancelling confirmation keeps form open and does not call API.
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Reset password for Linh Nguyen?' }),
      ).not.toBeInTheDocument();
    });
    expect(resetBodies).toHaveLength(0);

    // Confirming submits POST /admin/users/:id/password and locks button while pending.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset password' }));
    const confirmDialog2 = await screen.findByRole('dialog', {
      name: 'Reset password for Linh Nguyen?',
    });
    fireEvent.click(within(confirmDialog2).getByRole('button', { name: 'Confirm reset' }));

    await waitFor(() => {
      expect(resetBodies).toEqual([{ newPassword: secret }]);
    });
    const busyButton = within(dialog).getByRole('button', { name: 'Resetting…' });
    expect(busyButton).toBeDisabled();
    expect(busyButton).toHaveAttribute('aria-busy', 'true');

    // Resolve with 204 No Content -> dialog closes.
    resolveReset(new Response(null, { status: 204 }));
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Reset employee password' }),
      ).not.toBeInTheDocument();
    });

    // Reopen -> password inputs are cleared.
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
    const reopened = await screen.findByRole('dialog', { name: 'Reset employee password' });
    expect(within(reopened).getByLabelText(/^New password/)).toHaveValue('');
    expect(within(reopened).getByLabelText(/^Confirm new password/)).toHaveValue('');

    // Password never leaked into URL or TanStack Query cache.
    expect(router.state.location.pathname + router.state.location.search).not.toContain(secret);
    const cacheSnapshot = JSON.stringify(
      queryClient
        .getQueryCache()
        .getAll()
        .map((q) => q.state.data),
    );
    expect(cacheSnapshot).not.toContain(secret);
  });

  it('shows a clear error if password reset is rejected with 403 FORBIDDEN', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (url.includes(`/api/v1/admin/cinemas/${CINEMA_ID}`)) {
          return Promise.resolve(jsonResponse({ success: true, data: openCinema }));
        }
        if (init?.method === 'POST' && url.endsWith(`/api/v1/admin/users/${USER_ID}/password`)) {
          return Promise.resolve(
            jsonResponse(
              {
                success: false,
                code: 'FORBIDDEN',
                message: 'Only employee passwords can be reset by an admin',
              },
              403,
            ),
          );
        }
        return Promise.resolve(jsonResponse({ success: true, data: staffUser }));
      }),
    );

    renderAt(`/admin/users/${USER_ID}`);
    expect(await screen.findByRole('heading', { name: 'Linh Nguyen' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reset employee password' });
    fireEvent.change(within(dialog).getByLabelText(/^New password/), {
      target: { value: 'EmployeePass123' },
    });
    fireEvent.change(within(dialog).getByLabelText(/^Confirm new password/), {
      target: { value: 'EmployeePass123' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset password' }));
    const confirmDialog = await screen.findByRole('dialog', {
      name: 'Reset password for Linh Nguyen?',
    });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Confirm reset' }));

    expect(
      await within(dialog).findByText('Only employee passwords can be reset by an admin.'),
    ).toBeInTheDocument();
  });

  it('reassigns cinema for a staff/manager with confirmation, updates detail & list caches, and handles USER.CINEMA_NOT_FOUND', async () => {
    let currentUserRecord: UserAdmin = { ...staffUser };
    const putBodies: unknown[] = [];
    let failFirstPut = true;

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (url.includes(`/api/v1/admin/cinemas/${CINEMA_ID}`)) {
          return Promise.resolve(jsonResponse({ success: true, data: openCinema }));
        }
        if (url.includes(`/api/v1/admin/cinemas/${CINEMA_2_ID}`)) {
          return Promise.resolve(jsonResponse({ success: true, data: openCinema2 }));
        }
        if (url.includes('/api/v1/admin/cinemas?')) {
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: [openCinema, openCinema2, closedCinema],
              meta: {
                page: 1,
                limit: 6,
                total: 3,
                totalPages: 1,
                hasNextPage: false,
                hasPreviousPage: false,
              },
            }),
          );
        }
        if (init?.method === 'PUT' && url.endsWith(`/api/v1/admin/users/${USER_ID}/cinema`)) {
          const parsed = JSON.parse(String(init.body)) as { cinemaId: string };
          putBodies.push(parsed);
          if (failFirstPut) {
            failFirstPut = false;
            return Promise.resolve(
              jsonResponse(
                { success: false, code: 'USER.CINEMA_NOT_FOUND', message: 'Cinema closed' },
                404,
              ),
            );
          }
          currentUserRecord = { ...currentUserRecord, cinemaId: parsed.cinemaId };
          return Promise.resolve(jsonResponse({ success: true, data: currentUserRecord }));
        }
        return Promise.resolve(jsonResponse({ success: true, data: currentUserRecord }));
      }),
    );

    const { queryClient } = renderAt(`/admin/users/${USER_ID}`);
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    expect(await screen.findByRole('heading', { name: 'Linh Nguyen' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reassign cinema' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reassign cinema' });

    // Closed cinema is disabled; picking current cinema keeps submit disabled.
    expect(await within(dialog).findByRole('radio', { name: /CTS Closed Branch/ })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('radio', { name: /CTS Landmark 81/ }));
    expect(within(dialog).getByRole('button', { name: 'Reassign cinema' })).toBeDisabled();

    // Select CTS Riverside Ha Noi -> submit opens confirmation dialog (no PUT yet).
    fireEvent.click(within(dialog).getByRole('radio', { name: /CTS Riverside Ha Noi/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reassign cinema' }));

    const confirmDialog = await screen.findByRole('dialog', {
      name: 'Reassign cinema for Linh Nguyen?',
    });
    expect(putBodies).toHaveLength(0);

    // First confirm returns 404 USER.CINEMA_NOT_FOUND -> clear error shown and selection kept.
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Confirm reassignment' }));
    expect(
      await within(dialog).findByText('The selected cinema does not exist or is closed.'),
    ).toBeInTheDocument();

    // Retry confirm -> 200 OK -> dialog closes, detail updates to CTS Riverside Ha Noi, list invalidated.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reassign cinema' }));
    const confirmDialog2 = await screen.findByRole('dialog', {
      name: 'Reassign cinema for Linh Nguyen?',
    });
    fireEvent.click(within(confirmDialog2).getByRole('button', { name: 'Confirm reassignment' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Reassign cinema' })).not.toBeInTheDocument();
    });
    expect(putBodies).toEqual([{ cinemaId: CINEMA_2_ID }, { cinemaId: CINEMA_2_ID }]);
    expect(await screen.findByText(/CTS Riverside Ha Noi/)).toBeInTheDocument();
    expect(screen.getByText(CINEMA_2_ID)).toBeInTheDocument();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: userQueryKeys.lists() });
    expect(mockUpdateSessionUser).not.toHaveBeenCalled();
  });
});
