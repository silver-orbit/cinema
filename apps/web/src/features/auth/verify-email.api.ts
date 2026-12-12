import { useMutation } from '@tanstack/react-query';
import { apiFetch } from '@/api/client';
import type { AccessTokenResponse } from '@/api/generated/model';

// Temporary adapters until #45's OpenAPI lands and orval generates these endpoints.
export type VerifyEmailBody = { email: string; code: string };
export type ResendVerificationEmailBody = { email: string };

export function verifyEmail(body: VerifyEmailBody): Promise<AccessTokenResponse> {
  return apiFetch<AccessTokenResponse>('/auth/verify-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function resendVerificationEmail(body: ResendVerificationEmailBody): Promise<void> {
  return apiFetch<void>('/auth/verify-email/resend', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function useVerifyEmail() {
  return useMutation({ mutationFn: verifyEmail });
}

export function useResendVerificationEmail() {
  return useMutation({ mutationFn: resendVerificationEmail });
}
