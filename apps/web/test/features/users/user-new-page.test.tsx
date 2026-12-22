import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useParams } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccessToken, setAccessToken } from '@/api/client';
import type { CinemaAdmin, UserAdmin } from '@/api/generated/model';
import { UserNewPage } from '@/features/users/user-new-page';
import { userQueryKeys } from '@/features/users/users.queries';

const CINEMA_1_ID = '44444444-4444-4444-8444-444444444444';
const CINEMA_2_ID = '55555555-5555-4555-8555-555555555555';
const CLOSED_CINEMA_ID = '66666666-6666-4666-8666-666666666666';
const CREATED_USER_ID = '99999999-9999-4999-8999-999999999999';

const cinema1: CinemaAdmin = {
  id: CINEMA_1_ID,
  name: 'CTS Landmark 81',
  slug: 'cts-landmark-81',
  streetAddress: '720A Dien Bien Phu',
  ward: 'Ward 22',
  province: 'Ho Chi Minh City',
  phone: '02838999999',
  status: 'active',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const cinema2: CinemaAdmin = {
  ...cinema1,
  id: CINEMA_2_ID,
  name: 'CTS Riverside Ha Noi',
  slug: 'cts-riverside-ha-noi',
  streetAddress: '12 Tran Duy Hung',
  ward: 'Trung Hoa',
  province: 'Ha Noi',
};

const closedCinema: CinemaAdmin = {
  ...cinema1,
  id: CLOSED_CINEMA_ID,
  name: 'CTS Closed Old',
  slug: 'cts-closed-old',
  status: 'closed',
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function cinemasPage(items: CinemaAdmin[], page = 1, total = items.length) {
  const totalPages = Math.max(1, Math.ceil(total / 6));
  return jsonResponse({
    success: true,
    data: items,
    meta: {
      page,
      limit: 6,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
    message: 'OK',
    timestamp: '2026-12-19T00:00:00.000Z',
  });
}

function DetailProbe() {
  const { id } = useParams();
  return <h1>Created detail {id}</h1>;
}

function renderNewPage(path = '/admin/users/new', state?: unknown) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: '/admin/users/new', element: <UserNewPage /> },
      { path: '/admin/users/:id', element: <DetailProbe /> },
      { path: '/admin/users', element: <h1>Users list</h1> },
    ],
    { initialEntries: [{ pathname: path, state }] },
  );
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...utils, queryClient, router };
}

function selectRole(roleLabel: RegExp) {
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Role' }), { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: roleLabel }));
}

beforeEach(() => {
  vi.clearAllMocks();
  setAccessToken('admin-session-token');
});

afterEach(() => {
  setAccessToken(undefined);
  vi.unstubAllGlobals();
});

describe('UserNewPage', () => {
  it('only allows Staff, Manager, and Admin roles (no Customer), blocks missing cinema for Staff/Manager, and disables closed cinemas', async () => {
    const postCalls: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          postCalls.push(init.body);
        }
        return Promise.resolve(cinemasPage([cinema1, closedCinema]));
      }),
    );

    renderNewPage();

    expect(await screen.findByText('CTS Landmark 81')).toBeInTheDocument();

    // Closed cinema is clearly shown as disabled and cannot be selected.
    const closedRadio = screen.getByRole('radio', { name: /CTS Closed Old/ });
    expect(closedRadio).toBeDisabled();
    expect(screen.getByText('Closed cinemas cannot be assigned.')).toBeInTheDocument();

    // Role select must exclude Customer.
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Role' }), { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: 'Staff' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Manager' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Admin' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Customer/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'Staff' }));

    // Fill fields without picking a cinema -> blocked client-side before POST.
    fireEvent.change(screen.getByLabelText(/Full name/), { target: { value: 'Minh Staff' } });
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'minh@cinema.local' } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: 'StaffPass#123' } });
    fireEvent.change(screen.getByLabelText(/^Confirm password/), {
      target: { value: 'StaffPass#123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create employee' }));

    expect(
      await screen.findByText('Select a cinema for staff and manager roles'),
    ).toBeInTheDocument();
    expect(postCalls).toHaveLength(0);
  });

  it('clears cinema selection when switching to Admin, submits without cinemaId, updates caches, and preserves acting admin token', async () => {
    const postBodies: unknown[] = [];
    const createdAdmin: UserAdmin = {
      id: CREATED_USER_ID,
      email: 'new.admin@cinema.local',
      fullName: 'New Admin',
      phone: null,
      dateOfBirth: null,
      role: 'admin',
      cinemaId: null,
      status: 'active',
      emailVerified: true,
      hasPassword: true,
      providers: ['password'],
      createdAt: '2026-12-19T00:00:00.000Z',
      updatedAt: '2026-12-19T00:00:00.000Z',
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (init?.method === 'POST' && url.endsWith('/api/v1/admin/users')) {
          postBodies.push(JSON.parse(String(init.body)));
          return Promise.resolve(jsonResponse({ success: true, data: createdAdmin }, 201));
        }
        return Promise.resolve(cinemasPage([cinema1]));
      }),
    );

    const { queryClient } = renderNewPage('/admin/users/new', {
      returnTo: '/admin/users?role=admin',
    });
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    // Select a cinema while role is Staff.
    fireEvent.click(await screen.findByRole('radio', { name: /CTS Landmark 81/ }));
    expect(screen.getByText('Selected cinema')).toBeInTheDocument();

    // Switch role to Admin -> clears cinema selection & hides picker.
    selectRole(/^Admin$/);
    expect(
      screen.queryByRole('radiogroup', { name: 'Assignable cinemas' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/not assigned to a specific cinema/i)).toBeInTheDocument();

    // Switching back to Staff confirms the earlier cinema choice was genuinely cleared.
    selectRole(/^Staff$/);
    expect(screen.queryByText('Selected cinema')).not.toBeInTheDocument();

    // Switch back to Admin and create the admin account.
    selectRole(/^Admin$/);
    fireEvent.change(screen.getByLabelText(/Full name/), { target: { value: 'New Admin' } });
    fireEvent.change(screen.getByLabelText(/Email/), {
      target: { value: 'New.Admin@Cinema.Local' },
    });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: 'AdminPass#2026' } });
    fireEvent.change(screen.getByLabelText(/^Confirm password/), {
      target: { value: 'AdminPass#2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create employee' }));

    expect(
      await screen.findByRole('heading', { name: `Created detail ${CREATED_USER_ID}` }),
    ).toBeInTheDocument();

    expect(postBodies).toEqual([
      {
        fullName: 'New Admin',
        email: 'new.admin@cinema.local',
        role: 'admin',
        password: 'AdminPass#2026',
      },
    ]);
    expect(queryClient.getQueryData(userQueryKeys.detail(CREATED_USER_ID))).toEqual({
      success: true,
      data: createdAdmin,
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: userQueryKeys.lists() });
    // Must never replace the acting admin's access token.
    expect(getAccessToken()).toBe('admin-session-token');
  });

  it('searches and paginates cinemas via GET /admin/cinemas and creates a Manager with a cinema from page 2', async () => {
    const cinemaUrls: string[] = [];
    const postBodies: unknown[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (init?.method === 'POST' && url.endsWith('/api/v1/admin/users')) {
          const parsed = JSON.parse(String(init.body)) as Record<string, unknown>;
          postBodies.push(parsed);
          return Promise.resolve(
            jsonResponse(
              {
                success: true,
                data: {
                  id: CREATED_USER_ID,
                  email: parsed.email,
                  fullName: parsed.fullName,
                  phone: null,
                  dateOfBirth: null,
                  role: parsed.role,
                  cinemaId: parsed.cinemaId,
                  status: 'active',
                  emailVerified: true,
                  hasPassword: true,
                  providers: ['password'],
                  createdAt: '2026-12-19T00:00:00.000Z',
                  updatedAt: '2026-12-19T00:00:00.000Z',
                },
              },
              201,
            ),
          );
        }
        cinemaUrls.push(url);
        const parsed = new URL(url, 'http://localhost');
        const page = Number(parsed.searchParams.get('page') ?? '1');
        if (page === 2) {
          return Promise.resolve(cinemasPage([cinema2], 2, 10));
        }
        return Promise.resolve(cinemasPage([cinema1], 1, 10));
      }),
    );

    renderNewPage();
    expect(await screen.findByText('CTS Landmark 81')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 2 (10 cinemas)')).toBeInTheDocument();

    // Move to page 2 and pick CTS Riverside Ha Noi.
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('CTS Riverside Ha Noi')).toBeInTheDocument();
    expect(cinemaUrls.some((u) => u.includes('page=2') && u.includes('limit=6'))).toBe(true);

    selectRole(/^Manager$/);
    fireEvent.click(screen.getByRole('radio', { name: /CTS Riverside Ha Noi/ }));
    fireEvent.change(screen.getByLabelText(/Full name/), { target: { value: 'Huy Manager' } });
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'huy.mgr@cinema.local' } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: 'ManagerPass#1' } });
    fireEvent.change(screen.getByLabelText(/^Confirm password/), {
      target: { value: 'ManagerPass#1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create employee' }));

    expect(
      await screen.findByRole('heading', { name: `Created detail ${CREATED_USER_ID}` }),
    ).toBeInTheDocument();
    expect(postBodies).toEqual([
      {
        fullName: 'Huy Manager',
        email: 'huy.mgr@cinema.local',
        role: 'manager',
        cinemaId: CINEMA_2_ID,
        password: 'ManagerPass#1',
      },
    ]);
  });

  it('displays clear field errors for USER.EMAIL_TAKEN and USER.CINEMA_NOT_FOUND while keeping inputs', async () => {
    let postAttempt = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (init?.method === 'POST' && url.endsWith('/api/v1/admin/users')) {
          postAttempt += 1;
          if (postAttempt === 1) {
            return Promise.resolve(
              jsonResponse(
                { success: false, code: 'USER.EMAIL_TAKEN', message: 'Email exists' },
                409,
              ),
            );
          }
          return Promise.resolve(
            jsonResponse(
              { success: false, code: 'USER.CINEMA_NOT_FOUND', message: 'Cinema closed' },
              404,
            ),
          );
        }
        return Promise.resolve(cinemasPage([cinema1]));
      }),
    );

    renderNewPage();
    fireEvent.click(await screen.findByRole('radio', { name: /CTS Landmark 81/ }));

    const nameInput = screen.getByLabelText(/Full name/);
    const emailInput = screen.getByLabelText(/Email/);
    fireEvent.change(nameInput, { target: { value: 'Duplicate Staff' } });
    fireEvent.change(emailInput, { target: { value: 'admin@cinema.local' } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: 'StaffPass#2026' } });
    fireEvent.change(screen.getByLabelText(/^Confirm password/), {
      target: { value: 'StaffPass#2026' },
    });

    // 1. Duplicate email -> inline error under email, inputs preserved.
    fireEvent.click(screen.getByRole('button', { name: 'Create employee' }));
    expect(
      await screen.findByText('This email address is already in use by another account.'),
    ).toBeInTheDocument();
    expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    expect(nameInput).toHaveValue('Duplicate Staff');

    // 2. Closed/missing cinema -> inline error under cinema picker, inputs preserved.
    fireEvent.change(emailInput, { target: { value: 'fresh@cinema.local' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create employee' }));
    expect(
      await screen.findByText('The selected cinema does not exist or is closed.'),
    ).toBeInTheDocument();
    expect(emailInput).toHaveValue('fresh@cinema.local');
  });
});
