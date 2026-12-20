export interface E2eEnv {
  baseUrl: string;
  apiUrl: string;
  adminEmail: string;
  adminPassword: string;
}

export function e2eEnv(): E2eEnv {
  const baseUrl = (process.env.E2E_BASE_URL ?? 'http://localhost:5173').replace(/\/+$/, '');
  const apiUrl = (process.env.E2E_API_URL ?? `${baseUrl}/api/v1`).replace(/\/+$/, '');
  const adminEmail = process.env.E2E_ADMIN_EMAIL;
  const adminPassword = process.env.E2E_ADMIN_PASSWORD;
  if (!adminEmail || !adminPassword) {
    throw new Error(
      'E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD are required to seed test data via the admin API.',
    );
  }
  return { baseUrl, apiUrl, adminEmail, adminPassword };
}
