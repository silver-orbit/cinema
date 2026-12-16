import { fireEvent, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '@/api/generated/model';
import { AccountProfilePage } from '@/features/account/profile-page';
import { updateSessionUser } from '@/features/auth/session';
import { renderWithProviders } from '../../render';

vi.mock('@/features/auth/session', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/auth/session')>();
  return { ...actual, updateSessionUser: vi.fn() };
});

const updateSessionUserMock = vi.mocked(updateSessionUser);

const sampleMe: Me = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'member@example.com',
  fullName: 'Nguyen Van A',
  phone: '0901234567',
  dateOfBirth: '1999-05-20',
  role: 'customer',
  cinemaId: null,
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00Z',
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  updateSessionUserMock.mockReset();
});

describe('AccountProfilePage', () => {
  it('shows skeleton while loading and prefills the form once GET /me resolves', async () => {
    let resolveFetch!: (res: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          }),
      ),
    );

    const { container } = renderWithProviders(<AccountProfilePage />, { path: '/account' });
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);

    resolveFetch(jsonResponse({ success: true, data: sampleMe }));

    expect(await screen.findByDisplayValue('Nguyen Van A')).toBeInTheDocument();
    expect(screen.getByText('member@example.com')).toBeInTheDocument();
    expect(screen.getByText('Verified')).toBeInTheDocument();
    expect(screen.queryByText('Role')).not.toBeInTheDocument();
    expect(screen.queryByText('Customer')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Change' })).toHaveAttribute(
      'href',
      '/account/security',
    );
    expect(screen.getByLabelText(/Phone number/i)).toHaveValue('0901234567');
    expect(screen.getByLabelText(/Date of birth/i)).toHaveValue('1999-05-20');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  });

  it('enables Save/Cancel on edits, restores values on Cancel, and sends only changed fields including null', async () => {
    const updatedMe: Me = {
      ...sampleMe,
      fullName: 'Tran Huu Tai',
      phone: null,
      dateOfBirth: null,
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ success: true, data: sampleMe }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: updatedMe }));
    vi.stubGlobal('fetch', fetchMock);
    const toastSuccess = vi.spyOn(toast, 'success');

    renderWithProviders(<AccountProfilePage />, { path: '/account' });
    const fullNameInput = await screen.findByLabelText(/Full name/i);
    const phoneInput = screen.getByLabelText(/Phone number/i);
    const dobInput = screen.getByLabelText(/Date of birth/i);

    fireEvent.change(fullNameInput, { target: { value: 'Temporary Name' } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(fullNameInput).toHaveValue('Nguyen Van A');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    fireEvent.change(fullNameInput, { target: { value: 'Tran Huu Tai' } });
    fireEvent.change(phoneInput, { target: { value: '' } });
    fireEvent.change(dobInput, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledWith('Profile updated');
    });

    const patchCall = fetchMock.mock.calls[1];
    expect(patchCall[0]).toBe('/api/v1/me');
    expect(patchCall[1].method).toBe('PATCH');
    expect(JSON.parse(patchCall[1].body as string)).toEqual({
      fullName: 'Tran Huu Tai',
      phone: null,
      dateOfBirth: null,
    });
    expect(updateSessionUserMock).toHaveBeenCalledWith(updatedMe);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('shows an error alert with retry when GET /me fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ success: false, code: 'SERVICE_UNAVAILABLE', message: 'Down' }, 503),
      )
      .mockResolvedValueOnce(jsonResponse({ success: true, data: sampleMe }));
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AccountProfilePage />, { path: '/account' });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The service is temporarily unavailable. Please try again later.',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByDisplayValue('Nguyen Van A')).toBeInTheDocument();
  });
});
