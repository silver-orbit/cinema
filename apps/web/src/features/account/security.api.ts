import { useMutation, useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/api/client';
import type { MeResponse } from '@/api/generated/model';

export type ChangePasswordPayload = {
  currentPassword: string;
  newPassword: string;
};

export type RequestEmailChangePayload = {
  newEmail: string;
};

export type ConfirmEmailChangePayload = {
  code: string;
};

export type ActiveSession = {
  id: string;
  device: string;
  ipAddress: string;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
};

export type ActiveSessionsResponse = {
  success: boolean;
  data: ActiveSession[];
};

export const getSessionsQueryKey = () => ['/me/sessions'] as const;

// TODO(#47): replace with the Orval-generated hook once #47 merges.
export function useChangePassword() {
  return useMutation({
    mutationFn: (payload: ChangePasswordPayload) =>
      apiFetch<void>('/auth/password/change', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
  });
}

// TODO(#48): replace with the Orval-generated hooks once #48 merges.
export function useRequestEmailChange() {
  return useMutation({
    mutationFn: (payload: RequestEmailChangePayload) =>
      apiFetch<void>('/me/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
  });
}

export function useConfirmEmailChange() {
  return useMutation({
    mutationFn: (payload: ConfirmEmailChangePayload) =>
      apiFetch<MeResponse>('/me/email/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
  });
}

// TODO(#49): replace with the Orval-generated hooks once #49 merges.
export function useGetSessions() {
  return useQuery({
    queryKey: getSessionsQueryKey(),
    queryFn: ({ signal }) => apiFetch<ActiveSessionsResponse>('/me/sessions', { signal }),
  });
}

export function useRevokeSession() {
  return useMutation({
    mutationFn: (sessionId: string) =>
      apiFetch<void>(`/me/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
      }),
  });
}
