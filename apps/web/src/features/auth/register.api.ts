import { useMutation } from '@tanstack/react-query';
import { apiFetch } from '@/api/client';

// Temporary adapter until #45's OpenAPI lands and orval generates /auth/register.
export type RegisterBody = { email: string; password: string; fullName: string };

export type RegisterResponse = {
  success: boolean;
  data: { email: string };
};

export function register(body: RegisterBody): Promise<RegisterResponse> {
  return apiFetch<RegisterResponse>('/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function useRegister() {
  return useMutation({ mutationFn: register });
}
